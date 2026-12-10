import { MIME_TYPES } from "@/lib/common/constants";
import { parsePublicHttpUrl } from "@/lib/common/security/ssrf-url";
import { resolveOembed } from "@/lib/preview/oembed";

const CACHE_CONTROL_HEADER =
    "public, max-age=60, s-maxage=300, stale-while-revalidate=60";
const JSON_CONTENT_TYPE = `${MIME_TYPES.json}; charset=utf-8`;
const MAX_TARGET_URL_LENGTH = 4096;
const LOOKUP_ERRORS = {
    aborted: { message: "Request aborted", status: 499 },
    invalid: { message: "Invalid oEmbed response", status: 502 },
    "not-found": { message: "oEmbed not available", status: 424 },
    unsupported: { message: "Unsupported oEmbed provider", status: 404 },
};

export async function GET(request: Request): Promise<Response> {
    const requestUrl = new URL(request.url);
    const targetUrl = await extractTargetUrl(
        requestUrl.searchParams.get("url")
    );
    if (!targetUrl) {
        return textResponse("Invalid URL", 400);
    }

    const result = await resolveOembed(targetUrl, request.signal);

    if (result.status !== "found") {
        const { message, status } = LOOKUP_ERRORS[result.status];
        return textResponse(message, status);
    }

    return Response.json(result.oembed, {
        headers: {
            "Cache-Control": CACHE_CONTROL_HEADER,
            "Content-Type": JSON_CONTENT_TYPE,
        },
    });
}

async function extractTargetUrl(rawValue: string | null): Promise<URL | null> {
    if (!rawValue || rawValue.length > MAX_TARGET_URL_LENGTH) {
        return null;
    }
    return await parsePublicHttpUrl(rawValue);
}

function textResponse(message: string, status: number): Response {
    return new Response(message, {
        headers: {
            "Content-Type": `${MIME_TYPES.text}; charset=utf-8`,
        },
        status,
    });
}
