"use client";

import { cn } from "cn";
import { Plural, T, useGT, useLocale, Var } from "gt-next";
import * as HeatGraph from "heat-graph";
import { CalendarDays } from "lucide-react";
import {
    DataListEmpty,
    DataListSection,
    DataListSectionContent,
    DataListSectionTrigger,
} from "@/components/ui/data-list";
import type { ArtifactSummary } from "@/lib/artifacts/summary";
import { toLocalDateKey } from "@/lib/common/date";

const ACTIVITY_COLOR_SCALE = [
    "var(--muted)",
    "color-mix(in oklch, var(--primary) 20%, var(--muted))",
    "color-mix(in oklch, var(--primary) 40%, var(--muted))",
    "color-mix(in oklch, var(--primary) 65%, var(--muted))",
    "var(--primary)",
];

const ACTIVITY_WINDOW_DAY_COUNT = 365;

interface ActivityWindow {
    endKey: string;
    points: ArtifactSummary["addedActivity"][number][];
    startKey: string;
    totalCount: number;
    yearCount: number;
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
    const yearStartKey = `${endKey.slice(0, 4)}-01-01`;
    const points: ArtifactSummary["addedActivity"][number][] = [];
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
            points.push(point);
            totalCount += point.count;
        }
    }

    return {
        endKey,
        points,
        startKey,
        totalCount,
        yearCount,
    };
}

interface SummaryActivitySectionProps {
    activity: ArtifactSummary["addedActivity"];
}

export function SummaryActivitySection({
    activity,
}: SummaryActivitySectionProps) {
    return (
        <DataListSection>
            <DataListSectionTrigger>
                <T>Activity</T>
            </DataListSectionTrigger>
            <DataListSectionContent>
                <SummaryActivity activity={activity} />
            </DataListSectionContent>
        </DataListSection>
    );
}

interface SummaryActivityProps {
    activity: ArtifactSummary["addedActivity"];
}

function SummaryActivity({ activity }: SummaryActivityProps) {
    const gt = useGT();
    const locale = useLocale();

    const { endKey, points, startKey, totalCount, yearCount } =
        getActivityWindow(activity);

    if (totalCount <= 0) {
        return (
            <div className="col-span-full grid w-full min-w-0 gap-2">
                <DataListEmpty icon={CalendarDays}>
                    <T>No activity in the past year</T>
                </DataListEmpty>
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
                data={points}
                end={endKey}
                role="img"
                start={startKey}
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
                <HeatGraph.Tooltip className="bg-popover text-popover-foreground pointer-events-none z-50 rounded-md border px-2 py-1 text-xs text-nowrap shadow-md">
                    {({ cell }) => (
                        <>
                            {cell.count === 1
                                ? gt("1 item added")
                                : gt("{count} items added", {
                                      count: numbers.format(cell.count),
                                  })}{" "}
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
