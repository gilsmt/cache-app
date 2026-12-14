import { parseDate } from "@/lib/common/date";
import { canonicalLinkUrl } from "@/lib/common/url";

export function getArtifactLinkDuplicateKey(url: string | null): string | null {
    return canonicalLinkUrl(url, { includeFragment: true });
}

interface DuplicateLinkItem {
    collections: readonly { id: string }[];
    createdAt: Date | string;
    favoritedAt: Date | string | null;
    id: string;
    url: string | null;
}

export interface DuplicateRemovalPreview {
    extraCount: number;
    unmatchedIds: ReadonlySet<string>;
}

// Reuse the removal policy across the loaded Library; a hidden oldest copy
// must not make a newer visible bookmark look like the one that stays.
export function previewDuplicateRemoval(
    items: readonly DuplicateLinkItem[],
    results: readonly DuplicateLinkItem[],
    duplicateItemIds: ReadonlySet<string>
): DuplicateRemovalPreview {
    const unmatchedIds = new Set<string>();
    if (duplicateItemIds.size === 0 || results.length === 0) {
        return { extraCount: 0, unmatchedIds };
    }

    const copies = items.filter(({ id }) => duplicateItemIds.has(id));
    const extraIds = new Set(collectExcessArtifactLinkIds(copies));
    const keepers = new Map<string, DuplicateLinkItem>();
    for (const copy of copies) {
        if (extraIds.has(copy.id)) {
            continue;
        }
        const key = getArtifactLinkDuplicateKey(copy.url);
        if (key !== null) {
            keepers.set(key, copy);
        }
    }

    let extraCount = 0;
    for (const copy of results) {
        if (!extraIds.has(copy.id)) {
            continue;
        }
        extraCount += 1;
        const key = getArtifactLinkDuplicateKey(copy.url);
        const keeper = key === null ? null : keepers.get(key);
        if (!keeper) {
            throw new Error("Missing oldest copy for a duplicate link");
        }
        if (
            (copy.favoritedAt !== null && keeper.favoritedAt === null) ||
            copy.collections.some(
                ({ id }) => !keeper.collections.some((kept) => kept.id === id)
            )
        ) {
            unmatchedIds.add(copy.id);
        }
    }
    return { extraCount, unmatchedIds };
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
