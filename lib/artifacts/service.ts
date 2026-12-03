import "server-only";

import { createId } from "@paralleldrive/cuid2";
import {
    connectNewItemCollections,
    findCollectionSummariesOwnedByIds,
} from "@/lib/collections/service";
import type {
    LibraryCollectionItemStats,
    LibraryCollectionSummary,
    LibraryCollectionTag,
} from "@/lib/collections/utils";
import {
    ARTIFACT_COLLECTIONS_SELECT,
    mapMembershipRelations,
    toLibraryCollectionTag,
} from "@/lib/collections/utils";
import { isAbortError } from "@/lib/common/abort";
import { mapConcurrent } from "@/lib/common/array";
import {
    ARTIFACT_TRASH_WINDOW_DAYS,
    FREE_LIBRARY_PREVIEW_ITEMS,
    ITEM_KIND_DOCUMENT,
    PRISMA_UNIQUE_CONSTRAINT_ERROR,
    SORT_DESC,
} from "@/lib/common/constants";
import { createLogger } from "@/lib/common/logs/console/logger";
import {
    getMarkdownPlainText,
    prepareDocumentMarkdown,
} from "@/lib/common/markdown";
import { getRedisClient } from "@/lib/common/redis";
import type { FetchHttpRedirectResult } from "@/lib/common/security/fetch";
import { fetchPublicRedirect } from "@/lib/common/security/fetch";
import { sha256Hex } from "@/lib/common/security/hash";
import { parseStandaloneUrl } from "@/lib/common/url";
import { getArtifactHost } from "@/lib/integrations/registry";
import { prisma } from "@/prisma";
import type { Artifact as ArtifactRecord } from "@/prisma/client/client";
import { Prisma } from "@/prisma/client/client";
import { ArtifactError } from "./error";
import { canCheckArtifactLink, LINK_CHECK_BATCH_MAX } from "./link";
import { buildArtifactTextSearch } from "./search";

const ARTIFACTS_PAGE_LIMIT_MAX = 9999;
const ARTIFACT_SEARCH_BATCH_SIZE = 50;
const ARTIFACT_LIST_ORDER = [
    { createdAt: SORT_DESC },
    { id: SORT_DESC },
] satisfies Prisma.ArtifactOrderByWithRelationInput[];

const ARTIFACT_TRASH_WINDOW_MS =
    ARTIFACT_TRASH_WINDOW_DAYS * 24 * 60 * 60 * 1000;

const linkCheckLog = createLogger("artifact:check-links");

const PROBE_TIMEOUT_MS = 8000;
const PROBE_REDIRECT_LIMIT = 5;
const PROBE_CONCURRENCY = 5;
/** Sustain ~100 checks/min so a 2500-item library finishes in ~25 minutes. */
const PROBE_BUDGET_WINDOW_MS = 60_000;
const PROBE_BUDGET_MAX_PER_WINDOW = 100;
const PROBE_BUDGET_REDIS_KEY_PREFIX = "library:link-probe:budget:";
const PROBE_HEADERS = {
    Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
    "User-Agent": "CacheLinkCheck/1.0 (+https://www.cachd.app)",
} as const;

/** Process-local fallback when Redis is unavailable (single-instance only). */
const probeBudgetByUserId = new Map<
    string,
    { count: number; windowStartedAtMs: number }
>();

type LinkStatus = "ambiguous" | "reachable" | "unreachable";

export interface LinkCheckResult {
    status: LinkStatus;
    url: string;
}

interface LinkCheckOutcome {
    rateLimited: boolean;
    results: LinkCheckResult[];
    retryAfterMs: number;
}

export const ARTIFACT_COLLECTIONS_INCLUDE = {
    memberships: ARTIFACT_COLLECTIONS_SELECT.memberships,
} as const satisfies Prisma.ArtifactInclude;

export type ArtifactWithCollections = ReturnType<
    typeof toArtifactWithCollections
>;

