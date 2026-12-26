"use client";

import { Select as SelectPrimitive } from "@base-ui/react/select";
import { cn } from "cn";
import { XIcon } from "lucide-react";
import type * as React from "react";
import { CheckmarkIcon } from "@/components/ui/icons";
import type { InputSize } from "@/components/ui/input";
import { Input } from "@/components/ui/input";

export function Select<Value, Multiple extends boolean | undefined = false>(
    props: SelectPrimitive.Root.Props<Value, Multiple>
) {
    return <SelectPrimitive.Root {...props} />;
}

export function SelectFilterProvider(
    props: SelectPrimitive.FilterProvider.Props
) {
    return <SelectPrimitive.FilterProvider {...props} />;
}

export function SelectTrigger(props: SelectPrimitive.Trigger.Props) {
    return <SelectPrimitive.Trigger {...props} data-slot="select-trigger" />;
}

export function SelectValue(props: SelectPrimitive.Value.Props) {
    return <SelectPrimitive.Value {...props} data-slot="select-value" />;
}

interface SelectPopupProps extends SelectPrimitive.Popup.Props {
    align?: SelectPrimitive.Positioner.Props["align"];
    alignItemWithTrigger?: SelectPrimitive.Positioner.Props["alignItemWithTrigger"];
    alignOffset?: SelectPrimitive.Positioner.Props["alignOffset"];
    anchor?: SelectPrimitive.Positioner.Props["anchor"];
    portalProps?: SelectPrimitive.Portal.Props;
    positionMethod?: SelectPrimitive.Positioner.Props["positionMethod"];
    side?: SelectPrimitive.Positioner.Props["side"];
    sideOffset?: SelectPrimitive.Positioner.Props["sideOffset"];
}

export function SelectPopup({
    className,
    align = "start",
    alignItemWithTrigger,
    alignOffset,
    anchor,
    positionMethod,
    side,
    sideOffset = 4,
    portalProps,
    ...props
}: SelectPopupProps) {
    return (
        <SelectPrimitive.Portal {...portalProps}>
            <SelectPrimitive.Positioner
                align={align}
                alignItemWithTrigger={alignItemWithTrigger}
                alignOffset={alignOffset}
                anchor={anchor}
                className="z-50 outline-none select-none"
                data-slot="select-positioner"
                positionMethod={positionMethod}
                side={side}
                sideOffset={sideOffset}
            >
                <SelectPrimitive.Popup
                    {...props}
                    className={cn(
                        "squircle before:squircle bg-popover text-foreground relative flex max-h-(--available-height) max-w-(--available-width) min-w-(--anchor-width) origin-(--transform-origin) flex-col rounded-xl border shadow-lg/8 transition-[scale,opacity] duration-100 outline-none not-dark:bg-clip-padding before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-xl)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] data-ending-style:scale-98 data-ending-style:opacity-0 data-instant:transition-none data-starting-style:scale-98 data-starting-style:opacity-0 dark:before:shadow-[0_-1px_--theme(--color-white/6%)]",
                        className
                    )}
                    data-slot="select-popup"
                />
            </SelectPrimitive.Positioner>
        </SelectPrimitive.Portal>
    );
}

interface SelectInputProps extends Omit<SelectPrimitive.Input.Props, "size"> {
    ref?: React.Ref<HTMLInputElement>;
    shouldShowClear?: boolean;
    size?: InputSize;
}

export function SelectInput({
    className,
    shouldShowClear = true,
    size = "sm",
    ...props
}: SelectInputProps) {
    return (
        <div
            className="relative flex shrink-0 items-center border-b"
            data-slot="select-input-group"
        >
            <SelectPrimitive.Input
                {...props}
                className={cn(
                    "has-[+[data-slot=select-clear]]:[&>[data-slot=input]]:pe-8",
                    "border-none! ring-0!",
                    className
                )}
                data-slot="select-input"
                render={
                    <Input
                        className="rounded-b-none before:rounded-b-none has-disabled:opacity-100 dark:bg-transparent"
                        size={size}
                        useNativeInput
                    />
                }
            />
            {shouldShowClear ? (
                <SelectClear
                    className={cn(
                        "absolute top-1/2 inline-flex size-8 shrink-0 -translate-y-1/2 items-center justify-center rounded-md border border-transparent opacity-80 outline-none hover:opacity-100 sm:size-7 pointer-coarse:after:absolute pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4",
                        size === "sm" ? "inset-e-0" : "inset-e-0.5"
                    )}
                >
                    <XIcon />
                </SelectClear>
            ) : null}
        </div>
    );
}

export function SelectClear(props: SelectPrimitive.Clear.Props) {
    return <SelectPrimitive.Clear {...props} data-slot="select-clear" />;
}

export function SelectEmpty({
    className,
    ...props
}: SelectPrimitive.Empty.Props) {
    return (
        <SelectPrimitive.Empty
            {...props}
            className={cn(
                "text-muted-foreground shrink-0 text-center text-xs not-empty:p-2",
                className
            )}
            data-slot="select-empty"
        />
    );
}

export function SelectList({
    className,
    ...props
}: SelectPrimitive.List.Props) {
    return (
        <SelectPrimitive.List
            {...props}
            className={cn(
                "max-h-[min(var(--available-height),23rem)] min-h-0 flex-1 scroll-py-1 overflow-y-auto p-1 outline-none empty:p-0",
                className
            )}
            data-slot="select-list"
        />
    );
}

interface SelectItemProps extends SelectPrimitive.Item.Props {
    shouldShowIndicatorLast?: boolean;
}

export function SelectItem({
    className,
    children,
    shouldShowIndicatorLast,
    ...props
}: SelectItemProps) {
    return (
        <SelectPrimitive.Item
            {...props}
            className={cn(
                "squircle data-highlighted:bg-accent data-highlighted:text-accent-foreground grid min-h-8 grid-cols-[1rem_1fr] items-center gap-2 rounded-lg py-1 ps-2 pe-2 text-base outline-none data-disabled:pointer-events-none data-disabled:opacity-64 sm:min-h-7 sm:text-sm forced-colors:data-highlighted:outline-1 forced-colors:data-highlighted:-outline-offset-1 forced-colors:data-highlighted:outline-[Highlight] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4",
                shouldShowIndicatorLast && "grid-cols-[1fr_1rem]",
                className
            )}
            data-slot="select-item"
        >
            {shouldShowIndicatorLast ? (
                <div className="col-start-1 min-w-0">{children}</div>
            ) : null}
            <SelectPrimitive.ItemIndicator
                className={
                    shouldShowIndicatorLast ? "col-start-2" : "col-start-1"
                }
            >
                <CheckmarkIcon className="size-4" />
            </SelectPrimitive.ItemIndicator>
            {!shouldShowIndicatorLast && (
                <div className="col-start-2 min-w-0">{children}</div>
            )}
        </SelectPrimitive.Item>
    );
}

export function SelectItemText(props: SelectPrimitive.ItemText.Props) {
    return <SelectPrimitive.ItemText {...props} data-slot="select-item-text" />;
}
