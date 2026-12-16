import type { ArtifactHost } from "@/lib/artifacts/host";
import { getHostLabel } from "@/lib/artifacts/host";
import { compareCodeUnitStrings } from "@/lib/common/array";
import { getChartColorsFromKeys } from "@/lib/common/color";
import { parseDate, toLocalDateKey } from "@/lib/common/date";
import { compareNames } from "@/lib/common/string";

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
    host: ArtifactHost;
    id: string;
}

interface SummaryFilters {
    duplicateItemIds: ReadonlySet<string>;
    hostFilters: readonly ArtifactHost[];
}

export function buildArtifactSummary<T extends SummaryItem>(
    items: T[],
    { duplicateItemIds, hostFilters }: SummaryFilters
) {
    const selectedHosts = new Set(hostFilters);
    const matches: T[] | null = selectedHosts.size > 0 ? [] : null;
    const hostCounts = new Map<ArtifactHost, number>();
    const addedCountsByDate = new Map<string, number>();
    const nowMs = Date.now();
    let addedInLast30DaysCount = 0;
    let favoriteCount = 0;
    let duplicateCount = 0;

    for (const item of items) {
        hostCounts.set(item.host, (hostCounts.get(item.host) ?? 0) + 1);
        if (selectedHosts.size > 0 && !selectedHosts.has(item.host)) {
            continue;
        }

        matches?.push(item);
        const addedAt = parseDate(item.createdAt);
        const isNotFuture = addedAt !== null && addedAt.getTime() <= nowMs;
        if (addedAt !== null && isNotFuture) {
            const date = toLocalDateKey(addedAt);
            addedCountsByDate.set(date, (addedCountsByDate.get(date) ?? 0) + 1);
            if (nowMs - addedAt.getTime() < RECENT_ITEM_WINDOW_MS) {
                addedInLast30DaysCount += 1;
            }
        }
        if (duplicateItemIds.has(item.id)) {
            duplicateCount += 1;
        }
        if (item.favoritedAt !== null) {
            favoriteCount += 1;
        }
    }

    const filteredItems = matches ?? items;
    const summary: ArtifactSummary = {
        addedActivity: Array.from(addedCountsByDate, ([date, count]) => ({
            count,
            date,
        })),
        addedInLast30DaysCount,
        duplicateCount,
        favoriteCount,
        itemCount: filteredItems.length,
    };
    return {
        filteredItems,
        hostBreakdown: buildHostBreakdown(hostCounts, items.length),
        summary,
    };
}

function buildHostBreakdown(
    hostCounts: ReadonlyMap<ArtifactHost, number>,
    itemCount: number
): HostBreakdown {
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
            compareNames(first.label, second.label) ||
            compareCodeUnitStrings(first.key, second.key)
    );

    return { itemCount, segments };
}
