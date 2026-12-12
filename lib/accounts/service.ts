import "server-only";

import { isAPIError } from "better-auth/api";
import type { AccountErrorCode } from "@/lib/accounts/error";
import { AccountError } from "@/lib/accounts/error";
import { getAuth } from "@/lib/auth/server";

const ACCOUNT_ERROR_CODE_BY_HTTP_STATUS: Record<number, AccountErrorCode> = {
    401: "unauthenticated",
    404: "deletion_disabled",
};

export async function deleteUserAccount(
    requestHeaders: Headers
): Promise<void> {
    try {
        await getAuth().api.deleteUser({ body: {}, headers: requestHeaders });
    } catch (error) {
        if (!isAPIError(error)) {
            throw error;
        }

        const code: AccountErrorCode | undefined =
            error.body?.code === "SESSION_EXPIRED"
                ? "session_expired"
                : ACCOUNT_ERROR_CODE_BY_HTTP_STATUS[error.statusCode];

        if (!code) {
            throw error;
        }

        throw new AccountError(
            {
                code,
                message: error.message || code,
                operation: "deleteUserAccount",
            },
            { cause: error }
        );
    }
}
