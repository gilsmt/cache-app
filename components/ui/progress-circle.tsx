import { cn } from "cn";
import type * as React from "react";
import { clamp } from "@/lib/common/number";

const ICON_VIEWBOX = 24;
const ICON_CENTER = 12;
const ICON_RADIUS = 10;
const ICON_STROKE_WIDTH = 3;
const TRANSITION_DURATION_MS = 300;

interface ProgressCircleProps extends React.ComponentProps<"svg"> {
    value: number;
}

export function ProgressCircle({
    value,
    "aria-hidden": ariaHidden,
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledBy,
    "aria-valuetext": ariaValueText,
    className,
    style,
    ...props
}: ProgressCircleProps) {
    const hasAccessibleName =
        ariaLabel !== undefined || ariaLabelledBy !== undefined;
    const isDecorative =
        ariaHidden === true || ariaHidden === "true" || !hasAccessibleName;

    const circumference = 2 * Math.PI * ICON_RADIUS;
    const _value = clamp(value, 0, 100);
    const dashOffset = circumference * (1 - _value / 100);

    const defaultProps = {
        "aria-valuemax": isDecorative ? undefined : 100,
        "aria-valuemin": isDecorative ? undefined : 0,
        "aria-valuenow": isDecorative ? undefined : _value,
        "aria-valuetext": isDecorative ? undefined : ariaValueText,
        role: isDecorative ? undefined : "progressbar",
    };

    return (
        <svg
            {...props}
            {...defaultProps}
            aria-hidden={isDecorative ? true : ariaHidden}
            aria-label={isDecorative ? undefined : ariaLabel}
            aria-labelledby={isDecorative ? undefined : ariaLabelledBy}
            className={cn("size-5 shrink-0", className)}
            style={{ color: "currentcolor", ...style }}
            viewBox={`0 0 ${ICON_VIEWBOX} ${ICON_VIEWBOX}`}
        >
            <circle
                cx={ICON_CENTER}
                cy={ICON_CENTER}
                fill="none"
                opacity="0.25"
                r={ICON_RADIUS}
                stroke="currentColor"
                strokeWidth={ICON_STROKE_WIDTH}
            />
            <circle
                className="transition-[stroke-dashoffset,stroke] ease-out motion-reduce:transition-none"
                cx={ICON_CENTER}
                cy={ICON_CENTER}
                fill="none"
                r={ICON_RADIUS}
                stroke="var(--ring)"
                strokeLinecap="round"
                strokeWidth={ICON_STROKE_WIDTH}
                style={{
                    strokeDasharray: `${circumference} ${circumference}`,
                    strokeDashoffset: dashOffset,
                    transform: "rotate(-90deg)",
                    transformOrigin: "center",
                    transitionDuration: `${TRANSITION_DURATION_MS}ms`,
                }}
            />
        </svg>
    );
}
