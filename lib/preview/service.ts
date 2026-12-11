import "server-only";

import { Parser } from "htmlparser2";
import { MIME_TYPES, USER_AGENT } from "@/lib/common/constants";
import { createLogger } from "@/lib/common/logs/console/logger";
import { fetchPublicRedirect } from "@/lib/common/security/fetch";
import { isHttpUrl, parseStandaloneUrl, tryParseUrl } from "@/lib/common/url";
import type { PreviewMetadata } from "./metadata";
import { parsePreviewMetadata } from "./metadata";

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
 * only when the head has no usable image hint, so body fallbacks still work.
 * A later read failure can keep metadata from the completed head. Returns
 * null when the request is blocked, rejected, or fails before usable
 * metadata is available — it never throws.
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
    const base = tryParseUrl(baseUrl);
    const reader = response.body?.getReader();
    if (!reader) {
        return parsePreviewMetadata("", base).metadata;
    }

    let headEndIndex: number | undefined;
    function stopAtHeadEnd(index: number) {
        headEndIndex = index;
        parser.pause();
    }

    const parser = new Parser(
        {
            onclosetag(name, isImplied) {
                if (name === "head" && !isImplied) {
                    stopAtHeadEnd(parser.endIndex + 1);
                }
            },
            onopentag(name) {
                if (name === "body") {
                    stopAtHeadEnd(parser.startIndex);
                }
            },
        },
        { decodeEntities: false }
    );

    const decoder = new TextDecoder();
    let bytesRead = 0;
    let html = "";
    let head: ReturnType<typeof parsePreviewMetadata> | undefined;
    try {
        while (bytesRead < HEAD_SCAN_MAX_BYTES) {
            let read: Awaited<ReturnType<typeof reader.read>>;
            try {
                read = await reader.read();
            } catch (error) {
                if (!head?.hasPageMetadata) {
                    throw error;
                }
                log.debug("Using head metadata after body read failed", {
                    bytesRead,
                });
                return head.metadata;
            }

            if (read.done) {
                html += decoder.decode();
                break;
            }

            const remainingBytes = HEAD_SCAN_MAX_BYTES - bytesRead;
            const bytes =
                read.value.byteLength <= remainingBytes
                    ? read.value
                    : read.value.subarray(0, remainingBytes);
            bytesRead += bytes.byteLength;
            const chunk = decoder.decode(bytes, { stream: true });
            if (!chunk) {
                continue;
            }

            html += chunk;
            if (head) {
                continue;
            }

            parser.write(chunk);
            if (headEndIndex !== undefined) {
                head = parsePreviewMetadata(html.slice(0, headEndIndex), base);
                if (
                    head.hasExplicitImage &&
                    head.metadata.images.some(isHttpUrl)
                ) {
                    return head.metadata;
                }
            }
        }

        return head && headEndIndex === html.length
            ? head.metadata
            : parsePreviewMetadata(html, base).metadata;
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
