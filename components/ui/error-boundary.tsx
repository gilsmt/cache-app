"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { T } from "gt-next";
import type { ErrorInfo } from "next/error";
import { catchError } from "next/error";
import { useOffline } from "next/offline";
import type * as React from "react";
import { Button } from "@/components/ui/button";

const CHUNK_OR_HYDRATION_ERROR_RE =
    /ChunkLoadError|CSSChunkLoadError|Loading chunk failed|Failed to fetch dynamically imported module|Hydration failed|Invariant Violation|Minified React error/u;

interface ErrorBoundaryProps {
    title: React.ReactNode;
}

interface ErrorFallbackViewProps extends ErrorBoundaryProps {
    error: unknown;
    retry: () => void;
}

function ErrorFallbackView({ error, retry, title }: ErrorFallbackViewProps) {
    const isOffline = useOffline();

    const isChunkLoadOrHydration =
        error instanceof Error &&
        CHUNK_OR_HYDRATION_ERROR_RE.test(`${error.name} ${error.message}`);

    const handleRetry = useStableCallback(() => {
        if (!isOffline && isChunkLoadOrHydration) {
            // Online chunk/hydration failures typically require a full reload to fetch fresh assets
            window.location.reload();
            return;
        }

        retry();
    });

    return (
        <div
            className="flex min-w-0 flex-col items-center justify-center gap-3 p-4 text-center"
            role="alert"
        >
            <h2 className="text-foreground text-sm font-medium">{title}</h2>
            <p className="text-muted-foreground text-sm">
                {isOffline ? (
                    <T>
                        You appear to be offline. Check your connection and try
                        again.
                    </T>
                ) : (
                    <T>We couldn't load this section.</T>
                )}
            </p>
            <Button onClick={handleRetry} size="xs" variant="ghost">
                <T>Try again</T>
            </Button>
        </div>
    );
}

function ErrorFallback(props: ErrorBoundaryProps, { error, retry }: ErrorInfo) {
    return (
        <ErrorFallbackView error={error} retry={retry} title={props.title} />
    );
}

export const ErrorBoundary = catchError(ErrorFallback);
