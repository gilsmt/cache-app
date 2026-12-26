import { describe, expect, test } from "bun:test";
import { APICallError, wrapLanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { FatalError } from "workflow";
import { automationAgent } from "@/lib/session/ai/agents";
import { GenAiConfigurationError } from "@/lib/session/ai/error";
import type { AgentRunState } from "@/lib/session/ai/runner";
import { createAgentRunState } from "@/lib/session/ai/runner";
import type { AutomationTools } from "@/lib/session/automations/runner";
import { runAutomationAgent } from "@/lib/session/automations/runner";
import { contextStorage } from "@/node_modules/@workflow/core/dist/step/context-storage.js";

const BASE_USAGE = {
    inputTokens: {
        cacheRead: 25,
        cacheWrite: 0,
        noCache: 75,
        total: 100,
    },
    outputTokens: {
        reasoning: 0,
        text: 40,
        total: 40,
    },
};

function createFakeTools(state: AgentRunState): AutomationTools {
    const baseTools = automationAgent.tools({
        input: {
            collectionNameSnapshot: null,
            payloadScope: "all_library_items",
            prompt: "Summarize saved items.",
            runId: "run-test",
            scheduledForUtc: "2026-12-21T08:00:00.000Z",
            templateKey: null,
            userId: "user-test",
        },
        state,
        userId: "user-test",
    });

    return {
        ...baseTools,
        getAutomationPayloadSummary: {
            ...baseTools.getAutomationPayloadSummary,
            execute: () =>
                Promise.resolve({
                    itemCount: 2,
                    scope: "all_library_items",
                    truncated: false,
                }),
        },
        listAutomationPayloadItems: {
            ...baseTools.listAutomationPayloadItems,
            execute: () => {
                state.sources.push(
                    {
                        id: "item-1",
                        title: "Saved Article",
                        type: "library_item",
                        url: "https://example.com/article",
                    },
                    {
                        id: "item-1",
                        title: "Saved Article",
                        type: "library_item",
                        url: "https://example.com/article",
                    }
                );
                return Promise.resolve({
                    items: [
                        {
                            caption: "Saved Article",
                            collectionNames: [],
                            createdAt: "2026-12-20T08:00:00.000Z",
                            host: "other",
                            id: "item-1",
                            kind: "link",
                            postedAt: null,
                            textPreview: "Useful preview",
                            updatedAt: "2026-12-20T08:00:00.000Z",
                            url: "https://example.com/article",
                        },
                    ],
                    nextCursor: null,
                    truncated: false,
                });
            },
        },
    };
}

function runInsideWorkflowStepContext<T>(fn: () => Promise<T>): Promise<T> {
    return contextStorage.run(
        {
            ops: [],
            preCompletionOps: [],
            stepMetadata: {
                attempt: 1,
                maxAttempts: 4,
                stepId: "step_test",
                stepName: "step//test",
                stepStartedAt: new Date(),
            },
            workflowMetadata: {
                features: { encryption: false },
                url: "https://www.cachd.app",
                workflowName: "workflow//test",
                workflowRunId: "wrun_test",
                workflowStartedAt: new Date(),
            },
        },
        fn
    );
}

function wrapWithTestMiddleware(model: MockLanguageModelV4) {
    return wrapLanguageModel({
        middleware: { specificationVersion: "v4" },
        model,
    });
}

describe("runAutomationAgent", () => {
    test("succeeds with a wrapped LanguageModel inside a workflow step context", async () => {
        let callCount = 0;
        const model = wrapWithTestMiddleware(
            new MockLanguageModelV4({
                doGenerate: () => {
                    callCount += 1;
                    if (callCount === 1) {
                        return Promise.resolve({
                            content: [
                                {
                                    input: "{}",
                                    toolCallId: "call-1",
                                    toolName: "listAutomationPayloadItems",
                                    type: "tool-call" as const,
                                },
                            ],
                            finishReason: {
                                raw: "tool_calls",
                                unified: "tool-calls" as const,
                            },
                            usage: BASE_USAGE,
                            warnings: [],
                        });
                    }

                    return Promise.resolve({
                        content: [
                            {
                                text: "Found [Saved Article](https://example.com/article).",
                                type: "text" as const,
                            },
                        ],
                        finishReason: {
                            raw: "stop",
                            unified: "stop" as const,
                        },
                        usage: BASE_USAGE,
                        warnings: [],
                    });
                },
            })
        );

        const state = createAgentRunState();
        const outcome = await runInsideWorkflowStepContext(() =>
            runAutomationAgent({
                getModel: () => model,
                instructions: "Summarize saved items.",
                maxSteps: 6,
                outputTokenLimit: 1024,
                runId: "run-1",
                state,
                tools: createFakeTools(state),
                userMessage: "What did I save?",
            })
        );

        expect(outcome.status).toBe("succeeded");
        expect(outcome.summaryMarkdown).toBe(
            "Found [Saved Article](https://example.com/article)."
        );
        expect(outcome.sources).toEqual({
            sources: [
                {
                    id: "item-1",
                    title: "Saved Article",
                    type: "library_item",
                    url: "https://example.com/article",
                },
            ],
        });
        expect(outcome.usage).toEqual({
            cachedInputTokens: 50,
            inputTokens: 200,
            outputTokens: 80,
            totalTokens: 280,
        });
    });

    test("fails with evidence_unavailable when no tool verified sources", async () => {
        const model = wrapWithTestMiddleware(
            new MockLanguageModelV4({
                doGenerate: () =>
                    Promise.resolve({
                        content: [
                            {
                                text: "Unsupported summary without tool calls.",
                                type: "text" as const,
                            },
                        ],
                        finishReason: {
                            raw: "stop",
                            unified: "stop" as const,
                        },
                        usage: BASE_USAGE,
                        warnings: [],
                    }),
            })
        );

        const state = createAgentRunState();
        const outcome = await runAutomationAgent({
            getModel: () => model,
            instructions: "Summarize saved items.",
            maxSteps: 6,
            outputTokenLimit: 1024,
            runId: "run-2",
            state,
            tools: createFakeTools(state),
            userMessage: "What did I save?",
        });

        expect(outcome.status).toBe("failed");
        expect(outcome.errorCode).toBe("evidence_unavailable");
        expect(outcome.usage?.totalTokens).toBe(140);
    });

    test("prepends the step-limit caveat when the final step budget is reached", async () => {
        let callCount = 0;
        let finalStepToolChoiceType: string | undefined;

        const model = wrapWithTestMiddleware(
            new MockLanguageModelV4({
                doGenerate: (options) => {
                    callCount += 1;
                    if (callCount === 1) {
                        return Promise.resolve({
                            content: [
                                {
                                    input: "{}",
                                    toolCallId: "call-1",
                                    toolName: "listAutomationPayloadItems",
                                    type: "tool-call" as const,
                                },
                            ],
                            finishReason: {
                                raw: "tool_calls",
                                unified: "tool-calls" as const,
                            },
                            usage: BASE_USAGE,
                            warnings: [],
                        });
                    }

                    finalStepToolChoiceType = options.toolChoice?.type;
                    return Promise.resolve({
                        content: [
                            {
                                text: "Partial summary from retrieved saves.",
                                type: "text" as const,
                            },
                        ],
                        finishReason: {
                            raw: "stop",
                            unified: "stop" as const,
                        },
                        usage: BASE_USAGE,
                        warnings: [],
                    });
                },
            })
        );

        const state = createAgentRunState();
        const outcome = await runAutomationAgent({
            getModel: () => model,
            instructions: "Summarize saved items.",
            maxSteps: 2,
            outputTokenLimit: 1024,
            runId: "run-3",
            state,
            tools: createFakeTools(state),
            userMessage: "What did I save?",
        });

        expect(finalStepToolChoiceType).toBe("none");
        expect(outcome.status).toBe("succeeded");
        expect(outcome.summaryMarkdown).toStartWith(
            "> This run reached its limit. Some relevant evidence may be missing.\n\n"
        );
    });

    test("returns agent_failed with usage when generation stops before completing", async () => {
        const model = wrapWithTestMiddleware(
            new MockLanguageModelV4({
                doGenerate: () =>
                    Promise.resolve({
                        content: [
                            {
                                text: "Truncated output",
                                type: "text" as const,
                            },
                        ],
                        finishReason: {
                            raw: "length",
                            unified: "length" as const,
                        },
                        usage: BASE_USAGE,
                        warnings: [],
                    }),
            })
        );

        const state = createAgentRunState();
        const outcome = await runAutomationAgent({
            getModel: () => model,
            instructions: "Summarize saved items.",
            maxSteps: 6,
            outputTokenLimit: 1024,
            runId: "run-4",
            state,
            tools: createFakeTools(state),
            userMessage: "What did I save?",
        });

        expect(outcome.status).toBe("failed");
        expect(outcome.errorCode).toBe("agent_failed");
        expect(outcome.usage?.totalTokens).toBe(140);
    });

    test("wraps configuration and non-retryable API errors in FatalError", async () => {
        const state = createAgentRunState();
        const configError = new GenAiConfigurationError({
            message: "Missing API key",
            operation: "executeAutomationRun",
        });

        let caughtConfigError: unknown;
        try {
            await runAutomationAgent({
                getModel: () => {
                    throw configError;
                },
                instructions: "Summarize saved items.",
                maxSteps: 6,
                outputTokenLimit: 1024,
                runId: "run-5",
                state,
                tools: createFakeTools(state),
                userMessage: "What did I save?",
            });
        } catch (error) {
            caughtConfigError = error;
        }
        expect(FatalError.is(caughtConfigError)).toBe(true);
        expect((caughtConfigError as Error).cause).toBe(configError);

        const nonRetryableApiError = new APICallError({
            isRetryable: false,
            message: "Invalid request",
            requestBodyValues: {},
            statusCode: 400,
            url: "https://example.com/v1/responses",
        });
        const failingModel = wrapWithTestMiddleware(
            new MockLanguageModelV4({
                doGenerate: () => Promise.reject(nonRetryableApiError),
            })
        );

        let caughtApiError: unknown;
        try {
            await runAutomationAgent({
                getModel: () => failingModel,
                instructions: "Summarize saved items.",
                maxSteps: 6,
                outputTokenLimit: 1024,
                runId: "run-6",
                state,
                tools: createFakeTools(state),
                userMessage: "What did I save?",
            });
        } catch (error) {
            caughtApiError = error;
        }
        expect(FatalError.is(caughtApiError)).toBe(true);
    });

    test("rethrows retryable API errors without FatalError so the step can retry", async () => {
        const retryableApiError = new APICallError({
            isRetryable: true,
            message: "Service temporarily overloaded",
            requestBodyValues: {},
            responseHeaders: { "retry-after": "0" },
            statusCode: 503,
            url: "https://example.com/v1/responses",
        });
        const failingModel = wrapWithTestMiddleware(
            new MockLanguageModelV4({
                doGenerate: () => Promise.reject(retryableApiError),
            })
        );

        const state = createAgentRunState();
        let caughtError: unknown;
        try {
            await runAutomationAgent({
                getModel: () => failingModel,
                instructions: "Summarize saved items.",
                maxSteps: 6,
                outputTokenLimit: 1024,
                runId: "run-7",
                state,
                tools: createFakeTools(state),
                userMessage: "What did I save?",
            });
        } catch (error) {
            caughtError = error;
        }

        expect(caughtError).toBeDefined();
        expect(FatalError.is(caughtError)).toBe(false);
    });
});