export function toArtifact(content: ArtifactRecord) {
    if (content.kind === "document") {
        if (content.url !== null || content.contentMarkdown === null) {
            throw new Error(`Invalid note content for artifact ${content.id}`);
        }
        return {
            ...content,
            host: getArtifactHost(content),
            kind: "document" as const,
            url: null,
            contentMarkdown: content.contentMarkdown,
            contentText: getMarkdownPlainText(content.contentMarkdown),
        };
    }
    if (content.url === null || content.contentMarkdown !== null) {
        throw new Error(`Invalid bookmark content for artifact ${content.id}`);
    }
    return {
        ...content,
        host: getArtifactHost(content),
        kind: "link" as const,
        url: content.url,
        contentMarkdown: null,
        contentText: null,
    };
}

export function toArtifactWithCollections({
    memberships,
    ...artifact
}: Prisma.ArtifactGetPayload<{
    include: typeof ARTIFACT_COLLECTIONS_INCLUDE;
}>) {
    return {
        ...toArtifact(artifact),
        collections: mapMembershipRelations(
            memberships,
            "collection",
            toLibraryCollectionTag
        ),
    };
}

/**
 * Converts one query result. Shared collection references let React serialize
 * each collection once instead of repeating its fields for every membership.
 */
export function toArtifactsWithCollections(
    items: readonly Prisma.ArtifactGetPayload<{
        include: typeof ARTIFACT_COLLECTIONS_INCLUDE;
    }>[]
): ArtifactWithCollections[] {
    const collectionsById = new Map<string, LibraryCollectionTag>();
    return items.map(({ memberships, ...artifact }) => ({
        ...toArtifact(artifact),
        collections: mapMembershipRelations(
            memberships,
            "collection",
            (collection) => {
                const cached = collectionsById.get(collection.id);
                if (cached !== undefined) {
                    return cached;
                }
                const tag = toLibraryCollectionTag(collection);
                collectionsById.set(tag.id, tag);
                return tag;
            }
        ),
    }));
}

export async function trashArtifact({
    itemId,
    userId,
}: {
    itemId: string;
    userId: string;
}): Promise<{
    collectionSummaries: LibraryCollectionSummary[];
    itemId: string;
}> {
    const result = await trashArtifacts({ itemIds: [itemId], userId });
    if (result.itemIds.length === 0) {
        throw new ArtifactError({
            code: "not_found",
            message: "This saved item was already removed.",
            operation: "trashArtifact",
        });
    }

    return { collectionSummaries: result.collectionSummaries, itemId };
}

/**
 * Soft-deletes every live owned item among `itemIds`. Missing or already-trashed
 * ids are skipped (partial success) so bulk flows like remove-duplicates do not
 * fail an entire batch for one stale id. Returns only the ids this call trashed.
 */
export function trashArtifacts({
    itemIds,
    userId,
}: {
    itemIds: string[];
    userId: string;
}): Promise<{
    collectionSummaries: LibraryCollectionSummary[];
    itemIds: string[];
}> {
    return prisma.$transaction(async (tx) => {
        const items = await tx.artifact.findMany({
            select: {
                memberships: { select: { collectionId: true } },
                id: true,
            },
            where: {
                deletedAt: null,
                id: {
                    in: itemIds,
                },
                userId,
            },
        });

        if (items.length === 0) {
            return {
                collectionSummaries: [],
                itemIds: [],
            };
        }

        const now = new Date();
        const candidateIds = items.map((item) => item.id);
        const trashedItems = await tx.artifact.updateManyAndReturn({
            data: {
                deletedAt: now,
            },
            select: {
                id: true,
            },
            where: {
                deletedAt: null,
                id: {
                    in: candidateIds,
                },
                userId,
            },
        });
        const trashedItemIds = trashedItems.map((item) => item.id);

        const trashedItemIdSet = new Set(trashedItemIds);
        const collectionIdSet = new Set<string>();
        for (const item of items) {
            if (!trashedItemIdSet.has(item.id)) {
                continue;
            }
            for (const { collectionId } of item.memberships) {
                collectionIdSet.add(collectionId);
            }
        }
        const collectionIds = Array.from(collectionIdSet);

        return {
            collectionSummaries: await findCollectionSummariesOwnedByIds(tx, {
                collectionIds,
                userId,
            }),
            itemIds: trashedItemIds,
        };
    });
}

