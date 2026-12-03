import * as z from "zod";
import { unique } from "@/lib/common/array";
import { ACTION_STATUS, SORT_ASC } from "@/lib/common/constants";
import type { ArtifactHost } from "@/lib/integrations/registry";
import { getArtifactHost } from "@/lib/integrations/registry";
import type { Prisma } from "@/prisma/client/client";
import type { ArtifactKind, CollectionPriority } from "@/prisma/client/enums";

export interface LibraryCollectionTag {
    createdAt: Date;
    description: string | null;
    id: string;
    name: string;
    priority: CollectionPriority;
    sharedAt: Date | null;
    shareId: string | null;
    updatedAt: Date;
}

export interface LibraryCollectionSummary extends LibraryCollectionTag {
    hosts: ArtifactHost[];
    itemCount: number;
}

export type LibraryCollectionItemStats = Pick<
    LibraryCollectionSummary,
    "hosts" | "id" | "itemCount" | "updatedAt"
>;

/** Field the collections list is sorted by; "text-match" ranks by name query match. */
export type CollectionSortField =
    | "count"
    | "created"
    | "priority"
    | "text-match"
    | "updated";

export interface LibraryCollectionTagRecord {
    createdAt: Date;
    description: string | null;
    id: string;
    name: string;
    priority: CollectionPriority;
    sharedAt: Date | null;
    shareId: string | null;
    updatedAt: Date;
}

export const COLLECTION_NAME_LENGTH_MAX = 64;

export const COLLECTION_VALIDATION_MESSAGES = {
    deleteIdRequired: "Select a collection to delete.",
    duplicateIdRequired: "Select a collection to copy.",
    itemCollectionsBatchedIdRequired:
        "Pick valid collections and saved items before saving.",
    itemCollectionsIdRequired: "Pick valid collections before saving.",
    manageIdRequired: "Select a collection to update.",
    nameAndItemsRequired:
        "Enter a valid collection name and at least one saved item.",
    nameRequired: "Enter a valid collection name.",
    priorityRequired: "Pick a valid priority before saving.",
    renameIdRequired: "Select a collection to rename.",
    shareIdRequired: "Select a collection to share.",
    unshareIdRequired: "Select a collection to stop sharing.",
} as const;

export const collectionNameSchema = z
    .string()
    .trim()
    .min(1, "Enter a collection name.")
    .max(
        COLLECTION_NAME_LENGTH_MAX,
        `Collection names can be up to ${COLLECTION_NAME_LENGTH_MAX} characters.`
    );

export const LIBRARY_COLLECTION_TAG_SELECT = {
    createdAt: true,
    description: true,
    id: true,
    name: true,
    priority: true,
    sharedAt: true,
    shareId: true,
    updatedAt: true,
} as const satisfies Prisma.CollectionSelect;

export const ARTIFACT_COLLECTIONS_SELECT = {
    memberships: {
        orderBy: { collection: { name: SORT_ASC } },
        select: {
            collection: { select: LIBRARY_COLLECTION_TAG_SELECT },
            collectionId: true,
        },
    },
    id: true,
} as const satisfies Prisma.ArtifactSelect;

export const STATUS_MAP_DUPLICATE_OR_NOT_FOUND = {
    duplicate_name: ACTION_STATUS.DUPLICATE,
    not_found: ACTION_STATUS.NOT_FOUND,
} as const;

/** Prisma may load a membership before a concurrent delete removes its related row. */
export function mapMembershipRelations<
    Key extends "artifact" | "collection",
    Membership extends Record<Key, object | null>,
    Result,
>(
    memberships: readonly Membership[],
    key: Key,
    project: (related: NonNullable<Membership[Key]>) => Result
): Result[] {
    const results: Result[] = [];
    for (const membership of memberships) {
        const related = membership[key];
        if (related !== null) {
            results.push(project(related));
        }
    }
    return results;
}

export function toLibraryCollectionTag(
    collection: LibraryCollectionTagRecord
): LibraryCollectionTag {
    return {
        createdAt: collection.createdAt,
        description: collection.description,
        id: collection.id,
        name: collection.name,
        priority: collection.priority,
        sharedAt: collection.sharedAt,
        shareId: collection.shareId,
        updatedAt: collection.updatedAt,
    };
}

export function toLibraryCollectionSummary(
    collection: LibraryCollectionTagRecord,
    items: Array<{ kind: ArtifactKind; url: string | null }>
): LibraryCollectionSummary {
    return {
        ...toLibraryCollectionTag(collection),
        itemCount: items.length,
        hosts: unique(items.map(getArtifactHost)),
    };
}
