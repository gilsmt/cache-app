import type { ArtifactHost } from "@/lib/artifacts/host";
import { getHostLabel } from "@/lib/artifacts/host";
import { getChartColorsFromKeys } from "@/lib/common/color";
import { parseDate, toLocalDateKey } from "@/lib/common/date";
import { collectDuplicateArtifactLinkIds } from "./duplicates";

const RECENT_ITEM_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export interface HostSegment {
    color: string;
    key: ArtifactHost;
    label: string;
    value: number;
}

export interface HostBreakdown {
    itemCount: number;
    segments: readonly HostSegment[];
}

export interface ArtifactSummary {
    addedActivity: readonly { count: number; date: string }[];
    addedInLast30DaysCount: number;
    duplicateCount: number;
    favoriteCount: number;
    itemCount: number;
}

interface SummaryItem {
    createdAt: Date | string;
    favoritedAt: Date | string | null;
    id: string;
    kind: "link" | "document";
    url: string | null;
}

export function buildArtifactSummary(
    items: readonly SummaryItem[]
): ArtifactSummary {
    const addedCountsByDate = new Map<string, number>();
    const nowMs = Date.now();
    let addedInLast30DaysCount = 0;
    let favoriteCount = 0;

    for (const item of items) {
        if (item.favoritedAt !== null) {
            favoriteCount += 1;
        }

        const addedAt = parseDate(item.createdAt);
        if (!addedAt) {
            continue;
        }
        const ageMs = nowMs - addedAt.getTime();
        if (ageMs < 0) {
            continue;
        }
        if (ageMs < RECENT_ITEM_WINDOW_MS) {
            addedInLast30DaysCount += 1;
        }

        const date = toLocalDateKey(addedAt);
        addedCountsByDate.set(date, (addedCountsByDate.get(date) ?? 0) + 1);
    }

    return {
        addedActivity: Array.from(addedCountsByDate, ([date, count]) => ({
            count,
            date,
        })),
        addedInLast30DaysCount,
        duplicateCount: collectDuplicateArtifactLinkIds(items).size,
        favoriteCount,
        itemCount: items.length,
    };
}

export function buildHostBreakdown(
    items: readonly { host: ArtifactHost }[]
): HostBreakdown {
    const hostCounts = new Map<ArtifactHost, number>();
    for (const item of items) {
        hostCounts.set(item.host, (hostCounts.get(item.host) ?? 0) + 1);
    }

    const colorsByHost = getChartColorsFromKeys([...hostCounts.keys()]);
    const segments: HostSegment[] = [];
    for (const [host, value] of hostCounts) {
        const label = getHostLabel(host);
        const color = colorsByHost.get(host);
        if (!color) {
            throw new Error(
                `Invariant violated: missing chart color for host ${host}`
            );
        }
        segments.push({ color, key: host, label, value });
    }
    segments.sort(
        (first, second) =>
            second.value - first.value ||
            first.label.localeCompare(second.label)
    );

    return { itemCount: items.length, segments };
}