/**
 * Restores a tombstoned item back to the library. Items already restored or
 * never trashed or expired surface as `not_found`; items in the trash window are
 * brought back with one update. Collection summaries are returned so callers
 * can refresh sidebar counts.
 */
export function restoreArtifact({
    itemId,
    userId,
}: {
    itemId: string;
    userId: string;
}): Promise<{
    collectionSummaries: LibraryCollectionSummary[];
    itemId: string;
}> {
    return prisma.$transaction(
        async (tx) => {
            const [item] = await tx.artifact
                .updateManyAndReturn({
                    data: { deletedAt: null },
                    select: { id: true, url: true },
                    where: {
                        ...getRecentlyDeletedItemsWhere(userId),
                        id: itemId,
                    },
                })
                .catch((error: unknown) => {
                    if (
                        error instanceof Prisma.PrismaClientKnownRequestError &&
                        error.code === PRISMA_UNIQUE_CONSTRAINT_ERROR
                    ) {
                        throw restoreLinkConflict(error);
                    }
                    throw error;
                });

            if (!item) {
                throw new ArtifactError({
                    code: "not_found",
                    message:
                        "That saved item is no longer in Recently deleted.",
                    operation: "restoreArtifact",
                });
            }

            if (
                item.url !== null &&
                Buffer.byteLength(item.url, "utf8") > SAVED_LINK_URL_BYTES_MAX
            ) {
                // These URLs fall outside the unique index. Serialize their restores
                // so the active-copy check sees earlier restores of the same URL.
                const lockKey = JSON.stringify([
                    "restoreArtifact",
                    userId,
                    item.url,
                ]);
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
                const active = await tx.artifact.findFirst({
                    select: { id: true },
                    where: {
                        deletedAt: null,
                        id: { not: item.id },
                        url: item.url,
                        userId,
                    },
                });
                if (active) {
                    throw restoreLinkConflict();
                }
            }

            const { memberships } = await tx.artifact.findUniqueOrThrow({
                select: { memberships: { select: { collectionId: true } } },
                where: { id: item.id },
            });

            return {
                collectionSummaries: await findCollectionSummariesOwnedByIds(
                    tx,
                    {
                        collectionIds: memberships.map(
                            ({ collectionId }) => collectionId
                        ),
                        userId,
                    }
                ),
                itemId: item.id,
            };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }
    );
}

function restoreLinkConflict(cause?: unknown) {
    return new ArtifactError(
        {
            code: "conflict",
            message: "This link is already in your library.",
            operation: "restoreArtifact",
        },
        { cause }
    );
}

/**
 * Permanently removes a tombstoned item from the library. Items not in
 * Recently deleted (live items or already-purged tombstones) surface as
 * `not_found` so callers do not accidentally hard-delete an active item.
 */
export async function purgeArtifact({
    itemId,
    userId,
}: {
    itemId: string;
    userId: string;
}): Promise<{ itemId: string }> {
    const deleted = await prisma.artifact.deleteMany({
        where: { deletedAt: { not: null }, id: itemId, userId },
    });

    if (deleted.count === 0) {
        throw new ArtifactError({
            code: "not_found",
            message: "That saved item is no longer in Recently deleted.",
            operation: "purgeArtifact",
        });
    }

    return { itemId };
}

/**
 * Lazily hard-deletes tombstones older than `ARTIFACT_TRASH_WINDOW_DAYS`
 * for one user before loading the Recently Deleted list.
 */
async function purgeExpiredArtifacts({
    now,
    userId,
}: {
    now: Date;
    userId: string;
}): Promise<void> {
    const cutoff = new Date(now.getTime() - ARTIFACT_TRASH_WINDOW_MS);

    await prisma.artifact.deleteMany({
        where: { deletedAt: { lt: cutoff }, userId },
    });
}

