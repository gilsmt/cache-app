import type { LibraryCollectionTag } from "@/lib/collections/utils";
import {
    ARTIFACT_COLLECTIONS_SELECT,
    mapMembershipRelations,
    toLibraryCollectionTag,
} from "@/lib/collections/utils";
import { SORT_DESC } from "@/lib/common/constants";
import { getMarkdownPlainText } from "@/lib/common/markdown";
import { getArtifactHost } from "@/lib/integrations/registry";
import type {
    Artifact as ArtifactRecord,
    Prisma,
} from "@/prisma/client/client";

export const ARTIFACT_LIST_ORDER = [
    { createdAt: SORT_DESC },
    { id: SORT_DESC },
] satisfies Prisma.ArtifactOrderByWithRelationInput[];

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
