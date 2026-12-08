"use server";

import { headers } from "next/headers";
import type { AccountErrorCode } from "@/lib/accounts/error";
import { AccountError } from "@/lib/accounts/error";
import { deleteUserAccount } from "@/lib/accounts/service";
import { isUnauthenticated, requireActionUserId } from "@/lib/auth/session";
import { createLogger } from "@/lib/common/logs/console/logger";

const log = createLogger("accounts:actions");

const DELETE_ACCOUNT_ERROR_MESSAGE =
    "We couldn't delete your account. Please try again.";

const DELETE_ACCOUNT_ERROR_MESSAGES: Record<AccountErrorCode, string> = {
    deletion_disabled:
        "Account deletion is not available right now. Please contact support.",
    session_expired:
        "For your security, please sign in again before deleting your account.",
    unauthenticated: "Please sign in again to delete your account.",
};

type DeleteAccountActionResult =
    | { message: ""; redirect: string; status: "success" }
    | { message: string; redirect: null; status: "error" };

export async function deleteAccountAction(): Promise<DeleteAccountActionResult> {
    const actor = await requireActionUserId(
        "Sign in again to delete your account."
    );
    if (isUnauthenticated(actor)) {
        return {
            message: actor.message,
            redirect: null,
            status: "error",
        };
    }

    try {
        await deleteUserAccount(await headers());

        return {
            message: "",
            redirect: "/signout",
            status: "success",
        };
    } catch (error) {
        log.error("Account deletion failed", error, {
            operation: "deleteAccountAction",
            userId: actor.userId,
        });

        return {
            message: AccountError.isInstance(error)
                ? DELETE_ACCOUNT_ERROR_MESSAGES[error.data.code]
                : DELETE_ACCOUNT_ERROR_MESSAGE,
            redirect: null,
            status: "error",
        };
    }
}
