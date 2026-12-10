import "server-only";

import { importArtifactLinks } from "@/lib/artifacts/import";
import { mapConcurrent } from "@/lib/common/array";
import {
    ITEM_KIND_LINK,
    PRISMA_UNIQUE_CONSTRAINT_ERROR,
} from "@/lib/common/constants";
import { getErrorMessage } from "@/lib/common/error";
import { createLogger } from "@/lib/common/logs/console/logger";
import { tryParseUrl } from "@/lib/common/url";
import { prisma } from "@/prisma";
import { Prisma } from "@/prisma/client/client";
import { RssFeedError } from "./error";
import { parseFeed } from "./parser";

const log = createLogger("integrations:rss");

const REFRESH_MIN_INTERVAL_MS = 15 * 60 * 1000;
const IMPORT_TIMEOUT_MS = 30_000;
const TRAILING_SLASH_RE = /\/+$/u;

function normalizeFeedUrl(url: string): string {
    const trimmed = url.trim();
    const parsed = tryParseUrl(trimmed);
    if (!parsed) {
        return trimmed.toLowerCase().replace(TRAILING_SLASH_RE, "");
    }
    parsed.protocol = parsed.protocol.toLowerCase();
    parsed.hostname = parsed.hostname.toLowerCase();
    parsed.hash = "";
    return parsed.href.replace(TRAILING_SLASH_RE, "");
}

export async function addRssFeed(args: {
    feedUrl: string;
    userId: string;
}): Promise<string> {
    const feedUrl = args.feedUrl.trim();
    const urlKey = normalizeFeedUrl(feedUrl);

    const feed = await prisma.rssFeed
        .create({
            data: {
                feedUrl,
                urlKey,
                userId: args.userId,
            },
        })
        .catch((error: unknown) => {
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === PRISMA_UNIQUE_CONSTRAINT_ERROR
            ) {
                throw new RssFeedError({
                    kind: "already_exists",
                    message: "You've already added this feed.",
                });
            }
            throw error;
        });

    log.info("Feed added", { feedId: feed.id, url: feedUrl });

    try {
        await fetchAndImportFeed(feed, new Date(), args.userId);
    } catch (error) {
        const message = getErrorMessage(error, "Failed to fetch feed.");
        await prisma.rssFeed.updateMany({
            data: { lastError: message },
            where: { id: feed.id, lastFetchedAt: null, userId: args.userId },
        });
        log.warn("Initial feed fetch failed", { error, feedId: feed.id });
    }

    return feed.id;
}

export async function removeRssFeed(args: {
    feedId: string;
    userId: string;
}): Promise<void> {
    await prisma.rssFeed.deleteMany({
        where: { id: args.feedId, userId: args.userId },
    });

    log.info("Feed removed", { feedId: args.feedId });
}

export function listRssFeeds(args: { userId: string }) {
    return prisma.rssFeed.findMany({
        orderBy: { createdAt: "desc" },
        select: {
            createdAt: true,
            description: true,
            feedUrl: true,
            id: true,
            lastError: true,
            lastFetchedAt: true,
            siteUrl: true,
            title: true,
            updatedAt: true,
        },
        where: { userId: args.userId },
    });
}

async function fetchAndImportFeed(
    feed: {
        description: string | null;
        feedUrl: string;
        id: string;
        siteUrl: string | null;
        title: string | null;
    },
    now: Date,
    userId: string
): Promise<number | null> {
    const parsed = await parseFeed(feed.feedUrl);

    const items: Array<{
        caption: string | null;
        kind: "link";
        postedAt: Date | null;
        sourceMetadata: Prisma.InputJsonObject;
        url: string;
    }> = [];

    for (const item of parsed.items) {
        if (!item.link) {
            continue;
        }

        items.push({
            caption: item.title ?? null,
            kind: ITEM_KIND_LINK,
            postedAt: item.isoDate ? new Date(item.isoDate) : null,
            sourceMetadata: {
                author: item.creator ?? null,
                categories: item.categories ?? [],
            } satisfies Prisma.InputJsonObject,
            url: item.link,
        });
    }

    const importedCount = await prisma.$transaction(
        async (tx) => {
            const { count } = await tx.rssFeed.updateMany({
                data: {
                    description: parsed.description ?? feed.description,
                    lastError: null,
                    lastFetchedAt: now,
                    siteUrl: parsed.link ?? feed.siteUrl,
                    title: parsed.title ?? feed.title,
                },
                where: buildDueFeedFilter(feed.id, userId, now),
            });
            if (count === 0) {
                return null;
            }

            return (await importArtifactLinks({ items, tx, userId }))
                .importedCount;
        },
        { timeout: IMPORT_TIMEOUT_MS }
    );
    if (importedCount === null) {
        return null;
    }

    log.info("Feed fetched and imported", { feedId: feed.id, importedCount });
    return importedCount;
}

export interface RssFeedRefreshResult {
    errors: Array<{ feedId: string; error: string }>;
    importedCount: number;
    refreshedFeedIds: string[];
    skippedFeedIds: string[];
}

export async function refreshFeedsForUser(args: {
    now: Date;
    userId: string;
}): Promise<RssFeedRefreshResult> {
    const feeds = await prisma.rssFeed.findMany({
        where: { userId: args.userId },
    });

    const results = await mapConcurrent(
        feeds,
        async (
            feed
        ): Promise<
            | { kind: "refreshed"; feedId: string; importedCount?: number }
            | { kind: "error"; error: string; feedId: string }
            | { kind: "skipped"; feedId: string }
        > => {
            if (
                feed.lastFetchedAt &&
                args.now.getTime() - feed.lastFetchedAt.getTime() <
                    REFRESH_MIN_INTERVAL_MS
            ) {
                return { feedId: feed.id, kind: "skipped" };
            }

            try {
                const importedCount = await fetchAndImportFeed(
                    feed,
                    args.now,
                    args.userId
                );
                if (importedCount === null) {
                    return { feedId: feed.id, kind: "skipped" };
                }
                return {
                    feedId: feed.id,
                    importedCount,
                    kind: "refreshed",
                };
            } catch (error) {
                const message = getErrorMessage(error, "Failed to fetch feed.");

                const { count } = await prisma.rssFeed.updateMany({
                    data: { lastError: message },
                    where: buildDueFeedFilter(feed.id, args.userId, args.now),
                });
                if (count === 0) {
                    return { feedId: feed.id, kind: "skipped" };
                }

                log.error("Feed refresh failed", {
                    error,
                    feedId: feed.id,
                });

                return {
                    error: message,
                    feedId: feed.id,
                    kind: "error",
                };
            }
        },
        3
    );

    const refreshedFeedIds: string[] = [];
    const errors: Array<{ feedId: string; error: string }> = [];
    const skippedFeedIds: string[] = [];
    let importedCount = 0;

    for (const result of results) {
        if (result.kind === "refreshed") {
            refreshedFeedIds.push(result.feedId);
            importedCount += result.importedCount ?? 0;
        } else if (result.kind === "skipped") {
            skippedFeedIds.push(result.feedId);
        } else {
            errors.push({
                error: result.error,
                feedId: result.feedId,
            });
        }
    }

    return {
        errors,
        importedCount,
        refreshedFeedIds,
        skippedFeedIds,
    };
}

function buildDueFeedFilter(
    feedId: string,
    userId: string,
    now: Date
): Prisma.RssFeedWhereInput {
    return {
        id: feedId,
        OR: [
            { lastFetchedAt: null },
            {
                lastFetchedAt: {
                    lte: new Date(now.getTime() - REFRESH_MIN_INTERVAL_MS),
                },
            },
        ],
        userId,
    };
}
