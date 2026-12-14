"use client";

import { cn } from "cn";
import { T, useGT, useLocale } from "gt-next";
import { Grid2x2 } from "lucide-react";
import type * as React from "react";
import { TextMorph } from "torph/react";
import {
    DataList,
    DataListItemButton,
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
    results: string,
    sectionCount: number,
    showSectionCount: boolean,
    locale: string,
    gt: ReturnType<typeof useGT>
): string {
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

interface SummaryTriggerProps
    extends React.ComponentProps<typeof PopoverTrigger> {
    resultsSummary: string;
    sectionCount: number;
    showSectionCount: boolean;
}

export function SummaryTrigger({
    resultsSummary,
    sectionCount,
    showSectionCount,
    openOnHover = true,
    ...props
}: SummaryTriggerProps) {
    const gt = useGT();
    const locale = useLocale();

    const label = formatSummaryLabel(
        resultsSummary,
        sectionCount,
        showSectionCount,
        locale,
        gt
    );

    return (
        <PopoverTrigger {...props} openOnHover={openOnHover}>
            <Grid2x2 aria-hidden className="inline-block size-3.5 shrink-0" />
            <span className="ms-1 min-w-0 truncate">
                <TextMorph>{label}</TextMorph>
            </span>
        </PopoverTrigger>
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
                    <PopoverClose
                        onClick={onClear}
                        render={<DataListItemButton />}
                    >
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
