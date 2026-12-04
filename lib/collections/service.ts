import "server-only";
import { templateDescriptionForNameKey } from "@/lib/collections/templates";
import type {
    LibraryCollectionSummary,
    LibraryCollectionTag,
    LibraryCollectionTagRecord,
} from "@/lib/collections/utils";
import {
    ARTIFACT_COLLECTIONS_SELECT,
    LIBRARY_COLLECTION_TAG_SELECT,
    mapMembershipRelations,
    toLibraryCollectionSummary,
    toLibraryCollectionTag,
} from "@/lib/collections/utils";
import { unique } from "@/lib/common/array";
import { SORT_ASC } from "@/lib/common/constants";
import { createLogger } from "@/lib/common/logs/console/logger";
import {
    getCollectionCopyName,
    normalizeCollectionName,
} from "@/lib/common/string";
import { prisma } from "@/prisma";
import type { Prisma } from "@/prisma/client/client";
import type { ArtifactKind, CollectionPriority } from "@/prisma/client/enums";
import { LibraryCollectionError } from "./error";

const log = createLogger("collections:service");

const COLLECTION_LIST_LIMIT_MAX = 9999;
const COLLECTION_MEMBERSHIP_BATCH_SIZE = 1000;

const COLLECTION_SUMMARY_SELECT = {
    ...LIBRARY_COLLECTION_TAG_SELECT,
    memberships: {
        select: { artifact: { select: { kind: true, url: true } } },
        where: { artifact: { deletedAt: null } },
    },
} satisfies Prisma.CollectionSelect;

type CollectionTransaction = Prisma.TransactionClient;

interface CollectionLookupOwned {
    id: string;
    name: string;
    nameKey: string;
}

interface ArtifactLookupOwned {
    id: string;
    kind: ArtifactKind;
    url: string | null;
}

interface ArtifactCollectionsOwned {
    id: string;
    memberships: Array<{ collectionId: string }>;
}

function getChangedCollectionIds(
    previousIds: readonly string[],
    nextIds: readonly string[]
): string[] {
    if (previousIds.length === 0 && nextIds.length === 0) {
        return [];
    }
    const nextIdSet = new Set(nextIds);
    const previousIdSet = new Set(previousIds);
    const changed: string[] = [];
    for (const id of previousIdSet) {
        if (!nextIdSet.has(id)) {
            changed.push(id);
        }
    }
    for (const id of nextIdSet) {
        if (!previousIdSet.has(id)) {
            changed.push(id);
        }
    }
    return changed;
}

async function touchCollectionsUpdatedAt(
    tx: CollectionTransaction,
    args: { collectionIds: readonly string[]; now: Date; userId: string }
): Promise<void> {
    if (args.collectionIds.length === 0) {
        return;
    }
    await tx.collection.updateMany({
        data: { updatedAt: args.now },
        where: { id: { in: [...args.collectionIds] }, userId: args.userId },
    });
}

function throwCollectionNotFound(operation: string, message: string): never {
    throw new LibraryCollectionError({
        code: "not_found",
        message,
        operation,
    });
}

function throwCollectionNameDuplicate(
    operation: string,
    message = "A collection with that name already exists."
): never {
    throw new LibraryCollectionError({
        code: "duplicate_name",
        message,
        operation,
    });
}

async function requireCollectionOwned(
    tx: CollectionTransaction,
    args: {
        collectionId: string;
        message: string;
        operation: string;
        userId: string;
    }
): Promise<CollectionLookupOwned> {
    const collection = await tx.collection.findFirst({
        select: {
            id: true,
            name: true,
            nameKey: true,
        },
        where: {
            id: args.collectionId,
            userId: args.userId,
        },
    });

    if (!collection) {
        throwCollectionNotFound(args.operation, args.message);
    }

    return collection;
}

async function ensureCollectionNameAvailable(
    tx: CollectionTransaction,
    args: {
        excludeCollectionId?: string;
        message?: string;
        normalizedNameKey: string;
        operation: string;
        userId: string;
    }
): Promise<void> {
    const existingCollection = await tx.collection.findFirst({
        select: { id: true },
        where: {
            id: args.excludeCollectionId
                ? { not: args.excludeCollectionId }
                : undefined,
            nameKey: args.normalizedNameKey,
            userId: args.userId,
        },
    });

    if (existingCollection) {
        throwCollectionNameDuplicate(args.operation, args.message);
    }
}