/**
 * Permanently removes every tombstoned item for a user — the "Delete all now"
 * path. Unlike `purgeExpiredArtifacts` this ignores the trash window so
 * items are removed on demand regardless of how long ago they were deleted.
 */
export function purgeAllRecentlyDeletedItems({
    userId,
}: {
    userId: string;
}): Promise<{ purgedItemIds: string[] }> {
    return prisma.$transaction(async (tx) => {
        const items = await tx.artifact.findMany({
            select: { id: true, deletedAt: true },
            where: { deletedAt: { not: null }, userId },
        });
        if (items.length === 0) {
            return { purgedItemIds: [] };
        }

        // A restore followed by a new trash must retain its new retention window.
        await tx.artifact.deleteMany({
            where: {
                OR: items.map((item) => ({
                    id: item.id,
                    deletedAt: item.deletedAt,
                })),
                userId,
            },
        });
        const itemIds = items.map((item) => item.id);
        const survivors = new Set(
            (
                await tx.artifact.findMany({
                    select: { id: true },
                    where: { id: { in: itemIds }, userId },
                })
            ).map((item) => item.id)
        );
        return { purgedItemIds: itemIds.filter((id) => !survivors.has(id)) };
    });
}

export function getRecentlyDeletedItemsWhere(userId: string, now = new Date()) {
    return {
        deletedAt: {
            gte: new Date(now.getTime() - ARTIFACT_TRASH_WINDOW_MS),
            not: null,
        },
        userId,
    };
}

/**
 * Count the user's visible Recently deleted items without loading their data.
 */
export function countRecentlyDeletedItems({
    userId,
}: {
    userId: string;
}): Promise<number> {
    return prisma.artifact.count({
        where: getRecentlyDeletedItemsWhere(userId),
    });
}

/**
 * Loads the calling user's tombstones ordered by `deletedAt desc`. The lazy
 * expiry sweep runs before listing so the user never sees items the next
 * page load would purge anyway.
 */
export async function listRecentlyDeletedItems({
    userId,
}: {
    userId: string;
}): Promise<ArtifactWithCollections[]> {
    const now = new Date();
    await purgeExpiredArtifacts({ now, userId });

    const rows = await prisma.artifact.findMany({
        include: ARTIFACT_COLLECTIONS_INCLUDE,
        orderBy: [{ deletedAt: SORT_DESC }, { id: SORT_DESC }],
        where: getRecentlyDeletedItemsWhere(userId, now),
    });

    return toArtifactsWithCollections(rows);
}

export async function toggleArtifactFavorite({
    itemId,
    userId,
}: {
    itemId: string;
    userId: string;
}): Promise<{ item: ArtifactWithCollections }> {
    const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.artifact.findFirst({
            select: { favoritedAt: true },
            where: { deletedAt: null, id: itemId, userId },
        });

        if (!existing) {
            throw new ArtifactError({
                code: "not_found",
                operation: "toggleArtifactFavorite",
                message: "We couldn't find that saved item.",
            });
        }

        return tx.artifact.update({
            data: {
                favoritedAt: existing.favoritedAt ? null : new Date(),
            },
            include: ARTIFACT_COLLECTIONS_INCLUDE,
            where: {
                deletedAt: null,
                favoritedAt: existing.favoritedAt ? { not: null } : null,
                id: itemId,
                userId,
            },
        });
    });

    return { item: toArtifactWithCollections(updated) };
}

export async function getArtifactById(args: {
    itemId: string;
    userId: string;
}) {
    const item = await prisma.artifact.findFirst({
        include: ARTIFACT_COLLECTIONS_INCLUDE,
        where: { deletedAt: null, id: args.itemId, userId: args.userId },
    });
    return item ? toArtifactWithCollections(item) : null;
}

