"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import * as z from "zod";
import { isUnauthenticated, requireActionUserId } from "@/lib/auth/session";
import type {
    LibraryCollectionItemStats,
    LibraryCollectionSummary,
} from "@/lib/collections/utils";
import type { ActionError } from "@/lib/common/action";
import {
    getValidationErrorMessage,
    handleActionError,
    STATUS_MAP_NOT_FOUND,
} from "@/lib/common/action";
import { unique } from "@/lib/common/array";
import {
    ACTION_STATUS,
    ARTIFACT_READ_BATCH_SIZE,
    BATCH_UPDATE_MAX_ITEMS,
    MAX_COLLECTIONS_PER_ITEM,
} from "@/lib/common/constants";
import { parseTaggedErrorMessage } from "@/lib/common/error";
import { createLogger } from "@/lib/common/logs/console/logger";
import { parseStandaloneUrl } from "@/lib/common/url";
import { fetchLinkPreview } from "@/lib/preview/service";
import { autoTagArtifactsByIds } from "@/lib/session/collections/engine";
import { ArtifactError } from "./error";
import { LINK_CHECK_BATCH_MAX } from "./link";
import type { ArtifactWithCollections, LinkCheckResult } from "./service";
import * as service from "./service";

const log = createLogger("artifact:actions");

const PASTED_LINK_PREVIEW_TIMEOUT_MS = 5000;
const SaveLinkInputSchema = z.object({ url: z.string().trim().min(1) });

const TrimmedIdSchema = z.string().trim();
const ArtifactIdSchema = TrimmedIdSchema.min(1);
const ArtifactIdsSchema = z.array(ArtifactIdSchema).min(1);

const CreateNoteInputSchema = z.object({
    createKey: z.uuid(),
    collectionIds: z.array(ArtifactIdSchema).max(MAX_COLLECTIONS_PER_ITEM),
    contentMarkdown: z.string().optional(),
});

const UpdateNoteInputSchema = z.object({
    expectedUpdatedAt: z.iso.datetime(),
    contentMarkdown: z.string(),
    itemId: ArtifactIdSchema,
});

const ARTIFACT_VALIDATION_MESSAGES = {
    itemDeleteIdRequired: "Select a saved item before trying to delete it.",
    itemFavoriteIdRequired: "Select a saved item before favoriting.",
    itemPurgeIdRequired: "Select a trashed item to permanently delete.",
    itemRestoreIdRequired: "Select a trashed item to restore.",
};

const ArtifactDeleteInputSchema = z.object({
    itemId: TrimmedIdSchema.min(
        1,
        ARTIFACT_VALIDATION_MESSAGES.itemDeleteIdRequired
    ),
});

const ArtifactFavoriteToggleInputSchema = z.object({
    itemId: TrimmedIdSchema.min(
        1,
        ARTIFACT_VALIDATION_MESSAGES.itemFavoriteIdRequired
    ),
});

const ArtifactRestoreInputSchema = z.object({
    itemId: TrimmedIdSchema.min(
        1,
        ARTIFACT_VALIDATION_MESSAGES.itemRestoreIdRequired
    ),
});

const ArtifactPurgeInputSchema = z.object({
    itemId: TrimmedIdSchema.min(
        1,
        ARTIFACT_VALIDATION_MESSAGES.itemPurgeIdRequired
    ),
});

const ArtifactsDeleteInputSchema = z.object({
    itemIds: ArtifactIdsSchema.max(BATCH_UPDATE_MAX_ITEMS),
});

const ArtifactLinkCheckInputSchema = z.object({
    itemIds: ArtifactIdsSchema.max(LINK_CHECK_BATCH_MAX),
});

const ReadArtifactsInputSchema = z.object({
    includeCollectionItemStats: z.boolean().optional(),
    itemIds: ArtifactIdsSchema.max(ARTIFACT_READ_BATCH_SIZE),
});

export type NoteMutationResult =
    | {
          collectionSummaries: LibraryCollectionSummary[];
          item: ArtifactWithCollections;
          status: "SUCCESS";
      }
    | {
          message: string;
          status:
              | "ERROR"
              | "INVALID"
              | "NOT_FOUND"
              | "UNAUTHORIZED"
              | "CONFLICT";
      };

