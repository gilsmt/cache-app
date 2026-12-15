"use client";

import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { cn } from "cn";
import { CheckIcon, MinusIcon } from "lucide-react";

import type { HTMLProps } from "react";

function renderCheckboxIndicator(
    indicatorProps: HTMLProps<HTMLSpanElement>,
    state: CheckboxPrimitive.Indicator.State
) {
    return (
        <span {...indicatorProps}>
            {state.indeterminate ? (
                <MinusIcon
                    aria-hidden
                    className="size-3.5 sm:size-3"
                    strokeWidth={3}
                />
            ) : (
                <CheckIcon
                    aria-hidden
                    className="size-3.5 sm:size-3"
                    strokeWidth={3}
                />
            )}
        </span>
    );
}

export function Checkbox({
    className,
    ...props
}: CheckboxPrimitive.Root.Props) {
    return (
        <CheckboxPrimitive.Root
            {...props}
            className={cn(
                "border-input bg-background ring-ring focus-visible:ring-offset-background aria-invalid:border-destructive/36 focus-visible:aria-invalid:border-destructive/64 focus-visible:aria-invalid:ring-destructive/48 dark:not-data-checked:bg-input/32 dark:aria-invalid:ring-destructive/24 relative inline-flex size-4.5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border shadow-xs/5 transition-shadow outline-none not-dark:bg-clip-padding before:pointer-events-none before:absolute before:inset-0 before:rounded-[3px] not-data-disabled:not-data-checked:not-aria-invalid:before:shadow-[0_1px_--theme(--color-black/4%)] focus-visible:ring-2 focus-visible:ring-offset-1 data-disabled:cursor-not-allowed data-disabled:opacity-64 sm:size-4 dark:not-data-disabled:not-data-checked:not-aria-invalid:before:shadow-[0_-1px_--theme(--color-white/6%)] [[data-disabled],[data-checked],[aria-invalid]]:shadow-none",
                className
            )}
            data-slot="checkbox"
        >
            <CheckboxPrimitive.Indicator
                className="text-primary-foreground data-checked:bg-primary data-indeterminate:text-foreground absolute -inset-px flex items-center justify-center rounded-[4px] data-unchecked:hidden"
                data-slot="checkbox-indicator"
                render={renderCheckboxIndicator}
            />
        </CheckboxPrimitive.Root>
    );
}
