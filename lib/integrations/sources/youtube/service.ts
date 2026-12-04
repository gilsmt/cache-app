import "server-only";

import * as z from "zod";
import { importArtifactLinks } from "@/lib/artifacts/import";
import { parseDate } from "@/lib/common/date";
import { createLogger } from "@/lib/common/logs/console/logger";

const log = createLogger("integrations:youtube");

const optionalStringField = z
    .string()
    .transform((value) => value.trim())
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined));

const optionalUrlField = optionalStringField.pipe(z.url().optional());

export const youtubeWatchLaterItemSchema = z.object({
    availability: optionalStringField,
    channelId: optionalStringField,
    channelName: optionalStringField,
    duration: optionalStringField,
    playlistItemId: optionalStringField,
    position: z.number().int().nonnegative().optional(),
    publishedAt: optionalStringField,
    title: optionalStringField,
    videoId: z.string().min(1),
    videoUrl: optionalUrlField,
});

export const youtubeWatchLaterBodySchema = z.object({
    items: z.array(youtubeWatchLaterItemSchema),
});

export interface YoutubeWatchLaterItemInput {
    availability?: string;
    channelId?: string;
    channelName?: string;
    duration?: string;
    playlistItemId?: string;
    position?: number;
    publishedAt?: string;
    title?: string;
    videoId: string;
    videoUrl?: string;
}

export async function importYoutubeWatchLaterSnapshot(args: {
    items: YoutubeWatchLaterItemInput[];
    userId: string;
}) {
    const { items, userId } = args;

    const span = log.time("import-watch-later-snapshot", { userId });

    try {
        const { createdItemIds, importedCount, skippedCount } =
            await importArtifactLinks({
                items: items.map((item) => ({
                    caption: item.title ?? null,
                    postedAt: parseDate(item.publishedAt),
                    sourceMetadata: {
                        integrationImported: true,
                        youtube: {
                            availability: item.availability ?? null,
                            channelId: item.channelId ?? null,
                            channelName: item.channelName ?? null,
                            duration: item.duration ?? null,
                            isLive: item.availability === "live",
                            isUpcoming: item.availability === "upcoming",
                            playlistItemId: item.playlistItemId ?? null,
                            position: item.position ?? null,
                            videoId: item.videoId,
                        },
                    },
                    url:
                        item.videoUrl ??
                        `https://www.youtube.com/watch?v=${encodeURIComponent(item.videoId)}`,
                })),
                userId,
            });

        log.info("Successfully imported YouTube watch later snapshot", {
            importedCount,
            userId,
        });

        return {
            importedCount,
            skippedCount,
            smartCollectionItemIds: createdItemIds,
        };
    } catch (error) {
        log.error("Failed to import YouTube watch later snapshot", {
            error,
            userId,
        });
        throw error;
    } finally {
        span.stop();
    }
}
