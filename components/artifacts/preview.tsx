"use client";

import { useIsoLayoutEffect } from "@base-ui/utils/useIsoLayoutEffect";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { Markdown } from "@pierre/words/react";
import { cn } from "cn";
import { Quote } from "lucide-react";
import * as React from "react";
import { usePreviousValue } from "@/components/hooks/use-previous-value";
import { Placeholder } from "@/components/ui/placeholder";
import { Skeleton } from "@/components/ui/skeleton";
import type { Dimensions } from "@/lib/preview/dimensions";
import { resolveDisplayDimensions } from "@/lib/preview/dimensions";
import { useDimensionCacheContext } from "./dimension-cache";

export interface ItemPreviewVideo {
    handleCanPlay: (event: React.SyntheticEvent<HTMLVideoElement>) => void;
    handleVideoError: (event: React.SyntheticEvent<HTMLVideoElement>) => void;
    isSoundEnabled: boolean;
    shouldLoadVideo: boolean;
    videoRef: React.RefObject<HTMLVideoElement | null>;
}

const NOTE_QUOTE_PAIRS = [
    ['"', '"'],
    ["'", "'"],
    ["“", "”"],
    ["‘", "’"],
    ["«", "»"],
    ["‹", "›"],
] as const;

function useItemPreviewDimensions(src: string | null) {
    const imageRef = React.useRef<HTMLImageElement | null>(null);
    const dimensionsCache = useDimensionCacheContext();
    const [hasFailed, setHasFailed] = React.useState(false);
    const [dimensions, setDimensions] = React.useState<Dimensions | null>(() =>
        dimensionsCache.readCached(src)
    );
    const prevSrc = usePreviousValue(src);

    if (src !== prevSrc) {
        setHasFailed(false);
        setDimensions(dimensionsCache.readCached(src));
    }

    const applyNaturalDimensions = useStableCallback(
        (image: HTMLImageElement) => {
            if (!src) {
                return;
            }
            if (image.getAttribute("src") !== src) {
                return;
            }
            const width = image.naturalWidth;
            const height = image.naturalHeight;
            if (!(width > 0 && height > 0)) {
                return;
            }
            const next: Dimensions = { h: height, w: width };
            dimensionsCache.dimensions(src, next);
            setDimensions((current) =>
                current?.w === width && current?.h === height ? current : next
            );
        }
    );

    const handleError = useStableCallback(
        (event: React.SyntheticEvent<HTMLImageElement>) => {
            if (!src || event.currentTarget.getAttribute("src") !== src) {
                return;
            }
            // Pin a default slot when nothing is known yet so virtualization
            // remounts keep a stable aspect ratio.
            setDimensions(dimensionsCache.pinDefaultIfMissing(src));
            setHasFailed(true);
        }
    );

    const handleLoad = useStableCallback(
        (event: React.SyntheticEvent<HTMLImageElement>) => {
            applyNaturalDimensions(event.currentTarget);
        }
    );

    useIsoLayoutEffect(() => {
        const image = imageRef.current;
        if (image?.complete && image.naturalWidth > 0) {
            applyNaturalDimensions(image);
        }
    }, [applyNaturalDimensions, src]);

    React.useEffect(() => {
        if (!src || dimensionsCache.readCached(src)) {
            return;
        }
        let isCancelled = false;
        dimensionsCache.resolveFromServer(src).then((serverDimensions) => {
            if (serverDimensions === null || isCancelled) {
                return;
            }
            setDimensions((current) => current ?? serverDimensions);
        });
        return () => {
            isCancelled = true;
        };
    }, [dimensionsCache, src]);

    return {
        displayDimensions: resolveDisplayDimensions(dimensions),
        handleError,
        handleLoad,
        imageRef,
        isRenderable: !!src && !hasFailed,
    };
}

function hasWrappingQuotes(text: string | null): boolean {
    const trimmedText = text?.trim();
    if (!trimmedText || trimmedText.length < 3) {
        return false;
    }
    return NOTE_QUOTE_PAIRS.some(
        ([openingQuote, closingQuote]) =>
            trimmedText.startsWith(openingQuote) &&
            trimmedText.endsWith(closingQuote)
    );
}

interface ItemPreviewProps {
    hover?: ItemPreviewVideo;
    src: string | null;
    videoSrc?: string | null;
}

