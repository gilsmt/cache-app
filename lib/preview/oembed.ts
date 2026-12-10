import * as z from "zod";
import { abortAfter, abortAfterAny, isAbortError } from "@/lib/common/abort";
import { MIME_TYPES } from "@/lib/common/constants";
import { createLogger } from "@/lib/common/logs/console/logger";
import { tryParseUrl } from "@/lib/common/url";

const OEMBED_TIMEOUT_MS = 5000;
const OEMBED_FETCH_HEADERS = { Accept: "application/json" } as const;
const NUMERIC_PATH_SEGMENT_PATTERN = /^\d+$/u;
const YOUTUBE_HOSTS = new Set([
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
]);
const YOUTUBE_SHORT_HOST = "youtu.be";
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com"]);
const TWITTER_HOSTS = new Set([
    "twitter.com",
    "www.twitter.com",
    "x.com",
    "www.x.com",
]);
const SPOTIFY_HOST = "open.spotify.com";
const SOUNDCLOUD_HOSTS = new Set(["soundcloud.com", "www.soundcloud.com"]);
const TIKTOK_HOSTS = new Set(["tiktok.com", "www.tiktok.com"]);
const INSTAGRAM_HOSTS = new Set(["instagram.com", "www.instagram.com"]);
const INSTAGRAM_OEMBED_ENDPOINT =
    "https://graph.facebook.com/v26.0/instagram_oembed";
const CODEPEN_HOST = "codepen.io";
const CODESANDBOX_HOST = "codesandbox.io";
const FIGMA_HOSTS = new Set(["figma.com", "www.figma.com"]);
const INSTAGRAM_OEMBED_RESPONSE_SCHEMA = z.object({
    html: z.string().min(1),
    provider_name: z.string().min(1),
    title: z.string().nullable().optional(),
});

const YOUTUBE_IFRAME_HOSTS = new Set([
    "youtube.com",
    "www.youtube.com",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
]);

export const OembedSchema = z.object({
    html: z.string().min(1),
    provider: z.string().min(1),
    title: z.string().nullable(),
});

export type Oembed = z.infer<typeof OembedSchema>;

interface OembedProvider {
    endpoint: (url: string) => string | null;
    name: string;
    pattern: RegExp;
}

type OembedFetch = (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1]
) => Promise<Response>;

interface OembedResult {
    author: string | null;
    authorUrl: string | null;
    height: number | null;
    html: string | null;
    provider: string;
    thumbnail: string | null;
    thumbnailHeight: number | null;
    thumbnailWidth: number | null;
    title: string | null;
    type: string;
    width: number | null;
}

