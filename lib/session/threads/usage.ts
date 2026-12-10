import { Buffer } from "node:buffer";
import type { FilePart, ModelMessage } from "ai";
import { GEN_AI_QUOTAS } from "@/lib/billing/quotas";
import { CHARS_PER_TOKEN, estimateTokensUsage } from "@/lib/session/ai/usage";

// Model-independent reservation, not measured usage. Allow room for image tiling
// without charging the base64 transport encoding as if it were prompt text.
const IMAGE_TOKEN_RESERVATION = 8192;
// Page counts need a PDF parser. Use a floor and a decoded-byte estimate instead.
const DOCUMENT_TOKEN_RESERVATION_MIN = 8192;
const THREAD_HISTORY_TOKEN_LIMIT = 16_384;

export function getBoundedThreadModelMessages(args: {
    contextMessages: ModelMessage[];
    history: ModelMessage[];
    outputTokenLimit: number;
    system: string;
}): ModelMessage[] {
    const currentMessage = args.history.at(-1);
    if (currentMessage?.role !== "user") {
        throw new Error(
            "Thread history must end with the current user message."
        );
    }

    const requiredMessages = [...args.contextMessages, currentMessage];
    // Optional history must not consume capacity needed for the current turn.
    // Use the smallest plan as the floor without another entitlement lookup.
    let remainingTokens = Math.min(
        THREAD_HISTORY_TOKEN_LIMIT,
        GEN_AI_QUOTAS.free.fixedLimit -
            estimateThreadRequestTokens({
                modelMessages: requiredMessages,
                outputTokenLimit: args.outputTokenLimit,
                system: args.system,
            })
    );
    const recentHistory: ModelMessage[] = [];

    for (let index = args.history.length - 2; index >= 0; index -= 1) {
        const last = args.history[index];
        const preceding = args.history[index - 1];
        const turn = [last];

        if (last.role === "assistant" && preceding?.role === "user") {
            turn.unshift(preceding);
            index -= 1;
        }

        let selected = turn;
        let tokens = estimateThreadRequestTokens({
            modelMessages: selected,
            outputTokenLimit: 0,
            system: "",
        });

        if (tokens > remainingTokens) {
            selected = turn.map(omitHistoricalFiles);
            tokens = estimateThreadRequestTokens({
                modelMessages: selected,
                outputTokenLimit: 0,
                system: "",
            });
        }
        if (tokens > remainingTokens) {
            break;
        }

        recentHistory.push(...selected.reverse());
        remainingTokens -= tokens;
    }

    return [
        ...args.contextMessages,
        ...recentHistory.reverse(),
        currentMessage,
    ];
}

function omitHistoricalFiles(message: ModelMessage): ModelMessage {
    if (message.role !== "user" || typeof message.content === "string") {
        return message;
    }

    const text = message.content.filter((part) => part.type === "text");
    return text.length === message.content.length
        ? message
        : {
              ...message,
              content: [
                  ...text,
                  {
                      text: "[An earlier attachment is unavailable in this turn.]",
                      type: "text",
                  },
              ],
          };
}

export function estimateThreadRequestTokens(args: {
    modelMessages: ModelMessage[];
    outputTokenLimit: number;
    system: string;
}): number {
    let fileTokens = 0;
    const messagesForTokenEstimate = args.modelMessages.map((message) => {
        if (typeof message.content === "string") {
            return message;
        }
        return {
            ...message,
            content: message.content.map((part) => {
                if (part.type === "image") {
                    const { image: _image, ...rest } = part;
                    fileTokens += IMAGE_TOKEN_RESERVATION;
                    return rest;
                }
                if (part.type === "file" || part.type === "reasoning-file") {
                    const { data, ...rest } = part;
                    fileTokens += estimateFileTokens(data, part.mediaType);
                    return rest;
                }
                return part;
            }),
        };
    });

    return (
        estimateTokensUsage(
            `${args.system}\n${JSON.stringify(messagesForTokenEstimate)}`,
            args.outputTokenLimit
        ) + fileTokens
    );
}

function estimateFileTokens(data: FilePart["data"], mediaType: string): number {
    if (mediaType === "image" || mediaType.startsWith("image/")) {
        return IMAGE_TOKEN_RESERVATION;
    }
    if (data instanceof URL) {
        // Do not fetch URLs to estimate usage. The thread boundary permits only
        // inline data; provider references and remote files have no local size.
        if (data.protocol !== "data:") {
            return DOCUMENT_TOKEN_RESERVATION_MIN;
        }
        return estimateFileTokens(data.href, mediaType);
    }
    if (typeof data === "string") {
        const base64 = data.startsWith("data:")
            ? data.slice(data.indexOf(",") + 1)
            : data;
        if (mediaType === "text/plain") {
            return estimateTokensUsage(
                Buffer.from(base64, "base64").toString("utf8")
            );
        }
        const padding = base64.endsWith("==")
            ? 2
            : Number(base64.endsWith("="));
        return Math.max(
            DOCUMENT_TOKEN_RESERVATION_MIN,
            Math.ceil(((base64.length / 4) * 3 - padding) / CHARS_PER_TOKEN)
        );
    }
    if (data instanceof Uint8Array || data instanceof ArrayBuffer) {
        if (mediaType === "text/plain") {
            return estimateTokensUsage(new TextDecoder().decode(data));
        }
        return Math.max(
            DOCUMENT_TOKEN_RESERVATION_MIN,
            Math.ceil(data.byteLength / CHARS_PER_TOKEN)
        );
    }
    switch (data.type) {
        case "data":
            return estimateFileTokens(data.data, mediaType);
        case "url":
            return estimateFileTokens(data.url, mediaType);
        case "text":
            if (mediaType === "text/plain") {
                return estimateTokensUsage(data.text);
            }
            return Math.max(
                DOCUMENT_TOKEN_RESERVATION_MIN,
                Math.ceil(
                    Buffer.byteLength(data.text, "utf8") / CHARS_PER_TOKEN
                )
            );
        default:
            return DOCUMENT_TOKEN_RESERVATION_MIN;
    }
}