export async function getArtifactsByIds(args: {
    includeCollectionItemStats?: boolean;
    itemIds: string[];
    userId: string;
}): Promise<{
    collectionItemStats: LibraryCollectionItemStats[];
    items: ArtifactWithCollections[];
}> {
    const rows = await prisma.artifact.findMany({
        include: ARTIFACT_COLLECTIONS_INCLUDE,
        where: {
            id: { in: args.itemIds },
            userId: args.userId,
            deletedAt: null,
        },
    });
    const items = toArtifactsWithCollections(rows);
    if (!args.includeCollectionItemStats) {
        return { collectionItemStats: [], items };
    }

    const collectionIds = new Set<string>();
    for (const item of items) {
        for (const collection of item.collections) {
            collectionIds.add(collection.id);
        }
    }
    const collectionSummaries = await findCollectionSummariesOwnedByIds(
        prisma,
        { collectionIds: [...collectionIds], userId: args.userId }
    );
    return {
        collectionItemStats: collectionSummaries.map(
            ({ hosts, id, itemCount, updatedAt }) => ({
                hosts,
                id,
                itemCount,
                updatedAt,
            })
        ),
        items,
    };
}

export async function getLibrary(args: {
    hasAccess: boolean;
    limit?: number;
    userId: string;
}): Promise<{
    items: ArtifactWithCollections[];
    lockedItemCount: number;
    totalItemCount: number;
}> {
    const where = { deletedAt: null, userId: args.userId };
    const limit = Math.min(
        args.limit ?? ARTIFACTS_PAGE_LIMIT_MAX,
        args.hasAccess ? ARTIFACTS_PAGE_LIMIT_MAX : FREE_LIBRARY_PREVIEW_ITEMS
    );
    const [items, totalItemCount] = await Promise.all([
        prisma.artifact.findMany({
            include: ARTIFACT_COLLECTIONS_INCLUDE,
            orderBy: ARTIFACT_LIST_ORDER,
            take: limit,
            where,
        }),
        prisma.artifact.count({ where }),
    ]);

    return {
        items: toArtifactsWithCollections(items),
        lockedItemCount: Math.max(totalItemCount - items.length, 0),
        totalItemCount,
    };
}

// Filter rendered note text before applying the caller's page bounds.
export async function searchArtifactIds(args: {
    cursor?: string;
    includeTotal?: boolean;
    offset?: number;
    take: number;
    terms: readonly string[];
    where: Prisma.ArtifactWhereInput & { userId: string };
}) {
    const search = buildArtifactTextSearch(args.terms);
    const where = { AND: [args.where, search.candidates] };
    const offset = args.offset ?? 0;
    const itemIds: string[] = [];
    let matchedCount = 0;
    let boundary = args.cursor
        ? await prisma.artifact.findUnique({
              select: { createdAt: true, id: true },
              where: { id: args.cursor, userId: args.where.userId },
          })
        : null;
    if (args.cursor && !boundary) {
        return { itemIds, matchedCount };
    }

    while (true) {
        const rows = await prisma.artifact.findMany({
            orderBy: ARTIFACT_LIST_ORDER,
            select: { contentMarkdown: true, createdAt: true, id: true },
            take: ARTIFACT_SEARCH_BATCH_SIZE,
            where: boundary
                ? {
                      ...where,
                      OR: [
                          { createdAt: { lt: boundary.createdAt } },
                          {
                              createdAt: boundary.createdAt,
                              id: { lt: boundary.id },
                          },
                      ],
                  }
                : where,
        });
        for (const row of rows) {
            if (
                row.contentMarkdown !== null &&
                !search.matchesNote(row.contentMarkdown)
            ) {
                continue;
            }
            if (matchedCount >= offset && itemIds.length < args.take) {
                itemIds.push(row.id);
            }
            matchedCount += 1;
            if (!args.includeTotal && itemIds.length === args.take) {
                return { itemIds, matchedCount };
            }
        }
        const last = rows.at(-1);
        if (!last || rows.length < ARTIFACT_SEARCH_BATCH_SIZE) {
            return { itemIds, matchedCount };
        }
        boundary = { createdAt: last.createdAt, id: last.id };
    }
}