/**
 * Reads the summaries of the collections the user owns.
 *
 * A summary counts the items in the collection, so it must be read after the
 * membership change it describes.
 */
export async function findCollectionSummariesOwnedByIds(
    tx: CollectionTransaction,
    args: {
        collectionIds: string[];
        userId: string;
    }
): Promise<LibraryCollectionSummary[]> {
    if (args.collectionIds.length === 0) {
        return [];
    }

    const collections = await tx.collection.findMany({
        orderBy: {
            name: SORT_ASC,
        },
        select: COLLECTION_SUMMARY_SELECT,
        where: {
            id: {
                in: args.collectionIds,
            },
            userId: args.userId,
        },
    });

    return collections.map((collection) =>
        toLibraryCollectionSummary(
            collection,
            mapMembershipRelations(
                collection.memberships,
                "artifact",
                (artifact) => artifact
            )
        )
    );
}

async function findCollectionTagsOwnedByIds(
    tx: CollectionTransaction,
    args: {
        collectionIds: string[];
        userId: string;
    }
): Promise<LibraryCollectionTagRecord[]> {
    if (args.collectionIds.length === 0) {
        return [];
    }

    const collections = await tx.collection.findMany({
        orderBy: {
            name: SORT_ASC,
        },
        select: LIBRARY_COLLECTION_TAG_SELECT,
        where: {
            id: {
                in: args.collectionIds,
            },
            userId: args.userId,
        },
    });

    return collections;
}

/**
 * Resolves the ids of the collections the user owns.
 */
async function findOwnedCollectionIds(
    tx: CollectionTransaction,
    args: {
        collectionIds: readonly string[];
        userId: string;
    }
): Promise<string[]> {
    const ownedCollections = await findCollectionTagsOwnedByIds(tx, {
        collectionIds: [...args.collectionIds],
        userId: args.userId,
    });

    return ownedCollections.map((collection) => collection.id);
}

/**
 * Resolves the collections the user owns.
 *
 * Fails when a requested collection is gone or belongs to somebody else, so
 * a membership change never silently drops a collection. A repeated id
 * names one collection, so it is counted once.
 */
async function requireOwnedCollectionIds(
    tx: CollectionTransaction,
    args: {
        collectionIds: readonly string[];
        message: string;
        operation: string;
        userId: string;
    }
): Promise<string[]> {
    const collectionIds = await findOwnedCollectionIds(tx, {
        collectionIds: args.collectionIds,
        userId: args.userId,
    });

    if (collectionIds.length !== unique(args.collectionIds).length) {
        throwCollectionNotFound(args.operation, args.message);
    }

    return collectionIds;
}

async function requireArtifactsOwnedWithCollections(
    tx: CollectionTransaction,
    args: {
        itemIds: string[];
        message: string;
        operation: string;
        userId: string;
    }
): Promise<ArtifactCollectionsOwned[]> {
    const items = await tx.artifact.findMany({
        select: {
            memberships: { select: { collectionId: true } },
            id: true,
        },
        where: {
            deletedAt: null,
            id: {
                in: args.itemIds,
            },
            userId: args.userId,
        },
    });

    if (items.length !== args.itemIds.length) {
        throwCollectionNotFound(args.operation, args.message);
    }

    const itemById = new Map(items.map((item) => [item.id, item]));
    return args.itemIds.map((itemId) => {
        const item = itemById.get(itemId);
        if (!item) {
            throwCollectionNotFound(args.operation, args.message);
        }
        return item;
    });
}

async function insertCollectionMemberships(
    tx: CollectionTransaction,
    args: {
        collectionIds: string[];
        itemIds: string[];
        userId: string;
    }
): Promise<void> {
    if (args.collectionIds.length === 0 || args.itemIds.length === 0) {
        return;
    }

    let rows: Prisma.CollectionMembershipCreateManyInput[] = [];

    async function insertChunk() {
        if (rows.length === 0) {
            return;
        }

        await tx.collectionMembership.createMany({
            data: rows,
            skipDuplicates: true,
        });
        rows = [];
    }

    for (const collectionId of args.collectionIds) {
        for (const artifactId of args.itemIds) {
            rows.push({ artifactId, collectionId, userId: args.userId });
            if (rows.length === COLLECTION_MEMBERSHIP_BATCH_SIZE) {
                await insertChunk();
            }
        }
    }

    await insertChunk();
}

