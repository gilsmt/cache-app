"use server";

import * as z from "zod";
import { isUnauthenticated, requireActionAuth } from "@/lib/auth/session";
import { getValidationErrorMessage } from "@/lib/common/action";
import { parseTaggedErrorMessage } from "@/lib/common/error";
import { createLogger } from "@/lib/common/logs/console/logger";
import {
    hasLinkedProviderAccount,
    resolveProviderAccountAccessToken,
} from "@/lib/integrations/account";
import {
    IntegrationApiError,
    IntegrationUserError,
} from "@/lib/integrations/error";
import { NotionSendUnconfirmedError } from "@/lib/integrations/notion/api";
import type { NotionSendResult as NotionServiceResult } from "@/lib/integrations/notion/service";
import {
    sendCollectionToNotion as sendCollectionToNotionService,
    sendNoteToNotion as sendNoteToNotionService,
} from "@/lib/integrations/notion/service";

const log = createLogger("integrations:notion:actions");

const NOTION_PROVIDER_ID = "notion";
const NOTE_CONTENT_MARKDOWN_MAX_LENGTH = 100_000;
const NOTE_TITLE_MAX_LENGTH = 120;

const SendCollectionToNotionInputSchema = z.object({
    collectionId: z.string().trim().min(1),
});

const SendNoteToNotionInputSchema = z.object({
    contentMarkdown: z.string().max(NOTE_CONTENT_MARKDOWN_MAX_LENGTH),
    title: z.string().trim().min(1).max(NOTE_TITLE_MAX_LENGTH),
});

export type NotionSendResult =
    | {
          pageUrl: string;
          status: "SUCCESS";
          truncated?: boolean;
      }
    | { status: "UNCONFIRMED" }
    | {
          message: string;
          status:
              | "ERROR"
              | "INVALID"
              | "NOT_CONNECTED"
              | "NOT_FOUND"
              | "UNAUTHORIZED";
      };

export async function sendCollectionToNotion(input: {
    collectionId: string;
}): Promise<NotionSendResult> {
    const parsed = SendCollectionToNotionInputSchema.safeParse(input);
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                "Choose a collection to send to Notion."
            ),
            status: "INVALID",
        };
    }

    return await sendToNotion(async ({ accessToken, userId }) =>
        sendCollectionToNotionService({
            accessToken,
            collectionId: parsed.data.collectionId,
            userId,
        })
    );
}

export async function sendNoteToNotion(input: {
    contentMarkdown: string;
    title: string;
}): Promise<NotionSendResult> {
    const parsed = SendNoteToNotionInputSchema.safeParse(input);
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                "Choose a note to send to Notion."
            ),
            status: "INVALID",
        };
    }

    return await sendToNotion(async ({ accessToken, userId }) =>
        sendNoteToNotionService({
            accessToken,
            contentMarkdown: parsed.data.contentMarkdown,
            title: parsed.data.title,
            userId,
        })
    );
}

async function sendToNotion(
    senderFn: (args: {
        accessToken: string;
        userId: string;
    }) => Promise<NotionServiceResult>
): Promise<NotionSendResult> {
    const actor = await requireActionAuth("Sign in again to send to Notion.");
    if (isUnauthenticated(actor)) {
        return actor;
    }

    if (
        !(await hasLinkedProviderAccount({
            providerId: NOTION_PROVIDER_ID,
            userId: actor.userId,
        }))
    ) {
        return {
            message: "Connect Notion before sending content there.",
            status: "NOT_CONNECTED",
        };
    }

    const accessToken = await resolveProviderAccountAccessToken({
        providerId: NOTION_PROVIDER_ID,
        userId: actor.userId,
    });
    if (!accessToken) {
        return {
            message: "Reconnect Notion before sending content there.",
            status: "NOT_CONNECTED",
        };
    }

    try {
        const result = await senderFn({ accessToken, userId: actor.userId });
        return {
            ...result,
            status: "SUCCESS",
        };
    } catch (error) {
        if (NotionSendUnconfirmedError.isInstance(error)) {
            log.warn("Notion send outcome unconfirmed", {
                ...error.data,
                userId: actor.userId,
            });
            return { status: "UNCONFIRMED" };
        }

        const details = parseTaggedErrorMessage(error);

        if (IntegrationUserError.isInstance(error)) {
            return {
                message: details.message,
                status:
                    error.data.resource === "collection"
                        ? "NOT_FOUND"
                        : "INVALID",
            };
        }

        if (IntegrationApiError.isInstance(error)) {
            log.error("Notion API send failure", {
                error,
                userId: actor.userId,
            });
            return {
                message: details.message,
                status: "ERROR",
            };
        }

        log.error("Unexpected Notion send failure", {
            error,
            userId: actor.userId,
        });
        return {
            message: "We couldn't send this to Notion right now.",
            status: "ERROR",
        };
    }
}