async function getNoteForUser(
    userId: string,
    itemId: string,
    tx: Prisma.TransactionClient
): Promise<ArtifactWithCollections | null> {
    const item = await tx.artifact.findFirst({
        include: ARTIFACT_COLLECTIONS_INCLUDE,
        where: {
            deletedAt: null,
            id: itemId,
            kind: ITEM_KIND_DOCUMENT,
            userId,
        },
    });
    return item ? toArtifactWithCollections(item) : null;
}

export function createNote(
    userId: string,
    markdown: string,
    collectionIds: readonly string[],
    createKey: string
): Promise<{
    collectionSummaries: LibraryCollectionSummary[];
    item: ArtifactWithCollections;
}> {
    const { contentMarkdown } = prepareDocumentMarkdown(markdown);
    return prisma.$transaction(async (tx) => {
        const id = sha256Hex(JSON.stringify([userId, createKey]));
        const created = await tx.artifact.createMany({
            data: {
                id,
                kind: ITEM_KIND_DOCUMENT,
                contentMarkdown,
                userId,
            },
            skipDuplicates: true,
        });
        if (created.count > 0) {
            const membership = await connectNewItemCollections(tx, {
                collectionIds,
                userId,
            });
            if (membership.collectionIds.length > 0) {
                await tx.artifact.update({
                    data: {
                        memberships: {
                            createMany: {
                                data: membership.collectionIds.map(
                                    (collectionId) => ({ collectionId })
                                ),
                            },
                        },
                    },
                    where: { id },
                });
            }
        }
        const item = await getNoteForUser(userId, id, tx);
        if (!item) {
            if (created.count > 0) {
                throw new Error(
                    "The new note must be visible in its creation transaction."
                );
            }
            throw new ArtifactError({
                code: "deleted",
                message: "This note is no longer available.",
                operation: "createNote",
            });
        }
        if (item.contentMarkdown !== contentMarkdown) {
            throw new ArtifactError({
                code: "idempotency_conflict",
                message:
                    "This request key has already been used with different note content.",
                operation: "createNote",
            });
        }
        return {
            collectionSummaries: await findCollectionSummariesOwnedByIds(tx, {
                collectionIds: item.collections.map(
                    (collection) => collection.id
                ),
                userId,
            }),
            item,
        };
    });
}

export function updateNote(
    userId: string,
    itemId: string,
    markdown: string,
    expectedUpdatedAt: Date
): Promise<ArtifactWithCollections> {
    const { contentMarkdown } = prepareDocumentMarkdown(markdown);
    return prisma.$transaction(async (tx) => {
        const existing = await getNoteForUser(userId, itemId, tx);
        if (!existing) {
            throwNoteNotFound();
        }
        if (existing.contentMarkdown === contentMarkdown) {
            return existing;
        }
        const updated = await tx.artifact.updateMany({
            data: {
                caption: null,
                contentMarkdown,
                updatedAt: new Date(
                    Math.max(Date.now(), expectedUpdatedAt.getTime() + 1)
                ),
            },
            where: {
                deletedAt: null,
                id: itemId,
                kind: ITEM_KIND_DOCUMENT,
                updatedAt: expectedUpdatedAt,
                userId,
            },
        });
        const item = await getNoteForUser(userId, itemId, tx);
        if (!item) {
            throwNoteNotFound();
        }
        if (updated.count === 0 && item.contentMarkdown !== contentMarkdown) {
            throw new ArtifactError({
                code: "conflict",
                message:
                    "This note changed while you were editing it. Reload it before saving again.",
                operation: "updateNote",
            });
        }
        return item;
    });
}

function throwNoteNotFound(): never {
    throw new ArtifactError({
        code: "not_found",
        message: "This note no longer exists.",
        operation: "updateNote",
    });
}

export const SAVED_LINK_URL_BYTES_MAX = 2048;