async function requireArtifactOwnedWithCollections(
    tx: CollectionTransaction,
    args: {
        itemId: string;
        message: string;
        operation: string;
        userId: string;
    }
): Promise<ArtifactCollectionsOwned> {
    const item = await tx.artifact.findFirst({
        select: {
            memberships: { select: { collectionId: true } },
            id: true,
        },
        where: {
            deletedAt: null,
            id: args.itemId,
            userId: args.userId,
        },
    });

    if (!item) {
        throwCollectionNotFound(args.operation, args.message);
    }

    return item;
}

async function requireArtifactOwned(
    tx: CollectionTransaction,
    args: {
        itemId: string;
        message: string;
        operation: string;
        userId: string;
    }
): Promise<ArtifactLookupOwned> {
    const item = await tx.artifact.findFirst({
        select: { id: true, kind: true, url: true },
        where: {
            deletedAt: null,
            id: args.itemId,
            userId: args.userId,
        },
    });

    if (!item) {
        throwCollectionNotFound(args.operation, args.message);
    }

    return item;
}

async function requireArtifactsOwned(
    tx: CollectionTransaction,
    args: {
        itemIds: string[];
        message: string;
        operation: string;
        userId: string;
    }
): Promise<ArtifactLookupOwned[]> {
    const items = await tx.artifact.findMany({
        select: { id: true, kind: true, url: true },
        where: {
            deletedAt: null,
            id: { in: args.itemIds },
            userId: args.userId,
        },
    });

    if (items.length !== args.itemIds.length) {
        throwCollectionNotFound(args.operation, args.message);
    }

    return items;
}

export function createCollection({
    assignToItemId,
    description,
    name,
    userId,
}: {
    assignToItemId?: string;
    description?: string;
    name: string;
    userId: string;
}): Promise<{
    assignedItemId: string | null;
    collection: LibraryCollectionSummary;
}> {
    const normalized = normalizeCollectionName(name);
    const resolvedDescription =
        description ?? templateDescriptionForNameKey(normalized.nameKey);

    return prisma.$transaction(async (tx) => {
        const assignedItem = assignToItemId
            ? await requireArtifactOwned(tx, {
                  itemId: assignToItemId,
                  message: "We couldn't find that saved item to tag it.",
                  operation: "createCollection",
                  userId,
              })
            : null;

        await ensureCollectionNameAvailable(tx, {
            normalizedNameKey: normalized.nameKey,
            operation: "createCollection",
            userId,
        });

        const collection = await tx.collection.create({
            data: {
                description: resolvedDescription,
                memberships: assignedItem
                    ? { create: { artifactId: assignedItem.id } }
                    : undefined,
                name: normalized.name,
                nameKey: normalized.nameKey,
                userId,
            },
            select: LIBRARY_COLLECTION_TAG_SELECT,
        });

        return {
            assignedItemId: assignedItem?.id ?? null,
            collection: toLibraryCollectionSummary(
                collection,
                assignedItem ? [assignedItem] : []
            ),
        };
    });
}

export function createCollectionFromItems({
    description,
    itemIds,
    name,
    userId,
}: {
    description?: string;
    itemIds: string[];
    name: string;
    userId: string;
}): Promise<{
    assignedItemIds: string[];
    collection: LibraryCollectionSummary;
}> {
    const normalized = normalizeCollectionName(name);
    const resolvedDescription =
        description ?? templateDescriptionForNameKey(normalized.nameKey);

    return prisma.$transaction(async (tx) => {
        await ensureCollectionNameAvailable(tx, {
            normalizedNameKey: normalized.nameKey,
            operation: "createCollectionFromItems",
            userId,
        });

        const matchingItems = await requireArtifactsOwned(tx, {
            itemIds,
            message: "Some of those saved items are no longer available.",
            operation: "createCollectionFromItems",
            userId,
        });

        const collection = await tx.collection.create({
            data: {
                description: resolvedDescription,
                name: normalized.name,
                nameKey: normalized.nameKey,
                userId,
            },
            select: LIBRARY_COLLECTION_TAG_SELECT,
        });

        await insertCollectionMemberships(tx, {
            collectionIds: [collection.id],
            itemIds,
            userId,
        });

        return {
            assignedItemIds: itemIds,
            collection: toLibraryCollectionSummary(collection, matchingItems),
        };
    });
}

