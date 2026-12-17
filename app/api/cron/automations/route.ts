import { serverEnv } from "@/env/server";
import { createLogger } from "@/lib/common/logs/console/logger";
import { safeCompare } from "@/lib/common/security/compare";
import {
    hasAutomationCronWork,
    refreshAutomationCronWakeCache,
} from "@/lib/session/automations/cron";

const log = createLogger("automations:cron");

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
    if (
        !isAuthorizedCronRequest(request) &&
        serverEnv.NODE_ENV === "production"
    ) {
        return Response.json(
            { error: "Unauthorized" },
            { headers: NO_STORE_HEADERS, status: 401 }
        );
    }

    const now = new Date();
    if (!(await hasAutomationCronWork(now))) {
        return Response.json(
            {
                claimed: 0,
                failedToStart: 0,
                recovered: 0,
                skipped: 0,
                started: 0,
                timedOut: 0,
            },
            { headers: NO_STORE_HEADERS }
        );
    }

    const { claimDueAutomationRuns, recoverStaleAutomationRuns } = await import(
        "@/lib/session/automations/service"
    );
    const { dispatchAutomationRun } = await import(
        "@/lib/session/automations/dispatch"
    );
    const recovered = await recoverStaleAutomationRuns(now);
    const claimed = await claimDueAutomationRuns({ now });

    const startedResults = await Promise.all(
        claimed.claimed.map(dispatchAutomationRun)
    );

    const started = startedResults.filter(Boolean).length;
    const failedToStart = startedResults.length - started;

    await refreshAutomationCronWakeCache();

    return Response.json(
        {
            claimed: claimed.claimed.length,
            failedToStart,
            recovered: recovered.recovered,
            skipped: claimed.skipped,
            started,
            timedOut: recovered.timedOut,
        },
        { headers: NO_STORE_HEADERS }
    );
}

function isAuthorizedCronRequest(request: Request): boolean {
    if (!serverEnv.CRON_SECRET && serverEnv.NODE_ENV !== "production") {
        return true;
    }

    const expected = serverEnv.CRON_SECRET;
    if (!expected) {
        log.warn("CRON_SECRET is not set.");
        return false;
    }

    const authorization = request.headers.get("authorization");
    if (!authorization) {
        return false;
    }

    return safeCompare(authorization, `Bearer ${expected}`);
}
