import "server-only";

import * as z from "zod";
import { parseDate } from "@/lib/common/date";
import type { ArtifactImportInput } from "@/lib/integrations/import";
import { importArtifactLinks } from "@/lib/integrations/import";
import type { Prisma } from "@/prisma/client/client";

/**
 * Base Zod schema for an item saved in an external source and posted to
 * Cache (TikTok favorites, Instagram saves, etc.).
 *
 * Every provider shares this shape and composes it (or extends it) into
 * the body schema it validates, adding provider-specific refinements.
 */
export const savedItemBaseSchema = z.object({
    caption: z.string().optional(),
    postedAt: z.string().optional(),
    sourceMetadata: z.record(z.string(), z.json()).nullable().optional(),
    url: z.string(),
});

/**
 * The shape every provider item shares.
 *
 * It follows {@link savedItemBaseSchema} so the two cannot drift apart. Only
 * the metadata field differs: Prisma takes its own JSON input type.
 */
export type SavedItemInput = Omit<
    z.infer<typeof savedItemBaseSchema>,
    "sourceMetadata"
> & {
    sourceMetadata?: Prisma.InputJsonObject | null;
};

export async function importSavedItems<TItem extends SavedItemInput>(args: {
    items: TItem[];
    userId: string;
}): Promise<{
    received: number;
    smartCollectionItemIds: string[];
    upserted: number;
}> {
    const result = await importArtifactLinks({
        items: args.items.map(
            (item): ArtifactImportInput => ({
                caption: item.caption,
                postedAt: parseDate(item.postedAt),
                sourceMetadata: item.sourceMetadata,
                url: item.url,
            })
        ),
        userId: args.userId,
    });

    return {
        received: args.items.length,
        smartCollectionItemIds: result.smartCollectionItemIds,
        upserted: result.importedCount,
    };
}