export function deleteCollection({
    collectionId,
    userId,
}: {
    collectionId: string;
    userId: string;
}): Promise<Pick<LibraryCollectionSummary, "id" | "name">> {
    return prisma.$transaction(async (tx) => {
        const collection = await requireCollectionOwned(tx, {
            collectionId,
            message: "This collection was already removed.",
            operation: "deleteCollection",
            userId,
        });

        await tx.collection.delete({
            where: { id: collection.id },
        });

        return collection;
    });
}

export function duplicateCollection({
    collectionId,
    userId,
}: {
    collectionId: string;
    userId: string;
}): Promise<{
    assignedItemIds: string[];
    collection: LibraryCollectionSummary;
}> {
    return prisma.$transaction(async (tx) => {
        const sourceCollection = await tx.collection.findFirst({
            select: {
                description: true,
                memberships: {
                    select: {
                        artifact: {
                            select: { id: true, kind: true, url: true },
                        },
                    },
                    where: { artifact: { deletedAt: null } },
                },
                name: true,
                priority: true,
            },
            where: { id: collectionId, userId },
        });

        if (!sourceCollection) {
            throwCollectionNotFound(
                "duplicateCollection",
                "That collection is no longer available."
            );
        }

        const existingCollections = await tx.collection.findMany({
            select: { nameKey: true },
            where: { userId },
        });
        const existingNameKeys = new Set(
            existingCollections.map(({ nameKey }) => nameKey)
        );
        let candidateName = sourceCollection.name;
        let duplicatedCollection: LibraryCollectionTagRecord | undefined;
        do {
            const normalized = getCollectionCopyName(
                candidateName,
                existingNameKeys
            );
            [duplicatedCollection] = await tx.collection.createManyAndReturn({
                data: {
                    description: sourceCollection.description,
                    ...normalized,
                    priority: sourceCollection.priority,
                    userId,
                },
                select: LIBRARY_COLLECTION_TAG_SELECT,
                skipDuplicates: true,
            });
            candidateName = normalized.name;
        } while (!duplicatedCollection);

        const items = mapMembershipRelations(
            sourceCollection.memberships,
            "artifact",
            (artifact) => artifact
        );
        const assignedItemIds = items.map(({ id }) => id);
        await insertCollectionMemberships(tx, {
            collectionIds: [duplicatedCollection.id],
            itemIds: assignedItemIds,
            userId,
        });

        return {
            assignedItemIds,
            collection: toLibraryCollectionSummary(duplicatedCollection, items),
        };
    });
}

export function updateCollectionPriority({
    collectionId,
    priority,
    userId,
}: {
    collectionId: string;
    priority: CollectionPriority;
    userId: string;
}): Promise<LibraryCollectionTag> {
    return prisma.$transaction(async (tx) => {
        const collection = await requireCollectionOwned(tx, {
            collectionId,
            message: "That collection is no longer available.",
            operation: "updateCollectionPriority",
            userId,
        });

        const updatedCollection = await tx.collection.update({
            data: { priority },
            select: LIBRARY_COLLECTION_TAG_SELECT,
            where: { id: collection.id },
        });

        return toLibraryCollectionTag(updatedCollection);
    });
}

export function renameCollection({
    collectionId,
    name,
    userId,
}: {
    collectionId: string;
    name: string;
    userId: string;
}): Promise<LibraryCollectionTag> {
    const normalized = normalizeCollectionName(name);

    return prisma.$transaction(async (tx) => {
        const collection = await tx.collection.findFirst({
            select: LIBRARY_COLLECTION_TAG_SELECT,
            where: { id: collectionId, userId },
        });

        if (!collection) {
            throwCollectionNotFound(
                "renameCollection",
                "That collection is no longer available."
            );
        }

        if (collection.name === normalized.name) {
            return toLibraryCollectionTag(collection);
        }

        await ensureCollectionNameAvailable(tx, {
            excludeCollectionId: collection.id,
            normalizedNameKey: normalized.nameKey,
            operation: "renameCollection",
            userId,
        });

        const updatedCollection = await tx.collection.update({
            data: {
                name: normalized.name,
                nameKey: normalized.nameKey,
            },
            select: LIBRARY_COLLECTION_TAG_SELECT,
            where: { id: collection.id },
        });

        return toLibraryCollectionTag(updatedCollection);
    });
}

