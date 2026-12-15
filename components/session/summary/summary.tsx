"use client";

import { cn } from "cn";
import { T, useGT, useLocale } from "gt-next";
import { Grid2x2 } from "lucide-react";
import type * as React from "react";
import { TextMorph } from "torph/react";
import {
    DataList,
    DataListButton,
    DataListSeparator,
} from "@/components/ui/data-list";
import {
    Popover,
    PopoverClose,
    PopoverPopup,
    PopoverTrigger,
} from "@/components/ui/popover";
import type { DuplicateRemovalPreview } from "@/lib/artifacts/duplicates";
import type { ArtifactHost } from "@/lib/artifacts/host";
import type { ArtifactSummary, HostBreakdown } from "@/lib/artifacts/summary";
import { SummaryActivitySection } from "./activity";
import { SummaryHostsSection } from "./hosts";
import { SummaryLibrarySection } from "./library";

function formatSummaryLabel(
    hasLibraryItems: boolean,
    results: string,
    sectionCount: number,
    showSectionCount: boolean,
    locale: string,
    gt: ReturnType<typeof useGT>
): string {
    if (!hasLibraryItems) {
        return gt("No saved items yet");
    }
    if (!showSectionCount) {
        return gt("Showing {results}", { results });
    }
    if (sectionCount === 1) {
        return gt("Showing {results}, 1 group", { results });
    }
    return gt("Showing {results}, {count} groups", {
        count: new Intl.NumberFormat(locale).format(sectionCount),
        results,
    });
}

export function Summary(props: React.ComponentProps<typeof Popover>) {
    return <Popover {...props} />;
}

export function SummaryTrigger({
    openOnHover = true,
    ...props
}: React.ComponentProps<typeof PopoverTrigger>) {
    return <PopoverTrigger {...props} openOnHover={openOnHover} />;
}

interface SummaryTriggerValueProps {
    hasLibraryItems: boolean;
    resultsSummary: string;
    sectionCount: number;
    showSectionCount: boolean;
}

export function SummaryTriggerValue({
    hasLibraryItems,
    resultsSummary,
    sectionCount,
    showSectionCount,
}: SummaryTriggerValueProps) {
    const gt = useGT();
    const locale = useLocale();

    const label = formatSummaryLabel(
        hasLibraryItems,
        resultsSummary,
        sectionCount,
        showSectionCount,
        locale,
        gt
    );

    return (
        <>
            <Grid2x2 aria-hidden className="inline-block size-3.5 shrink-0" />
            <span className="ms-1 min-w-0 truncate">
                <TextMorph>{label}</TextMorph>
            </span>
        </>
    );
}

export function SummaryPopup({
    align = "start",
    className,
    positionMethod = "fixed",
    side = "top",
    ...props
}: React.ComponentProps<typeof PopoverPopup>) {
    return (
        <PopoverPopup
            {...props}
            align={align}
            className={cn("min-w-72", className)}
            positionMethod={positionMethod}
            side={side}
        />
    );
}

interface SummaryPopupContentProps
    extends Omit<React.ComponentProps<typeof DataList>, "children"> {
    activeHosts: readonly ArtifactHost[];
    canClear: boolean;
    duplicatePreview: DuplicateRemovalPreview;
    hasLibraryItems: boolean;
    hostBreakdown: HostBreakdown;
    isDuplicatesFilterActive: boolean;
    linkCheckStatus?: string;
    onClear: () => void;
    onToggleDuplicates: () => void;
    onToggleHost: (host: ArtifactHost) => void;
    summary: ArtifactSummary;
}

export function SummaryPopupContent({
    activeHosts,
    canClear,
    className,
    duplicatePreview,
    hasLibraryItems,
    hostBreakdown,
    isDuplicatesFilterActive,
    linkCheckStatus,
    onClear,
    onToggleDuplicates,
    onToggleHost,
    summary,
    ...props
}: SummaryPopupContentProps) {
    return (
        <DataList {...props} className={cn("-my-2", className)}>
            {canClear ? (
                <>
                    <PopoverClose onClick={onClear} render={<DataListButton />}>
                        <T>Reset filters</T>
                    </PopoverClose>
                    <DataListSeparator />
                </>
            ) : null}
            <SummaryHostsSection
                activeHosts={activeHosts}
                hasLibraryItems={hasLibraryItems}
                hostBreakdown={hostBreakdown}
                linkCheckStatus={linkCheckStatus}
                onToggleHost={onToggleHost}
            />
            <DataListSeparator />
            <SummaryLibrarySection
                duplicatePreview={duplicatePreview}
                isDuplicatesFilterActive={isDuplicatesFilterActive}
                onToggleDuplicates={onToggleDuplicates}
                summary={summary}
            />
            <DataListSeparator />
            <SummaryActivitySection activity={summary.addedActivity} />
        </DataList>
    );
}
