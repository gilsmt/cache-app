import "server-only";

import { findCollectionSummariesOwnedByIds } from "@/lib/collections/service";
import type { LibraryCollectionSummary } from "@/lib/collections/utils";
import {
    ARTIFACT_TRASH_WINDOW_DAYS,
    PRISMA_UNIQUE_CONSTRAINT_ERROR,
    SORT_DESC,
} from "@/lib/common/constants";
import { prisma } from "@/prisma";
import { Prisma } from "@/prisma/client/client";
import { ArtifactError } from "./error";
import { ARTIFACT_LINK_URL_BYTES_MAX } from "./link";
import type { ArtifactWithCollections } from "./record";
import {
    ARTIFACT_COLLECTIONS_INCLUDE,
    toArtifactsWithCollections,
} from "./record";

const ARTIFACT_TRASH_WINDOW_MS =
    ARTIFACT_TRASH_WINDOW_DAYS * 24 * 60 * 60 * 1000;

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
                        ...buildRecoverableArtifactFilter(userId),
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
                Buffer.byteLength(item.url, "utf8") >
                    ARTIFACT_LINK_URL_BYTES_MAX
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
export function purgeTrashedArtifacts({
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

export function buildRecoverableArtifactFilter(
    userId: string,
    now = new Date()
) {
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
export function countRecoverableArtifacts({
    userId,
}: {
    userId: string;
}): Promise<number> {
    return prisma.artifact.count({
        where: buildRecoverableArtifactFilter(userId),
    });
}

/**
 * Loads the calling user's tombstones ordered by `deletedAt desc`. The lazy
 * expiry sweep runs before listing so the user never sees items the next
 * page load would purge anyway.
 */
export async function listRecoverableArtifacts({
    userId,
}: {
    userId: string;
}): Promise<ArtifactWithCollections[]> {
    const now = new Date();
    await purgeExpiredArtifacts({ now, userId });

    const rows = await prisma.artifact.findMany({
        include: ARTIFACT_COLLECTIONS_INCLUDE,
        orderBy: [{ deletedAt: SORT_DESC }, { id: SORT_DESC }],
        where: buildRecoverableArtifactFilter(userId, now),
    });

    return toArtifactsWithCollections(rows);
}