/**
 * Resolves the collections a new item is filed into.
 *
 * A collection that was deleted before the save is dropped instead of
 * failing the save: the item must never be lost because of a stale
 * reference. The caller reads the resolved ids to learn which collections
 * the item actually joined.
 */
export async function connectNewItemCollections(
    tx: CollectionTransaction,
    args: {
        collectionIds: readonly string[];
        userId: string;
    }
): Promise<{ collectionIds: string[] }> {
    if (args.collectionIds.length === 0) {
        return { collectionIds: [] };
    }

    const collections = await tx.collection.updateManyAndReturn({
        data: { updatedAt: new Date() },
        select: { id: true },
        where: { id: { in: [...args.collectionIds] }, userId: args.userId },
    });
    const collectionIds = collections.map(({ id }) => id);
    const droppedCount =
        unique(args.collectionIds).length - collectionIds.length;

    if (droppedCount > 0) {
        log.warn("Dropped collections that no longer exist", {
            droppedCount,
            userId: args.userId,
        });
    }

    return { collectionIds };
}

export function updateArtifactCollections({
    collectionIds,
    itemId,
    mode = "replace",
    userId,
}: {
    collectionIds: string[];
    itemId: string;
    mode?: "add" | "replace";
    userId: string;
}): Promise<{
    collectionSummaries: LibraryCollectionSummary[];
    collections: LibraryCollectionTag[];
    itemId: string;
}> {
    return prisma.$transaction(async (tx) => {
        const item = await requireArtifactOwnedWithCollections(tx, {
            itemId,
            message: "We couldn't find that saved item.",
            operation: "updateArtifactCollections",
            userId,
        });

        const resolvedCollectionIds = await requireOwnedCollectionIds(tx, {
            collectionIds,
            message: "One of those collections is no longer available.",
            operation: "updateArtifactCollections",
            userId,
        });

        const updatedItem = await tx.artifact.update({
            data: {
                memberships: {
                    createMany:
                        resolvedCollectionIds.length === 0
                            ? undefined
                            : {
                                  data: resolvedCollectionIds.map(
                                      (collectionId) => ({ collectionId })
                                  ),
                                  skipDuplicates: true,
                              },
                    deleteMany:
                        mode === "replace"
                            ? { collectionId: { notIn: resolvedCollectionIds } }
                            : undefined,
                },
            },
            select: ARTIFACT_COLLECTIONS_SELECT,
            where: { id: item.id },
        });

        const previousCollectionIds = item.memberships.map(
            ({ collectionId }) => collectionId
        );
        const collections = mapMembershipRelations(
            updatedItem.memberships,
            "collection",
            toLibraryCollectionTag
        );
        const nextCollectionIds = collections.map(({ id }) => id);
        const changedCollectionIds = getChangedCollectionIds(
            previousCollectionIds,
            nextCollectionIds
        );

        if (changedCollectionIds.length > 0) {
            await touchCollectionsUpdatedAt(tx, {
                collectionIds: changedCollectionIds,
                now: new Date(),
                userId,
            });
        }

        const affectedCollectionIds = Array.from(
            new Set([...previousCollectionIds, ...nextCollectionIds])
        );

        return {
            collectionSummaries: await findCollectionSummariesOwnedByIds(tx, {
                collectionIds: affectedCollectionIds,
                userId,
            }),
            collections,
            itemId: updatedItem.id,
        };
    });
}

