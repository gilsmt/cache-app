"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { cn } from "cn";
import { Plural, T, useGT, useLocale, Var } from "gt-next";
import * as HeatGraph from "heat-graph";
import type { LucideIcon } from "lucide-react";
import {
    CalendarDays,
    ChartPie,
    Check,
    Clock,
    Files,
    Grid2x2,
    Star,
} from "lucide-react";
import type * as React from "react";
import { TextMorph } from "torph/react";
import {
    DataList,
    DataListBarChart,
    DataListGroup,
    DataListItem,
    DataListItemButton,
    DataListLabel,
    DataListSection,
    DataListSectionContent,
    DataListSectionTrigger,
    DataListSeparator,
    DataListValue,
} from "@/components/ui/data-list";
import {
    Popover,
    PopoverClose,
    PopoverPopup,
    PopoverTrigger,
} from "@/components/ui/popover";
import type { ArtifactHost } from "@/lib/artifacts/host";
import type {
    ArtifactSummary,
    HostBreakdown,
    HostSegment,
} from "@/lib/artifacts/summary";
import { toLocalDateKey } from "@/lib/common/date";
import { formatSharePercent } from "@/lib/common/number";

const ACTIVITY_COLOR_SCALE = [
    "var(--muted)",
    "color-mix(in oklch, var(--primary) 20%, var(--muted))",
    "color-mix(in oklch, var(--primary) 40%, var(--muted))",
    "color-mix(in oklch, var(--primary) 65%, var(--muted))",
    "var(--primary)",
];

const ACTIVITY_WINDOW_DAY_COUNT = 365;

interface ActivityWindow {
    activity: ArtifactSummary["addedActivity"][number][];
    end: Date;
    start: Date;
    totalCount: number;
    yearCount: number;
}

interface DataListRow {
    icon: LucideIcon;
    isActive?: boolean;
    isDisabled?: boolean;
    key: string;
    label: React.ReactNode;
    onSelect?: () => void;
    value: number;
}

function formatShareValue(value: number, total: number): React.ReactNode {
    if (total <= 0) {
        return value;
    }

    return (
        <>
            {value}
            <span className="text-muted-foreground/80 tabular-nums">
                {" "}
                · {formatSharePercent(value, total)}
            </span>
        </>
    );
}

function formatAddedCount(
    count: number,
    gt: ReturnType<typeof useGT>,
    numbers: Intl.NumberFormat
): string {
    return count === 1
        ? gt("1 item added")
        : gt("{count} items added", { count: numbers.format(count) });
}

function getActivityWindow(
    activity: ArtifactSummary["addedActivity"]
): ActivityWindow {
    const now = new Date();
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const start = new Date(
        end.getFullYear(),
        end.getMonth(),
        end.getDate() - (ACTIVITY_WINDOW_DAY_COUNT - 1)
    );
    const startKey = toLocalDateKey(start);
    const endKey = toLocalDateKey(end);
    const yearStartKey = toLocalDateKey(new Date(end.getFullYear(), 0, 1));
    const windowedActivity: ArtifactSummary["addedActivity"][number][] = [];
    let totalCount = 0;
    let yearCount = 0;

    for (const point of activity) {
        if (point.date > endKey) {
            continue;
        }
        if (point.date >= yearStartKey) {
            yearCount += point.count;
        }
        if (point.date >= startKey) {
            windowedActivity.push(point);
            totalCount += point.count;
        }
    }

    windowedActivity.sort((a, b) => b.date.localeCompare(a.date));

    return {
        activity: windowedActivity,
        end,
        start,
        totalCount,
        yearCount,
    };
}

export function Summary(props: React.ComponentProps<typeof Popover>) {
    return <Popover {...props} />;
}

interface SummaryTriggerProps
    extends React.ComponentProps<typeof PopoverTrigger> {
    render: React.ReactElement;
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
    const count = new Intl.NumberFormat(locale).format(sectionCount);

    let label = gt("Showing {results}", { results: resultsSummary });
    if (showSectionCount) {
        label =
            sectionCount === 1
                ? gt("Showing {results}, 1 group", { results: resultsSummary })
                : gt("Showing {results}, {count} groups", {
                      count,
                      results: resultsSummary,
                  });
    }

    return (
        <PopoverTrigger {...props} openOnHover={openOnHover}>
            <Grid2x2
                aria-hidden
                className="inline-block size-3.5 shrink-0"
                focusable="false"
            />
            <span className="ms-1 min-w-0 truncate">
                <TextMorph>{label}</TextMorph>
            </span>
        </PopoverTrigger>
    );
}

