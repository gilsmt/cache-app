import { sanitizeUrl } from "@braintree/sanitize-url";
import { FALLBACK_URL } from "@/lib/common/constants";
import { hasWindow } from "@/lib/common/environment";

const URL_WHITESPACE_RE = /\s/u;
const URL_ONLY_PROTOCOLS = new Set(["http:", "https:"]);
const SCHEME_PREFIX_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):/u;
const HOST_PORT_PREFIX_RE =
    /^(?:localhost|[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+)\.?:\d+(?:[/?#]|$)/iu;

/**
 * Returns a URL object, or null when the URL parser rejects the value.
 * Uses `URL.parse` when available to avoid exception handling on invalid
 * input. Falls back to the URL constructor on older runtimes.
 */
export function tryParseUrl(value: string, base?: string | URL): URL | null {
    const baseHref = typeof base === "string" ? base : base?.href;
    try {
        if (typeof URL !== "undefined" && typeof URL.parse === "function") {
            return URL.parse(value, baseHref);
        }
        return new URL(value, baseHref);
    } catch {
        return null;
    }
}

export const parseValidUrl = (url: string): URL | null => tryParseUrl(url);

export const normalizeURL = (link: string | null | undefined) => {
    if (typeof link !== "string") {
        return FALLBACK_URL;
    }
    const trimmed = link.trim();
    return trimmed ? sanitizeUrl(trimmed) : trimmed;
};

export function getSafeOrigin() {
    if (!hasWindow) {
        return null;
    }
    const origin = window.location.origin;
    return origin === "null" ? null : origin;
}

const toUrl = (link: string): URL | null => {
    const trimmed = link.trim();
    if (!trimmed) {
        return null;
    }

    if (trimmed.startsWith("/")) {
        const origin = getSafeOrigin();
        if (typeof origin !== "string") {
            return null;
        }
        return tryParseUrl(`${origin}${trimmed}`);
    }

    const schemeName = SCHEME_PREFIX_RE.exec(trimmed)?.[1]?.toLowerCase();
    if (schemeName === "http" || schemeName === "https") {
        return tryParseUrl(normalizeURL(trimmed));
    }
    if (schemeName !== undefined && !HOST_PORT_PREFIX_RE.test(trimmed)) {
        return null;
    }

    return tryParseUrl(normalizeURL(`https://${trimmed}`));
};

export const toValidUrl = (link: string): string =>
    toUrl(link)?.href ?? FALLBACK_URL;

export const parseStandaloneUrl = (input: string): URL | null => {
    const trimmedInput = input.trim();

    if (trimmedInput.length === 0 || URL_WHITESPACE_RE.test(trimmedInput)) {
        return null;
    }

    const url = toUrl(trimmedInput);
    if (!(url && URL_ONLY_PROTOCOLS.has(url.protocol))) {
        return null;
    }

    return url;
};

const WWW_REG = /^www\./iu;

function stripWwwPrefix(host: string): string {
    return host.replace(WWW_REG, "");
}

export const parseDisplayUrl = (url: string): string => {
    const parsed = tryParseUrl(url);
    if (!parsed) {
        return url;
    }
    return stripWwwPrefix(parsed.hostname) || parsed.hostname;
};

export function isHttpUrl(value: string | null | undefined): value is string {
    if (!value) {
        return false;
    }
    const parsed = tryParseUrl(value);
    return parsed?.protocol === "http:" || parsed?.protocol === "https:";
}

export function normalizePathname(pathname: string): string {
    if (pathname.length > 1 && pathname.endsWith("/")) {
        return pathname.slice(0, -1);
    }
    return pathname || "/";
}

const TRACKING_QUERY_PARAMS = new Set([
    "_ga",
    "_gl",
    "fbclid",
    "gbraid",
    "gclid",
    "igshid",
    "mc_cid",
    "mc_eid",
    "mkt_tok",
    "msclkid",
    // bare `ref` is often content-bearing; only strip known tracking variants
    "ref_src",
    "ref_url",
    "si",
    "spm",
    "twclid",
    "vero_id",
    "wbraid",
    "wickedid",
    "yclid",
    "ysclid",
]);

function isTrackingQueryParam(name: string): boolean {
    const lower = name.toLowerCase();
    if (TRACKING_QUERY_PARAMS.has(lower)) {
        return true;
    }
    return (
        lower.startsWith("utm_") ||
        lower.startsWith("mtm_") ||
        lower.startsWith("pk_")
    );
}

/**
 * Stable content key for “same link” matching across sources.
 * Drops scheme, `www.`, trailing slash, and common tracking params.
 * Preserves fragment destinations when requested.
 * Returns null when the input is not an http(s) URL.
 */
export function canonicalLinkUrl(
    url: string | null | undefined,
    { includeFragment = false }: { includeFragment?: boolean } = {}
): string | null {
    if (typeof url !== "string") {
        return null;
    }

    const trimmed = url.trim();
    if (!trimmed) {
        return null;
    }

    const parsed = tryParseUrl(trimmed);
    if (!parsed) {
        return null;
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return null;
    }

    let host = stripWwwPrefix(parsed.hostname.toLowerCase());
    if (!host) {
        return null;
    }

    if (parsed.port) {
        const isDefaultPort =
            (parsed.protocol === "http:" && parsed.port === "80") ||
            (parsed.protocol === "https:" && parsed.port === "443");
        if (!isDefaultPort) {
            host = `${host}:${parsed.port}`;
        }
    }

    const pathname = normalizePathname(parsed.pathname || "/");

    const keptParams = [...parsed.searchParams.entries()]
        .filter(([name]) => !isTrackingQueryParam(name))
        .sort(([aName, aValue], [bName, bValue]) => {
            if (aName < bName) {
                return -1;
            }
            if (aName > bName) {
                return 1;
            }
            if (aValue < bValue) {
                return -1;
            }
            return aValue > bValue ? 1 : 0;
        });

    let canonical = `${host}${pathname}`;
    if (keptParams.length > 0) {
        const query = new URLSearchParams(keptParams).toString();
        canonical = `${canonical}?${query}`;
    }

    return includeFragment ? `${canonical}${parsed.hash}` : canonical;
}

export function openExternalUrl(url: string) {
    if (!hasWindow) {
        return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
}