export function ItemPreview({ hover, src, videoSrc }: ItemPreviewProps) {
    return (
        <ItemPreviewImage src={src}>
            {hover?.shouldLoadVideo ? (
                <video
                    className="squircle pointer-events-none absolute inset-0 size-full rounded-xl object-contain"
                    crossOrigin="use-credentials"
                    draggable="false"
                    key={videoSrc}
                    // @ts-expect-error missing from react dom types
                    loading="lazy"
                    loop
                    muted={!hover.isSoundEnabled}
                    onCanPlay={hover.handleCanPlay}
                    onError={hover.handleVideoError}
                    playsInline
                    preload="none"
                    ref={hover.videoRef}
                    src={videoSrc ?? undefined}
                />
            ) : null}
        </ItemPreviewImage>
    );
}

interface ItemNotePreviewProps {
    className?: string;
    contentMarkdown?: string | null;
    contentText: string | null;
}

export function ItemNotePreview({
    className,
    contentMarkdown,
    contentText,
}: ItemNotePreviewProps) {
    const isQuoted = hasWrappingQuotes(contentText);

    return (
        <div
            className={cn(
                "size-full max-h-60 mask-b-from-75% px-3 py-2.5 select-none",
                className
            )}
        >
            {isQuoted && <Quote aria-hidden className="mx-auto mb-1 size-4" />}
            {contentMarkdown ? (
                <Markdown
                    className={cn(
                        "text-foreground text-[11px] leading-snug whitespace-pre-line",
                        "[&>:where(p,ul,ol,blockquote,table,[data-markdown=code-block])]:my-1.5",
                        "[&>:is(h1,h2,h3,h4,h5,h6)]:mt-2 [&>:is(h1,h2,h3,h4,h5,h6)]:mb-1",
                        "[&>:first-child]:mt-0 [&>:last-child]:mb-0",
                        "[&_[data-markdown=code-block]_pre]:p-2 [&_[data-markdown=code-block]_pre]:text-[10px]",
                        isQuoted && "text-center text-base italic"
                    )}
                    controls={false}
                    disallowedElements={["img"]}
                    lineNumbers={false}
                    mode="static"
                >
                    {contentMarkdown}
                </Markdown>
            ) : (
                <p
                    className={cn(
                        "text-foreground text-[11px] leading-snug wrap-anywhere whitespace-pre-wrap",
                        isQuoted && "text-center text-base italic"
                    )}
                >
                    {contentText || "Tap to start writing in this note"}
                </p>
            )}
        </div>
    );
}

interface ItemPreviewSkeletonProps {
    aspect: string;
    index: number;
}

export function ItemPreviewSkeleton({
    aspect,
    index,
}: ItemPreviewSkeletonProps) {
    const opacity = Math.max(0.25, 1 - index * 0.03);

    return (
        <div className="flex flex-col" style={{ opacity }}>
            <Skeleton
                className={cn(
                    "squircle w-full rounded-xl [background:var(--color-muted)]",
                    aspect
                )}
            />
            <Skeleton className="mt-2 h-3 w-11/12 [background:var(--color-muted)]" />
        </div>
    );
}

interface ItemPreviewImageProps {
    children?: React.ReactNode;
    src: string | null;
}

function ItemPreviewImage({ children, src }: ItemPreviewImageProps) {
    const {
        displayDimensions,
        handleError,
        handleLoad,
        imageRef,
        isRenderable,
    } = useItemPreviewDimensions(src);

    const aspectRatio = `${displayDimensions.w} / ${displayDimensions.h}`;

    return (
        <div
            className="relative w-full break-inside-avoid"
            style={{ aspectRatio }}
        >
            {isRenderable ? (
                // biome-ignore lint/a11y/noNoninteractiveElementInteractions: resource load/error lifecycle is not user interaction; upstream jsx-a11y exempts img onError/onLoad
                <img
                    alt=""
                    className="drag-none size-full object-cover"
                    decoding="async"
                    draggable="false"
                    height={displayDimensions.h}
                    // Remount on src change so aborted prior loads cannot
                    // fire stale error/load events against the new URL.
                    key={src}
                    loading="eager"
                    onError={handleError}
                    onLoad={handleLoad}
                    ref={imageRef}
                    src={src ?? undefined}
                    style={{ cursor: "pointer" }}
                    width={displayDimensions.w}
                />
            ) : (
                <Placeholder />
            )}
            {children}
        </div>
    );
}
