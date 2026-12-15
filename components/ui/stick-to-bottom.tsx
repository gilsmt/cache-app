"use client";

import type { BaseUIEvent } from "@base-ui/react";
import { useIsoLayoutEffect } from "@base-ui/utils/useIsoLayoutEffect";
import { useMergedRefs } from "@base-ui/utils/useMergedRefs";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { cn } from "cn";
import { useReducedMotion } from "motion/react";
import * as React from "react";
import { Button } from "@/components/ui/button";

const DEFAULT_STICK_DISTANCE_PX = 80;
const BOTTOM_EPSILON_PX = 1;
const SMOOTH_SCROLL_SETTLE_MS = 150;

type StickMode = "sticky" | "scrolling-to-bottom" | "detached";

type ScrollToBottomBehavior = "auto" | "smooth";

interface StickToBottomController {
    destroy: () => void;
    scrollToBottom: (behavior?: ScrollToBottomBehavior) => void;
}

interface CreateStickToBottomControllerOptions {
    content: HTMLElement | null;
    onButtonVisibilityChange: (isVisible: boolean) => void;
    prefersReducedMotion: () => boolean;
    viewport: HTMLElement;
}

export interface StickToBottomActions {
    scrollToBottom: (behavior?: ScrollToBottomBehavior) => void;
}

interface StickToBottomContextValue {
    contentRef: React.RefObject<HTMLDivElement | null>;
    isScrollToBottomVisible: boolean;
    scrollToBottom: (behavior?: ScrollToBottomBehavior) => void;
    viewportRef: React.RefObject<HTMLDivElement | null>;
}

const StickToBottomContext =
    React.createContext<StickToBottomContextValue | null>(null);

export function useStickToBottomContext(): StickToBottomContextValue {
    const context = React.use(StickToBottomContext);
    if (!context) {
        throw new Error(
            "StickToBottom compound components must be used within StickToBottom."
        );
    }
    return context;
}

function getDistanceFromBottom(viewport: HTMLElement): number {
    return Math.max(
        0,
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
    );
}

function hasSelectionInside(viewport: HTMLElement): boolean {
    if (typeof window === "undefined") {
        return false;
    }

    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        return false;
    }

    try {
        const { anchorNode, focusNode } = selection;
        return (
            (anchorNode !== null && viewport.contains(anchorNode)) ||
            (focusNode !== null && viewport.contains(focusNode))
        );
    } catch {
        return false;
    }
}

function createStickToBottomController({
    content,
    onButtonVisibilityChange,
    prefersReducedMotion,
    viewport,
}: CreateStickToBottomControllerOptions): StickToBottomController {
    let mode: StickMode = "sticky";
    let lastScrollTop = viewport.scrollTop;
    let lastVisible: boolean | undefined;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;

    const clearSettleTimer = () => {
        if (settleTimer !== undefined) {
            clearTimeout(settleTimer);
            settleTimer = undefined;
        }
    };

    const syncButtonVisibility = () => {
        const distance = getDistanceFromBottom(viewport);
        const isVisible =
            mode !== "scrolling-to-bottom" &&
            (distance >= DEFAULT_STICK_DISTANCE_PX ||
                (mode === "detached" && distance > BOTTOM_EPSILON_PX));
        if (isVisible === lastVisible) {
            return;
        }
        lastVisible = isVisible;
        onButtonVisibilityChange(isVisible);
    };

    const snapToBottom = () => {
        viewport.scrollTop = viewport.scrollHeight;
        lastScrollTop = viewport.scrollTop;
    };

    const detach = () => {
        clearSettleTimer();
        const wasScrollingToBottom = mode === "scrolling-to-bottom";
        mode = "detached";
        lastScrollTop = viewport.scrollTop;
        if (wasScrollingToBottom) {
            // Cancel the active smooth scroll so remaining frames do not re-stick.
            viewport.scrollTo({ behavior: "auto", top: viewport.scrollTop });
        }
        syncButtonVisibility();
    };

    const finishSmoothScroll = () => {
        clearSettleTimer();
        if (mode !== "scrolling-to-bottom") {
            return;
        }
        const distance = getDistanceFromBottom(viewport);
        if (distance > BOTTOM_EPSILON_PX && hasSelectionInside(viewport)) {
            mode = "detached";
        } else {
            mode = "sticky";
            if (distance > BOTTOM_EPSILON_PX) {
                snapToBottom();
            }
        }
        syncButtonVisibility();
    };

    const scheduleSmoothScrollSettle = () => {
        clearSettleTimer();
        settleTimer = setTimeout(finishSmoothScroll, SMOOTH_SCROLL_SETTLE_MS);
    };

    const handleScroll = () => {
        const scrollTop = viewport.scrollTop;
        const previousScrollTop = lastScrollTop;
        lastScrollTop = scrollTop;

        const distance = getDistanceFromBottom(viewport);

        if (mode === "scrolling-to-bottom") {
            if (scrollTop < previousScrollTop && distance > BOTTOM_EPSILON_PX) {
                detach();
                return;
            }
            if (distance <= BOTTOM_EPSILON_PX) {
                finishSmoothScroll();
                return;
            }
            scheduleSmoothScrollSettle();
            return;
        }

        if (scrollTop < previousScrollTop && distance > BOTTOM_EPSILON_PX) {
            mode = "detached";
        } else if (
            mode === "detached" &&
            scrollTop > previousScrollTop &&
            distance <= DEFAULT_STICK_DISTANCE_PX
        ) {
            mode = "sticky";
        }

        syncButtonVisibility();
    };

    const handleResize = () => {
        if (mode === "sticky") {
            if (!hasSelectionInside(viewport)) {
                snapToBottom();
            }
        } else if (
            mode === "detached" &&
            viewport.scrollHeight <= viewport.clientHeight + BOTTOM_EPSILON_PX
        ) {
            mode = "sticky";
        }
        syncButtonVisibility();
    };

    const scrollToBottom = (behavior: ScrollToBottomBehavior = "smooth") => {
        const effectiveBehavior =
            behavior === "smooth" && !prefersReducedMotion()
                ? "smooth"
                : "auto";
        const distance = getDistanceFromBottom(viewport);

        if (effectiveBehavior === "auto" || distance <= BOTTOM_EPSILON_PX) {
            clearSettleTimer();
            mode = "sticky";
            snapToBottom();
            syncButtonVisibility();
            return;
        }

        mode = "scrolling-to-bottom";
        syncButtonVisibility();
        viewport.scrollTo({
            behavior: "smooth",
            top: viewport.scrollHeight,
        });
        scheduleSmoothScrollSettle();
    };

    if (viewport.scrollHeight > viewport.clientHeight) {
        snapToBottom();
    }
    syncButtonVisibility();

    viewport.addEventListener("scroll", handleScroll, { passive: true });

    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(handleResize);
        resizeObserver.observe(viewport);
        if (content) {
            resizeObserver.observe(content);
        }
    }

    return {
        destroy: () => {
            clearSettleTimer();
            resizeObserver?.disconnect();
            viewport.removeEventListener("scroll", handleScroll);
        },
        scrollToBottom,
    };
}

