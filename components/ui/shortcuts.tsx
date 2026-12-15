"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { T, useGT } from "gt-next";
import { SearchIcon } from "lucide-react";
import * as React from "react";
import { useHotkeys, useHotkeysContext } from "react-hotkeys-hook";
import {
    Autocomplete,
    AutocompleteCollection,
    AutocompleteEmpty,
    AutocompleteGroup,
    AutocompleteGroupLabel,
    AutocompleteInput,
    AutocompleteInputGroup,
    AutocompleteItem,
    AutocompleteList,
    AutocompleteStartAddon,
} from "@/components/ui/autocomplete";
import {
    Dialog,
    DialogHeader,
    DialogPanel,
    DialogPopup,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { Kbd, KbdCombo, KbdGroup } from "@/components/ui/kbd";
import { stopPropagationForPrintableKeys } from "@/lib/common/dom";

// Re-exporting with "use client"
export { HotkeysProvider as ShortcutsProvider } from "react-hotkeys-hook";

const SYSTEM_MODIFIER_KEYS = new Set(["mod", "alt", "shift"]);
const NAVIGATION_ACTION_DESCRIPTION_PATTERN = /^(?:navigate to|go to)\b/u;
const NAVIGATION_CONTROL_DESCRIPTION_PATTERN = /(?:sidebar|panel|preview)$/u;
const SHORTCUT_KEY_LABELS = new Map<string, string>([
    ["arrowdown", "↓"],
    ["arrowleft", "←"],
    ["arrowright", "→"],
    ["arrowup", "↑"],
    ["backspace", "Backspace"],
    ["ctrl", "Ctrl"],
    ["delete", "Delete"],
    ["enter", "Enter"],
    ["esc", "Esc"],
    ["escape", "Esc"],
    ["space", "Space"],
]);

interface ShortcutItem {
    description: string;
    hotkeys: string[];
    label: string;
}

type ShortcutGroupName = "general" | "navigation";

interface ShortcutGroup {
    items: ShortcutItem[];
    label: string;
    name: ShortcutGroupName;
}

interface ShortcutGroupClassificationInput {
    navigationDescriptionPrefixLowerCase: string;
    navigationDescriptions: ReadonlySet<string>;
    shortcutsPanelDescription: string;
}

const ShortcutsDialogContext =
    React.createContext<DialogPrimitive.Handle<unknown> | null>(null);

function classifyShortcutGroup(
    description: string,
    {
        navigationDescriptionPrefixLowerCase,
        navigationDescriptions,
        shortcutsPanelDescription,
    }: ShortcutGroupClassificationInput
): ShortcutGroupName {
    // The panel must stay general: the control pattern below would
    // otherwise capture its trailing "panel".
    if (description === shortcutsPanelDescription) {
        return "general";
    }

    if (navigationDescriptions.has(description)) {
        return "navigation";
    }

    const normalizedDescription = description.trim().toLowerCase();
    if (
        navigationDescriptionPrefixLowerCase &&
        normalizedDescription.startsWith(navigationDescriptionPrefixLowerCase)
    ) {
        return "navigation";
    }

    if (
        NAVIGATION_ACTION_DESCRIPTION_PATTERN.test(normalizedDescription) ||
        NAVIGATION_CONTROL_DESCRIPTION_PATTERN.test(normalizedDescription)
    ) {
        return "navigation";
    }

    return "general";
}

function formatShortcutKey(key: string): string {
    return (
        SHORTCUT_KEY_LABELS.get(key.toLowerCase()) ??
        (key.length === 1 ? key.toUpperCase() : key)
    );
}

export function ShortcutsDialogTrigger(
    props: Omit<React.ComponentProps<typeof DialogTrigger>, "handle">
) {
    const handle = React.use(ShortcutsDialogContext);
    if (!handle) {
        throw new Error(
            "ShortcutsDialogTrigger must be used within a ShortcutsDialog."
        );
    }

    return <DialogTrigger {...props} handle={handle} />;
}

export function ShortcutsDialog({ children }: React.PropsWithChildren) {
    const gt = useGT();
    const [handle] = React.useState(() => DialogPrimitive.createHandle());

    const shortcutsPanelDescription = gt("Open keyboard shortcuts panel");

    useHotkeys("mod+/, shift+?", () => handle.open(null), {
        description: shortcutsPanelDescription,
        preventDefault: true,
        useKey: true,
    });

    return (
        <ShortcutsDialogContext value={handle}>
            {children}
            <Dialog handle={handle}>
                <DialogPopup
                    className="w-[calc(100%-(--spacing(12)))] max-w-md rounded-none rounded-s-2xl border-s transition-[translate,opacity] ease-[cubic-bezier(0.32,0.72,0,1)] before:rounded-none before:rounded-s-[calc(var(--radius-2xl)-1px)] data-ending-style:translate-x-6 data-ending-style:translate-y-0 data-ending-style:shadow-transparent data-ending-style:ease-[cubic-bezier(0.32,0.72,0,1)] data-starting-style:translate-x-6 data-starting-style:translate-y-0 data-starting-style:shadow-transparent"
                    viewportClassName="flex justify-end p-0"
                >
                    <DialogHeader className="p-5">
                        <DialogTitle className="text-base">
                            <T>Keyboard shortcuts</T>
                        </DialogTitle>
                    </DialogHeader>
                    <DialogPanel
                        className="flex-1 flex-col gap-4 px-5"
                        onKeyDown={stopPropagationForPrintableKeys}
                    >
                        <ShortcutsDialogContent
                            shortcutsPanelDescription={
                                shortcutsPanelDescription
                            }
                        />
                    </DialogPanel>
                </DialogPopup>
            </Dialog>
        </ShortcutsDialogContext>
    );
}

interface ShortcutsDialogContentProps {
    shortcutsPanelDescription: string;
}

function ShortcutsDialogContent({
    shortcutsPanelDescription,
}: ShortcutsDialogContentProps) {
    const gt = useGT();
    const { hotkeys } = useHotkeysContext();

    // Heuristic: assumes the fixed words precede {label} in every locale.
    const navigationDescriptionPrefixLowerCase = gt("Navigate to {label}", {
        label: "",
    })
        .trim()
        .toLowerCase();
    const navigationDescriptions = new Set([
        gt("Expand or collapse sidebar"),
        gt("Open or close preview"),
    ]);

    const hotkeysByDescription = new Map<string, string[]>();
    for (const shortcut of hotkeys) {
        const description = shortcut.description?.trim();
        if (!description) {
            continue;
        }

        const existingHotkeys = hotkeysByDescription.get(description);
        if (existingHotkeys) {
            if (!existingHotkeys.includes(shortcut.hotkey)) {
                existingHotkeys.push(shortcut.hotkey);
            }
            continue;
        }

        hotkeysByDescription.set(description, [shortcut.hotkey]);
    }

    const groupsByName: Record<ShortcutGroupName, ShortcutGroup> = {
        general: { items: [], label: gt("General"), name: "general" },
        navigation: {
            items: [],
            label: gt("Navigation"),
            name: "navigation",
        },
    };

    const classificationInput: ShortcutGroupClassificationInput = {
        navigationDescriptionPrefixLowerCase,
        navigationDescriptions,
        shortcutsPanelDescription,
    };

    for (const [description, shortcutHotkeys] of hotkeysByDescription) {
        const item: ShortcutItem = {
            description,
            hotkeys: shortcutHotkeys,
            label: `${description} ${shortcutHotkeys.join(" ")}`,
        };
        const groupName = classifyShortcutGroup(
            item.description,
            classificationInput
        );
        groupsByName[groupName].items.push(item);
    }

    const groups = [groupsByName.general, groupsByName.navigation];

    return (
        <Autocomplete autoHighlight={false} inline items={groups} open>
            <AutocompleteInputGroup>
                <AutocompleteStartAddon>
                    <SearchIcon
                        aria-hidden
                        className="text-muted-foreground size-4"
                    />
                </AutocompleteStartAddon>
                <AutocompleteInput
                    aria-label={gt("Search shortcuts")}
                    placeholder={gt("Search shortcuts")}
                />
            </AutocompleteInputGroup>
            <AutocompleteEmpty>
                <T>No shortcuts found</T>
            </AutocompleteEmpty>
            <AutocompleteList
                className="not-empty:px-0"
                shouldUseScrollArea={false}
            >
                {(group: ShortcutGroup) => (
                    <AutocompleteGroup items={group.items} key={group.name}>
                        <AutocompleteGroupLabel className="text-foreground px-2 pt-3 pb-2 text-sm font-medium">
                            {group.label}
                        </AutocompleteGroupLabel>
                        <AutocompleteCollection>
                            {(item: ShortcutItem) => (
                                <AutocompleteItem
                                    key={item.description}
                                    value={item.label}
                                >
                                    <div className="flex w-full min-w-0 items-center justify-between gap-3">
                                        <span className="text-muted-foreground min-w-0 truncate text-sm font-medium">
                                            {item.description}
                                        </span>
                                        <ShortcutHotkeys
                                            hotkeys={item.hotkeys}
                                        />
                                    </div>
                                </AutocompleteItem>
                            )}
                        </AutocompleteCollection>
                    </AutocompleteGroup>
                )}
            </AutocompleteList>
        </Autocomplete>
    );
}

interface ShortcutHotkeysProps {
    hotkeys: string[];
}

function ShortcutHotkeys({ hotkeys }: ShortcutHotkeysProps) {
    return (
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {hotkeys.map((hotkey, hotkeyIndex) => (
                <React.Fragment key={hotkey}>
                    {hotkeyIndex > 0 ? (
                        <span className="text-muted-foreground text-xs text-nowrap">
                            <T>or</T>
                        </span>
                    ) : null}
                    <KbdGroup className="gap-1">
                        {hotkey.split("+").map((part, partIndex) => (
                            <Kbd
                                className="border-border/60 bg-background text-muted-foreground h-6 min-w-6 rounded-sm border px-1.5 text-xs font-normal normal-case shadow-none max-sm:inline-flex"
                                // biome-ignore lint/suspicious/noArrayIndexKey: Hotkey parts are static tokens in a key chord.
                                key={`${part}-${partIndex}`}
                            >
                                {SYSTEM_MODIFIER_KEYS.has(
                                    part.toLowerCase()
                                ) ? (
                                    <KbdCombo keys={part} />
                                ) : (
                                    formatShortcutKey(part)
                                )}
                            </Kbd>
                        ))}
                    </KbdGroup>
                </React.Fragment>
            ))}
        </div>
    );
}
