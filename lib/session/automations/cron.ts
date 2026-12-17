import { createLogger } from "@/lib/common/logs/console/logger";
import { getReadyRedisClient } from "@/lib/common/redis";
import { prisma } from "@/prisma";
import { AUTOMATION_RUNNING_TIMEOUT_MS } from "./constants";

const log = createLogger("automations:cron");

const AUTOMATION_CRON_NEXT_WAKE_KEY = "automations:cron:{wake}:next-wake-at";
const AUTOMATION_CRON_CACHE_TTL_SECONDS = 60 * 60;
const AUTOMATION_CRON_REDIS_TIMEOUT_MS = 1000;
const AUTOMATION_CRON_NONE_SENTINEL = "none";

/**
 * Writes the wake hint only when it cannot hide sooner work: a missing, idle
 * or already-passed value is replaced, and a future value only moves earlier.
 * Concurrent cron reads and mutation notifications therefore converge on the
 * earliest wake time without epoch bookkeeping.
 */
const WRITE_NEXT_WAKE_AT_SCRIPT = `
local cur = redis.call('GET', KEYS[1])
local value = ARGV[1]
local ttl = tonumber(ARGV[2])
if not cur or cur == 'none' then
    redis.call('SET', KEYS[1], value, 'EX', ttl)
    return 1
end
local curAt = tonumber(cur)
if not curAt or curAt <= tonumber(ARGV[3]) then
    redis.call('SET', KEYS[1], value, 'EX', ttl)
    return 1
end
local nextAt = tonumber(value)
if nextAt and nextAt < curAt then
    redis.call('SET', KEYS[1], value, 'EX', ttl)
    return 1
end
return 0
`;

type CachedNextWakeAt =
    { hit: false } | { hit: true; nextWakeAtMs: number | null };

function parseCachedNextWakeAt(raw: string | null): CachedNextWakeAt {
    if (raw === null || raw.length === 0) {
        return { hit: false };
    }
    if (raw === AUTOMATION_CRON_NONE_SENTINEL) {
        return { hit: true, nextWakeAtMs: null };
    }
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed)) {
        return { hit: false };
    }
    return { hit: true, nextWakeAtMs: parsed };
}

async function getNextAutomationCronWakeAt(): Promise<Date | null> {
    const [result] = await prisma.$queryRaw<{ nextWakeAt: Date | null }[]>`
        SELECT LEAST(
            (SELECT MIN("scheduledForUtc") FROM "automation_run" WHERE "status" = 'pending'),
            (SELECT MIN("leaseExpiresAt") FROM "automation_run" WHERE "status" = 'starting'),
            (SELECT MIN("startedAt") + (${AUTOMATION_RUNNING_TIMEOUT_MS} * INTERVAL '1 millisecond') FROM "automation_run" WHERE "status" = 'running'),
            (SELECT MIN("nextRunAtUtc") FROM "automation" WHERE "status" = 'active')
        ) AS "nextWakeAt"
    `;
    if (!result) {
        throw new Error("Automation cron wake check returned no result.");
    }
    return result.nextWakeAt;
}

type CronRedisClient = Awaited<ReturnType<typeof getCronRedisClient>>;

async function getCronRedisClient() {
    const redis = await getReadyRedisClient(AUTOMATION_CRON_REDIS_TIMEOUT_MS);
    return redis
        ? redis.withCommandOptions({
              timeout: AUTOMATION_CRON_REDIS_TIMEOUT_MS,
          })
        : null;
}

function cacheTtlSecondsForWakeAt(wakeAtMs: number | null): number {
    if (wakeAtMs === null) {
        return AUTOMATION_CRON_CACHE_TTL_SECONDS;
    }
    const secondsUntilWake = Math.ceil((wakeAtMs - Date.now()) / 1000);
    return Math.min(
        AUTOMATION_CRON_CACHE_TTL_SECONDS,
        Math.max(1, secondsUntilWake)
    );
}

async function writeCachedNextWakeAt(
    redis: CronRedisClient,
    nextWakeAt: Date | null
): Promise<void> {
    if (!redis) {
        return;
    }
    const value =
        nextWakeAt === null
            ? AUTOMATION_CRON_NONE_SENTINEL
            : String(nextWakeAt.getTime());
    try {
        await redis.eval(WRITE_NEXT_WAKE_AT_SCRIPT, {
            arguments: [
                value,
                String(cacheTtlSecondsForWakeAt(nextWakeAt?.getTime() ?? null)),
                String(Date.now()),
            ],
            keys: [AUTOMATION_CRON_NEXT_WAKE_KEY],
        });
    } catch (error) {
        log.warn("Failed to cache automation cron next wake time", { error });
    }
}

/**
 * Checks Redis before touching Postgres so idle cron ticks let Neon scale to
 * zero. Falls back to Postgres whenever Redis is unavailable or the cached
 * wake timestamp has arrived.
 */
export async function hasAutomationCronWork(now: Date): Promise<boolean> {
    let redis: CronRedisClient = null;
    try {
        redis = await getCronRedisClient();
        if (redis) {
            const cached = parseCachedNextWakeAt(
                await redis.get(AUTOMATION_CRON_NEXT_WAKE_KEY)
            );
            if (
                cached.hit &&
                (cached.nextWakeAtMs === null ||
                    cached.nextWakeAtMs > now.getTime())
            ) {
                return false;
            }
        }
    } catch (error) {
        log.warn("Failed to read automation cron wake cache", { error });
    }

    const nextWakeAt = await getNextAutomationCronWakeAt();
    if (nextWakeAt === null || nextWakeAt.getTime() > now.getTime()) {
        await writeCachedNextWakeAt(redis, nextWakeAt);
        return false;
    }

    return true;
}

export async function refreshAutomationCronWakeCache(): Promise<void> {
    try {
        const redis = await getCronRedisClient();
        if (!redis) {
            return;
        }
        const nextWakeAt = await getNextAutomationCronWakeAt();
        await writeCachedNextWakeAt(redis, nextWakeAt);
    } catch (error) {
        log.warn("Failed to refresh automation cron wake cache", { error });
    }
}

/**
 * Pulls the cached cron wake time earlier when a mutation schedules new
 * work. The write script never hides sooner work, so a concurrent cron read
 * cannot overwrite this timestamp with a stale database snapshot.
 */
export async function notifyAutomationCronWakeAt(
    wakeAt: Date | null | undefined
): Promise<void> {
    if (!wakeAt) {
        return;
    }
    if (!Number.isSafeInteger(wakeAt.getTime())) {
        return;
    }
    try {
        await writeCachedNextWakeAt(await getCronRedisClient(), wakeAt);
    } catch (error) {
        log.warn("Failed to advance automation cron wake cache", { error });
    }
}
