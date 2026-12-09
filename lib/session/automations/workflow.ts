import type { ModelCallStreamPart } from "@ai-sdk/workflow";
import { WorkflowAgent } from "@ai-sdk/workflow";
import { isStepCount } from "ai";
import { createLogger } from "@/lib/common/logs/console/logger";
import type { AutomationAgentInput } from "@/lib/session/ai/agents";
import { getFinalStepSystem } from "@/lib/session/ai/final-step";
import type { GenerationUsage } from "@/lib/session/ai/generate";
import { resolveRegisteredModel } from "@/lib/session/ai/resolver";
import type { AutomationAgentSource } from "@/lib/session/ai/runner";
import { createAgentRunState } from "@/lib/session/ai/runner";
import { summarizeStepUsage } from "@/lib/session/ai/usage";
import { normalizeGeneratedMarkdown } from "@/lib/session/formatter/markdown";

const AUTOMATION_AGENT_SOURCE_LIMIT = 100;

const log = createLogger("automations:workflow");

type AutomationRunSources =
    | {
          itemIds: string[];
      }
    | {
          sources: AutomationAgentSource[];
      };

interface AutomationAgentRunResult {
    sources: { sources: AutomationAgentSource[] };
    summaryMarkdown: string;
    usage?: GenerationUsage;
}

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
    try {
        const plan = await prepareAutomationAgentRun(ready);
        const denial = await protectAutomationAgentRun({
            feature: plan.feature,
            outputTokenLimit: plan.outputTokenLimit,
            prompt: `${plan.instructions}\n\n${plan.userMessage}`,
            userId: ready.userId,
        });

        if (denial) {
            await finishAutomationRunForWorkflow({
                errorCode: denial.reason,
                errorMessage: denial.message,
                runId: ready.runId,
                status: "failed",
                summaryMarkdown:
                    "This automation was blocked by AI usage protection before it ran.",
            });
            return;
        }

        const result = await runAutomationAgentForWorkflow({
            input: ready,
            instructions: plan.instructions,
            userMessage: plan.userMessage,
        });

        await finishAutomationRunForWorkflow({
            runId: ready.runId,
            sources: result.sources,
            status: "succeeded",
            summaryMarkdown: result.summaryMarkdown,
            usage: result.usage,
        });
    } catch (error) {
        log.error("Automation agent run failed", error);
        await finishAutomationRunForWorkflow({
            errorCode: "agent_failed",
            errorMessage:
                error instanceof Error ? error.message : String(error),
            runId: ready.runId,
            status: "failed",
            summaryMarkdown:
                "This automation failed before producing a result.",
        });
    }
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
}): Promise<AutomationAgentRunResult> {
    "use step";

    const { automationAgent } = await import("@/lib/session/ai/agents");
    const state = createAgentRunState();

    const agent = new WorkflowAgent({
        instructions: args.instructions,
        maxOutputTokens: automationAgent.outputTokenLimit,
        model: resolveRegisteredModel(automationAgent.operation),
        prepareStep: ({ stepNumber }) => {
            const system = getFinalStepSystem({
                instructions: args.instructions,
                maxSteps: automationAgent.maxSteps,
                stepNumber,
            });
            return system === undefined
                ? undefined
                : { system, toolChoice: "none" };
        },
        temperature: automationAgent.temperature,
        tools: automationAgent.tools({
            input: args.input,
            state,
            userId: args.input.userId,
        }),
    });

    const result = await agent.stream({
        messages: [
            {
                content: args.userMessage,
                role: "user",
            },
        ],
        stopWhen: isStepCount(automationAgent.maxSteps),
        writable: new WritableStream<ModelCallStreamPart>(),
    });

    return {
        sources: uniqueHosts(state.sources),
        summaryMarkdown: getFinalStepText(result.steps),
        usage: summarizeStepUsage(result.steps),
    };
}

async function finishAutomationRunForWorkflow(args: {
    errorCode?: string;
    errorMessage?: string;
    runId: string;
    sources?: AutomationRunSources;
    status: "succeeded" | "failed";
    summaryMarkdown?: string;
    usage?: GenerationUsage;
}) {
    "use step";
    const { finishAutomationRun } = await import("./service");
    await finishAutomationRun(args);
}

function getFinalStepText(steps: Array<{ text?: string }>): string {
    const finalText = steps.findLast((step) => step.text?.trim())?.text?.trim();
    if (finalText) {
        const normalized = normalizeGeneratedMarkdown(finalText);
        if (normalized) {
            return normalized;
        }
    }

    return "The automation completed, but it did not produce a text summary.";
}

function uniqueHosts(sources: AutomationAgentSource[]) {
    const byKey = new Map<string, AutomationAgentSource>();
    for (const source of sources) {
        const tag = source.type === "library_item" ? source.id : source.url;
        const key = `${source.type}:${tag}`;
        if (!byKey.has(key)) {
            byKey.set(key, source);
        }
    }
    return {
        sources: [...byKey.values()].slice(0, AUTOMATION_AGENT_SOURCE_LIMIT),
    };
}
