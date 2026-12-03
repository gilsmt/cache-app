import {
    extensionIngestPreflight,
    runExtensionIngestImport,
} from "@/lib/integrations/extension/ingest/adapter";
import {
    importYoutubeWatchLaterSnapshot,
    youtubeWatchLaterBodySchema,
} from "@/lib/integrations/sources/youtube/service";
import { scheduleSmartCollections } from "@/lib/session/collections/schedule";

export const OPTIONS = extensionIngestPreflight;

export function POST(request: Request) {
    return runExtensionIngestImport(request, {
        bodySchema: youtubeWatchLaterBodySchema,
        genericError: "Failed to import YouTube Watch Later snapshot",
        importFn: ({ body, userId }) =>
            importYoutubeWatchLaterSnapshot({
                ...body,
                userId,
            }),
        onSmartCollectionItemIds: scheduleSmartCollections,
        response: ({ body, result }) => ({
            ...result,
            received: body.items.length,
        }),
    });
}
