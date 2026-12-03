import { createLogger } from "@/lib/common/logs/console/logger";
import {
    extensionIngestPreflight,
    parseExtensionIngestRequest,
} from "@/lib/integrations/extension/ingest/adapter";
import {
    chromeBookmarkSyncBodySchema,
    importChromeBookmarks,
} from "@/lib/integrations/sources/chrome/service";
import { scheduleSmartCollections } from "@/lib/session/collections/schedule";

const log = createLogger("api:sync:chrome-bookmarks");

const MISSING_SCHEMA_HINTS = ["postedAt"];

function isMissingSchemaError(error: unknown): boolean {
    if (!(error instanceof Error)) {
        return false;
    }
    return MISSING_SCHEMA_HINTS.some((hint) => error.message.includes(hint));
}

export const OPTIONS = extensionIngestPreflight;

export async function POST(request: Request) {
    const parsed = await parseExtensionIngestRequest(
        request,
        chromeBookmarkSyncBodySchema
    );
    if (parsed instanceof Response) {
        return parsed;
    }
    const { body, cors, userId } = parsed;

    try {
        const result = await importChromeBookmarks(userId, body);
        const { smartCollectionItemIds, ...syncResult } = result;
        scheduleSmartCollections(userId, smartCollectionItemIds);

        return Response.json({ ok: true, ...syncResult }, { headers: cors });
    } catch (error) {
        log.error("Chrome bookmark sync failed", { error, userId });

        let message: string;
        if (isMissingSchemaError(error)) {
            message =
                "Chrome bookmark sync requires the latest database migrations. Run Prisma migrations, then try again.";
        } else if (error instanceof Error) {
            message = error.message;
        } else {
            message = "Unknown Chrome sync error";
        }

        return Response.json(
            { error: message },
            { headers: cors, status: 500 }
        );
    }
}
