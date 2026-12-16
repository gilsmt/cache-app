import * as z from "zod";
import { getArtifactHost, getHostLabel } from "@/lib/artifacts/host";
import { getUserSmartCollectionsPreference } from "@/lib/collections/service";
import { templateDescriptionForNameKey } from "@/lib/collections/templates";
import {
    COLLECTION_NAME_LENGTH_MAX,
    mapMembershipRelations,
} from "@/lib/collections/utils";
import { unique } from "@/lib/common/array";
import { ITEM_KIND_DOCUMENT, SORT_ASC } from "@/lib/common/constants";
import { createLogger } from "@/lib/common/logs/console/logger";
import { withRetry } from "@/lib/common/retry";
import {
    compareNames,
    normalizeCollectionName,
    truncateText,
} from "@/lib/common/string";
import { GenAiProtectionError } from "@/lib/session/ai/error";
import { generateStructured } from "@/lib/session/ai/generate";
import { protectGenAiRequest } from "@/lib/session/ai/quotas";
import { isIntelligenceConfigured } from "@/lib/session/ai/resolver";
import { estimateTokensUsage } from "@/lib/session/ai/usage";
import { prisma } from "@/prisma";
import type { Artifact, Collection } from "@/prisma/client/client";
import { Prisma } from "@/prisma/client/client";
import {
    buildSmartCollectionPrompt,
    SMART_COLLECTIONS_APPLY_COLLECTION_COUNT_MAX,
    SMART_COLLECTIONS_NEW_COLLECTION_COUNT_MAX,
    SMART_COLLECTIONS_NEW_COLLECTION_WORD_COUNT_MAX,
    SMART_COLLECTIONS_SYSTEM_INSTRUCTION,
} from "../instructions/smart-collections";
import type { SmartCollectionAttachment } from "./attachments";
import { createAttachmentForItem } from "./attachments";

const log = createLogger("intelligence:smart-collections");

const SMART_COLLECTIONS_OUTPUT_TOKEN_LIMIT = 256;
const SMART_COLLECTIONS_MODEL_TIMEOUT_MS = 45_000;
const DEFAULT_SUMMARIZE_JSON_MAX_LENGTH = 1500;
const PRISMA_TRANSACTION_CONFLICT_ERROR = "P2034";
const SMART_COLLECTION_CATALOG_SELECT = {
    description: true,
    id: true,
    name: true,
    nameKey: true,
    shareId: true,
} satisfies Prisma.CollectionSelect;