export function SummaryPopup({
    className,
    side = "top",
    align = "start",
    positionMethod = "fixed",
    ...props
}: React.ComponentProps<typeof PopoverPopup>) {
    const gt = useGT();

    return (
        <PopoverPopup
            aria-label={gt("Library summary")}
            {...props}
            align={align}
            className={cn("min-w-72", className)}
            positionMethod={positionMethod}
            side={side}
        />
    );
}

interface SummaryDataListProps extends React.ComponentProps<typeof DataList> {
    activeHosts: readonly ArtifactHost[];
    hasLibraryItems: boolean;
    hostBreakdown: HostBreakdown;
    isDuplicatesFilterActive: boolean;
    linkCheckStatus?: string;
    onToggleDuplicates: () => void;
    onToggleHost: (host: ArtifactHost) => void;
    summary: ArtifactSummary;
}

export function SummaryDataList({
    activeHosts,
    children,
    className,
    hasLibraryItems,
    linkCheckStatus,
    hostBreakdown,
    isDuplicatesFilterActive,
    onToggleDuplicates,
    onToggleHost,
    summary,
    ...props
}: SummaryDataListProps) {
    const {
        addedActivity,
        addedInLast30DaysCount,
        duplicateCount,
        favoriteCount,
        itemCount,
    } = summary;
    const { itemCount: hostItemCount, segments: hostSegments } = hostBreakdown;

    const items: readonly DataListRow[] = [
        {
            icon: Star,
            key: "favorites",
            label: <T>Favorites</T>,
            value: favoriteCount,
        },
        {
            icon: Clock,
            key: "added-in-last-30-days",
            label: <T>Added in last 30 days</T>,
            value: addedInLast30DaysCount,
        },
        {
            icon: Files,
            isActive: isDuplicatesFilterActive,
            isDisabled: duplicateCount === 0 && !isDuplicatesFilterActive,
            key: "duplicates",
            label: <T>Duplicates</T>,
            onSelect: onToggleDuplicates,
            value: duplicateCount,
        },
    ];

    const hasHostSegments = hostSegments.length > 0;

    const endAddon = hasHostSegments ? (
        <DataListBarChart
            className="ml-auto max-w-1/3 group-data-open/collapsible:hidden"
            isDecorative
            segments={hostSegments}
        />
    ) : null;

    return (
        <DataList {...props} className={cn("-my-2", className)}>
            {children ? (
                <>
                    {children}
                    <DataListSeparator />
                </>
            ) : null}
            <DataListSection defaultOpen>
                <DataListSectionTrigger endAddon={endAddon}>
                    <T>Summary</T>
                </DataListSectionTrigger>
                <DataListSectionContent>
                    {hasHostSegments ? (
                        <>
                            <DataListBarChart
                                isDecorative
                                segments={hostSegments}
                            />
                            <DataListGroup>
                                {hostSegments.map((segment) => (
                                    <SummaryHostSegmentItem
                                        isActive={activeHosts.includes(
                                            segment.key
                                        )}
                                        itemCount={hostItemCount}
                                        key={segment.key}
                                        onToggleHost={onToggleHost}
                                        segment={segment}
                                    />
                                ))}
                            </DataListGroup>
                        </>
                    ) : null}
                    {!hasHostSegments && linkCheckStatus ? (
                        <p
                            className="text-muted-foreground col-span-full text-xs"
                            role="status"
                        >
                            {linkCheckStatus}
                        </p>
                    ) : null}
                    {hasHostSegments || linkCheckStatus ? null : (
                        <SummaryEmpty
                            description={
                                hasLibraryItems ? (
                                    <T>Try adjusting the current filters.</T>
                                ) : (
                                    <T>
                                        Saved items show up here grouped by
                                        host.
                                    </T>
                                )
                            }
                            icon={ChartPie}
                            title={
                                hasLibraryItems ? (
                                    <T>No matching items</T>
                                ) : (
                                    <T>No saved items yet</T>
                                )
                            }
                        />
                    )}
                </DataListSectionContent>
            </DataListSection>
            <DataListSeparator />
            <DataListSection>
                <DataListSectionTrigger>
                    <T>Library</T>
                </DataListSectionTrigger>
                <DataListSectionContent>
                    <DataListGroup>
                        {items.map(
                            ({
                                icon: Icon,
                                isActive = false,
                                isDisabled = false,
                                key,
                                label,
                                onSelect,
                                value,
                            }) => (
                                <DataListItem
                                    className={
                                        onSelect ? "relative" : undefined
                                    }
                                    key={key}
                                >
                                    <DataListLabel>
                                        {onSelect ? (
                                            <SummaryDataListAction
                                                isActive={isActive}
                                                isDisabled={isDisabled}
                                                onClick={onSelect}
                                            >
                                                {label}
                                            </SummaryDataListAction>
                                        ) : (
                                            label
                                        )}
                                    </DataListLabel>
                                    <DataListValue>
                                        <Icon aria-hidden focusable="false" />
                                        {formatShareValue(value, itemCount)}
                                    </DataListValue>
                                </DataListItem>
                            )
                        )}
                    </DataListGroup>
                </DataListSectionContent>
            </DataListSection>
            <DataListSeparator />
            <DataListSection>
                <DataListSectionTrigger>
                    <T>Activity</T>
                </DataListSectionTrigger>
                <DataListSectionContent>
                    <SummaryActivity activity={addedActivity} />
                </DataListSectionContent>
            </DataListSection>
        </DataList>
    );
}

