import { canonicalLinkUrl } from "@/lib/common/url";
import type { ArtifactHost } from "@/lib/integrations/registry";
import { getArtifactHost } from "@/lib/integrations/registry";

/** These hosts routinely block automated checks. */
const LINK_CHECK_SKIP_HOSTS = new Set<ArtifactHost>([
    "instagram",
    "reddit",
    "tiktok",
    "x",
]);

export const ARTIFACT_LINK_URL_BYTES_MAX = 2048;
export const ARTIFACT_LINK_CHECK_BATCH_MAX = 25;

export function canCheckArtifactLink(artifact: {
    kind: "link" | "document";
    url: string | null;
}): boolean {
    return (
        artifact.kind === "link" &&
        canonicalLinkUrl(artifact.url) !== null &&
        !LINK_CHECK_SKIP_HOSTS.has(getArtifactHost(artifact))
    );
}
