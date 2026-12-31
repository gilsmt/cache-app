"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { useLocalizeHref } from "gt-next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import type { DeviceSession } from "@/components/hooks/queries/use-device-sessions";
import { useDeviceSessions } from "@/components/hooks/queries/use-device-sessions";
import { authClient, useSession } from "@/lib/auth/client";
import type { Session } from "@/lib/auth/session";
import { createLogger } from "@/lib/common/logs/console/logger";

export type AccountMenuError = "add" | "load" | "switch";

const log = createLogger("use-account-switcher");

export function useAccountSwitcher() {
    const router = useRouter();
    const localizeHref = useLocalizeHref();
    const { data: activeAccount, refetch } = useSession();

    const [, startAccountSwitchTransition] = React.useTransition();
    const [isAddingAccount, startAddAccountTransition] = React.useTransition();
    const [pendingSessionToken, setPendingSessionToken] = React.useState<
        null | string
    >(null);

    const [switchAccountError, setSwitchAccountError] =
        React.useState<unknown>(null);
    const [addAccountError, setAddAccountError] = React.useState<unknown>(null);

    const {
        data: deviceSessions,
        error: deviceSessionsError,
        isLoading: isLoadingDeviceSessions,
    } = useDeviceSessions(activeAccount?.session.token ?? null);

    const handleAccountChange = useStableCallback((sessionToken: string) => {
        if (
            !activeAccount ||
            pendingSessionToken !== null ||
            sessionToken === activeAccount.session.token
        ) {
            return;
        }

        setPendingSessionToken(sessionToken);
        setSwitchAccountError(null);

        startAccountSwitchTransition(async () => {
            try {
                const result = await authClient.multiSession.setActive({
                    sessionToken,
                });

                if (result.error) {
                    log.error("Failed to switch active account", result.error);
                    setSwitchAccountError(result.error);
                    return;
                }

                await refetch();
                router.refresh();
            } catch (error) {
                log.error("Failed to switch active account", error);
                setSwitchAccountError(error);
            } finally {
                setPendingSessionToken(null);
            }
        });
    });

    const handleAddAccount = useStableCallback(() => {
        setAddAccountError(null);

        startAddAccountTransition(async () => {
            try {
                const result = await authClient.signIn.social({
                    callbackURL: localizeHref("/library"),
                    errorCallbackURL: localizeHref("/library"),
                    provider: "google",
                });

                if (result.error) {
                    log.error("Failed to add account session", result.error);
                    setAddAccountError(result.error);
                }
            } catch (error) {
                log.error("Failed to add account session", error);
                setAddAccountError(error);
            }
        });
    });

    const accountMenuError = getAccountMenuError(
        addAccountError,
        deviceSessionsError
    );

    const accounts = activeAccount
        ? getAccounts(deviceSessions, activeAccount)
        : [];

    return {
        accountMenuError,
        accounts,
        activeAccount,
        handleAccountChange,
        handleAddAccount,
        isAddingAccount,
        isLoadingDeviceSessions,
        pendingSessionToken,
        switchAccountError,
    };
}

function getAccounts(
    deviceSessions: DeviceSession[],
    activeAccount: Session
): DeviceSession[] {
    const hasActiveAccount = deviceSessions.some(
        (deviceSession) =>
            deviceSession.session.token === activeAccount.session.token
    );

    if (hasActiveAccount) {
        return deviceSessions;
    }

    return [
        {
            session: {
                token: activeAccount.session.token,
            },
            user: activeAccount.user,
        },
        ...deviceSessions.filter(
            (deviceSession) => deviceSession.user.id !== activeAccount.user.id
        ),
    ];
}

function getAccountMenuError(
    addAccountError: unknown,
    deviceSessionsError: unknown
): AccountMenuError | null {
    if (addAccountError) {
        return "add";
    }
    if (deviceSessionsError) {
        return "load";
    }
    return null;
}
