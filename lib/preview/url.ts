import { FALLBACK_URL } from "@/lib/common/constants";
import { toValidUrl } from "@/lib/common/url";
import { isCobaltHost } from "@/lib/integrations/cobalt/utils";

const PREVIEW_ENDPOINT = "/api/preview";

export type PreviewDelivery = "proxy" | "redirect";
export type PreviewType = "image" | "video";

export function buildPreviewUrl(
    url: string,
    options?: { delivery?: PreviewDelivery; type?: PreviewType }
): string {
    let path = `${PREVIEW_ENDPOINT}?url=${encodeURIComponent(url)}`;
    if (options?.delivery) {
        path += `&delivery=${options.delivery}`;
    }
    if (options?.type) {
        path += `&type=${options.type}`;
    }
    return path;
}

export function getImagePreviewUrl(
    url: string | null,
    delivery: PreviewDelivery = "redirect"
): string | null {
    const href = url === null ? FALLBACK_URL : toValidUrl(url);
    return href === FALLBACK_URL ? null : buildPreviewUrl(href, { delivery });
}

export function getVideoPreviewUrl(url: string | null): string | null {
    const href = url === null ? FALLBACK_URL : toValidUrl(url);
    if (href === FALLBACK_URL || !isCobaltHost(href)) {
        return null;
    }
    return buildPreviewUrl(href, { type: "video" });
}

export function getPreviewMetadataUrl(src: string): string | null {
    return src.startsWith(`${PREVIEW_ENDPOINT}?`) ? `${src}&metadata=1` : null;
}
