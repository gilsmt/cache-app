import "server-only";

import * as z from "zod";
import { TaggedError } from "@/lib/common/error";
import { readResponseJson } from "@/lib/common/http";
import { fetchWithTimeout } from "@/lib/common/timeout";
import { IntegrationApiError } from "@/lib/integrations/error";

const NOTION_API_BASE_URL = "https://api.notion.com/v1";
const NOTION_API_TIMEOUT_MS = 30_000;

export const NOTION_API_VERSION = "2026-03-11";

const NotionApiErrorSchema = z.object({
    code: z.string().optional(),
    message: z.string().optional(),
});

const NotionCreatePageResponseSchema = z.object({
    url: z.url(),
});

export interface NotionCreatedPage {
    pageUrl: string;
}

function parseNotionApiError(
    payload: unknown,
    status: number,
    operation: string
): IntegrationApiError {
    const parsed = NotionApiErrorSchema.safeParse(payload);
    const message =
        parsed.data?.message ||
        `Notion API request failed with status ${status}.`;

    return new IntegrationApiError({
        cause: payload,
        integrationId: "notion",
        message,
        operation,
        status,
    });
}

export const NotionSendUnconfirmedError = TaggedError.create(
    "NotionSendUnconfirmedError",
    z.object({
        message: z.string(),
        status: z.number().optional(),
    })
);

export async function createNotionMarkdownPage(args: {
    accessToken: string;
    markdown: string;
    title: string;
}): Promise<NotionCreatedPage> {
    const body = JSON.stringify({
        markdown: args.markdown,
        properties: {
            title: { title: [{ text: { content: args.title } }] },
        },
    });
    let response: Response;
    try {
        response = await fetchWithTimeout(
            `${NOTION_API_BASE_URL}/pages`,
            {
                body,
                cache: "no-store",
                headers: {
                    Accept: "application/json",
                    Authorization: `Bearer ${args.accessToken}`,
                    "Content-Type": "application/json",
                    "Notion-Version": NOTION_API_VERSION,
                },
                method: "POST",
            },
            NOTION_API_TIMEOUT_MS
        );
    } catch (error) {
        throw new NotionSendUnconfirmedError(
            { message: "No response received for Notion page creation." },
            { cause: error }
        );
    }

    const payload = await readResponseJson(response).catch(() => null);
    if (!response.ok) {
        if (response.status === 408 || response.status >= 500) {
            throw new NotionSendUnconfirmedError({
                message: "Notion did not confirm page creation.",
                status: response.status,
            });
        }
        throw parseNotionApiError(
            payload,
            response.status,
            "createNotionMarkdownPage"
        );
    }

    const parsed = NotionCreatePageResponseSchema.safeParse(payload);
    if (!parsed.success) {
        throw new NotionSendUnconfirmedError({
            message: "Notion did not return a usable page URL.",
            status: response.status,
        });
    }

    return {
        pageUrl: parsed.data.url,
    };
}
