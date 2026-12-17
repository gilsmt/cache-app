import { ArtifactError } from "@/lib/artifacts/error";
import { saveArtifactLink } from "@/lib/artifacts/service";
import { LibraryCollectionError } from "@/lib/collections/error";
import {
    createCollection,
    listCollectionCounts,
    updateArtifactCollections,
} from "@/lib/collections/service";
import type { LibraryCollectionSummary } from "@/lib/collections/utils";
import { COLLECTION_VALIDATION_MESSAGES } from "@/lib/collections/utils";
import { unique } from "@/lib/common/array";
import { prisma } from "@/prisma";
import type { CollectionPriority } from "@/prisma/client/enums";
import { ExtensionClipError } from "./error";
import type { ExtensionClipBodySchema } from "./schema";

export interface ExtensionCollectionDto {
    id: string;
    itemCount: number;
    name: string;
    priority: CollectionPriority;
}

export interface ExtensionClipUserDto {
    email: string;
    image: string | null;
    name: string | null;
}

export interface ExtensionListCollectionsResult {
    collections: ExtensionCollectionDto[];
    user: ExtensionClipUserDto;
}

export interface ExtensionCreateCollectionResult {
    collection: ExtensionCollectionDto;
}

export interface ExtensionClipResult {
    collectionIds: string[];
    created: boolean;
    itemId: string;
    smartCollectionItemIds: string[];
}

function toExtensionCollectionDto(
    collection: Pick<
        LibraryCollectionSummary,
        "id" | "itemCount" | "name" | "priority"
    >
): ExtensionCollectionDto {
    return {
        id: collection.id,
        itemCount: collection.itemCount,
        name: collection.name,
        priority: collection.priority,
    };
}

export async function listExtensionCollections(args: {
    userId: string;
}): Promise<ExtensionListCollectionsResult> {
    const [collections, user] = await Promise.all([
        listCollectionCounts({ userId: args.userId }),
        prisma.user.findUniqueOrThrow({
            select: {
                email: true,
                image: true,
                name: true,
            },
            where: { id: args.userId },
        }),
    ]);

    return {
        collections: collections.map(toExtensionCollectionDto),
        user: {
            email: user.email,
            image: user.image,
            name: user.name,
        },
    };
}

export async function createExtensionCollection(args: {
    description?: string;
    name: string;
    userId: string;
}): Promise<ExtensionCreateCollectionResult> {
    const result = await createCollection({
        description: args.description,
        name: args.name,
        userId: args.userId,
    });

    return {
        collection: toExtensionCollectionDto(result.collection),
    };
}

export async function clipPageFromExtension(args: {
    body: ExtensionClipBodySchema;
    userId: string;
}): Promise<ExtensionClipResult> {
    const collectionIds = unique(args.body.collectionIds);
    try {
        const { created, item } = await saveArtifactLink({
            caption: args.body.caption,
            updateExistingCaption: false,
            url: args.body.url,
            userId: args.userId,
        });
        const membership = await updateArtifactCollections({
            collectionIds,
            itemId: item.id,
            mode: "add",
            userId: args.userId,
        });

        const appliedIds = membership.collections.map(
            (collection) => collection.id
        );

        return {
            collectionIds: appliedIds,
            created,
            itemId: item.id,
            smartCollectionItemIds:
                collectionIds.length === 0 && created ? [item.id] : [],
        };
    } catch (error) {
        if (ArtifactError.isInstance(error)) {
            throw new ExtensionClipError(
                {
                    code:
                        error.data.code === "link_trashed"
                            ? "link_trashed"
                            : "invalid_url",
                    message: error.data.message,
                    operation: "clipPageFromExtension",
                },
                { cause: error }
            );
        }
        if (
            LibraryCollectionError.isInstance(error) &&
            error.data.code === "not_found"
        ) {
            throw new ExtensionClipError(
                {
                    code: "invalid_collections",
                    message:
                        error.data.message ||
                        COLLECTION_VALIDATION_MESSAGES.itemCollectionsIdRequired,
                    operation: "clipPageFromExtension",
                },
                { cause: error }
            );
        }
        throw error;
    }
}
