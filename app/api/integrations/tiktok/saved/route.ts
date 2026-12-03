import {
    extensionIngestPreflight,
    runExtensionIngestImport,
} from "@/lib/integrations/extension/ingest/adapter";
import {
    importTiktokSaved,
    tiktokSavedBodySchema,
} from "@/lib/integrations/sources/tiktok/service";
import { scheduleSmartCollections } from "@/lib/session/collections/schedule";

export const OPTIONS = extensionIngestPreflight;

export function POST(request: Request) {
    return runExtensionIngestImport(request, {
        bodySchema: tiktokSavedBodySchema,
        genericError: "Failed to import items from TikTok",
        importFn: ({ body, userId }) =>
            importTiktokSaved({
                items: body.items,
                userId,
            }),
        onSmartCollectionItemIds: scheduleSmartCollections,
    });
}
