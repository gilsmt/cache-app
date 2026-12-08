import { createLogger } from "@/lib/common/logs/console/logger";
import { getRedisClient } from "@/lib/common/redis";

const log = createLogger("mcp.rate-limit");

const WINDOW_SECONDS = 60;

interface Bucket {
    readonly limit: number;
    /** Name used to namespace the Redis counter so read and write budgets are separate. */
    readonly name: string;
}

export const MCP_RATE_BUCKETS = {
    read: { limit: 120, name: "read" },
    write: { limit: 30, name: "write" },
} as const satisfies Record<string, Bucket>;

export interface McpRateLimitVerdict {
    limited: boolean;
    retryAfterSeconds: number;
}

export async function checkMcpRateLimit(
    userId: string,
    bucket: Bucket
): Promise<McpRateLimitVerdict> {
    const redis = getRedisClient();
    if (!redis) {
        return { limited: false, retryAfterSeconds: 0 };
    }
    try {
        const key = `mcp:rate:${bucket.name}:${userId}`;
        const count = await redis.incr(key);
        if (count === 1) {
            await redis.pExpire(key, WINDOW_SECONDS * 1000);
        } else {
            // Repair a key left without TTL when a prior expire failed.
            // Without this the counter never resets and blocks the user.
            const ttlMs = await redis.pTTL(key);
            if (ttlMs === -1) {
                await redis.pExpire(key, WINDOW_SECONDS * 1000);
            }
        }
        if (count <= bucket.limit) {
            return { limited: false, retryAfterSeconds: 0 };
        }
        return { limited: true, retryAfterSeconds: WINDOW_SECONDS };
    } catch (error) {
        log.warn("rate-limit store unreachable; failing open", {
            error,
            userId,
        });
        return { limited: false, retryAfterSeconds: 0 };
    }
}
