import { cn } from "cn";
import type * as React from "react";

const DEFAULT_COLORS = [
    "#ff3b30",
    "#ff5e5b",
    "#ff8c42",
    "#ffd166",
    "#ff6fb5",
    "#c77dff",
];

const FRAME_DURATION_MS = 16.6667;
const GRADIENT_PROGRESS_DISTANCE = 225;

type Align = "left" | "center" | "right";

const JUSTIFY_CONTENT_BY_ALIGN: Record<
    Align,
    React.CSSProperties["justifyContent"]
> = {
    center: "center",
    left: "flex-start",
    right: "flex-end",
};

function buildGradientColorStops(
    colors: string[],
    bandCount: number,
    bandGap: number
): string {
    const baseColor = "var(--gradient-wave-base, rgb(29,29,31))";
    const colorStop = (color: string, offset: number) =>
        `${color} calc((var(--gradient-wave-progress, 200) + ${offset}) * 1%)`;
    const bandColors = [...colors, ...colors].slice(0, bandCount);

    return [
        colorStop(baseColor, 0),
        ...bandColors.map((color, index) =>
            colorStop(color, (index + 2) * bandGap)
        ),
        colorStop(baseColor, (bandColors.length + 2) * bandGap),
    ].join(", ");
}

interface GradientWaveTextProps {
    align?: Align;
    ariaLabel?: string;
    bandCount?: number;
    bandGap?: number;
    bottomOffset?: number;
    children?: React.ReactNode;
    className?: string;
    customColors?: string[];
    delay?: number;
    speed?: number;
}

export function GradientWaveText({
    children,
    align = "left",
    className,
    speed = 1.6,
    delay = 0,
    bottomOffset = 20,
    bandGap = 5,
    bandCount = 8,
    customColors,
    ariaLabel,
}: GradientWaveTextProps) {
    const colorStops = buildGradientColorStops(
        customColors?.length ? customColors : DEFAULT_COLORS,
        bandCount,
        bandGap
    );
    const backgroundImageGradient = `radial-gradient(circle at left top, ${colorStops})`;
    const durationMs =
        speed > 0
            ? (GRADIENT_PROGRESS_DISTANCE * FRAME_DURATION_MS) / speed
            : null;

    const spanStyle: React.CSSProperties = {
        animationDelay:
            durationMs === null ? undefined : `${Math.max(0, delay)}s`,
        animationDuration: durationMs === null ? undefined : `${durationMs}ms`,
        backfaceVisibility: "hidden",
        backgroundClip: "text",
        backgroundImage: backgroundImageGradient,
        color: "transparent",
        display: "inline-block",
        MozOsxFontSmoothing: "grayscale",
        marginBottom: `-${bottomOffset}%`,
        marginInline: -1,
        paddingBottom: `${bottomOffset}%`,
        paddingInline: 1,
        textAlign: align,
        transform: "translateZ(0)",
        WebkitBackfaceVisibility: "hidden",
        WebkitBackgroundClip: "text",
        WebkitFontSmoothing: "antialiased",
        WebkitTextFillColor: "transparent",
    };

    return (
        <div
            {...(ariaLabel ? { "aria-label": ariaLabel, role: "img" } : {})}
            className={cn(
                "flex size-full items-center overflow-clip",
                className
            )}
            style={{ justifyContent: JUSTIFY_CONTENT_BY_ALIGN[align] }}
        >
            <span
                className={
                    durationMs === null
                        ? undefined
                        : "motion-safe:animate-[gradient-wave_linear_both]"
                }
                style={spanStyle}
            >
                {children}
            </span>
        </div>
    );
}
