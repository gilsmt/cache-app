import "server-only";

import { isAbortError } from "@/lib/common/abort";
import { mapConcurrent } from "@/lib/common/array";
import { createLogger } from "@/lib/common/logs/console/logger";
import { getRedisClient } from "@/lib/common/redis";
import type { FetchHttpRedirectResult } from "@/lib/common/security/fetch";
import { fetchPublicRedirect } from "@/lib/common/security/fetch";

const log = createLogger("preview:health");

const PROBE_TIMEOUT_MS = 8000;
const PROBE_REDIRECT_LIMIT = 5;
const PROBE_HEADERS = {
    Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
    "User-Agent": "CacheLinkCheck/1.0 (+https://www.cachd.app)",
} as const;

const PROBE_CONCURRENCY = 5;
/** Sustain ~100 checks/min so a 2500-item library finishes in ~25 minutes. */
const PROBE_BUDGET_WINDOW_MS = 60_000;
const PROBE_BUDGET_MAX_PER_WINDOW = 100;
const PROBE_BUDGET_REDIS_KEY_PREFIX = "library:link-probe:budget:";
const CLAIM_PROBE_BUDGET_SCRIPT = `
    local amount = tonumber(ARGV[1])
    local limit = tonumber(ARGV[2])
    local windowMs = tonumber(ARGV[3])
    local ttlMs = redis.call("PTTL", KEYS[1])
    if amount > limit then
        return windowMs
    end
    if ttlMs < 0 then
        redis.call("SET", KEYS[1], amount, "PX", windowMs)
        return 0
    end
    local count = tonumber(redis.call("GET", KEYS[1]))
    if count + amount > limit then
        return math.max(1, ttlMs)
    end
    redis.call("INCRBY", KEYS[1], amount)
    return 0
`;

type UrlHealthStatus = "ambiguous" | "reachable" | "unreachable";

export interface UrlHealthResult {
    status: UrlHealthStatus;
    url: string;
}

interface UrlHealthBatchOutcome {
    rateLimited: boolean;
    results: UrlHealthResult[];
    retryAfterMs: number;
}

export async function checkUrlHealthBatch(
    urls: readonly string[],
    userId: string
): Promise<UrlHealthBatchOutcome> {
    const uniqueUrls = new Set(urls);
    const budget = await tryConsumeProbeBudget(userId, uniqueUrls.size);
    if (!budget.allowed) {
        return {
            rateLimited: true,
            results: [],
            retryAfterMs: budget.retryAfterMs,
        };
    }

    const results = await mapConcurrent(
        [...uniqueUrls],
        async (url): Promise<UrlHealthResult> => ({
            status: await probeHttpUrl(url),
            url,
        }),
        PROBE_CONCURRENCY
    );
    return { rateLimited: false, results, retryAfterMs: 0 };
}

export async function probeHttpUrl(url: string): Promise<UrlHealthStatus> {
    let result: FetchHttpRedirectResult;
    try {
        result = await fetchPublicRedirect(url, {
            headers: PROBE_HEADERS,
            maxRedirects: PROBE_REDIRECT_LIMIT,
            method: "GET",
            timeoutMs: PROBE_TIMEOUT_MS,
        });
    } catch (error) {
        // Timeouts and transport failures are often transient; do not
        // treat them as confirmed dead links, but log for observability.
        log.warn("Link reachability probe transport failed", {
            aborted: isAbortError(error),
            error,
            url,
        });
        return "ambiguous";
    }

    if (result.status !== "response") {
        return "ambiguous";
    }

    const { response } = result;
    await response.body?.cancel().catch((error: unknown) => {
        log.debug("Failed to discard URL probe response body", { error });
    });

    if (response.status === 404 || response.status === 410) {
        return "unreachable";
    }
    if (response.status >= 200 && response.status < 400) {
        return "reachable";
    }
    return "ambiguous";
}

async function tryConsumeProbeBudget(
    userId: string,
    amount: number
): Promise<{ allowed: boolean; retryAfterMs: number }> {
    if (amount <= 0) {
        return { allowed: true, retryAfterMs: 0 };
    }

    const redis = getRedisClient();
    if (!redis) {
        throw new Error("Redis is required to check URL health.");
    }

    const retryAfterMs = await redis.eval(CLAIM_PROBE_BUDGET_SCRIPT, {
        keys: [`${PROBE_BUDGET_REDIS_KEY_PREFIX}${userId}`],
        arguments: [
            String(amount),
            String(PROBE_BUDGET_MAX_PER_WINDOW),
            String(PROBE_BUDGET_WINDOW_MS),
        ],
    });
    if (typeof retryAfterMs !== "number" || retryAfterMs < 0) {
        throw new Error("Redis returned an invalid URL health budget result.");
    }

    return retryAfterMs === 0
        ? { allowed: true, retryAfterMs: 0 }
        : { allowed: false, retryAfterMs: Math.max(1000, retryAfterMs) };
}
