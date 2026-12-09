import { getWorkflowMetadata } from "workflow";
import {
    executeAutomationRun,
    prepareAutomationRunForWorkflow,
} from "@/lib/session/automations/workflow";

export async function automationRunWorkflow(runId: string, leaseId?: string) {
    "use workflow";

    const { workflowRunId } = getWorkflowMetadata();
    const ready = await prepareAutomationRunForWorkflow({
        leaseId,
        runId,
        workflowRunId,
    });

    if (!ready) {
        return { status: "skipped" };
    }

    await executeAutomationRun(ready);
    return { status: "succeeded" };
}
