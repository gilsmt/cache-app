import { createLogger } from "@/lib/common/logs/console/logger";
import { ExtensionClipError } from "@/lib/integrations/extension/clip/error";
import { ExtensionClipBodySchema } from "@/lib/integrations/extension/clip/schema";
import { clipPageFromExtension } from "@/lib/integrations/extension/clip/service";
import {
    extensionIngestPreflight,
    parseExtensionIngestRequest,
} from "@/lib/integrations/extension/ingest/adapter";
import { scheduleSmartCollections } from "@/lib/session/collections/schedule";

const log = createLogger("api:integrations:extension:clip");

export const OPTIONS = extensionIngestPreflight;

export async function POST(request: Request) {
    const parsed = await parseExtensionIngestRequest(
        request,
        ExtensionClipBodySchema
    );
    if (parsed instanceof Response) {
        return parsed;
    }
    const { body, cors, userId } = parsed;

    try {
        const result = await clipPageFromExtension({ body, userId });
        const { smartCollectionItemIds, ...response } = result;
        scheduleSmartCollections(userId, smartCollectionItemIds);

        return Response.json({ ok: true, ...response }, { headers: cors });
    } catch (error) {
        if (ExtensionClipError.isInstance(error)) {
            const status =
                error.data.code === "invalid_url" ||
                error.data.code === "invalid_collections"
                    ? 400
                    : 409;
            return Response.json(
                { error: error.data.message },
                { headers: cors, status }
            );
        }

        log.error("Extension clip failed", { error, userId });
        return Response.json(
            {
                error:
                    error instanceof Error
                        ? error.message
                        : "Failed to clip page",
            },
            { headers: cors, status: 500 }
        );
    }
}
