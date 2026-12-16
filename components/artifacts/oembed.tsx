"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { useTimeout } from "@base-ui/utils/useTimeout";
import { cn } from "cn";
import { T, useGT } from "gt-next";
import { AlertCircleIcon, ExternalLinkIcon, RotateCwIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useOembed } from "@/components/hooks/queries/use-oembed";
import { usePreviousValue } from "@/components/hooks/use-previous-value";
import { Button, ButtonLink } from "@/components/ui/button";
import { createLogger } from "@/lib/common/logs/console/logger";
import { isHttpUrl, parseDisplayUrl, parseValidUrl } from "@/lib/common/url";
import type { Oembed as OembedData } from "@/lib/preview/oembed";
import {
    hasOembedSupport,
    isAllowedOembedIframeUrl,
} from "@/lib/preview/oembed";

const PREVIEW_LOADING_TIMEOUT_MS = 8000;

const OEMBED_IFRAME_SANDBOX =
    "allow-scripts allow-popups allow-popups-to-escape-sandbox allow-presentation";
const OEMBED_DIRECT_IFRAME_SANDBOX = `${OEMBED_IFRAME_SANDBOX} allow-same-origin allow-forms allow-modals allow-downloads`;
const OEMBED_IFRAME_ALLOW =
    "accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share";
const OEMBED_SRCDOC_CSP =
    "default-src 'none'; img-src https: data:; font-src https: data:; style-src 'unsafe-inline' https:; script-src 'unsafe-inline' https:; connect-src https:; media-src https: data: blob:; frame-src https:; object-src 'none'; form-action 'none';";

type IframeStatus = "loading" | "settled" | "timed-out";

const log = createLogger("artifact:oembed");

function getOembedIframeSrc(oembed: OembedData): string | null {
    const doc = new DOMParser().parseFromString(oembed.html, "text/html");
    const src = doc.querySelector("iframe")?.getAttribute("src");
    const url = src ? parseValidUrl(src) : null;
    return url && isAllowedOembedIframeUrl(url, oembed.provider)
        ? url.href
        : null;
}

function buildOembedSrcDocument(html: string): string {
    return `<!doctype html>
<html>
<head>
<base target="_blank">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${OEMBED_SRCDOC_CSP}">
<style>
html,
body {
    align-items: center;
    background: transparent;
    box-sizing: border-box;
    display: flex;
    justify-content: center;
    margin: 0;
    min-height: 100%;
    height: 100%;
    width: 100%;
    padding: 0;
}
*,
*::before,
*::after {
    box-sizing: inherit;
}
iframe {
    border: 0;
    max-height: calc(100vh - 24px);
    max-width: 100%;
}
blockquote {
    max-width: 100%;
    height: 100%;
}
</style>
</head>
<body>${html}</body>
</html>`;
}

interface OembedProps {
    title: string | null;
    url: string;
}

export function Oembed({ title, url }: OembedProps) {
    const gt = useGT();
    const [attempt, setAttempt] = useState(0);

    const isValidUrl = isHttpUrl(url);
    const oembedUrl = isValidUrl && hasOembedSupport(url) ? url : null;

    const { data, mutate } = useOembed(oembedUrl);

    const oembed = data?.resolution === "found" ? data.oembed : null;
    const frameKey = JSON.stringify([
        url,
        attempt,
        oembed?.provider,
        oembed?.html,
    ]);
    const prevFrameKey = usePreviousValue(frameKey);
    const [status, setStatus] = useState<IframeStatus>("loading");

    if (frameKey !== prevFrameKey) {
        setStatus("loading");
    }

    const handleRetry = useStableCallback(() => {
        setAttempt((current) => current + 1);
        mutate();
    });

    const handleLoad = useStableCallback(() => {
        setStatus((current) => (current === "loading" ? "settled" : current));
    });

    const handleTimeout = useStableCallback(() => {
        setStatus((current) => (current === "loading" ? "timed-out" : current));
    });

    if (!isValidUrl) {
        return <OembedBlocked />;
    }

    const displayOrigin = parseDisplayUrl(url);
    const isLoading = status === "loading";
    const previewTitle = oembed
        ? (oembed.title ??
          gt("{provider} preview", { provider: oembed.provider }))
        : gt("Preview of {title}", { title: title ?? gt("Preview") });
    const reloadLabel = gt("Reload preview");
    const openExternalLabel = gt("Open in new tab");

    return (
        <div
            className="flex size-full min-h-0 flex-col border-t"
            data-slot="web-preview"
        >
            <div className="flex shrink-0 items-center gap-1.5 px-2.5 py-2">
                <Button
                    aria-label={reloadLabel}
                    className="text-muted-foreground hover:text-foreground rounded-full"
                    onClick={handleRetry}
                    size="icon-sm"
                    title={reloadLabel}
                    variant="ghost"
                >
                    <RotateCwIcon
                        aria-hidden
                        className={cn(
                            "size-3.5",
                            isLoading &&
                                "animate-spin motion-reduce:animate-none"
                        )}
                    />
                </Button>

                <span
                    className="bg-foreground/4 dark:bg-foreground/6 flex min-w-0 flex-1 items-center gap-1.5 rounded-full px-2.5 py-1 forced-colors:border"
                    title={url}
                >
                    <span className="text-muted-foreground min-w-0 truncate font-mono text-[11px] tracking-tight">
                        {displayOrigin}
                    </span>
                </span>

                <ButtonLink
                    aria-label={openExternalLabel}
                    className="text-muted-foreground hover:text-foreground rounded-full"
                    href={url}
                    rel="noopener noreferrer"
                    size="icon-sm"
                    target="_blank"
                    title={openExternalLabel}
                    variant="ghost"
                >
                    <ExternalLinkIcon aria-hidden className="size-3.5" />
                </ButtonLink>
            </div>

            <div className="relative min-h-0 flex-1 border-t">
                {status === "timed-out" ? (
                    <OembedBlocked onRetry={handleRetry} />
                ) : (
                    <>
                        <div
                            aria-hidden={isLoading}
                            className={cn(
                                "size-full transition-opacity duration-300 motion-reduce:transition-none",
                                isLoading && "invisible opacity-0"
                            )}
                        >
                            <OembedFrame
                                key={frameKey}
                                oembed={oembed}
                                onLoad={handleLoad}
                                onTimeout={handleTimeout}
                                title={previewTitle}
                                url={url}
                            />
                        </div>
                        {isLoading ? <OembedLoading /> : null}
                    </>
                )}
            </div>
        </div>
    );
}

