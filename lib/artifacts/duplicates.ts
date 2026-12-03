import { canonicalLinkUrl } from "@/lib/common/url";

/**
 * Artifact IDs that share the same normalized HTTP(S) URL.
 */
export function collectDuplicateArtifactLinkIds(
    items: readonly { id: string; url: string | null }[]
): Set<string> {
    const idsByCanonical = new Map<string, string[]>();

    for (const item of items) {
        const canonical = canonicalLinkUrl(item.url, { includeFragment: true });
        if (!canonical) {
            continue;
        }

        const bucket = idsByCanonical.get(canonical);
        if (bucket) {
            bucket.push(item.id);
        } else {
            idsByCanonical.set(canonical, [item.id]);
        }
    }

    const duplicateIds = new Set<string>();
    for (const ids of idsByCanonical.values()) {
        if (ids.length < 2) {
            continue;
        }
        for (const id of ids) {
            duplicateIds.add(id);
        }
    }

    return duplicateIds;
}
