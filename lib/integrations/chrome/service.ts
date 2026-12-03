import "server-only";

import * as z from "zod";
import { parseDate } from "@/lib/common/date";
import type { ArtifactImportInput } from "@/lib/integrations/import";
import { importArtifactLinks } from "@/lib/integrations/import";

export const chromeBookmarkSyncBodySchema = z.object({
    events: z
        .array(
            z.object({
                bookmark: z
                    .object({
                        dateAdded: z.number().int().nonnegative().optional(),
                        kind: z.string().optional(),
                        title: z.string().optional(),
                        url: z.string().optional(),
                    })
                    .optional(),
                type: z.enum(["delete", "import_complete", "move", "upsert"]),
            })
        )
        .min(1),
});

export type ChromeBookmarkSyncBody = z.infer<
    typeof chromeBookmarkSyncBodySchema
>;

export async function importChromeBookmarks(
    userId: string,
    body: ChromeBookmarkSyncBody
) {
    const items: ArtifactImportInput[] = [];
    for (const { bookmark, type } of body.events) {
        if (
            type !== "upsert" ||
            !bookmark?.url ||
            (bookmark.kind !== undefined && bookmark.kind !== "bookmark")
        ) {
            continue;
        }
        items.push({
            caption: bookmark.title,
            postedAt:
                bookmark.dateAdded === undefined
                    ? null
                    : parseDate(new Date(bookmark.dateAdded)),
            sourceMetadata: { integrationImported: true },
            url: bookmark.url,
        });
    }
    const result = await importArtifactLinks({ items, userId });

    return {
        processed: body.events.length,
        imported: result.importedCount,
        smartCollectionItemIds: result.smartCollectionItemIds,
    };
}