export function saveLink(args: {
    caption?: string;
    collectionIds?: readonly string[];
    updateExistingCaption?: boolean;
    url: string;
    userId: string;
}) {
    const url = parseStandaloneUrl(args.url);
    if (!url) {
        throw new ArtifactError({
            code: "invalid_url",
            message: "Enter a valid HTTP or HTTPS URL.",
            operation: "saveLink",
        });
    }

    if (Buffer.byteLength(url.href, "utf8") > SAVED_LINK_URL_BYTES_MAX) {
        throw new ArtifactError({
            code: "url_too_long",
            message: "This URL is too long to save.",
            operation: "saveLink",
        });
    }

    const caption =
        args.caption === undefined ? undefined : args.caption.trim() || null;
    return prisma.$transaction(async (tx) => {
        const newArtifactId = createId();
        // PostgreSQL reserves the live URL and holds its row lock across
        // trash checks and membership writes, including concurrent first saves.
        const reserved = await tx.$queryRaw<Array<{ id: string }>>`
            INSERT INTO "library_item" (
                "id", "userId", "kind",
                "caption", "url", "updatedAt"
            ) VALUES (
                ${newArtifactId}, ${args.userId}, 'link'::"ArtifactKind", ${caption ?? null}, ${url.href}, ${new Date()}
            ) ON CONFLICT ("userId", "url")
                WHERE "deletedAt" IS NULL AND octet_length("url") <= 2048
                DO UPDATE SET "url" = EXCLUDED."url"
            RETURNING "id"
        `;
        const identity = reserved[0];
        if (!identity) {
            throw new Error(
                "A bookmark save must return its persisted identity."
            );
        }
        const created = identity.id === newArtifactId;
        if (created) {
            const trashed = await tx.artifact.findFirst({
                select: { id: true },
                where: {
                    ...getRecentlyDeletedItemsWhere(args.userId),
                    url: url.href,
                },
            });
            if (trashed) {
                throw new ArtifactError({
                    code: "link_trashed",
                    message:
                        "This link is in Recently Deleted. Restore it to save it again.",
                    operation: "saveLink",
                });
            }
        }
        const existing = await tx.artifact.findUniqueOrThrow({
            include: ARTIFACT_COLLECTIONS_INCLUDE,
            where: { id: identity.id },
        });
        const existingCollectionIds = new Set(
            existing.memberships.map(({ collectionId }) => collectionId)
        );
        const collectionIdsMissing: string[] = [];
        for (const id of args.collectionIds ?? []) {
            if (!existingCollectionIds.has(id)) {
                collectionIdsMissing.push(id);
            }
        }
        const membership = await connectNewItemCollections(tx, {
            collectionIds: collectionIdsMissing,
            userId: args.userId,
        });
        const needsUpdate =
            (args.updateExistingCaption !== false &&
                caption !== undefined &&
                caption !== existing.caption) ||
            membership.collectionIds.length > 0;
        const item = needsUpdate
            ? await tx.artifact.update({
                  data: {
                      caption:
                          args.updateExistingCaption === false
                              ? undefined
                              : caption,
                      memberships:
                          membership.collectionIds.length === 0
                              ? undefined
                              : {
                                    createMany: {
                                        data: membership.collectionIds.map(
                                            (collectionId) => ({ collectionId })
                                        ),
                                        skipDuplicates: true,
                                    },
                                },
                  },
                  include: ARTIFACT_COLLECTIONS_INCLUDE,
                  where: { id: identity.id, userId: args.userId },
              })
            : existing;
        return {
            created,
            item: toArtifactWithCollections(item),
        };
    });
}

function tryConsumeLocalProbeBudget(
    userId: string,
    amount: number
): { allowed: boolean; retryAfterMs: number } {
    const now = Date.now();
    const current = probeBudgetByUserId.get(userId);
    if (!current || now - current.windowStartedAtMs >= PROBE_BUDGET_WINDOW_MS) {
        if (amount > PROBE_BUDGET_MAX_PER_WINDOW) {
            return { allowed: false, retryAfterMs: PROBE_BUDGET_WINDOW_MS };
        }
        probeBudgetByUserId.set(userId, {
            count: amount,
            windowStartedAtMs: now,
        });
        return { allowed: true, retryAfterMs: 0 };
    }
    if (current.count + amount > PROBE_BUDGET_MAX_PER_WINDOW) {
        return {
            allowed: false,
            retryAfterMs: Math.max(
                1000,
                PROBE_BUDGET_WINDOW_MS - (now - current.windowStartedAtMs)
            ),
        };
    }
    current.count += amount;
    return { allowed: true, retryAfterMs: 0 };
}

