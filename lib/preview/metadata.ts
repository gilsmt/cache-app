import { Buffer } from "node:buffer";
import { decodeHTML, decodeHTMLAttribute } from "entities";
import { Parser } from "htmlparser2";
import { normalizeWhitespace } from "@/lib/common/string";
import { tryParseUrl } from "@/lib/common/url";

const HEAD_END_RE = /<\/head\s*>/iu;

const PREVIEW_HEAD_MIN_CHARACTERS = 1024;
const MAX_PREVIEW_HEAD_SAMPLE_BYTES = 16 * 1024;
const OPEN_GRAPH_IMAGE_PATTERN = /og:image/iu;
const OPEN_GRAPH_IMAGE_MARKER_OVERLAP = "og:image".length - 1;

export interface PreviewMetadataBody {
    byteLength: number;
    chunks: Uint8Array[];
}

export interface PreviewVideoMeta {
    height: string | undefined;
    secureUrl: string | null | undefined;
    type: string | null | undefined;
    url: string | undefined;
    width: string | undefined;
}

export interface PreviewMetadata {
    description: string | null;
    favicons: string[];
    imageHeight: string | undefined;
    images: string[];
    imageWidth: string | undefined;
    title: string | null;
    videos: PreviewVideoMeta[];
}

export function extractPreviewMetadata(
    html: string,
    baseUrl: string
): PreviewMetadata {
    const base = tryParseUrl(baseUrl);
    if (!base) {
        return {
            description: null,
            favicons: [],
            imageHeight: undefined,
            images: [],
            imageWidth: undefined,
            title: null,
            videos: [],
        };
    }

    // Fast path for the common case: og:image is in <head> and not in <body>.
    // Small docs (<1 KiB, no </head>) skip the fast path to avoid overhead.
    if (html.length > PREVIEW_HEAD_MIN_CHARACTERS) {
        const headEnd = HEAD_END_RE.exec(html);
        if (headEnd) {
            const headEndIndex = headEnd.index + headEnd[0].length;
            const head = html.slice(0, headEndIndex);
            if (
                OPEN_GRAPH_IMAGE_PATTERN.test(head) &&
                !OPEN_GRAPH_IMAGE_PATTERN.test(html.slice(headEndIndex))
            ) {
                const metadata = extractPreviewMetadataWithParser(head, base);
                // The marker can appear in unrelated text or an empty meta;
                // keep scanning when the head has no usable image.
                if (metadata.images.length > 0) {
                    return metadata;
                }
            }
        }
    }

    return extractPreviewMetadataWithParser(html, base);
}

export function extractPreviewMetadataFromBytes(
    body: PreviewMetadataBody,
    pageUrl: string
): PreviewMetadata {
    const base = tryParseUrl(pageUrl);
    if (!base) {
        return extractPreviewMetadata("", pageUrl);
    }

    let headDetermined = body.byteLength <= PREVIEW_HEAD_MIN_CHARACTERS;
    if (!headDetermined) {
        const decoder = new TextDecoder();
        let sample = "";
        let remaining = MAX_PREVIEW_HEAD_SAMPLE_BYTES;
        let chunkIndex = 0;
        let offset = 0;
        for (const chunk of body.chunks) {
            offset = Math.min(remaining, chunk.byteLength);
            sample += decoder.decode(chunk.subarray(0, offset), {
                stream: true,
            });
            remaining -= offset;
            if (remaining === 0) {
                break;
            }
            chunkIndex += 1;
            offset = 0;
        }
        const headEnd =
            sample.length > PREVIEW_HEAD_MIN_CHARACTERS
                ? HEAD_END_RE.exec(sample)
                : null;
        if (headEnd) {
            headDetermined = true;
            const headEndIndex = headEnd.index + headEnd[0].length;
            const head = sample.slice(0, headEndIndex);
            const sampledSuffix = sample.slice(headEndIndex);
            if (
                OPEN_GRAPH_IMAGE_PATTERN.test(head) &&
                !OPEN_GRAPH_IMAGE_PATTERN.test(sampledSuffix) &&
                !hasOpenGraphImageMarker(
                    body.chunks,
                    chunkIndex,
                    offset,
                    sampledSuffix
                )
            ) {
                const metadata = extractPreviewMetadataWithParser(head, base);
                if (metadata.images.length > 0) {
                    return metadata;
                }
            }
        }
    }

    const textChunks = decodePreviewBody(body.chunks);
    if (headDetermined) {
        return extractPreviewMetadataWithParser(textChunks, base);
    }

    // The sample had no complete head end. Preserve the existing extractor's
    // precedence even when that boundary is unusually late.
    let html = "";
    for (const text of textChunks) {
        html += text;
    }
    return extractPreviewMetadata(html, pageUrl);
}

