"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { T } from "gt-next";
import { ChartPie } from "lucide-react";
import {
    DataListBarChart,
    DataListEmpty,
    DataListGroup,
    DataListItem,
    DataListItemToggle,
    DataListLabel,
    DataListSection,
    DataListSectionContent,
    DataListSectionTrigger,
    DataListShareValue,
    DataListValue,
} from "@/components/ui/data-list";
import type { ArtifactHost } from "@/lib/artifacts/host";
import type { HostBreakdown, HostSegment } from "@/lib/artifacts/summary";

interface SummaryHostsSectionProps {
    activeHosts: readonly ArtifactHost[];
    hasLibraryItems: boolean;
    hostBreakdown: HostBreakdown;
    linkCheckStatus?: string;
    onToggleHost: (host: ArtifactHost) => void;
}

export function SummaryHostsSection({
    activeHosts,
    hasLibraryItems,
    hostBreakdown,
    linkCheckStatus,
    onToggleHost,
}: SummaryHostsSectionProps) {
    const { segments } = hostBreakdown;
    const activeHostSet = new Set(activeHosts);

    const hasHostSegments = segments.length > 0;
    const trailing = hasHostSegments ? (
        <DataListBarChart
            className="ml-auto max-w-1/3 group-data-open/collapsible:hidden"
            isDecorative
            segments={segments}
        />
    ) : null;

    return (
        <DataListSection defaultOpen>
            <DataListSectionTrigger trailing={trailing}>
                <T>Summary</T>
            </DataListSectionTrigger>
            <DataListSectionContent>
                {hasHostSegments ? (
                    <>
                        <DataListBarChart isDecorative segments={segments} />
                        <DataListGroup>
                            {segments.map((segment) => (
                                <SummaryHostSegmentItem
                                    isActive={activeHostSet.has(segment.key)}
                                    itemCount={hostBreakdown.itemCount}
                                    key={segment.key}
                                    onToggleHost={onToggleHost}
                                    segment={segment}
                                />
                            ))}
                        </DataListGroup>
                    </>
                ) : null}
                <SummaryHostsEmptyState
                    hasHostSegments={hasHostSegments}
                    hasLibraryItems={hasLibraryItems}
                    linkCheckStatus={linkCheckStatus}
                />
            </DataListSectionContent>
        </DataListSection>
    );
}

interface SummaryHostsEmptyStateProps {
    hasHostSegments: boolean;
    hasLibraryItems: boolean;
    linkCheckStatus?: string;
}

function SummaryHostsEmptyState({
    hasHostSegments,
    hasLibraryItems,
    linkCheckStatus,
}: SummaryHostsEmptyStateProps) {
    if (linkCheckStatus) {
        if (hasHostSegments) {
            return null;
        }
        return (
            <p
                className="text-muted-foreground col-span-full text-xs"
                role="status"
            >
                {linkCheckStatus}
            </p>
        );
    }

    if (!hasLibraryItems) {
        return (
            <DataListEmpty icon={ChartPie}>
                <T>Saved items show up here grouped by host.</T>
            </DataListEmpty>
        );
    }

    if (hasHostSegments) {
        return null;
    }

    return (
        <DataListEmpty icon={ChartPie}>
            <T>No matching items</T>
        </DataListEmpty>
    );
}

interface SummaryHostSegmentItemProps {
    isActive: boolean;
    itemCount: number;
    onToggleHost: (host: ArtifactHost) => void;
    segment: HostSegment;
}

function SummaryHostSegmentItem({
    isActive,
    itemCount,
    onToggleHost,
    segment,
}: SummaryHostSegmentItemProps) {
    const handleToggleHost = useStableCallback(() => {
        onToggleHost(segment.key);
    });

    return (
        <DataListItem segmentKey={segment.key}>
            <DataListLabel>
                <DataListItemToggle
                    isActive={isActive}
                    onClick={handleToggleHost}
                >
                    {segment.label}
                </DataListItemToggle>
            </DataListLabel>
            <DataListValue>
                <span className="flex size-4 shrink-0 items-center justify-center sm:size-3.5">
                    <span
                        aria-hidden
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: segment.color }}
                    />
                </span>
                <DataListShareValue total={itemCount} value={segment.value} />
            </DataListValue>
        </DataListItem>
    );
}
