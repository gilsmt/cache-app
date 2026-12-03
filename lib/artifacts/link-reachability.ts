import "server-only";

import { isAbortError } from "@/lib/common/abort";
import { mapConcurrent } from "@/lib/common/array";
import { createLogger } from "@/lib/common/logs/console/logger";
import { getRedisClient } from "@/lib/common/redis";
import type { FetchHttpRedirectResult } from "@/lib/common/security/fetch";
import { fetchPublicRedirect } from "@/lib/common/security/fetch";
import { prisma } from "@/prisma";
import { ARTIFACT_LINK_CHECK_BATCH_MAX, canCheckArtifactLink } from "./link";

const linkCheckLog = createLogger("artifact:check-links");

const PROBE_TIMEOUT_MS = 8000;
const PROBE_REDIRECT_LIMIT = 5;
const PROBE_CONCURRENCY = 5;
/** Sustain ~100 checks/min so a 2500-item library finishes in ~25 minutes. */
const PROBE_BUDGET_WINDOW_MS = 60_000;
const PROBE_BUDGET_MAX_PER_WINDOW = 100;
const PROBE_BUDGET_REDIS_KEY_PREFIX = "library:link-probe:budget:";
const PROBE_HEADERS = {
    Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
    "User-Agent": "CacheLinkCheck/1.0 (+https://www.cachd.app)",
} as const;

/** Process-local fallback when Redis is unavailable (single-instance only). */
const probeBudgetByUserId = new Map<
    string,
    { count: number; windowStartedAtMs: number }
>();

type LinkStatus = "ambiguous" | "reachable" | "unreachable";

export interface ArtifactLinkProbeResult {
    status: LinkStatus;
    url: string;
}

interface LinkCheckOutcome {
    rateLimited: boolean;
    results: ArtifactLinkProbeResult[];
    retryAfterMs: number;
}

export async function checkArtifactLinkReachability({
    itemIds,
    userId,
}: {
    itemIds: readonly string[];
    userId: string;
}): Promise<LinkCheckOutcome> {
    const uniqueIds = [...new Set(itemIds)].slice(
        0,
        ARTIFACT_LINK_CHECK_BATCH_MAX
    );
    const rows = await prisma.artifact.findMany({
        select: { kind: true, url: true },
        where: {
            deletedAt: null,
            id: { in: uniqueIds },
            kind: "link",
            userId,
        },
    });
    const urls = new Set<string>();
    for (const row of rows) {
        if (row.url !== null && canCheckArtifactLink(row)) {
            urls.add(row.url);
        }
    }

    const budget = await tryConsumeProbeBudget(userId, urls.size);
    if (!budget.allowed) {
        return {
            rateLimited: true,
            results: [],
            retryAfterMs: budget.retryAfterMs,
        };
    }

    const results = await mapConcurrent(
        [...urls],
        async (url): Promise<ArtifactLinkProbeResult> => ({
            status: await probeHttpUrl(url),
            url,
        }),
        PROBE_CONCURRENCY
    );
    return { rateLimited: false, results, retryAfterMs: 0 };
}

function tryConsumeLocalProbeBudget(
    userId: string,
    amount: number
): { allowed: boolean; retryAfterMs: number } {
    const now = Date.now();
    const current = probeBudgetByUserId.get(userId);
    if (!current || now - current.windowStartedAtMs >= PROBE_BUDGET_WINDOW_MS) {
        if (amount > PROBE_BUDGET_MAX_PER_WINDOW) {
            return { allowed: false, retryAfterMs: PROBE_BUDGET_WINDOW_MS };
        }
        probeBudgetByUserId.set(userId, {
            count: amount,
            windowStartedAtMs: now,
        });
        return { allowed: true, retryAfterMs: 0 };
    }
    if (current.count + amount > PROBE_BUDGET_MAX_PER_WINDOW) {
        return {
            allowed: false,
            retryAfterMs: Math.max(
                1000,
                PROBE_BUDGET_WINDOW_MS - (now - current.windowStartedAtMs)
            ),
        };
    }
    current.count += amount;
    return { allowed: true, retryAfterMs: 0 };
}

/**
 * Shared fixed-window budget via Redis when available; falls back to an
 * in-process Map so local/dev still rate-limits a single isolate.
 */
async function tryConsumeProbeBudget(
    userId: string,
    amount: number
): Promise<{ allowed: boolean; retryAfterMs: number }> {
    if (amount <= 0) {
        return { allowed: true, retryAfterMs: 0 };
    }

    const redis = getRedisClient();
    if (!redis) {
        return tryConsumeLocalProbeBudget(userId, amount);
    }

    try {
        const key = `${PROBE_BUDGET_REDIS_KEY_PREFIX}${userId}`;
        const count = await redis.incrBy(key, amount);
        if (count === amount) {
            await redis.pExpire(key, PROBE_BUDGET_WINDOW_MS);
        }
        if (count > PROBE_BUDGET_MAX_PER_WINDOW) {
            // Roll back this claim so concurrent batches don't overshoot forever.
            await redis.decrBy(key, amount);
            const ttlMs = await redis.pTTL(key);
            return {
                allowed: false,
                retryAfterMs: Math.max(
                    1000,
                    ttlMs > 0 ? ttlMs : PROBE_BUDGET_WINDOW_MS
                ),
            };
        }
        return { allowed: true, retryAfterMs: 0 };
    } catch (error) {
        linkCheckLog.warn(
            "Link probe Redis budget failed; using local fallback",
            {
                error,
                userId,
            }
        );
        return tryConsumeLocalProbeBudget(userId, amount);
    }
}

function classifyHttpStatus(status: number): LinkStatus {
    if (status === 404 || status === 410) {
        return "unreachable";
    }
    if (status >= 200 && status < 400) {
        return "reachable";
    }
    return "ambiguous";
}

async function probeHttpUrl(url: string): Promise<LinkStatus> {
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
        linkCheckLog.warn("Link reachability probe transport failed", {
            aborted: isAbortError(error),
            error,
            url,
        });
        return "ambiguous";
    }

    if (result.status !== "response") {
        return "ambiguous";
    }

    await result.response.body?.cancel().catch(() => undefined);
    return classifyHttpStatus(result.response.status);
}
