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
import type { UrlHealthResult } from "@/lib/preview/health";
import { checkUrlHealthBatch } from "@/lib/preview/health";
import { fetchLinkPreview } from "@/lib/preview/service";
import { autoTagArtifactsByIds } from "@/lib/session/collections/engine";
import { ArtifactError } from "./error";
import {
    ARTIFACT_LINK_CHECK_BATCH_MAX,
    ARTIFACT_LINK_URL_BYTES_MAX,
} from "./link";
import type { ArtifactWithCollections } from "./record";
import * as service from "./service";
import * as trash from "./trash";

const log = createLogger("artifact:actions");

const PASTED_LINK_PREVIEW_TIMEOUT_MS = 5000;
const SaveArtifactLinkInputSchema = z.object({ url: z.string().trim().min(1) });

const TrimmedIdSchema = z.string().trim();
const ArtifactIdSchema = TrimmedIdSchema.min(1);
const ArtifactIdsSchema = z.array(ArtifactIdSchema).min(1);

const CreateArtifactNoteInputSchema = z.object({
    createKey: z.uuid(),
    collectionIds: z.array(ArtifactIdSchema).max(MAX_COLLECTIONS_PER_ITEM),
    contentMarkdown: z.string().optional(),
});

const UpdateArtifactNoteInputSchema = z.object({
    expectedUpdatedAt: z.iso.datetime(),
    contentMarkdown: z.string(),
    itemId: ArtifactIdSchema,
});

const ARTIFACT_VALIDATION_MESSAGES = {
    artifactTrashIdRequired: "Select a saved item before trying to delete it.",
    itemFavoriteIdRequired: "Select a saved item before favoriting.",
    itemPurgeIdRequired: "Select a trashed item to permanently delete.",
    itemRestoreIdRequired: "Select a trashed item to restore.",
};

const TrashArtifactInputSchema = z.object({
    itemId: TrimmedIdSchema.min(
        1,
        ARTIFACT_VALIDATION_MESSAGES.artifactTrashIdRequired
    ),
});

const ToggleArtifactFavoriteInputSchema = z.object({
    itemId: TrimmedIdSchema.min(
        1,
        ARTIFACT_VALIDATION_MESSAGES.itemFavoriteIdRequired
    ),
});

const RestoreArtifactInputSchema = z.object({
    itemId: TrimmedIdSchema.min(
        1,
        ARTIFACT_VALIDATION_MESSAGES.itemRestoreIdRequired
    ),
});

const PurgeArtifactInputSchema = z.object({
    itemId: TrimmedIdSchema.min(
        1,
        ARTIFACT_VALIDATION_MESSAGES.itemPurgeIdRequired
    ),
});

const TrashArtifactsInputSchema = z.object({
    itemIds: ArtifactIdsSchema.max(BATCH_UPDATE_MAX_ITEMS),
});

const CheckArtifactLinkReachabilityInputSchema = z.object({
    itemIds: ArtifactIdsSchema.max(ARTIFACT_LINK_CHECK_BATCH_MAX),
});

const GetArtifactsByIdsInputSchema = z.object({
    includeCollectionItemStats: z.boolean().optional(),
    itemIds: ArtifactIdsSchema.max(ARTIFACT_READ_BATCH_SIZE),
});

export type ArtifactNoteMutationResult =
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