function* decodePreviewBody(chunks: Uint8Array[]): Generator<string> {
    const decoder = new TextDecoder();
    for (const chunk of chunks) {
        yield decoder.decode(chunk, { stream: true });
    }
    yield decoder.decode();
}

/** Scan the ASCII marker without UTF-8 decoding or joining the response. */
function hasOpenGraphImageMarker(
    chunks: Uint8Array[],
    chunkIndex: number,
    offset: number,
    sampledSuffix: string
): boolean {
    const overlap = OPEN_GRAPH_IMAGE_MARKER_OVERLAP;
    let tail = sampledSuffix.slice(-overlap);
    for (let index = chunkIndex; index < chunks.length; index += 1) {
        const chunk = chunks[index];
        if (!chunk) {
            break;
        }
        const start = index === chunkIndex ? offset : 0;
        const text = Buffer.from(
            chunk.buffer,
            chunk.byteOffset + start,
            chunk.byteLength - start
        ).toString("latin1");
        if (
            OPEN_GRAPH_IMAGE_PATTERN.test(tail + text.slice(0, overlap)) ||
            OPEN_GRAPH_IMAGE_PATTERN.test(text)
        ) {
            return true;
        }
        tail =
            text.length >= overlap
                ? text.slice(-overlap)
                : (tail + text).slice(-overlap);
    }
    return false;
}

function resolveUrl(
    value: string,
    base: URL,
    options: { decodeEntities: boolean }
): string | null {
    const decoded =
        options.decodeEntities && value.includes("&")
            ? decodeHTMLAttribute(value)
            : value;

    if (!decoded.trim()) {
        return null;
    }

    return tryParseUrl(decoded, base)?.href ?? null;
}

function decodeMetadataValue(value: string | undefined): string | undefined {
    if (value === undefined || !value.includes("&")) {
        return value;
    }
    return decodeHTMLAttribute(value);
}

interface ImageDimensionMeta {
    nameHeight?: string;
    nameWidth?: string;
    propertyHeight?: string;
    propertyWidth?: string;
}

interface OpenGraphVideoMetadata {
    height?: string;
    secureUrls: Array<string | undefined>;
    types: Array<string | undefined>;
    urls: Array<string | undefined>;
    width?: string;
}

function accumulateImageDimensions(
    state: ImageDimensionMeta,
    name: string | undefined,
    property: string | undefined,
    content: string | undefined,
    seenPropertyImageCount: number,
    seenNameImageCount: number
): void {
    if (property === "og:image:width" && seenPropertyImageCount <= 1) {
        state.propertyWidth ??= content;
    } else if (name === "og:image:width" && seenNameImageCount <= 1) {
        state.nameWidth ??= content;
    } else if (property === "og:image:height" && seenPropertyImageCount <= 1) {
        state.propertyHeight ??= content;
    } else if (name === "og:image:height" && seenNameImageCount <= 1) {
        state.nameHeight ??= content;
    }
}

function normalizeMetadataText(value: string | undefined): string {
    return value ? normalizeWhitespace(value) : "";
}

function accumulateVideoMetadata(
    byProperty: OpenGraphVideoMetadata,
    byName: OpenGraphVideoMetadata,
    name: string | undefined,
    property: string | undefined,
    content: string | undefined
): void {
    switch (true) {
        case property === "og:video":
            byProperty.urls.push(content);
            return;
        case name === "og:video":
            byName.urls.push(content);
            return;
        case property === "og:video:type":
            byProperty.types.push(content);
            return;
        case name === "og:video:type":
            byName.types.push(content);
            return;
        case property === "og:video:secure_url":
            byProperty.secureUrls.push(content);
            return;
        case name === "og:video:secure_url":
            byName.secureUrls.push(content);
            return;
        case property === "og:video:width":
            byProperty.width ??= content;
            return;
        case name === "og:video:width":
            byName.width ??= content;
            return;
        case property === "og:video:height":
            byProperty.height ??= content;
            return;
        case name === "og:video:height":
            byName.height ??= content;
            return;
        default:
            return;
    }
}

