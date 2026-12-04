import { parseDate } from "@/lib/common/date";
import { canonicalLinkUrl } from "@/lib/common/url";

export function getArtifactLinkDuplicateKey(url: string | null): string | null {
    return canonicalLinkUrl(url, { includeFragment: true });
}

export function collectDuplicateArtifactLinkIds(
    items: readonly { id: string; url: string | null }[]
): Set<string> {
    const idsByCanonical = new Map<string, string[]>();

    for (const item of items) {
        const canonical = getArtifactLinkDuplicateKey(item.url);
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

export function collectExcessArtifactLinkIds(
    items: readonly {
        createdAt: Date | string;
        id: string;
        url: string | null;
    }[]
): string[] {
    const oldestByKey = new Map<string, { id: string; timestamp: number }>();
    const excessIds = new Set<string>();

    for (const item of items) {
        const key = getArtifactLinkDuplicateKey(item.url);
        if (key === null) {
            continue;
        }

        const timestamp = parseDate(item.createdAt)?.getTime() ?? 0;
        const oldest = oldestByKey.get(key);
        if (oldest && oldest.timestamp <= timestamp) {
            excessIds.add(item.id);
            continue;
        }

        if (oldest) {
            excessIds.add(oldest.id);
        }
        oldestByKey.set(key, { id: item.id, timestamp });
    }

    return items.flatMap(({ id }) => (excessIds.has(id) ? [id] : []));
}
