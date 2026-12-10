import { APICallError, LoadAPIKeyError, RetryError } from "ai";
import * as z from "zod";
import { PRICE_TYPES } from "@/lib/billing/types";
import { TaggedError } from "@/lib/common/error";
import { createLogger } from "@/lib/common/logs/console/logger";
import { isRecord } from "@/lib/common/object";

const log = createLogger("intelligence:pipeline");

export const GenAiRequestProtectionError = TaggedError.create(
    "GenAiRequestProtectionError",
    z.object({ message: z.string() })
);

export const GenAiProtectionError = TaggedError.create(
    "GenAiProtectionError",
    z.object({
        feature: z.string(),
        message: z.string(),
        operation: z.string(),
        plan: z.enum(PRICE_TYPES),
        reason: z.enum(["quota_exceeded", "forbidden"]),
        requestedTokens: z.int().positive(),
        userId: z.string(),
    })
);

export const GenAiGenerationError = TaggedError.create(
    "GenAiGenerationError",
    z.object({
        message: z.string(),
        operation: z.string(),
        status: z.number().optional(),
    })
);

export const GenAiConfigurationError = TaggedError.create(
    "GenAiConfigurationError",
    z.object({
        message: z.string(),
        operation: z.string(),
    })
);

export const EmptyGenerationOutputError = TaggedError.create(
    "EmptyGenerationOutputError",
    z.object({})
);

export function unwrapProviderError(
    error: unknown,
    seen = new Set<unknown>()
): unknown {
    if (seen.has(error)) {
        return error;
    }
    seen.add(error);

    if (APICallError.isInstance(error) || LoadAPIKeyError.isInstance(error)) {
        return error;
    }

    if (GenAiConfigurationError.isInstance(error)) {
        return error;
    }

    if (RetryError.isInstance(error)) {
        return unwrapProviderError(error.lastError, seen);
    }

    if (!(isRecord(error) && error.cause)) {
        return error;
    }

    return unwrapProviderError(error.cause, seen);
}

export function getGenerationErrorLogFields(error: unknown): {
    kind: "provider" | "configuration" | "generation" | "unknown";
    retryable?: boolean;
    status?: number;
} {
    const cause = unwrapProviderError(error);

    if (APICallError.isInstance(cause)) {
        return {
            kind: "provider",
            retryable: cause.isRetryable,
            status: cause.statusCode,
        };
    }

    if (
        LoadAPIKeyError.isInstance(cause) ||
        GenAiConfigurationError.isInstance(cause)
    ) {
        return { kind: "configuration" };
    }

    if (GenAiGenerationError.isInstance(error)) {
        return { kind: "generation", status: error.data.status };
    }

    return { kind: "unknown" };
}

export type GenerationActionStatus =
    | "ERROR"
    | "FORBIDDEN"
    | "INVALID"
    | "QUOTA_EXCEEDED"
    | "UNAUTHORIZED";

interface GenerationFailure {
    message: string;
    status: "ERROR" | "FORBIDDEN" | "QUOTA_EXCEEDED";
    summary?: string;
}

export function mapGenerationFailure(
    error: unknown,
    args: {
        fallbackMessage: string;
        logLabel: string;
        summaryFallback?: string;
    }
): GenerationFailure {
    if (GenAiRequestProtectionError.isInstance(error)) {
        return { message: error.data.message, status: "FORBIDDEN" };
    }

    if (GenAiProtectionError.isInstance(error)) {
        return {
            message: error.data.message,
            status:
                error.data.reason === "quota_exceeded"
                    ? "QUOTA_EXCEEDED"
                    : "FORBIDDEN",
        };
    }

    if (GenAiGenerationError.isInstance(error)) {
        return {
            message: error.data.message,
            status: "ERROR",
            ...(args.summaryFallback === undefined
                ? {}
                : { summary: args.summaryFallback }),
        };
    }

    log.error(`Failed to ${args.logLabel}`, getGenerationErrorLogFields(error));
    return {
        message: args.fallbackMessage,
        status: "ERROR",
        ...(args.summaryFallback === undefined
            ? {}
            : { summary: args.summaryFallback }),
    };
}