const COLLECTION_NAME_TOKEN_PATTERN = /[\p{L}\p{N}]+/gu;
const COLLECTION_NAME_LETTER_PATTERN = /\p{L}/u;
const COLLECTION_NAME_PUNCTUATION_NOISE_PATTERN =
    /[()[\]{}"'`.,:;!?@#]|https?:|www\./iu;

const SmartCollectionDecisionSchema = z.object({
    applyCollectionNames: z
        .array(z.string().trim().min(1))
        .max(SMART_COLLECTIONS_APPLY_COLLECTION_COUNT_MAX),
    createCollectionNames: z
        .array(z.string().trim().min(1).max(COLLECTION_NAME_LENGTH_MAX))
        .max(SMART_COLLECTIONS_NEW_COLLECTION_COUNT_MAX),
});

type SmartCollectionDecision = z.infer<typeof SmartCollectionDecisionSchema>;

type SmartCollectionItem = Pick<
    Artifact,
    "caption" | "contentMarkdown" | "id" | "kind" | "sourceMetadata" | "url"
> & {
    collectionNames: string[];
};

type SmartCollectionCatalogEntry = Pick<
    Collection,
    keyof typeof SMART_COLLECTION_CATALOG_SELECT
>;

function summarizeJson(
    value: unknown,
    maxLength = DEFAULT_SUMMARIZE_JSON_MAX_LENGTH
): string {
    if (!value) {
        return "";
    }

    try {
        const serialized = JSON.stringify(value);
        if (!serialized) {
            return "";
        }
        return truncateText(serialized, maxLength);
    } catch {
        return "";
    }
}

function resolveCollectionDescription(
    collection: Pick<SmartCollectionCatalogEntry, "description" | "nameKey">
): string | null {
    return (
        collection.description ??
        templateDescriptionForNameKey(collection.nameKey) ??
        null
    );
}

async function decideCollectionsForItem(args: {
    attachment: SmartCollectionAttachment | null;
    item: SmartCollectionItem;
    collections: SmartCollectionCatalogEntry[];
    userId: string;
}): Promise<SmartCollectionDecision | null> {
    const { attachment, item, collections } = args;
    const collectionCatalog: Array<{ description?: string; name: string }> = [];
    for (const collection of collections) {
        if (item.kind === ITEM_KIND_DOCUMENT && collection.shareId !== null) {
            continue;
        }
        const description = resolveCollectionDescription(collection);
        collectionCatalog.push({
            description: description ?? undefined,
            name: collection.name,
        });
    }

    const promptText = buildSmartCollectionPrompt({
        caption: item.caption,
        collectionCatalog,
        contentMarkdown: item.contentMarkdown,
        collectionNames: item.collectionNames,
        siteHost: getHostLabel(getArtifactHost(item)),
        sourceMetadata: summarizeJson(item.sourceMetadata),
        url: item.url,
    });
    const protectionPrompt = [promptText, attachment?.protectionText]
        .filter((segment) => segment && segment.length > 0)
        .join("\n\n");

    await protectGenAiRequest({
        feature: "smart_collections",
        request: new Request("https://cache.local/internal/smart-collections"),
        requestedTokens: estimateTokensUsage(
            protectionPrompt,
            SMART_COLLECTIONS_OUTPUT_TOKEN_LIMIT
        ),
        userId: args.userId,
    });

    // With an attachment, try the richer variant first; metadata-only stays
    // available when provider limits reject the attachment.
    const variants: Array<{
        label: string;
        parts?: SmartCollectionAttachment["content"];
    }> = [];

    if (attachment) {
        variants.push({
            label: "with_attachment",
            parts: attachment.content,
        });
    }
    variants.push({
        label: "metadata_only",
    });

    for (const variant of variants) {
        try {
            const result = await generateStructured({
                feature: "smart_collections",
                logContext: {
                    itemId: item.id,
                    host: getArtifactHost(item),
                    variant: variant.label,
                },
                maxOutputTokens: SMART_COLLECTIONS_OUTPUT_TOKEN_LIMIT,
                operation: "smartCollectionsDecision",
                parts: variant.parts,
                prompt: promptText,
                schema: SmartCollectionDecisionSchema,
                system: SMART_COLLECTIONS_SYSTEM_INSTRUCTION,
                timeoutMs: SMART_COLLECTIONS_MODEL_TIMEOUT_MS,
            });
            return result.output;
        } catch {
            // Provider failures are logged per attempt by the generation
            // pipeline; protection denials propagate before this loop.
        }
    }

    return null;
}

function mergeCollections(
    current: SmartCollectionCatalogEntry[],
    nextEntries: SmartCollectionCatalogEntry[]
): SmartCollectionCatalogEntry[] {
    const byNameKey = new Map(
        current.map((collection) => [collection.nameKey, collection])
    );

    for (const collection of nextEntries) {
        byNameKey.set(collection.nameKey, collection);
    }

    return [...byNameKey.values()].toSorted((left, right) =>
        compareNames(left.name, right.name)
    );
}

/**
 * Prompt-only enrichment: fills missing template descriptions in memory so the
 * model sees membership criteria. Does not write user collections.
 */
function withTemplateDescriptionsOnCatalog(
    collections: SmartCollectionCatalogEntry[]
): SmartCollectionCatalogEntry[] {
    return collections.map((collection) => {
        if (collection.description) {
            return collection;
        }
        const description = templateDescriptionForNameKey(collection.nameKey);
        if (!description) {
            return collection;
        }
        return { ...collection, description };
    });
}

function tokenizeCollectionName(name: string): string[] {
    return [
        ...name.toLocaleLowerCase().matchAll(COLLECTION_NAME_TOKEN_PATTERN),
    ].map((match) => match[0]);
}

function shouldCreateSmartCollection(args: {
    collectionsByNameKey: Map<string, SmartCollectionCatalogEntry>;
    name: string;
    nameKey: string;
}): boolean {
    if (args.collectionsByNameKey.has(args.nameKey)) {
        return true;
    }

    if (COLLECTION_NAME_PUNCTUATION_NOISE_PATTERN.test(args.name)) {
        return false;
    }

    const tokens = tokenizeCollectionName(args.name);
    if (
        tokens.length === 0 ||
        tokens.length > SMART_COLLECTIONS_NEW_COLLECTION_WORD_COUNT_MAX
    ) {
        return false;
    }

    if (!tokens.some((token) => COLLECTION_NAME_LETTER_PATTERN.test(token))) {
        return false;
    }

    for (const collection of args.collectionsByNameKey.values()) {
        const existingTokens = new Set(tokenizeCollectionName(collection.name));
        if (
            tokens.every((token) => existingTokens.has(token)) ||
            [...existingTokens].every((token) => tokens.includes(token))
        ) {
            return false;
        }
    }

    return true;
}

async function applyDecisionToItem(args: {
    collections: SmartCollectionCatalogEntry[];
    decision: SmartCollectionDecision;
    itemId: string;
    userId: string;
}): Promise<SmartCollectionCatalogEntry[]> {
    const collectionsByNameKey = new Map(
        args.collections.map((collection) => [collection.nameKey, collection])
    );
    const requestedCollectionIds = new Set<string>();

    const dedupMap = new Map<
        string,
        ReturnType<typeof normalizeCollectionName>
    >();
    for (const name of args.decision.createCollectionNames) {
        const normalized = normalizeCollectionName(
            name.slice(0, COLLECTION_NAME_LENGTH_MAX)
        );
        if (normalized.name.length === 0) {
            continue;
        }
        if (
            !shouldCreateSmartCollection({
                collectionsByNameKey,
                name: normalized.name,
                nameKey: normalized.nameKey,
            })
        ) {
            continue;
        }
        dedupMap.set(normalized.nameKey, normalized);
    }
    const normalizedNewCollectionNames = [...dedupMap.values()];

    for (const name of args.decision.applyCollectionNames) {
        const normalized = normalizeCollectionName(name);
        const match = collectionsByNameKey.get(normalized.nameKey);
        if (match) {
            requestedCollectionIds.add(match.id);
        }
    }

    if (
        requestedCollectionIds.size === 0 &&
        normalizedNewCollectionNames.length === 0
    ) {
        return args.collections;
    }

    const upsertedCollections = await withRetry(
        () =>
            prisma.$transaction(writeDecision, {
                isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
            }),
        {
            shouldRetry: ({ error }) =>
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === PRISMA_TRANSACTION_CONFLICT_ERROR,
        }
    );

    return mergeCollections(args.collections, upsertedCollections);

    async function writeDecision(tx: Prisma.TransactionClient) {
        const item = await tx.artifact.findFirst({
            select: {
                memberships: { select: { collectionId: true } },
                id: true,
                kind: true,
                updatedAt: true,
            },
            where: {
                deletedAt: null,
                id: args.itemId,
                userId: args.userId,
            },
        });
        if (!item) {
            return [];
        }

        const resolvedCollections: SmartCollectionCatalogEntry[] = [];
        const desiredCollectionIds = new Set(requestedCollectionIds);
        for (const newCollection of normalizedNewCollectionNames) {
            const collection = await tx.collection.upsert({
                create: {
                    description: templateDescriptionForNameKey(
                        newCollection.nameKey
                    ),
                    name: newCollection.name,
                    nameKey: newCollection.nameKey,
                    userId: args.userId,
                },
                select: SMART_COLLECTION_CATALOG_SELECT,
                update: {},
                where: {
                    userId_nameKey: {
                        nameKey: newCollection.nameKey,
                        userId: args.userId,
                    },
                },
            });
            desiredCollectionIds.add(collection.id);
            resolvedCollections.push(collection);
        }

        for (const { collectionId } of item.memberships) {
            desiredCollectionIds.delete(collectionId);
        }
        if (desiredCollectionIds.size === 0) {
            return resolvedCollections;
        }

        const isDocument = item.kind === ITEM_KIND_DOCUMENT;
        const destinations = await tx.collection.findMany({
            select: { id: true },
            where: {
                id: { in: [...desiredCollectionIds] },
                shareId: isDocument ? null : undefined,
                userId: args.userId,
            },
        });
        if (destinations.length === 0) {
            return resolvedCollections;
        }

        const now = new Date();
        await tx.artifact.update({
            data: {
                memberships: {
                    createMany: {
                        data: destinations.map(({ id }) => ({
                            collectionId: id,
                        })),
                        skipDuplicates: true,
                    },
                },
                smartCollectedAt: now,
                updatedAt: isDocument ? item.updatedAt : undefined,
            },
            select: { id: true },
            where: { id: item.id },
        });
        // Repeatable Read aborts if sharing changed after the destination check.
        await tx.collection.updateMany({
            data: { updatedAt: now },
            where: {
                id: { in: destinations.map(({ id }) => id) },
                userId: args.userId,
            },
        });

        return resolvedCollections;
    }
}

/**
 * Classifies the given items into the user's collections. Runs sequentially:
 * each decision can create collections that inform the next classification.
 */
export async function autoTagArtifactsByIds(args: {
    itemIds: string[];
    userId: string;
}): Promise<void> {
    if (!isIntelligenceConfigured()) {
        return;
    }

    const validItemIds = unique(
        args.itemIds.filter((itemId) => itemId.trim().length > 0)
    );
    if (validItemIds.length === 0) {
        return;
    }

    if (!(await getUserSmartCollectionsPreference({ userId: args.userId }))) {
        log.debug("Smart collections skipped: preference is off", {
            itemCount: validItemIds.length,
            userId: args.userId,
        });
        return;
    }

    const [items, initialCollections] = await Promise.all([
        prisma.artifact.findMany({
            orderBy: {
                createdAt: SORT_ASC,
            },
            select: {
                caption: true,
                contentMarkdown: true,
                memberships: {
                    orderBy: { collection: { name: SORT_ASC } },
                    select: {
                        collection: { select: { name: true } },
                    },
                },
                id: true,
                kind: true,
                sourceMetadata: true,
                url: true,
            },
            where: {
                deletedAt: null,
                id: {
                    in: validItemIds,
                },
                userId: args.userId,
            },
        }),
        prisma.collection.findMany({
            orderBy: {
                name: SORT_ASC,
            },
            select: SMART_COLLECTION_CATALOG_SELECT,
            where: {
                userId: args.userId,
            },
        }),
    ]);

    if (items.length === 0) {
        return;
    }

    let collections = withTemplateDescriptionsOnCatalog(
        initialCollections.toSorted((first, second) =>
            compareNames(first.name, second.name)
        )
    );
    const itemsById = new Map(items.map((item) => [item.id, item]));

    for (const itemId of validItemIds) {
        const row = itemsById.get(itemId);
        if (!row) {
            continue;
        }

        const { memberships, ...artifact } = row;
        const item = {
            ...artifact,
            collectionNames: mapMembershipRelations(
                memberships,
                "collection",
                ({ name }) => name
            ),
        };
        let decision: SmartCollectionDecision | null;
        const { url } = item;
        const attachment =
            url === null
                ? null
                : await createAttachmentForItem({
                      caption: item.caption,
                      id: item.id,
                      kind: item.kind,
                      url,
                  });
        try {
            decision = await decideCollectionsForItem({
                attachment,
                collections,
                item,
                userId: args.userId,
            });
        } catch (error) {
            if (GenAiProtectionError.isInstance(error)) {
                log.warn("Smart collections request denied", {
                    itemId: item.id,
                    reason: error.data.reason,
                    userId: args.userId,
                });
                break;
            }
            throw error;
        } finally {
            await attachment?.cleanup?.();
        }

        if (!decision) {
            continue;
        }

        collections = await applyDecisionToItem({
            collections,
            decision,
            itemId: item.id,
            userId: args.userId,
        });
    }
}
