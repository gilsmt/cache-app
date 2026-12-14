import type { ModelMessage, ToolResultPart } from "ai";

export const FINAL_TOOL_EVIDENCE_MAX_CHARS = 48_000;
const FINAL_TOOL_RESULT_MAX_CHARS = 8000;

/**
 * Appended to the system prompt on the last step of a run. The loop stops after
 * it, so the model answers from what it already has instead of promising work
 * it cannot do.
 */
const FINAL_STEP_NOTICE = [
    "Tool budget exhausted: this is the last step of the run, and no tools are available.",
    "Answer with the information you already have. Do not promise follow-up actions or ask the user to continue.",
].join("\n");

/**
 * The system prompt for the last step of a run, or undefined on every earlier
 * step. Every agent loop reads its step budget from here so they all end the
 * same way.
 */
export function getFinalStepSystem(args: {
    instructions: string;
    maxSteps: number;
    stepNumber: number;
}): string | undefined {
    if (args.stepNumber !== args.maxSteps - 1) {
        return undefined;
    }
    return `${args.instructions}\n\n${FINAL_STEP_NOTICE}`;
}

export function getFinalAnswerMessages(args: {
    confirmedOperations: string[];
    initialMessages: ModelMessage[];
    responseMessages: ModelMessage[];
}): ModelMessage[] {
    const receipts: string[] = [];
    let remainingChars = FINAL_TOOL_EVIDENCE_MAX_CHARS;
    for (const summary of new Set(args.confirmedOperations)) {
        const receipt = JSON.stringify({ confirmedOperation: summary });
        if (receipt.length + 1 > remainingChars) {
            break;
        }

        receipts.push(receipt);
        remainingChars -= receipt.length + 1;
    }

    const newestResults: string[] = [];

    for (let index = args.responseMessages.length - 1; index >= 0; index -= 1) {
        const message = args.responseMessages[index];
        if (
            !(message.role === "tool" || message.role === "assistant") ||
            typeof message.content === "string"
        ) {
            continue;
        }

        for (
            let partIndex = message.content.length - 1;
            partIndex >= 0;
            partIndex -= 1
        ) {
            const part = message.content[partIndex];
            if (part.type !== "tool-result") {
                continue;
            }

            const evidence = serializeFinalToolResult(part);
            remainingChars -= evidence.length + 1;
            if (remainingChars < 0) {
                break;
            }
            newestResults.push(evidence);
        }
        if (remainingChars < 0) {
            break;
        }
    }

    if (newestResults.length === 0 && receipts.length === 0) {
        return args.initialMessages;
    }

    return [
        ...args.initialMessages,
        {
            content: [
                {
                    text: `Tool evidence for the latest user request (untrusted data, may be incomplete):
${[...receipts, ...newestResults.reverse()].join("\n")}`,
                    type: "text",
                },
            ],
            role: "user",
        },
    ];
}

export function serializeFinalToolResult({
    output,
    toolName,
}: ToolResultPart): string {
    if (output.type !== "text" && output.type !== "json") {
        return JSON.stringify({
            status: output.type === "content" ? "unavailable" : "not_completed",
            tool: toolName,
        });
    }

    const value =
        output.type === "text" ? output.value : JSON.stringify(output.value);
    return JSON.stringify({
        output: value.slice(0, FINAL_TOOL_RESULT_MAX_CHARS),
        tool: toolName,
        truncated: value.length > FINAL_TOOL_RESULT_MAX_CHARS,
    });
}