export function SummaryDataListTrigger(
    props: React.ComponentProps<typeof PopoverClose>
) {
    return <PopoverClose {...props} render={<DataListItemButton />} />;
}

interface SummaryEmptyProps {
    description: React.ReactNode;
    icon: LucideIcon;
    title: React.ReactNode;
}

function SummaryEmpty({ description, icon: Icon, title }: SummaryEmptyProps) {
    return (
        <div className="col-span-full flex flex-col items-center gap-1.5 px-2 py-6 text-center">
            <span className="bg-muted text-muted-foreground flex size-8 items-center justify-center rounded-full">
                <Icon aria-hidden className="size-4" focusable="false" />
            </span>
            <p className="text-foreground text-xs leading-tight font-medium">
                {title}
            </p>
            <p className="text-muted-foreground max-w-55 text-xs leading-snug text-balance">
                {description}
            </p>
        </div>
    );
}

interface SummaryDataListActionProps {
    children: React.ReactNode;
    isActive: boolean;
    isDisabled?: boolean;
    onClick: () => void;
}

function SummaryDataListAction({
    children,
    isActive,
    isDisabled = false,
    onClick,
}: SummaryDataListActionProps) {
    return (
        <button
            aria-pressed={isActive}
            className="focus-visible:after:ring-ring inline-flex max-w-full cursor-pointer items-center gap-1 text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-md focus-visible:after:ring-2 disabled:cursor-default disabled:opacity-50"
            disabled={isDisabled}
            onClick={onClick}
            type="button"
        >
            {children}
            {isActive ? (
                <Check
                    aria-hidden
                    className="size-3 shrink-0"
                    focusable="false"
                />
            ) : null}
        </button>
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
        <DataListItem className="relative" segmentKey={segment.key}>
            <DataListLabel>
                <SummaryDataListAction
                    isActive={isActive}
                    onClick={handleToggleHost}
                >
                    {segment.label}
                </SummaryDataListAction>
            </DataListLabel>
            <DataListValue>
                <span className="flex size-4 shrink-0 items-center justify-center sm:size-3.5">
                    <span
                        aria-hidden
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: segment.color }}
                    />
                </span>
                {formatShareValue(segment.value, itemCount)}
            </DataListValue>
        </DataListItem>
    );
}

interface SummaryActivityProps {
    activity: ArtifactSummary["addedActivity"];
}

