"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import type { BlossomCarouselHandle } from "@blossom-carousel/react";
import {
    BlossomCarousel,
    BlossomNext,
    BlossomPrev,
    useBlossomNavigation,
} from "@blossom-carousel/react";
import { cn } from "cn";
import { useGT } from "gt-next";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useInView, useReducedMotion } from "motion/react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { useClientOnly } from "@/components/ui/client-only";
import { Group } from "@/components/ui/group";
import "@blossom-carousel/react/style.css";
import { ProgressCircle } from "./progress-circle";

function runAfter(delayMs: number, callbackFn: () => void): () => void {
    const timeoutId = setTimeout(callbackFn, delayMs);
    return () => clearTimeout(timeoutId);
}

function scrollToSlide(
    carousel: HTMLElement | null,
    slideIndex: number,
    behavior: ScrollBehavior
): void {
    if (!carousel) {
        return;
    }

    const slide = carousel.querySelectorAll<HTMLElement>(
        "[data-blossom-slide]"
    )[slideIndex];
    if (!slide) {
        return;
    }

    const carouselRect = carousel.getBoundingClientRect();
    const slideRect = slide.getBoundingClientRect();

    carousel.scrollTo({
        behavior,
        left: carousel.scrollLeft + slideRect.left - carouselRect.left,
    });
}

interface CarouselContext {
    containerRef: React.RefObject<BlossomCarouselHandle | null>;
    id: string;
    isAutoplayRequested: boolean;
    isAutoplayRunning: boolean;
    shouldReduceMotion: boolean;
    toggleAutoplay: () => void;
}

const CarouselContext = React.createContext<CarouselContext | null>(null);

function useCarouselContext() {
    const context = React.use(CarouselContext);
    if (!context) {
        throw new Error(
            "Carousel sub-components must be used within a Carousel provider"
        );
    }
    return context;
}

interface CarouselProps {
    autoPlayMs?: number;
    children: React.ReactNode;
}

export function Carousel({ autoPlayMs, children }: CarouselProps) {
    const id = React.useId();
    const containerRef = React.useRef<BlossomCarouselHandle | null>(null);

    const rootRef = React.useRef<HTMLDivElement>(null);
    const isInView = useInView(rootRef);
    const shouldReduceMotion = useClientOnly(useReducedMotion()) === true;
    const [autoplayOverride, setAutoplayOverride] = React.useState<
        "playing" | "paused" | null
    >(null);
    const [isHovered, setIsHovered] = React.useState(false);
    const [hasFocus, setHasFocus] = React.useState(false);
    const isAutoplayRequested =
        !!autoPlayMs &&
        (autoplayOverride === "playing" ||
            (autoplayOverride === null && !shouldReduceMotion));
    // An explicit Play overrides the default focus/hover suspension.
    const isAutoplayRunning =
        isAutoplayRequested &&
        isInView &&
        (autoplayOverride === "playing" || !(isHovered || hasFocus));

    function toggleAutoplay() {
        setAutoplayOverride(isAutoplayRequested ? "paused" : "playing");
    }

    const handleBlur = useStableCallback(
        (event: React.FocusEvent<HTMLDivElement>) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
                setHasFocus(false);
            }
        }
    );
    const handleFocus = useStableCallback(() => setHasFocus(true));
    const handlePointerEnter = useStableCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            if (event.pointerType === "mouse") {
                setIsHovered(true);
            }
        }
    );
    const handlePointerLeave = useStableCallback(() => setIsHovered(false));

    const contextValue: CarouselContext = {
        containerRef,
        id,
        isAutoplayRequested,
        isAutoplayRunning,
        shouldReduceMotion,
        toggleAutoplay,
    };

    return (
        <CarouselContext value={contextValue}>
            {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/noNoninteractiveElementInteractions: The wrapper observes focus and pointer presence only to suspend autoplay. */}
            <div
                className="flex min-w-0 flex-col gap-4"
                onBlur={handleBlur}
                onFocus={handleFocus}
                onPointerEnter={handlePointerEnter}
                onPointerLeave={handlePointerLeave}
                ref={rootRef}
            >
                {children}
            </div>
            {autoPlayMs ? <CarouselAutoplay autoPlayMs={autoPlayMs} /> : null}
        </CarouselContext>
    );
}

interface CarouselPanelProps
    extends React.ComponentProps<typeof BlossomCarousel> {
    slideClassName?: string;
}