interface OembedFrameProps {
    oembed: OembedData | null;
    onLoad: () => void;
    onTimeout: () => void;
    title: string;
    url: string;
}

function OembedFrame({
    oembed,
    onLoad,
    onTimeout,
    title,
    url,
}: OembedFrameProps) {
    const timeout = useTimeout();

    const directSrc = oembed ? getOembedIframeSrc(oembed) : null;
    const srcDoc =
        oembed && !directSrc ? buildOembedSrcDocument(oembed.html) : undefined;

    // Cross-origin frames fire load even on failure and do not fire error.
    // Keep recovery controls available after navigation settles.
    const handleLoad = useStableCallback(() => {
        timeout.clear();
        onLoad();
    });

    useEffect(() => {
        timeout.start(PREVIEW_LOADING_TIMEOUT_MS, () => {
            log.warn("Preview navigation timed out.", {
                host: parseDisplayUrl(url),
            });
            onTimeout();
        });
        return () => timeout.clear();
    }, [onTimeout, timeout, url]);

    return (
        // biome-ignore lint/a11y/noNoninteractiveElementInteractions: iframe load is a resource lifecycle event.
        <iframe
            allow={srcDoc ? undefined : OEMBED_IFRAME_ALLOW}
            allowFullScreen={!srcDoc}
            className="bg-background size-full border-0"
            loading="eager"
            onLoad={handleLoad}
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox={
                directSrc ? OEMBED_DIRECT_IFRAME_SANDBOX : OEMBED_IFRAME_SANDBOX
            }
            src={srcDoc ? undefined : (directSrc ?? url)}
            srcDoc={srcDoc}
            title={title}
        />
    );
}

function OembedLoading() {
    return (
        <div className="absolute inset-0 flex items-center justify-center">
            <p
                className="shimmer shimmer-duration-1000 text-muted-foreground text-xs leading-none"
                role="status"
            >
                <T>Loading preview…</T>
            </p>
        </div>
    );
}

interface OembedBlockedProps {
    onRetry?: () => void;
}

function OembedBlocked({ onRetry }: OembedBlockedProps) {
    return (
        <div
            aria-live="assertive"
            className="flex size-full flex-col items-center justify-center gap-4 px-6 text-center"
            role="alert"
        >
            <div className="bg-destructive/10 text-destructive flex size-12 items-center justify-center rounded-full">
                <AlertCircleIcon className="size-5" />
            </div>
            <div className="space-y-2">
                <p className="text-foreground text-base font-medium">
                    <T>Preview unavailable</T>
                </p>
                <p className="text-muted-foreground max-w-md text-sm text-balance">
                    <T>This page could not be displayed.</T>
                </p>
            </div>
            {onRetry ? (
                <Button onClick={onRetry} size="xs" variant="outline">
                    <T>Try again</T>
                </Button>
            ) : null}
        </div>
    );
}
