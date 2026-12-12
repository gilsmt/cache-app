import "server-only";

import { getSessionCookie } from "better-auth/cookies";
import { headers } from "next/headers";
import { cache } from "react";
import { SessionError } from "@/lib/auth/error";
import type { Auth } from "@/lib/auth/server";
import { getAuth } from "@/lib/auth/server";
import { ACTION_STATUS } from "@/lib/common/constants";
import { getErrorMessage } from "@/lib/common/error";
import { createLogger } from "@/lib/common/logs/console/logger";

const log = createLogger("auth:session");

export type Session = Auth["$Infer"]["Session"];

/** Checks only cookie presence. Verify the session before granting access. */
export function hasSessionCookie(requestHeaders: Headers): boolean {
    return getSessionCookie(requestHeaders) !== null;
}

export const getServerSession = cache(async () => {
    const requestHeaders = await headers();
    return getAuth().api.getSession({ headers: requestHeaders });
});

export const getSessionUserId = cache(async (): Promise<string | null> => {
    const session = await getServerSession();
    return session?.user?.id ?? null;
});

type WithSessionCallback<T> = (session: Session | null) => Promise<T> | T;

/**
 * Only session resolution failures normalize to SessionError; callback errors
 * propagate untouched so their domain is preserved.
 */
export async function withSession<T>(
    callbackFn: WithSessionCallback<T>
): Promise<T> {
    let session: Session | null;

    try {
        session = await getServerSession();
    } catch (error) {
        log.error("Session operation failed", error);

        if (SessionError.isInstance(error)) {
            throw error;
        }

        throw new SessionError(
            {
                message: getErrorMessage(error),
                operation: "auth::withSession",
            },
            { cause: error }
        );
    }

    return callbackFn(session);
}

interface UnauthorizedActionResult {
    message: string;
    status: typeof ACTION_STATUS.UNAUTHORIZED;
}

interface AuthorizedActionResult {
    userId: string;
}

type ActionAuthResult = UnauthorizedActionResult | AuthorizedActionResult;

export function isUnauthenticated(
    result: ActionAuthResult
): result is UnauthorizedActionResult {
    return "status" in result && result.status === ACTION_STATUS.UNAUTHORIZED;
}

export async function requireActionAuth(
    unauthorizedMessage = "Sign in to continue."
): Promise<ActionAuthResult> {
    const userId = await getSessionUserId();

    if (!userId) {
        return {
            message: unauthorizedMessage,
            status: ACTION_STATUS.UNAUTHORIZED,
        };
    }

    return { userId };
}

export async function requireRouteAuth(args?: {
    unauthorizedResponseHeaders?: HeadersInit;
}): Promise<{ userId: string } | Response> {
    const userId = await getSessionUserId();

    if (!userId) {
        return Response.json(
            { error: "Unauthorized" },
            {
                headers: args?.unauthorizedResponseHeaders,
                status: 401,
            }
        );
    }

    return { userId };
}