export function CarouselPanel({
    children,
    className,
    slideClassName,
    ...props
}: CarouselPanelProps) {
    const gt = useGT();
    const { containerRef, id } = useCarouselContext();

    const slides = React.Children.toArray(children);

    return (
        <BlossomCarousel
            {...props}
            aria-roledescription="carousel"
            as="section"
            className={cn(
                "no-scrollbar relative w-full shrink-0 snap-x snap-mandatory scroll-smooth",
                className
            )}
            id={id}
            ref={containerRef}
            role="region"
        >
            {slides.map((child, index) => {
                const childKey = React.isValidElement(child)
                    ? child.key
                    : undefined;
                return (
                    // biome-ignore lint/a11y/useSemanticElements: Group role
                    <section
                        aria-label={gt("{current} of {count}", {
                            count: slides.length,
                            current: index + 1,
                        })}
                        aria-roledescription="slide"
                        className={cn(
                            "inline-block shrink-0 snap-start",
                            slideClassName
                        )}
                        data-blossom-slide
                        key={childKey ?? index}
                        role="group"
                    >
                        {child}
                    </section>
                );
            })}
        </BlossomCarousel>
    );
}

export function CarouselControls() {
    const gt = useGT();
    const { id } = useCarouselContext();

    return (
        <Group>
            <Button
                className="rounded-full"
                render={
                    <BlossomPrev
                        aria-label={gt("Previous")}
                        disabled={undefined}
                        for={id}
                    >
                        <ChevronLeft
                            aria-hidden
                            className="size-5"
                            focusable="false"
                        />
                    </BlossomPrev>
                }
                size="icon"
                variant="secondary"
            />
            <Button
                className="rounded-full"
                render={
                    <BlossomNext
                        aria-label={gt("Next")}
                        disabled={undefined}
                        for={id}
                    >
                        <ChevronRight
                            aria-hidden
                            className="size-5"
                            focusable="false"
                        />
                    </BlossomNext>
                }
                size="icon"
                variant="secondary"
            />
        </Group>
    );
}

/**
 * Renders the active slide of the carousel.
 *
 * The index is `null` until the carousel registers its slides, so consumers
 * never receive an index outside the slide range.
 */
export function CarouselActiveSlide({
    children,
}: {
    children: (index: number | null) => React.ReactNode;
}) {
    const { id } = useCarouselContext();
    const { activeIndex, count } = useBlossomNavigation(id);
    const hasActiveSlide = activeIndex >= 0 && activeIndex < count;

    return children(hasActiveSlide ? activeIndex : null);
}

interface CarouselAutoPlayProps {
    autoPlayMs: number;
}

function CarouselAutoplay({ autoPlayMs }: CarouselAutoPlayProps) {
    const { containerRef, id, isAutoplayRunning, shouldReduceMotion } =
        useCarouselContext();
    const { activeIndex, count } = useBlossomNavigation(id);
    const nextSlideIndex =
        isAutoplayRunning && activeIndex >= 0 && count > 1
            ? (activeIndex + 1) % count
            : null;

    React.useEffect(() => {
        if (nextSlideIndex === null) {
            return;
        }
        return runAfter(autoPlayMs, () => {
            scrollToSlide(
                containerRef.current?.element ?? null,
                nextSlideIndex,
                shouldReduceMotion ? "instant" : "smooth"
            );
        });
    }, [autoPlayMs, containerRef, nextSlideIndex, shouldReduceMotion]);

    return null;
}

export function CarouselAutoplayToggle() {
    const gt = useGT();
    const { isAutoplayRequested, toggleAutoplay } = useCarouselContext();

    const label = isAutoplayRequested
        ? gt("Pause slideshow")
        : gt("Play slideshow");

    const Icon = isAutoplayRequested ? Pause : Play;

    return (
        <Button
            aria-label={label}
            onClick={toggleAutoplay}
            size="icon"
            title={label}
            type="button"
            variant="secondary"
        >
            <Icon aria-hidden />
        </Button>
    );
}

export function CarouselAutoplayIndicator({
    autoPlayMs,
}: CarouselAutoPlayProps) {
    const { isAutoplayRunning } = useCarouselContext();

    const style: React.CSSProperties & { "--carousel-autoplay-ms": string } = {
        "--carousel-autoplay-ms": `${autoPlayMs}ms`,
    };

    return (
        <ProgressCircle
            aria-hidden
            className={cn(
                "ml-9 size-3.5 shrink-0 motion-reduce:hidden",
                isAutoplayRunning
                    ? "motion-safe:[&>circle:last-child]:animate-[carousel-progress_var(--carousel-autoplay-ms)_ease-out_both]"
                    : "invisible"
            )}
            style={style}
            value={0}
        />
    );
}
