import {
    extensionIngestPreflight,
    runExtensionIngestImport,
} from "@/lib/integrations/extension/ingest/adapter";
import {
    importInstagramSaved,
    instagramSavedBodySchema,
} from "@/lib/integrations/sources/instagram/service";
import { scheduleSmartCollections } from "@/lib/session/collections/schedule";

export const OPTIONS = extensionIngestPreflight;

export function POST(request: Request) {
    return runExtensionIngestImport(request, {
        bodySchema: instagramSavedBodySchema,
        genericError: "Failed to import items from Instagram",
        importFn: ({ body, userId }) =>
            importInstagramSaved({
                items: body.items,
                userId,
            }),
        onSmartCollectionItemIds: scheduleSmartCollections,
    });
}