function useStickToBottom() {
    const prefersReducedMotion = useReducedMotion();
    const getPrefersReducedMotion = useStableCallback(
        () => !!prefersReducedMotion
    );

    const viewportRef = React.useRef<HTMLDivElement | null>(null);
    const contentRef = React.useRef<HTMLDivElement | null>(null);
    const controllerRef = React.useRef<StickToBottomController | null>(null);
    const [isScrollToBottomVisible, setIsScrollToBottomVisible] =
        React.useState(false);

    // The viewport and content refs are captured once here, so callers must
    // render both nodes unconditionally on mount.
    useIsoLayoutEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport) {
            return;
        }

        const controller = createStickToBottomController({
            content: contentRef.current,
            onButtonVisibilityChange: setIsScrollToBottomVisible,
            prefersReducedMotion: getPrefersReducedMotion,
            viewport,
        });
        controllerRef.current = controller;

        return () => {
            controller.destroy();
            if (controllerRef.current === controller) {
                controllerRef.current = null;
            }
        };
    }, [getPrefersReducedMotion]);

    const scrollToBottom = useStableCallback(
        (behavior: ScrollToBottomBehavior = "smooth") => {
            controllerRef.current?.scrollToBottom(behavior);
        }
    );

    return {
        contentRef,
        isScrollToBottomVisible,
        scrollToBottom,
        viewportRef,
    };
}

interface StickToBottomProps extends React.ComponentProps<"div"> {
    actionsRef?: React.Ref<StickToBottomActions>;
}

export function StickToBottom({
    actionsRef,
    className,
    ...props
}: StickToBottomProps) {
    const stickToBottom = useStickToBottom();

    const { scrollToBottom } = stickToBottom;

    React.useImperativeHandle(actionsRef, () => ({ scrollToBottom }), [
        scrollToBottom,
    ]);

    return (
        <StickToBottomContext value={stickToBottom}>
            <div
                {...props}
                className={cn("relative flex min-h-0 flex-col", className)}
                data-slot="stick-to-bottom"
            />
        </StickToBottomContext>
    );
}

interface StickToBottomViewportProps extends React.ComponentProps<"div"> {}

export function StickToBottomViewport({
    className,
    ref,
    ...props
}: StickToBottomViewportProps) {
    const { viewportRef } = useStickToBottomContext();
    const mergedRefs = useMergedRefs(viewportRef, ref);

    return (
        <div
            {...props}
            className={cn(
                "h-full min-h-0 overflow-y-auto overscroll-contain",
                className
            )}
            data-slot="stick-to-bottom-viewport"
            ref={mergedRefs}
        />
    );
}

interface StickToBottomContentProps extends React.ComponentProps<"div"> {}

export function StickToBottomContent({
    ref,
    ...props
}: StickToBottomContentProps) {
    const { contentRef } = useStickToBottomContext();
    const mergedRefs = useMergedRefs(contentRef, ref);

    return (
        <div {...props} data-slot="stick-to-bottom-content" ref={mergedRefs} />
    );
}

interface StickToBottomButtonProps
    extends React.ComponentProps<typeof Button> {}

export function StickToBottomButton({
    className,
    onClick,
    size = "icon-sm",
    variant = "secondary",
    ...props
}: StickToBottomButtonProps) {
    const { isScrollToBottomVisible, scrollToBottom } =
        useStickToBottomContext();

    const handleClick = useStableCallback(
        (event: BaseUIEvent<React.MouseEvent<HTMLButtonElement>>) => {
            onClick?.(event);
            if (event.defaultPrevented || event.baseUIHandlerPrevented) {
                return;
            }
            scrollToBottom("smooth");
        }
    );

    return (
        <div
            className={cn(
                "absolute bottom-4 left-1/2 -translate-x-1/2 transition-opacity duration-300",
                !isScrollToBottomVisible && "pointer-events-none opacity-0",
                className
            )}
            data-slot="stick-to-bottom-button"
            inert={!isScrollToBottomVisible || undefined}
        >
            <Button
                aria-label="Scroll to bottom"
                {...props}
                className="shadow-md/5"
                onClick={handleClick}
                size={size}
                variant={variant}
            />
        </div>
    );
}
