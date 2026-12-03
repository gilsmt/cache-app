import "server-only";

import * as z from "zod";
import {
    importSavedItems,
    savedItemBaseSchema,
} from "@/lib/integrations/items";

export const instagramSavedItemSchema = savedItemBaseSchema;

export const instagramSavedBodySchema = z.object({
    items: z.array(instagramSavedItemSchema),
    syncedAt: z.string().optional(),
});

export function importInstagramSaved(args: {
    items: z.infer<typeof instagramSavedItemSchema>[];
    userId: string;
}) {
    return importSavedItems({
        items: args.items.map((item) => ({
            ...item,
            sourceMetadata: {
                ...item.sourceMetadata,
                integrationImported: true,
            },
        })),
        userId: args.userId,
    });
}
