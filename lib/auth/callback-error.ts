const ERROR_SEPARATOR_PATTERN = /[\s-]+/gu;

export type AuthCallbackErrorKind =
    | "account_already_linked"
    | "account_link_failed"
    | "cancelled"
    | "email_unavailable"
    | "generic"
    | "integration_sign_in_disabled"
    | "session_expired"
    | "signup_disabled";

const CANCELLED_ERROR_CODES = new Set([
    "access_denied",
    "authorization_declined",
    "canceled",
    "cancelled",
    "user_canceled",
    "user_cancelled",
]);

const ACCOUNT_LINK_FAILED_CODES = new Set([
    "account_not_linked",
    "email_does_not_match",
    "unable_to_link_account",
]);

const EMAIL_UNAVAILABLE_CODES = new Set([
    "email_not_found",
    "email_not_verified",
]);

const SESSION_EXPIRED_CODES = new Set([
    "please_restart_the_process",
    "state_mismatch",
    "state_not_found",
]);

export function parseAuthCallbackError(
    rawError: string | null | undefined
): AuthCallbackErrorKind | null {
    if (typeof rawError !== "string") {
        return null;
    }

    const normalized = rawError
        .trim()
        .toLowerCase()
        .replaceAll(ERROR_SEPARATOR_PATTERN, "_");

    if (!normalized) {
        return null;
    }

    if (CANCELLED_ERROR_CODES.has(normalized)) {
        return "cancelled";
    }

    if (normalized === "integration_sign_in_disabled") {
        return "integration_sign_in_disabled";
    }

    if (normalized === "account_already_linked_to_different_user") {
        return "account_already_linked";
    }

    if (ACCOUNT_LINK_FAILED_CODES.has(normalized)) {
        return "account_link_failed";
    }

    if (EMAIL_UNAVAILABLE_CODES.has(normalized)) {
        return "email_unavailable";
    }

    if (normalized === "signup_disabled") {
        return "signup_disabled";
    }

    if (SESSION_EXPIRED_CODES.has(normalized)) {
        return "session_expired";
    }

    return "generic";
}
