"use client";

import { n, part, plural, T, useGT } from "gt-next";
import { Clock, Files, Star } from "lucide-react";
import {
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
                    <DataListItem>
                        <DataListLabel>
                            <DataListItemToggle
                                disabled={
                                    duplicateCount === 0 &&
                                    !isDuplicatesFilterActive
                                }
                                isActive={isDuplicatesFilterActive}
                                onClick={onToggleDuplicates}
                            >
                                <T>Duplicates</T>
                            </DataListItemToggle>
                        </DataListLabel>
                        <DataListValue>
                            <Files aria-hidden />
                            {gt`${plural(
                                { count: duplicatePreview.extraCount },
                                {
                                    one: part`${n} extra copy`,
                                    other: part`${n} extra copies`,
                                }
                            )}`}
                        </DataListValue>
                    </DataListItem>
                </DataListGroup>
                {duplicateCount > 0 ? (
                    <p className="text-muted-foreground col-span-full text-xs leading-snug">
                        {gt`${plural(
                            { count: duplicateCount },
                            {
                                one: part`${n} bookmark shares its URL with another save.`,
                                other: part`${n} bookmarks share URLs.`,
                            }
                        )}`}
                        {duplicatePreview.unmatchedIds.size > 0 ? (
                            <span className="mt-1 block">
                                {gt`${plural(
                                    {
                                        count: duplicatePreview.unmatchedIds
                                            .size,
                                    },
                                    {
                                        one: part`${n} extra copy has a favorite or collection the oldest copy lacks.`,
                                        other: part`${n} extra copies have favorites or collections the oldest copies lack.`,
                                    }
                                )}`}
                            </span>
                        ) : null}
                    </p>
                ) : null}
            </DataListSectionContent>
        </DataListSection>
    );
}
