import "server-only";

import { Parser } from "htmlparser2";
import { MIME_TYPES, USER_AGENT } from "@/lib/common/constants";
import { createLogger } from "@/lib/common/logs/console/logger";
import { fetchPublicRedirect } from "@/lib/common/security/fetch";
import { isHttpUrl, parseStandaloneUrl } from "@/lib/common/url";
import type { PreviewMetadata } from "./metadata";
import { extractPreviewMetadata } from "./metadata";

const log = createLogger("artifact:preview");

const HEAD_SCAN_MAX_BYTES = 512_000;
const LINK_FAVICON_FETCH_TIMEOUT_MS = 5000;
const LINK_FAVICON_MAX_URL_LENGTH = 4096;
const MAX_REDIRECTS = 3;
const LINK_PREVIEW_ACCEPT_HEADER = "text/html,application/xhtml+xml";

export interface LinkPreviewResult extends PreviewMetadata {
    url: string;
}

/**
 * Fetches a URL and extracts its OpenGraph metadata using the same SSRF-safe
 * redirect walk the preview route uses. The body is read only through
 * `</head>`/`<body>` (most metadata lives in the head); the download resumes
 * only when the head produced no preview image, so the body's img fallbacks
 * still work. Returns null when the request is blocked, redirected too far,
 * non-2xx, non-HTML, or fails mid-read — it never throws.
 */
export async function fetchLinkPreview(
    url: string,
    options: { timeoutMs: number }
): Promise<LinkPreviewResult | null> {
    try {
        const result = await fetchPublicRedirect(url, {
            headers: {
                Accept: LINK_PREVIEW_ACCEPT_HEADER,
                "User-Agent": USER_AGENT,
            },
            maxRedirects: MAX_REDIRECTS,
            method: "GET",
            timeoutMs: options.timeoutMs,
        });
        if (result.status !== "response") {
            return null;
        }
        const { response } = result;

        if (response.status < 200 || response.status >= 300) {
            log.debug("Rejected link preview status", {
                status: response.status,
                url,
            });
            await discardResponseBody(response);
            return null;
        }
        const contentType = response.headers.get("content-type") ?? "";
        if (!isHtmlPreviewContentType(contentType)) {
            log.debug("Rejected link preview content type", {
                contentType,
                url,
            });
            await discardResponseBody(response);
            return null;
        }

        const baseUrl = response.url || url;
        const metadata = await readPreviewMetadata(response, baseUrl);
        return { url: baseUrl, ...metadata };
    } catch {
        log.debug("Link preview fetch failed", { url });
        return null;
    }
}

export function fetchLinkFavicons(
    urls: readonly string[]
): Promise<Array<string | null>> {
    const requests = new Map<string, Promise<string | null>>();
    return Promise.all(
        urls.map((url) => {
            const target = parseStandaloneUrl(url);
            if (!target) {
                return null;
            }

            // Fragments never reach the server. Keep paths and queries distinct.
            target.hash = "";
            const key = target.href;
            const pending = requests.get(key);
            if (pending) {
                return pending;
            }

            const request = fetchLinkFavicon(key);
            requests.set(key, request);
            return request;
        })
    );
}

async function fetchLinkFavicon(url: string): Promise<string | null> {
    const preview = await fetchLinkPreview(url, {
        timeoutMs: LINK_FAVICON_FETCH_TIMEOUT_MS,
    });
    return (
        preview?.favicons.find(
            (faviconUrl) =>
                faviconUrl.length <= LINK_FAVICON_MAX_URL_LENGTH &&
                isHttpUrl(faviconUrl)
        ) ?? null
    );
}

function isHtmlPreviewContentType(contentType: string): boolean {
    const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
    return mime === MIME_TYPES.html || mime === MIME_TYPES.xhtml;
}

async function readPreviewMetadata(
    response: Response,
    baseUrl: string
): Promise<PreviewMetadata> {
    const reader = response.body?.getReader();
    if (!reader) {
        return extractPreviewMetadata("", baseUrl);
    }

    let headEnded = false;
    function stopAtHeadEnd() {
        headEnded = true;
        parser.pause();
    }

    const parser = new Parser(
        {
            onclosetag(name) {
                if (name === "head") {
                    stopAtHeadEnd();
                }
            },
            onopentag(name) {
                if (name === "body") {
                    stopAtHeadEnd();
                }
            },
        },
        { decodeEntities: false }
    );

    const decoder = new TextDecoder();
    let bytesRead = 0;
    let html = "";
    let metadata: PreviewMetadata | undefined;
    try {
        while (bytesRead < HEAD_SCAN_MAX_BYTES) {
            const { done, value } = await reader.read();
            if (!done) {
                bytesRead += value.byteLength;
                if (bytesRead > HEAD_SCAN_MAX_BYTES) {
                    break;
                }
            }

            const chunk = decoder.decode(value, { stream: !done });
            if (chunk) {
                html += chunk;
                metadata = undefined;
            }
            if (done) {
                break;
            }
            if (headEnded) {
                continue;
            }

            // Pause only the boundary detector. Metadata still sees the entire
            // chunk, including any body image delivered alongside </head>.
            parser.write(chunk);
            if (headEnded) {
                metadata = extractPreviewMetadata(html, baseUrl);
                if (metadata.images.length > 0) {
                    return metadata;
                }
            }
        }

        // At EOF or the byte limit, reuse the head if no text followed it.
        return metadata ?? extractPreviewMetadata(html, baseUrl);
    } finally {
        await discardReader(reader);
    }
}

async function discardReader(
    reader: ReadableStreamDefaultReader<Uint8Array>
): Promise<void> {
    try {
        await reader
            .cancel("Link preview scan complete.")
            .catch(() => undefined);
    } finally {
        try {
            reader.releaseLock();
        } catch {
            // Reader already released or the stream errored.
        }
    }
}

async function discardResponseBody(response: Response): Promise<void> {
    await response.body?.cancel().catch(() => undefined);
}