export async function createArtifactNote(input: {
    createKey: string;
    collectionIds?: string[];
    contentMarkdown?: string;
}): Promise<ArtifactNoteMutationResult> {
    const parsed = CreateArtifactNoteInputSchema.safeParse({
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
        const result = await service.createArtifactNote(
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

export async function updateArtifactNote(input: {
    contentMarkdown: string;
    itemId: string;
    expectedUpdatedAt: string | null;
}): Promise<ArtifactNoteMutationResult> {
    const parsed = UpdateArtifactNoteInputSchema.safeParse(input);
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
        const item = await service.updateArtifactNote(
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

export async function getArtifactsByIds(input: {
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
    const parsed = GetArtifactsByIdsInputSchema.safeParse(input);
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

export type TrashArtifactResult =
    | {
          collectionSummaries: LibraryCollectionSummary[];
          itemId: string;
          status: typeof ACTION_STATUS.DELETED;
      }
    | ActionError;

export type TrashArtifactsResult =
    | {
          collectionSummaries: LibraryCollectionSummary[];
          itemIds: string[];
          status: typeof ACTION_STATUS.DELETED;
      }
    | ActionError;

export type RestoreArtifactResult =
    | {
          collectionSummaries: LibraryCollectionSummary[];
          itemId: string;
          status: typeof ACTION_STATUS.RESTORED;
      }
    | ActionError;

export type PurgeArtifactResult =
    | {
          itemId: string;
          status: typeof ACTION_STATUS.DELETED;
      }
    | ActionError;

export type ToggleArtifactFavoriteResult =
    | {
          item: ArtifactWithCollections;
          status: typeof ACTION_STATUS.UPDATED;
      }
    | ActionError;

export type CheckArtifactLinkReachabilityResult =
    | {
          rateLimited: boolean;
          results: UrlHealthResult[];
          retryAfterMs: number;
          status: typeof ACTION_STATUS.SUCCESS;
      }
    | ActionError;

export async function trashArtifact(
    itemId: string
): Promise<TrashArtifactResult> {
    const parsed = TrashArtifactInputSchema.safeParse({ itemId });
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                ARTIFACT_VALIDATION_MESSAGES.artifactTrashIdRequired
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
        const result = await trash.trashArtifact({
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

export async function trashArtifacts(input: {
    itemIds: string[];
}): Promise<TrashArtifactsResult> {
    const parsed = TrashArtifactsInputSchema.safeParse({
        itemIds: unique(input.itemIds),
    });
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                ARTIFACT_VALIDATION_MESSAGES.artifactTrashIdRequired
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
        const result = await trash.trashArtifacts({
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
): Promise<RestoreArtifactResult> {
    const parsed = RestoreArtifactInputSchema.safeParse({ itemId });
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
        const result = await trash.restoreArtifact({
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
): Promise<PurgeArtifactResult> {
    const parsed = PurgeArtifactInputSchema.safeParse({ itemId });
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
        const result = await trash.purgeArtifact({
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

export type PurgeTrashedArtifactsResult =
    | {
          purgedItemIds: string[];
          status: typeof ACTION_STATUS.DELETED;
      }
    | ActionError;

export async function purgeTrashedArtifacts(): Promise<PurgeTrashedArtifactsResult> {
    const actor = await requireActionUserId(
        "Sign in again to manage saved items."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        const result = await trash.purgeTrashedArtifacts({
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
): Promise<ToggleArtifactFavoriteResult> {
    const parsed = ToggleArtifactFavoriteInputSchema.safeParse({ itemId });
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

export async function checkArtifactLinkReachability(input: {
    itemIds: string[];
}): Promise<CheckArtifactLinkReachabilityResult> {
    const parsed = CheckArtifactLinkReachabilityInputSchema.safeParse(input);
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
        const urls = await service.findArtifactLinkUrlsForCheck({
            itemIds: parsed.data.itemIds,
            userId: actor.userId,
        });

        const outcome = await checkUrlHealthBatch(urls, actor.userId);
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

export type SaveArtifactLinkResult =
    | { item: ArtifactWithCollections; status: "SUCCESS" }
    | {
          message: string;
          status: "ERROR" | "INVALID" | "UNAUTHORIZED" | "TRASHED";
      };

export async function saveArtifactLink(input: {
    url: string;
}): Promise<SaveArtifactLinkResult> {
    const parsed = SaveArtifactLinkInputSchema.safeParse(input);
    const url = parsed.success ? parseStandaloneUrl(parsed.data.url) : null;
    if (!url) {
        return {
            message: "Paste a valid URL to save it as a bookmark.",
            status: "INVALID",
        };
    }

    if (Buffer.byteLength(url.href, "utf8") > ARTIFACT_LINK_URL_BYTES_MAX) {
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
        const { item, created } = await service.saveArtifactLink({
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
