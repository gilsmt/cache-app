"use client";

import { T } from "gt-next";
import { useLocalizeHref } from "gt-next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { authClient } from "@/lib/auth/client";
import { createLogger } from "@/lib/common/logs/console/logger";
import { isDesktopApp } from "@/lib/desktop/platform";

const log = createLogger("signout-page-client");

export function SignoutPageClient() {
    const { push, refresh } = useRouter();
    const localizeHref = useLocalizeHref();

    useEffect(() => {
        const handleSignOut = async () => {
            const returnUrl = localizeHref(isDesktopApp() ? "/signin" : "/");
            try {
                const result = await authClient.signOut();
                if (result.data?.success) {
                    push(returnUrl);
                    refresh();
                } else {
                    push(localizeHref("/library"));
                }
            } catch (error) {
                log.error("signOut failed", error);
                push(returnUrl);
            }
        };

        handleSignOut();
    }, [localizeHref, push, refresh]);

    return (
        <div className="flex flex-1 items-center justify-center">
            <p
                className="shimmer shimmer-duration-1000 text-muted-foreground text-sm"
                role="status"
            >
                <T context="Signout redirect page">Signing out…</T>
            </p>
        </div>
    );
}