function extractPreviewMetadataWithParser(
    html: string | Iterable<string>,
    base: URL
): PreviewMetadata {
    const propertyOgImages: string[] = [];
    const nameOgImages: string[] = [];
    let hasPropertyOgImageTag = false;
    // "" marks an image_src link seen without href; null means none seen.
    // Either way the first image_src link in document order wins, matching
    // cheerio's `.attr("href")` on the first match.
    let imageSrcLinkUrl: string | null = null;
    const imgUrls: string[] = [];
    const seenImgSrc = new Set<string>();

    let propertyOgTitle: string | undefined;
    let nameOgTitle: string | undefined;
    let descriptionByName: string | undefined;
    let descriptionByNameCapital: string | undefined;
    let descriptionByOg: string | undefined;

    const videoByProperty: OpenGraphVideoMetadata = {
        secureUrls: [],
        types: [],
        urls: [],
    };
    const videoByName: OpenGraphVideoMetadata = {
        secureUrls: [],
        types: [],
        urls: [],
    };
    const imageDimensions: ImageDimensionMeta = {};

    const faviconIconUrls: string[] = [];
    const faviconShortcutIconUrls: string[] = [];
    const faviconAppleTouchIconUrls: string[] = [];

    const titleTextPieces: string[] = [];
    const openTags: string[] = [];
    let isHeadTitleElement = false;

    const handleMetaTag = (attrs: Record<string, string>) => {
        const content = decodeMetadataValue(attrs.content);
        const { name, property } = attrs;
        accumulateImageDimensions(
            imageDimensions,
            name,
            property,
            content,
            propertyOgImages.length,
            nameOgImages.length
        );
        const isPropertyImage = property === "og:image";
        if (isPropertyImage || (name === "og:image" && content)) {
            hasPropertyOgImageTag ||= isPropertyImage;
            if (!content) {
                return;
            }
            const resolved = resolveUrl(content, base, {
                decodeEntities: false,
            });
            if (resolved) {
                const images = isPropertyImage
                    ? propertyOgImages
                    : nameOgImages;
                images.push(resolved);
            }
            return;
        }
        if (property === "og:title") {
            propertyOgTitle ??= content;
            return;
        }
        if (name === "og:title") {
            nameOgTitle ??= content;
            return;
        }
        if (name === "description") {
            descriptionByName ??= content;
            return;
        }
        if (name === "Description") {
            descriptionByNameCapital ??= content;
            return;
        }
        if (property === "og:description") {
            descriptionByOg ??= content;
            return;
        }
        accumulateVideoMetadata(
            videoByProperty,
            videoByName,
            name,
            property,
            content
        );
    };

    const handleLinkTag = (attrs: Record<string, string>) => {
        const rel =
            typeof attrs.rel === "string" ? attrs.rel.toLowerCase() : "";
        if (rel === "image_src" && imageSrcLinkUrl === null) {
            imageSrcLinkUrl = attrs.href
                ? (resolveUrl(attrs.href, base, { decodeEntities: true }) ?? "")
                : "";
        }
        const resolvedUrl = attrs.href
            ? resolveUrl(attrs.href, base, { decodeEntities: true })
            : null;
        if (resolvedUrl !== null) {
            if (rel === "icon") {
                faviconIconUrls.push(resolvedUrl);
            } else if (rel === "shortcut icon") {
                faviconShortcutIconUrls.push(resolvedUrl);
            } else if (rel === "apple-touch-icon") {
                faviconAppleTouchIconUrls.push(resolvedUrl);
            }
        }
    };

    const handleImgTag = (attrs: Record<string, string>) => {
        const { src } = attrs;
        if (!src || seenImgSrc.has(src)) {
            return;
        }
        seenImgSrc.add(src);
        const resolved = resolveUrl(src, base, { decodeEntities: true });
        if (resolved) {
            imgUrls.push(resolved);
        }
    };

    const parser = new Parser(
        {
            onclosetag(tag) {
                if (tag === "title") {
                    isHeadTitleElement = false;
                }
                // Guard against stray closes in malformed HTML: only pop
                // when the stack top matches, so a stray </div> inside
                // <head> cannot pop the head element and hide a later title.
                if (openTags.at(-1) === tag) {
                    openTags.pop();
                }
            },
            onopentag(tag, attrs) {
                openTags.push(tag);

                if (tag === "title") {
                    // Mirrors cheerio's `head > title`: only a title whose
                    // direct parent is the head element counts.
                    const parent = openTags.at(-2);
                    isHeadTitleElement = parent === "head";
                    return;
                }
                if (tag === "meta") {
                    handleMetaTag(attrs);
                    return;
                }
                if (tag === "link") {
                    handleLinkTag(attrs);
                    return;
                }
                if (tag === "img") {
                    handleImgTag(attrs);
                }
            },
            ontext(text) {
                if (isHeadTitleElement) {
                    titleTextPieces.push(text);
                }
            },
        },
        {
            decodeEntities: false,
            lowerCaseAttributeNames: true,
            lowerCaseTags: true,
        }
    );
    if (typeof html === "string") {
        parser.write(html);
    } else {
        for (const chunk of html) {
            parser.write(chunk);
        }
    }
    parser.end();

    const titleText = decodeHTML(titleTextPieces.join(""));
    const title =
        normalizeMetadataText(propertyOgTitle || nameOgTitle || titleText) ||
        null;

    const description =
        normalizeMetadataText(
            descriptionByName || descriptionByNameCapital || descriptionByOg
        ) || null;

    // Precedence mirrors link-preview-js getImages(): property og:image metas
    // win; the name variant only applies when no property tag exists at all;
    // and a meta-only outcome with zero usable images (e.g., empty content)
    // still falls through to the image_src/img candidates.
    let images: string[];
    let imagesFromOpenGraph = false;
    if (propertyOgImages.length > 0) {
        images = propertyOgImages;
        imagesFromOpenGraph = true;
    } else if (!hasPropertyOgImageTag && nameOgImages.length > 0) {
        images = nameOgImages;
        imagesFromOpenGraph = true;
    } else if (imageSrcLinkUrl) {
        images = [imageSrcLinkUrl];
    } else {
        images = imgUrls;
    }

    const videoUrls =
        videoByProperty.urls.length > 0
            ? videoByProperty.urls
            : videoByName.urls;
    const videoTypes =
        videoByProperty.types.length > 0
            ? videoByProperty.types
            : videoByName.types;
    const videoSecureUrls =
        videoByProperty.secureUrls.length > 0
            ? videoByProperty.secureUrls
            : videoByName.secureUrls;
    const width = videoByProperty.width || videoByName.width;
    const height = videoByProperty.height || videoByName.height;
    const videos: PreviewVideoMeta[] = [];
    for (let index = 0; index < videoUrls.length; index += 1) {
        const video = {
            height,
            secureUrl: videoSecureUrls[index],
            type: videoTypes[index],
            url: videoUrls[index],
            width,
        };
        // Mirror link-preview-js: video/ prefixed types splice to the front so
        // native videos win over "video embed" fallbacks.
        if (video.type?.toLowerCase().startsWith("video/")) {
            videos.unshift(video);
        } else {
            videos.push(video);
        }
    }

    // Mirror link-preview-js getFavicons(): rel groups are collected in
    // selector order (icon, shortcut icon, apple-touch-icon), each in document
    // order, defaulting to the host-root favicon when nothing matched.
    const faviconUrls = [
        ...faviconIconUrls,
        ...faviconShortcutIconUrls,
        ...faviconAppleTouchIconUrls,
    ];
    if (faviconUrls.length === 0) {
        const fallback = resolveUrl("/favicon.ico", base, {
            decodeEntities: false,
        });
        if (fallback) {
            faviconUrls.push(fallback);
        }
    }

    // Dimensions describe the selected Open Graph image only. A fallback
    // image_src or img candidate has unknown dimensions, so omit them
    // rather than attach unrelated og:image:width/height values.
    const imageWidth = imagesFromOpenGraph
        ? imageDimensions.propertyWidth || imageDimensions.nameWidth
        : undefined;
    const imageHeight = imagesFromOpenGraph
        ? imageDimensions.propertyHeight || imageDimensions.nameHeight
        : undefined;

    return {
        description,
        favicons: faviconUrls,
        imageHeight,
        images,
        imageWidth,
        title,
        videos,
    };
}