/**
 * Shared fixed-window budget via Redis when available; falls back to an
 * in-process Map so local/dev still rate-limits a single isolate.
 */
async function tryConsumeProbeBudget(
    userId: string,
    amount: number
): Promise<{ allowed: boolean; retryAfterMs: number }> {
    if (amount <= 0) {
        return { allowed: true, retryAfterMs: 0 };
    }

    const redis = getRedisClient();
    if (!redis) {
        return tryConsumeLocalProbeBudget(userId, amount);
    }

    try {
        const key = `${PROBE_BUDGET_REDIS_KEY_PREFIX}${userId}`;
        const count = await redis.incrBy(key, amount);
        if (count === amount) {
            await redis.pExpire(key, PROBE_BUDGET_WINDOW_MS);
        }
        if (count > PROBE_BUDGET_MAX_PER_WINDOW) {
            // Roll back this claim so concurrent batches don't overshoot forever.
            await redis.decrBy(key, amount);
            const ttlMs = await redis.pTTL(key);
            return {
                allowed: false,
                retryAfterMs: Math.max(
                    1000,
                    ttlMs > 0 ? ttlMs : PROBE_BUDGET_WINDOW_MS
                ),
            };
        }
        return { allowed: true, retryAfterMs: 0 };
    } catch (error) {
        linkCheckLog.warn(
            "Link probe Redis budget failed; using local fallback",
            {
                error,
                userId,
            }
        );
        return tryConsumeLocalProbeBudget(userId, amount);
    }
}

function classifyHttpStatus(status: number): LinkStatus {
    if (status === 404 || status === 410) {
        return "unreachable";
    }
    if (status >= 200 && status < 400) {
        return "reachable";
    }
    return "ambiguous";
}

async function probeHttpUrl(url: string): Promise<LinkStatus> {
    let result: FetchHttpRedirectResult;
    try {
        result = await fetchPublicRedirect(url, {
            headers: PROBE_HEADERS,
            maxRedirects: PROBE_REDIRECT_LIMIT,
            method: "GET",
            timeoutMs: PROBE_TIMEOUT_MS,
        });
    } catch (error) {
        // Timeouts and transport failures are often transient; do not
        // treat them as confirmed dead links, but log for observability.
        linkCheckLog.warn("Link reachability probe transport failed", {
            aborted: isAbortError(error),
            error,
            url,
        });
        return "ambiguous";
    }

    if (result.status !== "response") {
        return "ambiguous";
    }

    await result.response.body?.cancel().catch(() => undefined);
    return classifyHttpStatus(result.response.status);
}

export async function checkLinks({
    itemIds,
    userId,
}: {
    itemIds: readonly string[];
    userId: string;
}): Promise<LinkCheckOutcome> {
    const uniqueIds = [...new Set(itemIds)].slice(0, LINK_CHECK_BATCH_MAX);
    const rows = await prisma.artifact.findMany({
        select: { kind: true, url: true },
        where: {
            deletedAt: null,
            id: { in: uniqueIds },
            kind: "link",
            userId,
        },
    });
    const urls = new Set<string>();
    for (const row of rows) {
        if (row.url !== null && canCheckArtifactLink(row)) {
            urls.add(row.url);
        }
    }

    const budget = await tryConsumeProbeBudget(userId, urls.size);
    if (!budget.allowed) {
        return {
            rateLimited: true,
            results: [],
            retryAfterMs: budget.retryAfterMs,
        };
    }

    const results = await mapConcurrent(
        [...urls],
        async (url): Promise<LinkCheckResult> => ({
            status: await probeHttpUrl(url),
            url,
        }),
        PROBE_CONCURRENCY
    );
    return { rateLimited: false, results, retryAfterMs: 0 };
}