export async function createNote(input: {
    createKey: string;
    collectionIds?: string[];
    contentMarkdown?: string;
}): Promise<NoteMutationResult> {
    const parsed = CreateNoteInputSchema.safeParse({
        createKey: input.createKey,
        collectionIds: input.collectionIds ?? [],
        contentMarkdown: input.contentMarkdown,
    });
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                "We couldn't create this note."
            ),
            status: "INVALID",
        };
    }

    const actor = await requireActionUserId("Sign in again to create notes.");
    if (isUnauthenticated(actor)) {
        return actor;
    }
    const { userId } = actor;

    // The ids are trimmed by the schema, so the duplicates are removed after
    // the trim: " abc" and "abc" name the same collection.
    const collectionIds = unique(parsed.data.collectionIds);

    try {
        const result = await service.createNote(
            userId,
            parsed.data.contentMarkdown ?? "",
            collectionIds,
            `editor:${parsed.data.createKey}`
        );
        return {
            collectionSummaries: result.collectionSummaries,
            item: result.item,
            status: "SUCCESS",
        };
    } catch (error) {
        if (ArtifactError.isInstance(error)) {
            return {
                message: error.data.message,
                status:
                    error.data.code === "deleted" ? "NOT_FOUND" : "CONFLICT",
            };
        }
        const details = parseTaggedErrorMessage(error);
        log.error("Unexpected note create failure", error);
        return {
            message: details.message,
            status: "ERROR",
        };
    }
}

export async function updateNote(input: {
    contentMarkdown: string;
    itemId: string;
    expectedUpdatedAt: string | null;
}): Promise<NoteMutationResult> {
    const parsed = UpdateNoteInputSchema.safeParse(input);
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                "We couldn't save this note."
            ),
            status: "INVALID",
        };
    }

    const actor = await requireActionUserId("Sign in again to save notes.");
    if (isUnauthenticated(actor)) {
        return actor;
    }
    const { userId } = actor;

    try {
        const item = await service.updateNote(
            userId,
            parsed.data.itemId,
            parsed.data.contentMarkdown,
            new Date(parsed.data.expectedUpdatedAt)
        );
        return {
            collectionSummaries: [],
            item,
            status: "SUCCESS",
        };
    } catch (error) {
        if (ArtifactError.isInstance(error)) {
            return {
                message: parseTaggedErrorMessage(error).message,
                status:
                    error.data.code === "not_found" ? "NOT_FOUND" : "CONFLICT",
            };
        }

        log.error("Unexpected note update failure", error);
        return {
            message: "We couldn't save this note right now.",
            status: "ERROR",
        };
    }
}

export async function readArtifacts(input: {
    includeCollectionItemStats?: boolean;
    itemIds: string[];
}): Promise<
    | {
          collectionItemStats: LibraryCollectionItemStats[];
          items: ArtifactWithCollections[];
          status: "SUCCESS";
      }
    | { status: "INVALID" | "UNAUTHORIZED" | "ERROR"; message: string }
> {
    const parsed = ReadArtifactsInputSchema.safeParse(input);
    if (!parsed.success) {
        return { status: "INVALID", message: "Choose saved items to refresh." };
    }
    const actor = await requireActionUserId(
        "Sign in again to refresh saved items."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }
    const { userId } = actor;
    try {
        const artifacts = await service.getArtifactsByIds({
            ...parsed.data,
            userId,
        });
        return {
            ...artifacts,
            status: "SUCCESS",
        };
    } catch (error) {
        log.error("Failed to refresh saved items", error);
        return {
            status: "ERROR",
            message: "We couldn't refresh saved items right now.",
        };
    }
}

export type ArtifactDeleteResult =
    | {
          collectionSummaries: LibraryCollectionSummary[];
          itemId: string;
          status: typeof ACTION_STATUS.DELETED;
      }
    | ActionError;

export type ArtifactsDeleteResult =
    | {
          collectionSummaries: LibraryCollectionSummary[];
          itemIds: string[];
          status: typeof ACTION_STATUS.DELETED;
      }
    | ActionError;

export type ArtifactRestoreResult =
    | {
          collectionSummaries: LibraryCollectionSummary[];
          itemId: string;
          status: typeof ACTION_STATUS.RESTORED;
      }
    | ActionError;

export type ArtifactPurgeResult =
    | {
          itemId: string;
          status: typeof ACTION_STATUS.DELETED;
      }
    | ActionError;

export type ArtifactFavoriteToggleResult =
    | {
          item: ArtifactWithCollections;
          status: typeof ACTION_STATUS.UPDATED;
      }
    | ActionError;

