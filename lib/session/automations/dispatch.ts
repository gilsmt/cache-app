import "server-only";
import { createLogger } from "@/lib/common/logs/console/logger";
import { withRetry } from "@/lib/common/retry";
import { attachWorkflowRunId, markAutomationRunStartFailed } from "./service";

const log = createLogger("automations:dispatch");

export async function dispatchAutomationRun(run: {
    runId: string;
    leaseId: string;
}): Promise<boolean> {
    let workflowRunId: string;
    try {
        const [{ start }, { automationRunWorkflow }] = await Promise.all([
            import("workflow/api"),
            import("@/app/workflows/automation"),
        ]);
        const workflowRun = await start(automationRunWorkflow, [
            run.runId,
            run.leaseId,
        ]);
        workflowRunId = workflowRun.runId;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.error("Failed to start automation workflow", {
            error: message,
            runId: run.runId,
        });
        try {
            await markAutomationRunStartFailed({
                runId: run.runId,
                leaseId: run.leaseId,
            });
        } catch (markError) {
            log.error("Failed to mark automation run start-failed", {
                error:
                    markError instanceof Error
                        ? markError.message
                        : String(markError),
                runId: run.runId,
            });
        }
        return false;
    }

    try {
        await withRetry(
            () =>
                attachWorkflowRunId({
                    runId: run.runId,
                    leaseId: run.leaseId,
                    workflowRunId,
                }),
            { factor: 1, minTimeout: 50 }
        );
    } catch (error) {
        log.error("Failed to attach workflow run id", {
            error: error instanceof Error ? error.message : String(error),
            runId: run.runId,
            workflowRunId,
        });
    }
    return true;
}
