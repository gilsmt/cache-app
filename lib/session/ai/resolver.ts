import "server-only";

import { Buffer } from "node:buffer";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";
import { gateway, wrapLanguageModel } from "ai";
import { serverEnv } from "@/env/server";
import { createLogger } from "@/lib/common/logs/console/logger";
import { GenAiConfigurationError } from "./error";
import type { RegisteredModel } from "./model";
import { DEFAULT_REGISTERED_MODEL, parseRegisteredModel } from "./model";

const log = createLogger("intelligence:model");

interface Provider {
    apiKey: string | undefined;
    create: (args: { apiKey: string; model: RegisteredModel }) => LanguageModel;
    /** Vendor this provider serves; omitted for vendor-agnostic providers. */
    vendor?: string;
}

const providers: Provider[] = [
    {
        apiKey: serverEnv.AI_GATEWAY_API_KEY,
        create: ({ model }) => gateway(`${model.vendor}/${model.modelId}`),
    },
    {
        apiKey: serverEnv.GEMINI_API_KEY,
        create: ({ apiKey, model }) =>
            createGoogleGenerativeAI({ apiKey })(model.modelId),
        vendor: "google",
    },
    {
        apiKey: serverEnv.OPENROUTER_API_KEY,
        create: ({ apiKey, model }) =>
            createOpenRouter({ apiKey })(model.modelId),
        vendor: "openrouter",
    },
];

interface ResolvedProvider {
    apiKey: string;
    create: (args: { apiKey: string; model: RegisteredModel }) => LanguageModel;
}

function resolveProvider(model: RegisteredModel): ResolvedProvider | undefined {
    if (model.vendor === "responses") {
        const {
            OPENAI_COMPATIBLE_API_KEY: apiKey,
            OPENAI_COMPATIBLE_BASE_URL: baseURL,
        } = serverEnv;
        if (!(apiKey && baseURL)) {
            return undefined;
        }
        return {
            apiKey,
            create: ({ model: { modelId } }) =>
                createCompatibleResponsesModel({ apiKey, baseURL, modelId }),
        };
    }

    for (const provider of providers) {
        if (model.vendor === "openrouter" && provider.vendor !== "openrouter") {
            continue;
        }
        if (
            provider.apiKey &&
            (provider.vendor === undefined || provider.vendor === model.vendor)
        ) {
            return { apiKey: provider.apiKey, create: provider.create };
        }
    }
    return undefined;
}

export function resolveRegisteredModel(operation: string): LanguageModel {
    const registeredModel =
        serverEnv.CACHE_AI_MODEL ?? DEFAULT_REGISTERED_MODEL;

    const model = parseRegisteredModel(registeredModel);
    if (!model) {
        throw new GenAiConfigurationError({
            message: `Invalid model reference: ${registeredModel}`,
            operation,
        });
    }

    if (serverEnv.CACHE_AI_MODEL) {
        log.debug("Using configured AI model", { registeredModel });
    }

    const provider = resolveProvider(model);
    if (!provider) {
        const credentialHint = getProviderCredentialHint(model.vendor);
        throw new GenAiConfigurationError({
            message: `No provider available for model "${registeredModel}": set ${credentialHint}.`,
            operation,
        });
    }

    return provider.create({ apiKey: provider.apiKey, model });
}

export function isIntelligenceConfigured(): boolean {
    const registeredModel =
        serverEnv.CACHE_AI_MODEL ?? DEFAULT_REGISTERED_MODEL;
    const model = parseRegisteredModel(registeredModel);

    if (!model) {
        return false;
    }

    return !!resolveProvider(model);
}

function createCompatibleResponsesModel({
    apiKey,
    baseURL,
    modelId,
}: {
    apiKey: string;
    baseURL: string;
    modelId: string;
}): LanguageModel {
    return wrapLanguageModel({
        model: createOpenAI({ apiKey, baseURL }).responses(modelId),
        middleware: {
            specificationVersion: "v4",
            transformParams: ({ params }) => {
                const {
                    conversation: _conversation,
                    previousResponseId: _previousResponseId,
                    ...openAIOptions
                } = params.providerOptions?.openai ?? {};

                const prompt: typeof params.prompt = params.prompt.map(
                    (message) => {
                        if (message.role !== "user") {
                            return message;
                        }
                        return {
                            ...message,
                            content: message.content.map((part) => {
                                if (
                                    part.type !== "file" ||
                                    part.mediaType !== "text/plain" ||
                                    (part.data.type !== "text" &&
                                        part.data.type !== "data")
                                ) {
                                    return part;
                                }

                                const text =
                                    part.data.type === "text"
                                        ? part.data.text
                                        : decodeTextAttachment(part.data.data);
                                return {
                                    text: `Text attachment (data): ${part.filename ?? "untitled"}
${text}`,
                                    type: "text",
                                };
                            }),
                        };
                    }
                );

                return Promise.resolve({
                    ...params,
                    prompt,
                    providerOptions: {
                        ...params.providerOptions,
                        openai: { ...openAIOptions, store: false },
                    },
                });
            },
        },
    });
}

function decodeTextAttachment(data: string | Uint8Array): string {
    return typeof data === "string"
        ? Buffer.from(data, "base64").toString("utf8")
        : new TextDecoder().decode(data);
}

function getProviderCredentialHint(vendor: string): string {
    switch (vendor) {
        case "responses":
            return "OPENAI_COMPATIBLE_BASE_URL and OPENAI_COMPATIBLE_API_KEY";
        case "openrouter":
            return "OPENROUTER_API_KEY";
        default:
            return `AI_GATEWAY_API_KEY or a direct credential for vendor "${vendor}"`;
    }
}
