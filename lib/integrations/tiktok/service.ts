import "server-only";

import * as z from "zod";
import {
    importSavedItems,
    savedItemBaseSchema,
} from "@/lib/integrations/items";

export const tiktokSavedItemSchema = savedItemBaseSchema;

export const tiktokSavedBodySchema = z.object({
    items: z.array(tiktokSavedItemSchema),
    syncedAt: z.string().optional(),
});

export function importTiktokSaved(args: {
    items: z.infer<typeof tiktokSavedItemSchema>[];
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