export type ArtifactLinkCheckResult =
    | {
          rateLimited: boolean;
          results: LinkCheckResult[];
          retryAfterMs: number;
          status: typeof ACTION_STATUS.SUCCESS;
      }
    | ActionError;

export async function deleteArtifact(
    itemId: string
): Promise<ArtifactDeleteResult> {
    const parsed = ArtifactDeleteInputSchema.safeParse({ itemId });
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                ARTIFACT_VALIDATION_MESSAGES.itemDeleteIdRequired
            ),
            status: ACTION_STATUS.INVALID,
        };
    }

    const actor = await requireActionUserId(
        "Sign in again to manage saved items."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        const result = await service.trashArtifact({
            itemId: parsed.data.itemId,
            userId: actor.userId,
        });

        revalidatePath("/library");
        revalidatePath("/recently-deleted");
        return {
            ...result,
            status: ACTION_STATUS.DELETED,
        };
    } catch (error) {
        return handleActionError({
            codeToStatus: STATUS_MAP_NOT_FOUND,
            error,
            errorFactory: ArtifactError,
            fallbackMessage: "We couldn't delete this saved item right now.",
            log,
        });
    }
}

export async function deleteArtifacts(input: {
    itemIds: string[];
}): Promise<ArtifactsDeleteResult> {
    const parsed = ArtifactsDeleteInputSchema.safeParse({
        itemIds: unique(input.itemIds),
    });
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                ARTIFACT_VALIDATION_MESSAGES.itemDeleteIdRequired
            ),
            status: ACTION_STATUS.INVALID,
        };
    }

    const actor = await requireActionUserId(
        "Sign in again to manage saved items."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        const result = await service.trashArtifacts({
            itemIds: parsed.data.itemIds,
            userId: actor.userId,
        });

        revalidatePath("/library");
        revalidatePath("/recently-deleted");
        return {
            ...result,
            status: ACTION_STATUS.DELETED,
        };
    } catch (error) {
        return handleActionError({
            codeToStatus: STATUS_MAP_NOT_FOUND,
            error,
            errorFactory: ArtifactError,
            fallbackMessage: "We couldn't delete those saved items right now.",
            log,
        });
    }
}

export async function restoreArtifact(
    itemId: string
): Promise<ArtifactRestoreResult> {
    const parsed = ArtifactRestoreInputSchema.safeParse({ itemId });
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                ARTIFACT_VALIDATION_MESSAGES.itemRestoreIdRequired
            ),
            status: ACTION_STATUS.INVALID,
        };
    }

    const actor = await requireActionUserId(
        "Sign in again to manage saved items."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        const result = await service.restoreArtifact({
            itemId: parsed.data.itemId,
            userId: actor.userId,
        });

        revalidatePath("/library");
        revalidatePath("/recently-deleted");
        return {
            ...result,
            status: ACTION_STATUS.RESTORED,
        };
    } catch (error) {
        return handleActionError({
            codeToStatus: {
                ...STATUS_MAP_NOT_FOUND,
                conflict: ACTION_STATUS.ERROR,
            },
            error,
            errorFactory: ArtifactError,
            fallbackMessage: "We couldn't restore this saved item right now.",
            log,
        });
    }
}

export async function purgeArtifact(
    itemId: string
): Promise<ArtifactPurgeResult> {
    const parsed = ArtifactPurgeInputSchema.safeParse({ itemId });
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                ARTIFACT_VALIDATION_MESSAGES.itemPurgeIdRequired
            ),
            status: ACTION_STATUS.INVALID,
        };
    }

    const actor = await requireActionUserId(
        "Sign in again to manage saved items."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        const result = await service.purgeArtifact({
            itemId: parsed.data.itemId,
            userId: actor.userId,
        });

        revalidatePath("/recently-deleted");
        return {
            itemId: result.itemId,
            status: ACTION_STATUS.DELETED,
        };
    } catch (error) {
        return handleActionError({
            codeToStatus: STATUS_MAP_NOT_FOUND,
            error,
            errorFactory: ArtifactError,
            fallbackMessage:
                "We couldn't permanently delete this saved item right now.",
            log,
        });
    }
}

export type ArtifactPurgeAllResult =
    | {
          purgedItemIds: string[];
          status: typeof ACTION_STATUS.DELETED;
      }
    | ActionError;

