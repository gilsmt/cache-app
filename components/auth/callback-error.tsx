"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { T, useGT } from "gt-next";
import { CircleAlert, X } from "lucide-react";
import { parseAsString, useQueryStates } from "nuqs";
import * as React from "react";
import {
    Alert,
    AlertAction,
    AlertDescription,
    AlertTitle,
} from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { AuthCallbackErrorKind } from "@/lib/auth/callback-error";
import { parseAuthCallbackError } from "@/lib/auth/callback-error";

const AUTH_CALLBACK_ERROR_PARSERS = {
    error: parseAsString,
    error_description: parseAsString,
};

type AuthCallbackErrorContext = "library" | "sign-in";

interface AuthCallbackErrorAlertProps {
    className?: string;
    context?: AuthCallbackErrorContext;
}

export function AuthCallbackErrorAlert({
    className,
    context = "sign-in",
}: AuthCallbackErrorAlertProps) {
    return (
        <React.Suspense fallback={null}>
            <AuthCallbackErrorAlertImpl
                className={className}
                context={context}
            />
        </React.Suspense>
    );
}

function AuthCallbackErrorAlertImpl({
    className,
    context,
}: {
    className?: string;
    context: AuthCallbackErrorContext;
}) {
    const gt = useGT();
    const [{ error }, setParams] = useQueryStates(AUTH_CALLBACK_ERROR_PARSERS, {
        history: "replace",
        scroll: false,
    });

    const errorKind = parseAuthCallbackError(error);

    const handleDismiss = useStableCallback(() => {
        void setParams({ error: null, error_description: null });
    });

    if (!errorKind) {
        return null;
    }

    return (
        <Alert
            className={className}
            variant={errorKind === "cancelled" ? "warning" : "error"}
        >
            <CircleAlert aria-hidden />
            <AlertTitle>
                <AuthCallbackErrorTitle
                    context={context}
                    errorKind={errorKind}
                />
            </AlertTitle>
            <AlertDescription>
                <AuthCallbackErrorDescription
                    context={context}
                    errorKind={errorKind}
                />
            </AlertDescription>
            <AlertAction>
                <Button
                    aria-label={gt`Dismiss`}
                    onClick={handleDismiss}
                    size="icon-xs"
                    variant="ghost"
                >
                    <X aria-hidden />
                </Button>
            </AlertAction>
        </Alert>
    );
}

interface AuthCallbackErrorCopyProps {
    context: AuthCallbackErrorContext;
    errorKind: AuthCallbackErrorKind;
}

function AuthCallbackErrorTitle({
    context,
    errorKind,
}: AuthCallbackErrorCopyProps) {
    switch (errorKind) {
        case "cancelled":
            return context === "library" ? (
                <T context="OAuth callback canceled alert title in library">
                    Connection canceled
                </T>
            ) : (
                <T context="OAuth callback canceled alert title on sign-in">
                    Sign-in canceled
                </T>
            );
        case "integration_sign_in_disabled":
            return (
                <T context="OAuth sign-in blocked for integration provider title">
                    Sign in with Google
                </T>
            );
        case "account_already_linked":
        case "account_link_failed":
            return (
                <T context="OAuth account linking failed alert title">
                    Could not link account
                </T>
            );
        case "session_expired":
            return (
                <T context="OAuth state expired alert title">Session expired</T>
            );
        case "signup_disabled":
            return (
                <T context="Sign-up disabled alert title">
                    Sign-up unavailable
                </T>
            );
        case "email_unavailable":
        case "generic":
            return context === "library" ? (
                <T context="Generic OAuth connection error alert title">
                    Could not connect account
                </T>
            ) : (
                <T context="Generic OAuth sign-in error alert title">
                    Could not sign in
                </T>
            );
        default:
            throw new Error(
                `Unhandled auth callback error kind: ${errorKind satisfies never}.`
            );
    }
}

function AuthCallbackErrorDescription({
    context,
    errorKind,
}: AuthCallbackErrorCopyProps) {
    switch (errorKind) {
        case "cancelled":
            return context === "library" ? (
                <T context="OAuth callback canceled alert description in library">
                    No changes were made. Try connecting again when you are
                    ready.
                </T>
            ) : (
                <T context="OAuth callback canceled alert description on sign-in">
                    Try signing in again when you are ready.
                </T>
            );
        case "integration_sign_in_disabled":
            return (
                <T context="OAuth sign-in blocked for integration provider description">
                    Connected apps can only be linked after you sign in with
                    Google.
                </T>
            );
        case "account_already_linked":
            return (
                <T context="OAuth account already linked to another user description">
                    That account is already connected to another Cache user.
                    Choose a different account and try again.
                </T>
            );
        case "account_link_failed":
            return (
                <T context="OAuth account link failed description">
                    Make sure you choose the matching account and try again.
                </T>
            );
        case "email_unavailable":
            return (
                <T context="OAuth missing or unverified email description">
                    Your Google account did not share a verified email address.
                    Check your Google settings and try again.
                </T>
            );
        case "signup_disabled":
            return (
                <T context="Sign-up disabled description">
                    New accounts are currently disabled.
                </T>
            );
        case "session_expired":
            return context === "library" ? (
                <T context="OAuth state expired description in library">
                    Your connection session timed out. Try connecting again.
                </T>
            ) : (
                <T context="OAuth state expired description on sign-in">
                    Your sign-in session timed out. Try signing in again.
                </T>
            );
        case "generic":
            return context === "library" ? (
                <T context="Generic OAuth connection error description">
                    Something went wrong while connecting that account. Try
                    again.
                </T>
            ) : (
                <T context="Generic OAuth sign-in error description">
                    Something went wrong during sign-in. Try again.
                </T>
            );
        default:
            throw new Error(
                `Unhandled auth callback error kind: ${errorKind satisfies never}.`
            );
    }
}