const OEMBED_PROVIDERS: OembedProvider[] = [
    {
        endpoint: (url) =>
            oembedEndpoint(
                "https://www.youtube.com/oembed",
                url,
                "&format=json"
            ),
        name: "youtube",
        pattern:
            /(?:youtube\.com\/watch\?(?:[^#]*&)?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]+)/u,
    },
    {
        endpoint: (url) =>
            oembedEndpoint("https://vimeo.com/api/oembed.json", url),
        name: "vimeo",
        pattern: /vimeo\.com\/(\d+)/u,
    },
    {
        endpoint: (url) =>
            oembedEndpoint("https://publish.twitter.com/oembed", url),
        name: "twitter",
        pattern: /(?:twitter\.com|x\.com)\/\w+\/status\/(\d+)/u,
    },
    {
        endpoint: (url) =>
            oembedEndpoint("https://open.spotify.com/oembed", url),
        name: "spotify",
        pattern:
            /open\.spotify\.com\/(track|album|playlist|artist)\/([a-zA-Z0-9]+)/u,
    },
    {
        endpoint: (url) =>
            oembedEndpoint(
                "https://soundcloud.com/oembed",
                url,
                "&format=json"
            ),
        name: "soundcloud",
        pattern: /soundcloud\.com\/[\w-]+\/[\w-]+/u,
    },
    {
        endpoint: (url) => oembedEndpoint("https://www.tiktok.com/oembed", url),
        name: "tiktok",
        pattern: /tiktok\.com\/@[\w.-]+\/video\/(\d+)/u,
    },
    {
        // Instagram uses the Graph API instead of the retired public endpoint.
        endpoint: () => null,
        name: "instagram",
        pattern: /instagram\.com\/(?:p|reel)\/([a-zA-Z0-9_-]+)/u,
    },
    {
        endpoint: (url) =>
            oembedEndpoint(
                "https://codepen.io/api/oembed",
                url,
                "&format=json"
            ),
        name: "codepen",
        pattern: /codepen\.io\/[\w-]+\/pen\/([a-zA-Z0-9]+)/u,
    },
    {
        endpoint: (url) => oembedEndpoint("https://codesandbox.io/oembed", url),
        name: "codesandbox",
        pattern: /codesandbox\.io\/s\/([a-zA-Z0-9-]+)/u,
    },
    {
        endpoint: (url) =>
            oembedEndpoint("https://www.figma.com/api/oembed", url),
        name: "figma",
        pattern: /figma\.com\/(file|design|proto)\/([a-zA-Z0-9]+)/u,
    },
];

function oembedEndpoint(base: string, url: string, suffix = ""): string {
    return `${base}?url=${encodeURIComponent(url)}${suffix}`;
}

const OembedProviderResponseSchema = z.object({
    author_name: z.string().nullish(),
    author_url: z.string().nullish(),
    height: z.coerce.number().nullish(),
    html: z.string().nullish(),
    thumbnail_height: z.coerce.number().nullish(),
    thumbnail_url: z.string().nullish(),
    thumbnail_width: z.coerce.number().nullish(),
    title: z.string().nullish(),
    type: z.string().nullish(),
    width: z.coerce.number().nullish(),
});

type OembedProviderResponse = z.infer<typeof OembedProviderResponseSchema>;

type OembedLookup =
    | { oembed: Oembed; status: "found" }
    | { status: "aborted" | "invalid" | "not-found" | "unsupported" };

export async function resolveOembed(
    targetUrl: URL,
    requestSignal: AbortSignal
): Promise<OembedLookup> {
    if (!isSupportedOembedUrl(targetUrl)) {
        return { status: "unsupported" };
    }
    const provider = detectProvider(targetUrl.href);
    if (!provider) {
        return { status: "unsupported" };
    }

    const log = createLogger("api:oembed");
    try {
        const fetcher = fetchWithRequestSignal(requestSignal);
        const oembed = isInstagramUrl(targetUrl)
            ? await fetchInstagramOembed(targetUrl.href, fetcher, log)
            : await fetchOembed(targetUrl.href, provider, fetcher);
        if (!oembed?.html) {
            if (requestSignal.aborted) {
                return { status: "aborted" };
            }
            return { status: "not-found" };
        }

        const parsed = OembedSchema.safeParse({
            html: oembed.html,
            provider: oembed.provider,
            title: oembed.title,
        });
        if (!parsed.success) {
            log.warn("Invalid oEmbed response", {
                issues: parsed.error.issues,
                targetUrl: targetUrl.href,
            });
            return { status: "invalid" };
        }

        return { status: "found", oembed: parsed.data };
    } catch (error) {
        if (isAbortError(error)) {
            return { status: "aborted" };
        }
        log.error("Failed to resolve oEmbed", {
            error,
            targetUrl: targetUrl.href,
        });
        return { status: "not-found" };
    }
}

export function isAllowedOembedIframeUrl(url: URL, provider: string): boolean {
    if (url.protocol !== "https:") {
        return false;
    }
    const hostname = url.hostname.toLowerCase();
    const isPath = (p: string) => url.pathname.startsWith(p);

    switch (provider) {
        case "youtube":
            return YOUTUBE_IFRAME_HOSTS.has(hostname) && isPath("/embed/");
        case "vimeo":
            return hostname === "player.vimeo.com" && isPath("/video/");
        case "spotify":
            return hostname === "open.spotify.com" && isPath("/embed/");
        case "soundcloud":
            return hostname === "w.soundcloud.com";
        case "codepen":
            return hostname === "codepen.io";
        case "codesandbox":
            return hostname === "codesandbox.io";
        case "figma":
            return hostname === "www.figma.com" && url.pathname === "/embed";
        default:
            return false;
    }
}

async function fetchOembed(
    url: string,
    provider: OembedProvider,
    fetcher: OembedFetch
): Promise<OembedResult | null> {
    const endpoint = provider.endpoint(url);
    if (!endpoint) {
        return null;
    }

    const { signal, clearTimeout } = abortAfter(OEMBED_TIMEOUT_MS);

    try {
        const response = await fetcher(endpoint, {
            headers: OEMBED_FETCH_HEADERS,
            signal,
        });
        if (!response.ok) {
            return null;
        }

        const parsed = OembedProviderResponseSchema.safeParse(
            await response.json()
        );
        if (!parsed.success) {
            return null;
        }

        return mapOembedResult(parsed.data, provider.name);
    } catch {
        return null;
    } finally {
        clearTimeout();
    }
}

export function hasOembedSupport(url: string): boolean {
    return detectProvider(url) !== null;
}

function detectProvider(url: string): OembedProvider | null {
    const parsed = tryParseUrl(url);
    if (parsed?.protocol !== "http:" && parsed?.protocol !== "https:") {
        return null;
    }

    const target = `${parsed.hostname}${parsed.pathname}${parsed.search}`;
    for (const provider of OEMBED_PROVIDERS) {
        const match = provider.pattern.exec(target);
        if (!match) {
            continue;
        }
        const matchedHost = match[0].split("/")[0];
        if (match.index !== parsed.hostname.length - matchedHost.length) {
            continue;
        }
        if (
            parsed.hostname === matchedHost ||
            parsed.hostname === `www.${matchedHost}` ||
            (provider.name === "youtube" &&
                parsed.hostname === `m.${matchedHost}`)
        ) {
            return provider;
        }
    }
    return null;
}

function mapOembedResult(
    data: OembedProviderResponse,
    provider: string
): OembedResult {
    return {
        author: data.author_name ?? null,
        authorUrl: data.author_url ?? null,
        height: data.height ?? null,
        html: data.html ?? null,
        provider,
        thumbnail: data.thumbnail_url ?? null,
        thumbnailHeight: data.thumbnail_height ?? null,
        thumbnailWidth: data.thumbnail_width ?? null,
        title: data.title ?? null,
        type: data.type ?? "rich",
        width: data.width ?? null,
    };
}

async function fetchInstagramOembed(
    targetUrl: string,
    fetcher: OembedFetch,
    log: ReturnType<typeof createLogger>
) {
    const endpoint = new URL(INSTAGRAM_OEMBED_ENDPOINT);
    endpoint.searchParams.set("url", targetUrl);

    const response = await fetcher(endpoint, {
        headers: { Accept: MIME_TYPES.json },
    });
    if (!response.ok) {
        log.warn("Instagram oEmbed request rejected", {
            status: response.status,
            statusText: response.statusText,
            targetUrl,
        });
        return null;
    }

    const data: unknown = await response.json();
    const parsed = INSTAGRAM_OEMBED_RESPONSE_SCHEMA.safeParse(data);
    if (!parsed.success) {
        log.warn("Invalid Instagram oEmbed response", {
            issues: parsed.error.issues,
            targetUrl,
        });
        return null;
    }

    return {
        html: parsed.data.html,
        provider: "instagram",
        title: parsed.data.title ?? null,
    };
}

function isInstagramUrl(url: URL): boolean {
    return INSTAGRAM_HOSTS.has(url.hostname.toLowerCase());
}

function isSupportedOembedUrl(url: URL): boolean {
    const hostname = url.hostname.toLowerCase();
    if (YOUTUBE_HOSTS.has(hostname)) {
        return url.pathname === "/watch" || url.pathname.startsWith("/embed/");
    }
    if (hostname === YOUTUBE_SHORT_HOST) {
        return firstPathSegment(url) !== null;
    }
    if (VIMEO_HOSTS.has(hostname)) {
        const videoId = firstPathSegment(url);
        return videoId !== null && NUMERIC_PATH_SEGMENT_PATTERN.test(videoId);
    }
    if (TWITTER_HOSTS.has(hostname)) {
        return hasStatusPath(url);
    }
    if (hostname === SPOTIFY_HOST) {
        const pathSegments = pathSegmentsFromUrl(url);
        const resourceType = firstPathSegment(url);
        return (
            pathSegments.length >= 2 &&
            resourceType !== null &&
            ["album", "artist", "playlist", "track"].includes(resourceType)
        );
    }
    if (SOUNDCLOUD_HOSTS.has(hostname)) {
        return pathSegmentsFromUrl(url).length >= 2;
    }
    if (TIKTOK_HOSTS.has(hostname)) {
        const pathSegments = pathSegmentsFromUrl(url);
        const accountSegment = firstPathSegment(url);
        return (
            pathSegments.length >= 3 &&
            accountSegment !== null &&
            accountSegment.startsWith("@") &&
            pathSegments[1] === "video"
        );
    }
    if (INSTAGRAM_HOSTS.has(hostname)) {
        const pathSegments = pathSegmentsFromUrl(url);
        return (
            pathSegments.length >= 2 &&
            (pathSegments[0] === "p" || pathSegments[0] === "reel")
        );
    }
    if (hostname === CODEPEN_HOST) {
        const pathSegments = pathSegmentsFromUrl(url);
        return pathSegments.length >= 3 && pathSegments[1] === "pen";
    }
    if (hostname === CODESANDBOX_HOST) {
        return firstPathSegment(url) === "s";
    }
    if (FIGMA_HOSTS.has(hostname)) {
        return ["design", "file", "proto"].includes(
            firstPathSegment(url) ?? ""
        );
    }
    return false;
}

function hasStatusPath(url: URL): boolean {
    const pathSegments = pathSegmentsFromUrl(url);
    return pathSegments.length >= 3 && pathSegments[1] === "status";
}

function firstPathSegment(url: URL): string | null {
    return pathSegmentsFromUrl(url)[0] ?? null;
}

function pathSegmentsFromUrl(url: URL): string[] {
    return url.pathname.split("/").filter(Boolean);
}

function fetchWithRequestSignal(requestSignal: AbortSignal) {
    const nextFetch = async (
        input: Parameters<typeof fetch>[0],
        init?: Parameters<typeof fetch>[1]
    ) => {
        const signals = init?.signal
            ? [requestSignal, init.signal]
            : [requestSignal];
        const { clearTimeout, signal } = abortAfterAny(
            OEMBED_TIMEOUT_MS,
            ...signals
        );
        try {
            return await fetch(input, {
                ...init,
                signal,
            });
        } finally {
            clearTimeout();
        }
    };

    nextFetch.preconnect = fetch.preconnect;
    return nextFetch;
}
