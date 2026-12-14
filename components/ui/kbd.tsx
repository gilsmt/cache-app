"use client";

import { platform } from "@base-ui/utils/platform";
import { cn } from "cn";
import type * as React from "react";
import { useClientOnly } from "@/components/ui/client-only";

const CONTROL_KEY: ModifierLabelProps = { apple: "⌘", other: "Ctrl" };
const ALT_KEY: ModifierLabelProps = { apple: "⌥", other: "Alt" };
const SHIFT_KEY: ModifierLabelProps = { apple: "⇧", other: "Shift" };
const SYSTEM_MODIFIER_KEYS = new Set(["mod", "alt", "shift"]);

export function useSystemControlKey() {
    return useClientOnly(
        platform.os.apple ? CONTROL_KEY.apple : CONTROL_KEY.other
    );
}

export function useSystemAltKey() {
    return useClientOnly(platform.os.apple ? ALT_KEY.apple : ALT_KEY.other);
}

export function useSystemShiftKey() {
    return useClientOnly(platform.os.apple ? SHIFT_KEY.apple : SHIFT_KEY.other);
}

export function isSystemModifierKey(key: string): boolean {
    return SYSTEM_MODIFIER_KEYS.has(key.toLowerCase());
}

function splitComboKeys(combo: string) {
    const parts = combo.split("+");
    let key = "";
    return parts.map((part) => {
        key = key ? `${key}+${part}` : part;
        return { key, part };
    });
}

export function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
    return (
        <kbd
            {...props}
            className={cn(
                "bg-card/50 text-muted-foreground pointer-events-none inline-flex h-5 min-w-5 shrink-0 items-center justify-center gap-1 rounded-xl px-1.5 font-sans text-xs font-medium text-nowrap uppercase select-none max-sm:hidden [&_svg:not([class*='size-'])]:size-3",
                className
            )}
            data-slot="kbd"
        />
    );
}

export function KbdGroup({ className, ...props }: React.ComponentProps<"kbd">) {
    return (
        <kbd
            {...props}
            className={cn("inline-flex items-center gap-0.5", className)}
            data-slot="kbd-group"
        />
    );
}

export function CmdKbd() {
    return <ModifierLabel {...CONTROL_KEY} />;
}

export function AltKbd() {
    return <ModifierLabel {...ALT_KEY} />;
}

export function ShiftKbd() {
    return <ModifierLabel {...SHIFT_KEY} />;
}

function ComboKeyPart({ part }: { part: string }) {
    const lowerPart = part.toLowerCase();
    if (lowerPart === "mod") {
        return <CmdKbd />;
    }
    if (lowerPart === "alt") {
        return <AltKbd />;
    }
    if (lowerPart === "shift") {
        return <ShiftKbd />;
    }
    return part;
}

/**
 * Renders a hotkey combo string (e.g. `"mod+shift+h"`) as key symbols,
 * resolving `mod`, `alt`, and `shift` to their platform symbols.
 *
 * Wrap in `<Kbd>`.
 */
export function KbdCombo({ keys }: { keys: string }) {
    return (
        <>
            {splitComboKeys(keys).map(({ key, part }) => (
                <ComboKeyPart key={key} part={part} />
            ))}
        </>
    );
}

interface ModifierLabelProps {
    apple: string;
    other: string;
}

function ModifierLabel({ apple, other }: ModifierLabelProps) {
    return (
        <>
            <span className="kbd-apple">{apple}</span>
            <span className="kbd-other">{other}</span>
        </>
    );
}
