import "server-only";

import * as z from "zod";
import { isAbortError } from "@/lib/common/abort";
import { parseDate } from "@/lib/common/date";
import { readResponseJson } from "@/lib/common/http";
import { fetchWithTimeout } from "@/lib/common/timeout";
import { IntegrationApiError } from "@/lib/integrations/error";

const PINTEREST_API_BASE_URL = "https://api.pinterest.com/v5";
const PINTEREST_API_TIMEOUT_MS = 30_000;
const PINTEREST_PAGE_SIZE = 100;
const MAX_BOARD_PAGES = 20;
const MAX_PIN_PAGES_PER_BOARD = 20;

export interface PinterestBoardSummary {
    id: string;
    name: string | null;
    updatedAt: Date | null;
}

export interface PinterestImportablePin {
    caption: string | null;
    postedAt: Date | null;
    url: string;
}

const PinterestApiErrorSchema = z.object({
    error: z
        .object({
            message: z.string().optional(),
        })
        .optional(),
    message: z.string().optional(),
});

const PinterestPaginatedResponseSchema = z.object({
    bookmark: z.string().nullish(),
    items: z.array(z.unknown()).optional(),
});

const PinterestBoardSchema = z.object({
    created_at: z.string().nullish(),
    id: z.string(),
    name: z.string().nullish(),
    updated_at: z.string().nullish(),
});

const PinterestPinSchema = z.object({
    created_at: z.string().nullish(),
    description: z.string().nullish(),
    id: z.string(),
    link: z.string().nullish(),
    original_link: z.string().nullish(),
    title: z.string().nullish(),
    updated_at: z.string().nullish(),
});

function parsePinterestApiError(
    payload: unknown,
    status: number
): IntegrationApiError {
    const parsed = PinterestApiErrorSchema.safeParse(payload);
    const message =
        parsed.data?.message ||
        parsed.data?.error?.message ||
        `Pinterest API request failed with status ${status}.`;

    return new IntegrationApiError({
        integrationId: "pinterest",
        message,
        operation: "fetchPinterestPage",
        status,
    });
}

async function fetchPinterestPage(
    path: string,
    accessToken: string,
    searchParams: URLSearchParams
): Promise<{ bookmark: string | null; items: unknown[] }> {
    try {
        const response = await fetchWithTimeout(
            `${PINTEREST_API_BASE_URL}${path}?${searchParams.toString()}`,
            {
                cache: "no-store",
                headers: {
                    Accept: "application/json",
                    Authorization: `Bearer ${accessToken}`,
                },
            },
            PINTEREST_API_TIMEOUT_MS
        );

        const payload = await readResponseJson(response);
        if (!response.ok) {
            throw parsePinterestApiError(payload, response.status);
        }

        const parsed = PinterestPaginatedResponseSchema.safeParse(payload);
        return {
            bookmark: parsed.data?.bookmark ?? null,
            items: parsed.data?.items ?? [],
        };
    } catch (error) {
        if (isAbortError(error)) {
            throw new IntegrationApiError(
                {
                    integrationId: "pinterest",
                    message: "Pinterest took too long to respond.",
                    operation: "fetchPinterestPage",
                    status: 504,
                },
                { cause: error }
            );
        }
        throw error;
    }
}

async function listPinterestCollection(
    path: string,
    accessToken: string,
    maxPages: number
): Promise<{ items: unknown[]; truncated: boolean }> {
    const items: unknown[] = [];
    let bookmark: string | null = null;
    const seenBookmarks = new Set<string>();

    for (let page = 0; page < maxPages; page += 1) {
        const searchParams = new URLSearchParams({
            page_size: String(PINTEREST_PAGE_SIZE),
        });
        if (bookmark) {
            searchParams.set("bookmark", bookmark);
        }

        const payload = await fetchPinterestPage(
            path,
            accessToken,
            searchParams
        );
        items.push(...payload.items);

        bookmark = payload.bookmark;
        if (!bookmark) {
            return { items, truncated: false };
        }
        if (seenBookmarks.has(bookmark)) {
            return { items, truncated: true };
        }
        seenBookmarks.add(bookmark);
    }

    return { items, truncated: true };
}

function parseBoard(candidate: unknown): PinterestBoardSummary | null {
    const parsed = PinterestBoardSchema.safeParse(candidate);
    if (!parsed.success) {
        return null;
    }

    return {
        id: parsed.data.id,
        name: parsed.data.name ?? null,
        updatedAt:
            parseDate(parsed.data.updated_at) ??
            parseDate(parsed.data.created_at),
    };
}

function parsePin(
    candidate: unknown,
    boardName: string | null
): PinterestImportablePin | null {
    const parsed = PinterestPinSchema.safeParse(candidate);
    if (!parsed.success) {
        return null;
    }

    const record = parsed.data;
    const destinationUrl =
        record.link ||
        record.original_link ||
        `https://www.pinterest.com/pin/${record.id}/`;

    const captionBase = record.title || record.description || null;
    const caption =
        captionBase && boardName
            ? `${captionBase} • ${boardName}`
            : captionBase || boardName;

    return {
        caption: caption ?? null,
        postedAt: parseDate(record.created_at),
        url: destinationUrl,
    };
}

export async function listPinterestBoards(
    accessToken: string
): Promise<{ boards: PinterestBoardSummary[]; truncated: boolean }> {
    const { items: rawBoards, truncated } = await listPinterestCollection(
        "/boards",
        accessToken,
        MAX_BOARD_PAGES
    );
    const boards: PinterestBoardSummary[] = [];
    for (const rawBoard of rawBoards) {
        const board = parseBoard(rawBoard);
        if (board !== null) {
            boards.push(board);
        }
    }

    boards.sort((a, b) => {
        const left = a.updatedAt?.getTime() ?? 0;
        const right = b.updatedAt?.getTime() ?? 0;
        return right - left;
    });
    return { boards, truncated };
}

export async function listPinterestBoardPins(
    accessToken: string,
    board: PinterestBoardSummary
): Promise<{ pins: PinterestImportablePin[]; truncated: boolean }> {
    const { items: rawPins, truncated } = await listPinterestCollection(
        `/boards/${encodeURIComponent(board.id)}/pins`,
        accessToken,
        MAX_PIN_PAGES_PER_BOARD
    );
    const pins: PinterestImportablePin[] = [];
    for (const rawPin of rawPins) {
        const pin = parsePin(rawPin, board.name);
        if (pin !== null) {
            pins.push(pin);
        }
    }
    return { pins, truncated };
}
