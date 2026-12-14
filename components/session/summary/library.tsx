"use client";

import { T, useGT } from "gt-next";
import { Clock, Files, Star } from "lucide-react";
import {
    DataListAction,
    DataListGroup,
    DataListItem,
    DataListLabel,
    DataListSection,
    DataListSectionContent,
    DataListSectionTrigger,
    DataListShareValue,
    DataListValue,
} from "@/components/ui/data-list";
import type { DuplicateRemovalPreview } from "@/lib/artifacts/duplicates";
import type { ArtifactSummary } from "@/lib/artifacts/summary";

interface SummaryLibrarySectionProps {
    duplicatePreview: DuplicateRemovalPreview;
    isDuplicatesFilterActive: boolean;
    onToggleDuplicates: () => void;
    summary: ArtifactSummary;
}

export function SummaryLibrarySection({
    duplicatePreview,
    isDuplicatesFilterActive,
    onToggleDuplicates,
    summary,
}: SummaryLibrarySectionProps) {
    const gt = useGT();

    const { addedInLast30DaysCount, duplicateCount, favoriteCount, itemCount } =
        summary;

    return (
        <DataListSection>
            <DataListSectionTrigger>
                <T>Library</T>
            </DataListSectionTrigger>
            <DataListSectionContent>
                <DataListGroup>
                    <DataListItem>
                        <DataListLabel>
                            <T>Favorites</T>
                        </DataListLabel>
                        <DataListValue>
                            <Star aria-hidden />
                            <DataListShareValue
                                total={itemCount}
                                value={favoriteCount}
                            />
                        </DataListValue>
                    </DataListItem>
                    <DataListItem>
                        <DataListLabel>
                            <T>Added in last 30 days</T>
                        </DataListLabel>
                        <DataListValue>
                            <Clock aria-hidden />
                            <DataListShareValue
                                total={itemCount}
                                value={addedInLast30DaysCount}
                            />
                        </DataListValue>
                    </DataListItem>
                    <DataListItem className="relative">
                        <DataListLabel>
                            <DataListAction
                                disabled={
                                    duplicateCount === 0 &&
                                    !isDuplicatesFilterActive
                                }
                                isActive={isDuplicatesFilterActive}
                                onClick={onToggleDuplicates}
                            >
                                <T>Duplicates</T>
                            </DataListAction>
                        </DataListLabel>
                        <DataListValue>
                            <Files aria-hidden />
                            {gt(
                                "{count, plural, one {# extra copy} other {# extra copies}}",
                                { count: duplicatePreview.extraCount }
                            )}
                        </DataListValue>
                    </DataListItem>
                </DataListGroup>
                {duplicateCount > 0 ? (
                    <p className="text-muted-foreground col-span-full text-xs leading-snug">
                        {gt(
                            "{count, plural, one {# bookmark shares its URL with another save.} other {# bookmarks share URLs.}}",
                            { count: duplicateCount }
                        )}
                        {duplicatePreview.unmatchedIds.size > 0 ? (
                            <span className="mt-1 block">
                                {gt(
                                    "{count, plural, one {# extra copy has a favorite or collection the oldest copy lacks.} other {# extra copies have favorites or collections the oldest copies lack.}}",
                                    {
                                        count: duplicatePreview.unmatchedIds
                                            .size,
                                    }
                                )}
                            </span>
                        ) : null}
                    </p>
                ) : null}
            </DataListSectionContent>
        </DataListSection>
    );
}
