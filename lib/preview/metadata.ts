import { decodeHTML, decodeHTMLAttribute } from "entities";
import { Parser } from "htmlparser2";
import { normalizeWhitespace } from "@/lib/common/string";
import { tryParseUrl } from "@/lib/common/url";

const HEAD_END_RE = /<\/head\s*>/iu;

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
    if (html.length > 1024) {
        const headEnd = html.search(HEAD_END_RE);
        if (headEnd !== -1) {
            const gt = html.indexOf(">", headEnd);
            const headEndIdx = gt === -1 ? headEnd + 7 : gt + 1;
            const headHtml = html.slice(0, headEndIdx);

            const lowerHtml = html.toLowerCase();
            if (headHtml.toLowerCase().includes("og:image")) {
                const headResult = extractPreviewMetadataWithParser(
                    headHtml,
                    base
                );
                // Commit to the head result only when it produced an image
                // candidate and the body has no og:image of its own. An empty
                // headResult ("og:image" in unrelated head text, or an
                // empty-content og:image meta) must not decide the outcome —
                // the full scan applies the same precedence over the whole
                // document, including the image_src/img fallbacks.
                if (
                    headResult.images.length > 0 &&
                    !lowerHtml.includes("og:image", headEndIdx)
                ) {
                    return headResult;
                }
                // Body has og:image (rare, e.g., <meta> in <body>) or the head
                // scan found nothing usable — full scan for correctness.
            }
        }
    }

    return extractPreviewMetadataWithParser(html, base);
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
    html: string,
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
    parser.write(html);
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
