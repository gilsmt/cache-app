import { createId } from "@paralleldrive/cuid2";
import {
    connectNewItemCollections,
    findCollectionSummariesOwnedByIds,
} from "@/lib/collections/service";
import type {
    LibraryCollectionItemStats,
    LibraryCollectionSummary,
} from "@/lib/collections/utils";
import {
    FREE_LIBRARY_PREVIEW_ITEMS,
    ITEM_KIND_DOCUMENT,
} from "@/lib/common/constants";
import { prepareDocumentMarkdown } from "@/lib/common/markdown";
import { sha256Hex } from "@/lib/common/security/hash";
import { parseStandaloneUrl } from "@/lib/common/url";
import { prisma } from "@/prisma";
import type { Prisma } from "@/prisma/client/client";
import { ArtifactError } from "./error";
import {
    ARTIFACT_LINK_CHECK_BATCH_MAX,
    ARTIFACT_LINK_URL_BYTES_MAX,
    canCheckArtifactLink,
} from "./link";
import type { ArtifactWithCollections } from "./record";
import {
    ARTIFACT_LIST_ORDER,
    ARTIFACT_WITH_COLLECTIONS_SELECT,
    toArtifactsWithCollections,
    toArtifactWithCollections,
} from "./record";
import { buildRecoverableArtifactFilter } from "./trash";

const ARTIFACTS_PAGE_LIMIT_MAX = 9999;

export async function findArtifactLinkUrlsForCheck({
    itemIds,
    userId,
}: {
    itemIds: readonly string[];
    userId: string;
}): Promise<string[]> {
    const uniqueIds = [...new Set(itemIds)].slice(
        0,
        ARTIFACT_LINK_CHECK_BATCH_MAX
    );
    const rows = await prisma.artifact.findMany({
        select: { kind: true, url: true },
        where: {
            deletedAt: null,
            id: { in: uniqueIds },
            kind: "link",
            userId,
        },
    });
    const urls: string[] = [];
    for (const row of rows) {
        if (row.url !== null && canCheckArtifactLink(row)) {
            urls.push(row.url);
        }
    }
    return urls;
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
            select: ARTIFACT_WITH_COLLECTIONS_SELECT,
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

export async function findArtifactById(args: {
    itemId: string;
    userId: string;
}) {
    const item = await prisma.artifact.findFirst({
        select: ARTIFACT_WITH_COLLECTIONS_SELECT,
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
        select: ARTIFACT_WITH_COLLECTIONS_SELECT,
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

export async function listArtifacts(args: {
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
            select: ARTIFACT_WITH_COLLECTIONS_SELECT,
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

async function findArtifactNoteById(
    userId: string,
    itemId: string,
    tx: Prisma.TransactionClient
): Promise<ArtifactWithCollections | null> {
    const item = await tx.artifact.findFirst({
        select: ARTIFACT_WITH_COLLECTIONS_SELECT,
        where: {
            deletedAt: null,
            id: itemId,
            kind: ITEM_KIND_DOCUMENT,
            userId,
        },
    });
    return item ? toArtifactWithCollections(item) : null;
}

export function createArtifactNote(
    userId: string,
    markdown: string,
    collectionIds: readonly string[],
    createKey: string
): Promise<{
    collectionSummaries: LibraryCollectionSummary[];
    created: boolean;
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
                    select: { id: true },
                    where: { id },
                });
            }
        }
        const item = await findArtifactNoteById(userId, id, tx);
        if (!item) {
            if (created.count > 0) {
                throw new Error(
                    "The new note must be visible in its creation transaction."
                );
            }
            throw new ArtifactError({
                code: "deleted",
                message: "This note is no longer available.",
                operation: "createArtifactNote",
            });
        }
        if (item.contentMarkdown !== contentMarkdown) {
            throw new ArtifactError({
                code: "idempotency_conflict",
                message:
                    "This request key has already been used with different note content.",
                operation: "createArtifactNote",
            });
        }
        return {
            collectionSummaries: await findCollectionSummariesOwnedByIds(tx, {
                collectionIds: item.collections.map(
                    (collection) => collection.id
                ),
                userId,
            }),
            created: created.count > 0,
            item,
        };
    });
}

export function updateArtifactNote(
    userId: string,
    itemId: string,
    markdown: string,
    expectedUpdatedAt: Date
): Promise<ArtifactWithCollections> {
    const { contentMarkdown } = prepareDocumentMarkdown(markdown);
    return prisma.$transaction(async (tx) => {
        const existing = await findArtifactNoteById(userId, itemId, tx);
        if (!existing) {
            throw new ArtifactError({
                code: "not_found",
                message: "This note no longer exists.",
                operation: "updateArtifactNote",
            });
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
        const item = await findArtifactNoteById(userId, itemId, tx);
        if (!item) {
            throw new ArtifactError({
                code: "not_found",
                message: "This note no longer exists.",
                operation: "updateArtifactNote",
            });
        }
        if (updated.count === 0 && item.contentMarkdown !== contentMarkdown) {
            throw new ArtifactError({
                code: "conflict",
                message:
                    "This note changed while you were editing it. Reload it before saving again.",
                operation: "updateArtifactNote",
            });
        }
        return item;
    });
}

export function saveArtifactLink(args: {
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
            operation: "saveArtifactLink",
        });
    }

    if (Buffer.byteLength(url.href, "utf8") > ARTIFACT_LINK_URL_BYTES_MAX) {
        throw new ArtifactError({
            code: "url_too_long",
            message: "This URL is too long to save.",
            operation: "saveArtifactLink",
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
                    ...buildRecoverableArtifactFilter(args.userId),
                    url: url.href,
                },
            });
            if (trashed) {
                throw new ArtifactError({
                    code: "link_trashed",
                    message:
                        "This link is in Recently Deleted. Restore it to save it again.",
                    operation: "saveArtifactLink",
                });
            }
        }
        const existing = await tx.artifact.findUniqueOrThrow({
            select: ARTIFACT_WITH_COLLECTIONS_SELECT,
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
                  select: ARTIFACT_WITH_COLLECTIONS_SELECT,
                  where: { id: identity.id, userId: args.userId },
              })
            : existing;
        return {
            created,
            item: toArtifactWithCollections(item),
        };
    });
}
