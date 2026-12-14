import { cn } from "cn";
import type * as React from "react";

interface ThinkingProps extends React.ComponentProps<"div"> {}

export function Thinking({ className, ...props }: ThinkingProps) {
    return (
        <div
            {...props}
            className={cn(
                "text-muted-foreground flex min-w-0 items-center gap-1.5 text-sm",
                className
            )}
            data-slot="thinking"
        />
    );
}

interface ThinkingIndicatorProps
    extends Omit<React.ComponentProps<"span">, "children"> {}

export function ThinkingIndicator({
    className,
    ...props
}: ThinkingIndicatorProps) {
    return (
        <span
            aria-hidden
            {...props}
            className={cn(
                "relative inline-flex size-3.5 shrink-0 items-center justify-center",
                className
            )}
            data-slot="thinking-indicator"
        >
            <span className="absolute size-1.5 rounded-full bg-current opacity-60 motion-safe:animate-ping" />
            <span className="relative size-1.5 rounded-full bg-current" />
        </span>
    );
}

interface ThinkingValueProps extends React.ComponentProps<"span"> {}

export function ThinkingValue({ className, ...props }: ThinkingValueProps) {
    return (
        <span
            {...props}
            className={cn("shimmer shimmer-duration-1000 min-w-0", className)}
            data-slot="thinking-value"
        />
    );
}
