import type { RedisClientType } from "redis";
import { createClient } from "redis";
import * as z from "zod";
import { serverEnv } from "@/env/server";
import { hasWindow } from "@/lib/common/environment";
import { TaggedError } from "@/lib/common/error";
import { createLogger } from "@/lib/common/logs/console/logger";

const log = createLogger("Redis");

const RedisConnectionError = TaggedError.create(
    "RedisConnectionError",
    z.object({
        message: z.string(),
        operation: z.string(),
    })
);
export type RedisConnectionError = InstanceType<typeof RedisConnectionError>;

let globalRedisClient: RedisClientType | null = null;
let globalRedisConnectPromise: Promise<unknown> | null = null;

/**
 * Get a Redis client instance.
 * Returns null in browser environments, when Redis is not configured, or
 * when the underlying socket has not connected yet (including during an
 * automatic reconnection). Callers already handle null throughout the
 * codebase via their existing degraded-path branches.
 *
 * The client auto-reconnects on disconnection. Once the socket is ready
 * again the returned value flips from null back to the client — no
 * instance is lost or re-created.
 */
export function getRedisClient(): RedisClientType | null {
    if (hasWindow) {
        return null;
    }

    if (globalRedisClient) {
        // The client auto-reconnects after disconnection, but commands sent before
        // reconnection completes queue indefinitely (the offline queue is enabled by
        // default). Rather than returning a client that will hang callers, return null
        // so every caller's existing null-handling branch gracefully degrades.
        //
        // Once the underlying socket is ready again the client will be returned on
        // the next call — no client is lost or re-created.
        return globalRedisClient.isReady ? globalRedisClient : null;
    }

    const url =
        serverEnv.REDIS_URL ??
        (serverEnv.NODE_ENV === "development"
            ? "redis://localhost:6379"
            : undefined);

    if (!url) {
        log.warn("Redis disabled: no REDIS_URL configured");
        return null;
    }

    try {
        globalRedisClient = createClient({ url });

        globalRedisClient.on("error", (error) => {
            log.error("Redis client error", { error });
        });

        globalRedisClient.on("connect", () => {
            log.info("Redis connection established");
        });

        globalRedisClient.on("end", () => {
            log.warn("Redis connection closed");
        });

        globalRedisClient.on("reconnecting", () => {
            log.debug("Redis reconnecting");
        });

        // Kick off connect eagerly so the client is ready by the first data request.
        const connectPromise = globalRedisClient
            .connect()
            .catch((error) => {
                log.error("Redis initial connect failed", { error });
            })
            .finally(() => {
                if (globalRedisConnectPromise === connectPromise) {
                    globalRedisConnectPromise = null;
                }
            });
        globalRedisConnectPromise = connectPromise;

        return globalRedisClient.isReady ? globalRedisClient : null;
    } catch (error) {
        log.error("Failed to initialize Redis client", { error });
        return null;
    }
}

/**
 * Awaits the initial Redis connection on cold starts up to `timeoutMs`, so
 * short-lived serverless handlers (e.g. cron gates) can hit Redis on their
 * first invocation instead of falling through to Postgres.
 */
export async function getReadyRedisClient(
    timeoutMs = 1000
): Promise<RedisClientType | null> {
    const ready = getRedisClient();
    if (ready || !globalRedisConnectPromise) {
        return ready;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        await Promise.race([
            globalRedisConnectPromise,
            new Promise<void>((resolve) => {
                timer = setTimeout(resolve, timeoutMs);
            }),
        ]);
    } finally {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    }

    return globalRedisClient?.isReady ? globalRedisClient : null;
}

/**
 * Close the Redis connection gracefully.
 * Important for proper cleanup in serverless environments.
 */
export async function closeRedisConnection(): Promise<void> {
    const client = globalRedisClient;
    globalRedisClient = null;
    globalRedisConnectPromise = null;
    if (!client) {
        return;
    }

    try {
        await client.close();
    } catch (error) {
        log.error("Error closing Redis connection", { error });
        try {
            client.destroy();
        } catch (destroyError) {
            log.debug("Redis destroy fallback failed during close", {
                error: destroyError,
            });
        }
    }
}

export async function healthCheck(): Promise<void> {
    const redis = getRedisClient();

    if (!redis) {
        throw new RedisConnectionError({
            message: "Redis client is not available",
            operation: "healthCheck",
        });
    }

    try {
        await redis.ping();
    } catch (error) {
        throw new RedisConnectionError(
            {
                message: "Redis ping failed",
                operation: "healthCheck",
            },
            { cause: error }
        );
    }
}