export function updateArtifactsCollections({
    itemIds,
    nextSharedCollectionIds,
    previousSharedCollectionIds,
    userId,
}: {
    itemIds: string[];
    nextSharedCollectionIds: string[];
    previousSharedCollectionIds: string[];
    userId: string;
}): Promise<{
    collectionSummaries: LibraryCollectionSummary[];
    itemCollections: Array<{
        collections: LibraryCollectionTag[];
        itemId: string;
    }>;
}> {
    if (itemIds.length === 0) {
        return Promise.resolve({
            collectionSummaries: [],
            itemCollections: [],
        });
    }

    return prisma.$transaction(async (tx) => {
        const previousItems = await requireArtifactsOwnedWithCollections(tx, {
            itemIds,
            message: "Some of those saved items are no longer available.",
            operation: "updateArtifactsCollections",
            userId,
        });

        const referencedCollectionIds = Array.from(
            new Set([
                ...previousSharedCollectionIds,
                ...nextSharedCollectionIds,
            ])
        );

        const resolvedCollectionIds = await requireOwnedCollectionIds(tx, {
            collectionIds: referencedCollectionIds,
            message: "One of those collections is no longer available.",
            operation: "updateArtifactsCollections",
            userId,
        });

        if (previousSharedCollectionIds.length > 0) {
            await tx.collectionMembership.deleteMany({
                where: {
                    artifactId: { in: itemIds },
                    collectionId: { in: previousSharedCollectionIds },
                    userId,
                },
            });
        }
        await insertCollectionMemberships(tx, {
            collectionIds: nextSharedCollectionIds,
            itemIds,
            userId,
        });

        const updatedItems = await tx.artifact.findMany({
            select: ARTIFACT_COLLECTIONS_SELECT,
            where: {
                deletedAt: null,
                id: {
                    in: itemIds,
                },
                userId,
            },
        });

        const previousCollectionIdsByItemId = new Map(
            previousItems.map((item) => [
                item.id,
                item.memberships.map(({ collectionId }) => collectionId),
            ])
        );
        const updatedCollectionsByItemId = new Map(
            updatedItems.map(({ id, memberships }) => [
                id,
                mapMembershipRelations(
                    memberships,
                    "collection",
                    toLibraryCollectionTag
                ),
            ])
        );
        const changedCollectionIdSet = new Set<string>();
        for (const [itemId, collections] of updatedCollectionsByItemId) {
            const changedIds = getChangedCollectionIds(
                previousCollectionIdsByItemId.get(itemId) ?? [],
                collections.map(({ id }) => id)
            );
            for (const id of changedIds) {
                changedCollectionIdSet.add(id);
            }
        }

        if (changedCollectionIdSet.size > 0) {
            await touchCollectionsUpdatedAt(tx, {
                collectionIds: [...changedCollectionIdSet],
                now: new Date(),
                userId,
            });
        }

        return {
            collectionSummaries: await findCollectionSummariesOwnedByIds(tx, {
                collectionIds: resolvedCollectionIds,
                userId,
            }),
            itemCollections: itemIds.map((itemId) => {
                const collections = updatedCollectionsByItemId.get(itemId);
                if (!collections) {
                    throwCollectionNotFound(
                        "updateArtifactsCollections",
                        "Some of those saved items are no longer available."
                    );
                }

                return { collections, itemId };
            }),
        };
    });
}

interface ListCollectionsArgs {
    userId: string;
}

export function listCollectionOptions(
    args: ListCollectionsArgs
): Promise<Array<{ id: string; name: string }>> {
    return prisma.collection.findMany({
        orderBy: { name: SORT_ASC },
        select: { id: true, name: true },
        take: COLLECTION_LIST_LIMIT_MAX,
        where: { userId: args.userId },
    });
}

export async function listCollections(
    args: ListCollectionsArgs
): Promise<LibraryCollectionSummary[]> {
    const collections = await prisma.collection.findMany({
        orderBy: { name: SORT_ASC },
        select: COLLECTION_SUMMARY_SELECT,
        take: COLLECTION_LIST_LIMIT_MAX,
        where: { userId: args.userId },
    });

    return collections.map((collection) =>
        toLibraryCollectionSummary(
            collection,
            mapMembershipRelations(
                collection.memberships,
                "artifact",
                (artifact) => artifact
            )
        )
    );
}

/**
 * Reads the user's smart collections preference.
 *
 * Returns true when smart collections auto-tagging is enabled. Smart collections
 * is a library preference backed by `User.smartCollectionsEnabled` and runs
 * purely on the per-save event path; there is no scheduled catch-up batch.
 */
export async function getUserSmartCollectionsPreference(args: {
    userId: string;
}): Promise<boolean> {
    const user = await prisma.user.findUnique({
        select: { smartCollectionsEnabled: true },
        where: { id: args.userId },
    });
    return user?.smartCollectionsEnabled ?? false;
}

/**
 * Sets the user's smart collections preference.
 *
 * When `enabled` is false, in-flight `after()` callbacks from already-fired
 * saves may still observe the previous state for the remainder of the
 * request scope — the gate is best-effort at write time. Either way, all
 * future saves will respect the new value the next time
 * `autoTagArtifactsByIds` runs.
 */
export async function setSmartCollectionsPreference(args: {
    enabled: boolean;
    userId: string;
}): Promise<void> {
    await prisma.user.update({
        data: { smartCollectionsEnabled: args.enabled },
        where: { id: args.userId },
    });
}
