import useSWR from "swr";
import { authClient } from "@/lib/auth/client";
import type { Session } from "@/lib/auth/session";
import { createLogger } from "@/lib/common/logs/console/logger";

const log = createLogger("use-device-sessions");

const EMPTY_DEVICE_SESSIONS: DeviceSession[] = [];

export interface DeviceSession {
    session: {
        token: string;
    };
    user: Session["user"];
}

async function fetchDeviceSessions(): Promise<DeviceSession[]> {
    const result = await authClient.multiSession.listDeviceSessions();
    if (result.error) {
        throw new Error("Failed to load device sessions.", {
            cause: result.error,
        });
    }
    return result.data ?? EMPTY_DEVICE_SESSIONS;
}

export function useDeviceSessions(activeAccountSessionToken: string | null) {
    const { data, error, isLoading, mutate } = useSWR<DeviceSession[], Error>(
        activeAccountSessionToken
            ? ["device-sessions", activeAccountSessionToken]
            : null,
        fetchDeviceSessions,
        {
            keepPreviousData: true,
            onError: (loadError) => {
                log.error("Failed to load device sessions", loadError);
            },
            shouldRetryOnError: false,
        }
    );

    return {
        data: data ?? EMPTY_DEVICE_SESSIONS,
        error,
        isLoading: isLoading && data === undefined,
        mutate,
    };
}