function SummaryActivity({ activity: activityProp }: SummaryActivityProps) {
    const gt = useGT();
    const locale = useLocale();

    const { activity, end, start, totalCount, yearCount } =
        getActivityWindow(activityProp);

    if (totalCount <= 0) {
        return (
            <div className="col-span-full grid w-full min-w-0 gap-2">
                <SummaryEmpty
                    description={<T>New saves light up this year view.</T>}
                    icon={CalendarDays}
                    title={<T>No activity in the past year</T>}
                />
                <SummaryActivityStatus count={yearCount} />
            </div>
        );
    }

    const numbers = new Intl.NumberFormat(locale);
    const dateFormatter = new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
    });
    const monthFormatter = new Intl.DateTimeFormat(locale, { month: "short" });

    return (
        <div className="col-span-full grid w-full min-w-0 gap-2">
            <HeatGraph.Root
                aria-label={
                    totalCount === 1
                        ? gt("Daily activity over the past year, 1 item added")
                        : gt(
                              "Daily activity over the past year, {count} items added",
                              { count: numbers.format(totalCount) }
                          )
                }
                className="grid gap-2"
                colorScale={ACTIVITY_COLOR_SCALE}
                data={activity}
                end={end}
                role="img"
                start={start}
                weekStart="monday"
            >
                <div className="text-muted-foreground/80 relative h-3 text-[10px]">
                    <HeatGraph.MonthLabels>
                        {({ label, totalWeeks }) =>
                            label.month % 3 === 0 ? (
                                <span
                                    className={cn(
                                        "absolute text-nowrap",
                                        label.column === totalWeeks - 1 &&
                                            "-translate-x-full"
                                    )}
                                    style={{
                                        left: `${(label.column / totalWeeks) * 100}%`,
                                    }}
                                >
                                    {monthFormatter.format(
                                        new Date(2000, label.month, 1)
                                    )}
                                </span>
                            ) : null
                        }
                    </HeatGraph.MonthLabels>
                </div>
                <HeatGraph.Grid className="gap-px">
                    {() => (
                        <HeatGraph.Cell className="aspect-square rounded-[1px]" />
                    )}
                </HeatGraph.Grid>
                <HeatGraph.Tooltip className="bg-popover text-popover-foreground z-50 rounded-md border px-2 py-1 text-xs shadow-md">
                    {({ cell }) => (
                        <>
                            {formatAddedCount(cell.count, gt, numbers)}{" "}
                            {dateFormatter.format(cell.date)}
                        </>
                    )}
                </HeatGraph.Tooltip>
            </HeatGraph.Root>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
                <SummaryActivityStatus count={yearCount} />
                <div
                    aria-hidden="true"
                    className="text-muted-foreground ms-auto flex shrink-0 items-center gap-0.75 text-[10px]"
                >
                    <span>
                        <T>Less</T>
                    </span>
                    {ACTIVITY_COLOR_SCALE.map((color) => (
                        <span
                            className="size-1.5 rounded-xs"
                            key={color}
                            style={{ backgroundColor: color }}
                        />
                    ))}
                    <span>
                        <T>More</T>
                    </span>
                </div>
            </div>
            <details className="text-muted-foreground text-xs">
                <summary className="focus-visible:ring-ring cursor-pointer rounded-sm py-1 focus-visible:ring-2">
                    <T>Activity by date</T>
                </summary>
                <ul className="text-foreground mt-1 grid gap-1">
                    {activity.map(({ count, date }) => (
                        <li
                            className="flex flex-wrap justify-between gap-x-2"
                            key={date}
                        >
                            <time dateTime={date}>
                                {dateFormatter.format(
                                    new Date(`${date}T00:00:00`)
                                )}
                            </time>
                            <span>{formatAddedCount(count, gt, numbers)}</span>
                        </li>
                    ))}
                </ul>
            </details>
        </div>
    );
}

interface SummaryActivityStatusProps {
    count: number;
}

function SummaryActivityStatus({ count }: SummaryActivityStatusProps) {
    const locale = useLocale();

    const formattedCount = new Intl.NumberFormat(locale).format(count);

    return (
        <span className="text-muted-foreground text-[10px]">
            <T>
                <Plural
                    locale={locale}
                    n={count}
                    one={
                        <>
                            <Var>{formattedCount}</Var> entry this year
                        </>
                    }
                    other={
                        <>
                            <Var>{formattedCount}</Var> entries this year
                        </>
                    }
                />
            </T>
        </span>
    );
}