export async function purgeAllRecentlyDeletedItems(): Promise<ArtifactPurgeAllResult> {
    const actor = await requireActionUserId(
        "Sign in again to manage saved items."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        const result = await service.purgeAllRecentlyDeletedItems({
            userId: actor.userId,
        });

        revalidatePath("/recently-deleted");
        return {
            purgedItemIds: result.purgedItemIds,
            status: ACTION_STATUS.DELETED,
        };
    } catch (error) {
        return handleActionError({
            codeToStatus: {},
            error,
            errorFactory: ArtifactError,
            fallbackMessage:
                "We couldn't permanently delete your items right now.",
            log,
        });
    }
}

export async function toggleArtifactFavorite(
    itemId: string
): Promise<ArtifactFavoriteToggleResult> {
    const parsed = ArtifactFavoriteToggleInputSchema.safeParse({ itemId });
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                ARTIFACT_VALIDATION_MESSAGES.itemFavoriteIdRequired
            ),
            status: ACTION_STATUS.INVALID,
        };
    }

    const actor = await requireActionUserId(
        "Sign in again to manage saved items."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        const result = await service.toggleArtifactFavorite({
            itemId: parsed.data.itemId,
            userId: actor.userId,
        });

        return {
            item: result.item,
            status: ACTION_STATUS.UPDATED,
        };
    } catch (error) {
        return handleActionError({
            codeToStatus: STATUS_MAP_NOT_FOUND,
            error,
            errorFactory: ArtifactError,
            fallbackMessage: "We couldn't update this favorite right now.",
            log,
        });
    }
}

export async function checkArtifactLinks(input: {
    itemIds: string[];
}): Promise<ArtifactLinkCheckResult> {
    const parsed = ArtifactLinkCheckInputSchema.safeParse(input);
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                "Select items to check."
            ),
            status: ACTION_STATUS.INVALID,
        };
    }

    const actor = await requireActionUserId(
        "Sign in again to check saved links."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        const outcome = await service.checkLinks({
            itemIds: parsed.data.itemIds,
            userId: actor.userId,
        });

        return {
            rateLimited: outcome.rateLimited,
            results: outcome.results,
            retryAfterMs: outcome.retryAfterMs,
            status: ACTION_STATUS.SUCCESS,
        };
    } catch (error) {
        log.error("Failed to probe library item reachability", error);
        return {
            message: "We couldn't check those links right now.",
            status: ACTION_STATUS.ERROR,
        };
    }
}

export type SaveLinkResult =
    | { item: ArtifactWithCollections; status: "SUCCESS" }
    | {
          message: string;
          status: "ERROR" | "INVALID" | "UNAUTHORIZED" | "TRASHED";
      };

export async function saveLink(input: {
    url: string;
}): Promise<SaveLinkResult> {
    const parsed = SaveLinkInputSchema.safeParse(input);
    const url = parsed.success ? parseStandaloneUrl(parsed.data.url) : null;
    if (!url) {
        return {
            message: "Paste a valid URL to save it as a bookmark.",
            status: "INVALID",
        };
    }

    if (
        Buffer.byteLength(url.href, "utf8") > service.SAVED_LINK_URL_BYTES_MAX
    ) {
        return { message: "This URL is too long to save.", status: "INVALID" };
    }

    const actor = await requireActionUserId("Sign in again to save links.");
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        const title = (
            await fetchLinkPreview(url.href, {
                timeoutMs: PASTED_LINK_PREVIEW_TIMEOUT_MS,
            })
        )?.title;
        const { item, created } = await service.saveLink({
            caption: title ?? undefined,
            updateExistingCaption: false,
            url: url.href,
            userId: actor.userId,
        });
        if (created) {
            after(async () => {
                await autoTagArtifactsByIds({
                    itemIds: [item.id],
                    userId: actor.userId,
                });
            });
        }
        return { item, status: "SUCCESS" };
    } catch (error) {
        if (ArtifactError.isInstance(error)) {
            if (error.data.code === "link_trashed") {
                return { message: error.data.message, status: "TRASHED" };
            }
            if (
                error.data.code === "invalid_url" ||
                error.data.code === "url_too_long"
            ) {
                return { message: error.data.message, status: "INVALID" };
            }
        }
        log.error("Failed to save link", error);
        return {
            message: "We couldn't save this URL right now.",
            status: "ERROR",
        };
    }
}
