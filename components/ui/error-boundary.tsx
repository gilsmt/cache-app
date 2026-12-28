"use client";

import { cn } from "cn";
import { T } from "gt-next";
import type { ErrorInfo } from "next/error";
import { catchError } from "next/error";
import { useOffline } from "next/offline";
import * as React from "react";
import { Button } from "@/components/ui/button";

const RELOAD_REQUIRED_ERROR_RE =
    /ChunkLoadError|CSSChunkLoadError|Loading (?:CSS )?chunk(?: \S+)? failed|Failed to load chunk|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Hydration failed|Minified React error #(?:418|419|422|423|424|425)\b/iu;

interface ErrorBoundaryProps
    extends Omit<React.ComponentProps<"div">, "children" | "title"> {
    title: React.ReactNode;
}

export const ErrorBoundary = catchError(ErrorFallback);

function requiresPageReload(error: unknown): boolean {
    if (!(error instanceof Error)) {
        return false;
    }

    return RELOAD_REQUIRED_ERROR_RE.test(`${error.name} ${error.message}`);
}

interface ErrorFallbackViewProps extends ErrorBoundaryProps {
    error: unknown;
    retry: () => void;
}

function ErrorFallback(props: ErrorBoundaryProps, { error, retry }: ErrorInfo) {
    return <ErrorFallbackView {...props} error={error} retry={retry} />;
}

function ErrorFallbackView({
    className,
    error,
    retry,
    title,
    ...props
}: ErrorFallbackViewProps) {
    const isOffline = useOffline();
    const [isPending, startTransition] = React.useTransition();

    const shouldReload = requiresPageReload(error);

    function handleRetry() {
        if (!isOffline && shouldReload) {
            // Online chunk/hydration failures typically require a full reload to fetch fresh assets
            window.location.reload();
            return;
        }

        startTransition(() => {
            retry();
        });
    }

    return (
        <div
            {...props}
            className={cn(
                "flex min-w-0 flex-col items-center justify-center gap-3 p-4 text-center",
                className
            )}
            data-slot="error-boundary"
        >
            <div
                className="flex min-w-0 flex-col items-center gap-3"
                role="alert"
            >
                <p className="text-foreground text-sm font-medium">{title}</p>
                <p className="text-muted-foreground text-sm">
                    {isOffline ? (
                        <T>
                            You appear to be offline. Check your connection and
                            try again.
                        </T>
                    ) : (
                        <T>We couldn't load this section.</T>
                    )}
                </p>
            </div>
            <Button
                isLoading={isPending}
                onClick={handleRetry}
                size="xs"
                variant="ghost"
            >
                <T>Try again</T>
            </Button>
        </div>
    );
}
