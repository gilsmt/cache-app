import * as z from "zod";
import type { Dayjs } from "@/lib/common/dayjs";
import { dayjs } from "@/lib/common/dayjs";
import { formatTimeOfDayMinutes } from "@/lib/common/time";
import { AutomationCadence } from "@/prisma/client/enums";

const LOCAL_DATE_FORMAT = "YYYY-MM-DD";

export const AutomationScheduleSchema = z
    .object({
        cadence: z.enum(AutomationCadence),
        monthDay: z.int().min(1).max(31).nullish(),
        timeOfDayMinutes: z.int().min(0).max(1439),
        timezone: z
            .string()
            .trim()
            .min(1)
            .refine(isValidTimezone, "Choose a valid time zone."),
        weekDay: z.int().min(0).max(6).nullish(),
    })
    .refine(
        ({ cadence, weekDay }) =>
            cadence !== "weekly" || (weekDay !== null && weekDay !== undefined),
        { path: ["weekDay"], error: "Choose a day of the week." }
    )
    .refine(
        ({ cadence, monthDay }) =>
            cadence !== "monthly" ||
            (monthDay !== null && monthDay !== undefined),
        { path: ["monthDay"], error: "Choose a day of the month." }
    )
    .brand<"AutomationSchedule">();

export type AutomationScheduleInput = z.infer<typeof AutomationScheduleSchema>;

export function computeNextRunAtUtc(args: {
    afterUtc: Date;
    previousScheduledForUtc?: Date;
    schedule: AutomationScheduleInput;
}): Date {
    const { afterUtc, previousScheduledForUtc, schedule } = args;

    // Compare epoch values below because zoned isAfter can recalculate the DST offset.
    const localAfter = dayjs(afterUtc).tz(schedule.timezone);
    const candidate = computeLocalCandidateAfter(localAfter, schedule);
    if (
        previousScheduledForUtc &&
        candidate.format(LOCAL_DATE_FORMAT) ===
            dayjs(previousScheduledForUtc)
                .tz(schedule.timezone)
                .format(LOCAL_DATE_FORMAT)
    ) {
        // A clock fold can expose the same scheduled wall time at a second instant.
        return computeLocalCandidateAfter(candidate, schedule).utc().toDate();
    }
    return candidate.utc().toDate();
}

function computeLocalCandidateAfter(
    localAfter: Dayjs,
    schedule: AutomationScheduleInput
): Dayjs {
    if (schedule.cadence === "daily") {
        return advanceDaily(localAfter, schedule);
    }
    if (schedule.cadence === "weekly") {
        return advanceWeekly(localAfter, schedule);
    }
    return advanceMonthly(localAfter, schedule);
}

function advanceDaily(
    localAfter: Dayjs,
    schedule: AutomationScheduleInput
): Dayjs {
    let candidate = buildLocalWallClockCandidate(
        localAfter,
        schedule.timeOfDayMinutes,
        schedule.timezone
    );
    if (candidate.valueOf() <= localAfter.valueOf()) {
        candidate = buildLocalWallClockCandidate(
            localAfter.add(1, "day"),
            schedule.timeOfDayMinutes,
            schedule.timezone
        );
    }
    return candidate;
}

function advanceWeekly(
    localAfter: Dayjs,
    schedule: AutomationScheduleInput
): Dayjs {
    let candidate = buildLocalWallClockCandidate(
        localAfter.day(schedule.weekDay ?? 0),
        schedule.timeOfDayMinutes,
        schedule.timezone
    );
    if (candidate.valueOf() <= localAfter.valueOf()) {
        candidate = buildLocalWallClockCandidate(
            candidate.add(1, "week"),
            schedule.timeOfDayMinutes,
            schedule.timezone
        );
    }
    return candidate;
}

function advanceMonthly(
    localAfter: Dayjs,
    schedule: AutomationScheduleInput
): Dayjs {
    let candidate = buildMonthlyCandidate(localAfter, schedule);
    if (candidate.valueOf() <= localAfter.valueOf()) {
        candidate = buildMonthlyCandidate(localAfter.add(1, "month"), schedule);
    }
    return candidate;
}

function buildMonthlyCandidate(
    localDate: Dayjs,
    schedule: AutomationScheduleInput
): Dayjs {
    const monthStart = parseZonedWallClock(
        `${localDate.format("YYYY-MM")}-01T00:00:00`,
        schedule.timezone
    );
    const day = Math.min(schedule.monthDay ?? 1, monthStart.daysInMonth());

    return buildLocalWallClockCandidate(
        monthStart.date(day),
        schedule.timeOfDayMinutes,
        schedule.timezone
    );
}

function buildLocalWallClockCandidate(
    localDate: Dayjs,
    timeOfDayMinutes: number,
    timezone: string
): Dayjs {
    return parseZonedWallClock(
        `${localDate.format(LOCAL_DATE_FORMAT)}T${formatTimeOfDayMinutes(timeOfDayMinutes)}:00`,
        timezone
    );
}

function parseZonedWallClock(value: string, timezone: string): Dayjs {
    const parsed = dayjs.tz(value, timezone);
    return dayjs(parsed.valueOf()).tz(timezone);
}

function isValidTimezone(timezone: string): boolean {
    try {
        return dayjs.tz(new Date(), timezone).isValid();
    } catch {
        return false;
    }
}
