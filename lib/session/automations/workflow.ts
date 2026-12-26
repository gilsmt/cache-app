import { createLogger } from "@/lib/common/logs/console/logger";
import type { AutomationAgentInput } from "@/lib/session/ai/agents";
import type { AutomationWorkflowOutcome } from "./runner";

const AUTOMATION_AGENT_FAILURE = {
    errorCode: "agent_failed",
    errorMessage: "This automation failed before producing a result.",
    status: "failed",
    summaryMarkdown: "This automation failed before producing a result.",
} as const;

const log = createLogger("automations:workflow");

interface AutomationProtectionDenial {
    message: string;
    reason: "quota_exceeded" | "forbidden";
}

interface AutomationAgentRunPlan {
    feature: string;
    instructions: string;
    outputTokenLimit: number;
    userMessage: string;
}

export async function prepareAutomationRunForWorkflow(args: {
    leaseId?: string;
    runId: string;
    workflowRunId: string;
}) {
    "use step";
    const { markAutomationRunRunning } = await import("./service");
    return await markAutomationRunRunning(args);
}

export async function executeAutomationRun(ready: AutomationAgentInput) {
    let outcome: AutomationWorkflowOutcome;
    try {
        outcome = await resolveAutomationRunOutcome(ready);
    } catch (error) {
        log.error("Automation execution step failed", {
            error,
            runId: ready.runId,
        });
        outcome = AUTOMATION_AGENT_FAILURE;
    }

    const status = await finishAutomationRunForWorkflow({
        ...outcome,
        runId: ready.runId,
    });
    return { status };
}

async function resolveAutomationRunOutcome(
    ready: AutomationAgentInput
): Promise<AutomationWorkflowOutcome> {
    const plan = await prepareAutomationAgentRun(ready);
    const denial = await protectAutomationAgentRun({
        feature: plan.feature,
        outputTokenLimit: plan.outputTokenLimit,
        prompt: `${plan.instructions}\n\n${plan.userMessage}`,
        userId: ready.userId,
    });
    if (denial) {
        return {
            errorCode: denial.reason,
            errorMessage: denial.message,
            status: "failed",
            summaryMarkdown:
                "This automation was blocked by AI usage protection before it ran.",
        };
    }

    return await runAutomationAgentForWorkflow({
        input: ready,
        instructions: plan.instructions,
        userMessage: plan.userMessage,
    });
}

async function prepareAutomationAgentRun(
    input: AutomationAgentInput
): Promise<AutomationAgentRunPlan> {
    "use step";

    const { automationAgent } = await import("@/lib/session/ai/agents");
    return {
        feature: automationAgent.feature,
        instructions: automationAgent.instructions,
        outputTokenLimit: automationAgent.outputTokenLimit,
        userMessage: automationAgent.userMessage(input),
    };
}

async function protectAutomationAgentRun(args: {
    feature: string;
    outputTokenLimit: number;
    prompt: string;
    userId: string;
}): Promise<AutomationProtectionDenial | null> {
    "use step";

    const { protectGenAiRequest } = await import("@/lib/session/ai/quotas");
    const { GenAiProtectionError } = await import("@/lib/session/ai/error");
    const { estimateTokensUsage } = await import("@/lib/session/ai/usage");

    try {
        await protectGenAiRequest({
            feature: args.feature,
            request: new Request("https://cache.local/internal/automations"),
            requestedTokens: estimateTokensUsage(
                args.prompt,
                args.outputTokenLimit
            ),
            userId: args.userId,
        });
        return null;
    } catch (error) {
        if (GenAiProtectionError.isInstance(error)) {
            return {
                message: error.data.message,
                reason: error.data.reason,
            };
        }
        throw error;
    }
}

async function runAutomationAgentForWorkflow(args: {
    input: AutomationAgentInput;
    instructions: string;
    userMessage: string;
}): Promise<AutomationWorkflowOutcome> {
    "use step";

    const [
        { automationAgent },
        { resolveRegisteredModel },
        { createAgentRunState },
        { runAutomationAgent },
    ] = await Promise.all([
        import("@/lib/session/ai/agents"),
        import("@/lib/session/ai/resolver"),
        import("@/lib/session/ai/runner"),
        import("./runner"),
    ]);

    const state = createAgentRunState();
    return await runAutomationAgent({
        getModel: () => resolveRegisteredModel(automationAgent.operation),
        instructions: args.instructions,
        maxSteps: automationAgent.maxSteps,
        outputTokenLimit: automationAgent.outputTokenLimit,
        runId: args.input.runId,
        state,
        temperature: automationAgent.temperature,
        tools: automationAgent.tools({
            input: args.input,
            state,
            userId: args.input.userId,
        }),
        userMessage: args.userMessage,
    });
}

async function finishAutomationRunForWorkflow(
    args: AutomationWorkflowOutcome & { runId: string }
) {
    "use step";
    const { finishAutomationRun } = await import("./service");
    return await finishAutomationRun(args);
}
