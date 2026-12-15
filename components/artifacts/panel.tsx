"use client";

import { ScrollArea } from "@base-ui/react/scroll-area";
import { Tabs } from "@base-ui/react/tabs";
import { activeElement, contains, getTarget } from "@base-ui/utils/shadowDom";
import { useRefWithInit } from "@base-ui/utils/useRefWithInit";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { cn } from "cn";
import { T, useGT } from "gt-next";
import {
    CheckIcon,
    Copy,
    Globe,
    PanelRight,
    PlusIcon,
    SquarePen,
    XIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import type * as React from "react";
import type { ReactNode } from "react";
import { createContext, use, useEffect, useRef, useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { createStore } from "stan-js";
import { storage } from "stan-js/storage";
import useSWR from "swr";
import { TextMorph } from "torph/react";
import * as z from "zod";
import { Oembed } from "@/components/artifacts/oembed";
import { useFavicon } from "@/components/hooks/queries/use-favicon";
import { useCopyToClipboard } from "@/components/hooks/use-copy-to-clipboard";
import { useLastVisited } from "@/components/hooks/use-last-visited";
import { useItemsStateContext } from "@/components/session/items";
import { Button } from "@/components/ui/button";
import { useSystemControlKey } from "@/components/ui/kbd";
import {
    Menu,
    MenuGroup,
    MenuGroupLabel,
    MenuItem,
    MenuPopup,
    MenuSeparator,
    MenuTrigger,
} from "@/components/ui/menu";
import { Placeholder } from "@/components/ui/placeholder";
import {
    ScrollAreaRoot,
    ScrollAreaViewport,
    ScrollBar,
} from "@/components/ui/scroll-area";
import type {
    ArtifactNoteMutationResult,
    SaveArtifactLinkResult,
} from "@/lib/artifacts/actions";
import { getArtifactsByIds } from "@/lib/artifacts/actions";
import { getArtifactNoteTitle } from "@/lib/artifacts/display";
import type { ArtifactWithCollections } from "@/lib/artifacts/record";
import { useSession } from "@/lib/auth/client";
import { ACTION_STATUS, ITEM_KIND_LINK } from "@/lib/common/constants";
import { getOwnerDocument, getOwnerWindow } from "@/lib/common/dom";
import { isComposingEvent } from "@/lib/common/keyboard";
import { createLogger } from "@/lib/common/logs/console/logger";
import { clamp } from "@/lib/common/number";
import { isStorageQuotaExceededError } from "@/lib/common/storage";
import { normalizeAndTruncateText } from "@/lib/common/string";
import { parseDisplayUrl } from "@/lib/common/url";
import { buildPreviewUrl } from "@/lib/preview/url";

const ACTIVE_INDEX_STORAGE_KEY = "cache:side:active-index";
const ITEMS_STORAGE_KEY = "cache:side:items";
const OPEN_STORAGE_KEY = "cache:side:open";
const SIDE_RECENT_ITEMS_LIMIT = 3;
const SIDE_TAB_TITLE_LENGTH_MAX = 22;

interface SidePanelUrlInput {
    title?: string | null;
    url: string;
}

export interface SidePanelNote {
    contentMarkdown?: string | null;
    id: string;
    title: string | null;
    updatedAt: string | null;
}

interface SidePanelUrlEntry {
    id: string;
    title: string | null;
    type: "url";
    url: string;
}

interface SidePanelNoteEntry {
    id: string;
    note: SidePanelNote | null;
    type: "note";
}

type SidePanelEntry = SidePanelNoteEntry | SidePanelUrlEntry;

export interface EditorDraft {
    contentMarkdown: string;
}

export interface EditorSaveContext {
    createKey: string;
    expectedUpdatedAt: string | null;
}

export type EditorSavePastedUrlHandler = (
    url: string
) => Promise<SaveArtifactLinkResult>;

export type EditorSaveHandler = (
    draft: EditorDraft,
    noteId: string | null,
    context: EditorSaveContext
) => Promise<ArtifactNoteMutationResult>;

interface SidePanelTabState {
    activeIndex: number;
    items: SidePanelEntry[];
}

interface SidePanelStorageKeys {
    activeIndex: string;
    items: string;
}

interface SidePanelContext {
    closeNoteTab: (id: string) => void;
    onClosePreview: () => void;
    onSaveNote: EditorSaveHandler;
    onUrlPaste: EditorSavePastedUrlHandler;
    registerNoteClose: (
        id: string,
        close: () => void | Promise<void>
    ) => () => void;
    requestCloseTab: (item: SidePanelEntry) => void;
}

const log = createLogger("library:side");

const STORED_SIDE_ENTRY_SCHEMA = z.union([
    z.object({ title: z.string().nullable().catch(null), url: z.string() }),
    z.object({
        id: z.string(),
        note: z
            .object({
                id: z.string(),
                updatedAt: z.iso.datetime().nullable().catch(null),
                contentMarkdown: z.string().nullable().optional(),
                contentText: z.string().nullable().catch(null),
                title: z.string().nullable().catch(null),
            })
            .transform(({ contentText, title, ...note }) => ({
                ...note,
                title: title ?? getNoteTabTitle(contentText),
            })),
        type: z.literal("note"),
    }),
]);

const SidePanelContext = createContext<SidePanelContext | null>(null);

function useSidePanelContext(): SidePanelContext {
    const context = use(SidePanelContext);
    if (!context) {
        throw new Error("Side components must be used inside <SidePanel>.");
    }
    return context;
}

function useSidePanelTriggerTitle(isOpen: boolean) {
    const gt = useGT();
    const controlKey = useSystemControlKey();
    if (!controlKey) {
        return isOpen ? gt("Close preview") : gt("Open preview");
    }
    const shortcut = `${controlKey}J / ${controlKey}I`;
    return isOpen
        ? gt("Close preview ({shortcut})", { shortcut })
        : gt("Open preview ({shortcut})", { shortcut });
}

const LazyEditor = dynamic(
    () =>
        import("@/components/artifacts/editor").then(
            (module) => module.NoteEditor
        ),
    { loading: EditorLoading }
);

function addSideTabEntry(
    items: SidePanelEntry[],
    entry: SidePanelEntry
): SidePanelTabState {
    const existingIndex = items.findIndex((item) =>
        areSideEntriesSameTab(item, entry)
    );
    const existingEntry = items[existingIndex];

    if (existingEntry) {
        if (areSideEntriesEqual(existingEntry, entry)) {
            return { activeIndex: existingIndex, items };
        }
        const nextEntry =
            existingEntry.type === "note" && entry.type === "note"
                ? { ...entry, id: existingEntry.id }
                : entry;

        return {
            activeIndex: existingIndex,
            items: items.map((item, i) =>
                i === existingIndex ? nextEntry : item
            ),
        };
    }

    const nextItems = [...items, entry];

    return { activeIndex: nextItems.length - 1, items: nextItems };
}

function removeSideTabEntry(
    items: SidePanelEntry[],
    activeIndex: number,
    index: number
): SidePanelTabState | null {
    if (index < 0 || index >= items.length) {
        return null;
    }
    const nextItems = items.filter((_, i) => i !== index);
    // Removing a tab before the active one shifts the active tab left;
    // removing the active tab hands the slot to its follower.
    return {
        activeIndex: clampActiveIndex(
            activeIndex - (index < activeIndex ? 1 : 0),
            nextItems.length
        ),
        items: nextItems,
    };
}

function areSideEntriesSameTab(
    left: SidePanelEntry,
    right: SidePanelEntry
): boolean {
    if (left.type !== right.type) {
        return false;
    }
    if (left.type === "note" && right.type === "note") {
        // A saved note keeps its draft tab id so the mounted editor survives
        // the save. Compare note ids to still find that tab by the note it
        // now points at; `left.id` alone would open a duplicate tab.
        if (left.note !== null && right.note !== null) {
            return left.note.id === right.note.id;
        }
        return left.id === right.id;
    }
    return left.id === right.id;
}

function areSideEntriesEqual(
    left: SidePanelEntry,
    right: SidePanelEntry
): boolean {
    if (left.type !== right.type || left.id !== right.id) {
        return false;
    }
    if (left.type === "url" && right.type === "url") {
        return left.title === right.title && left.url === right.url;
    }
    if (left.type === "note" && right.type === "note") {
        return areSideNotesEqual(left.note, right.note);
    }
    return false;
}

function areSideNotesEqual(
    left: SidePanelNote | null,
    right: SidePanelNote | null
): boolean {
    if (left === null || right === null) {
        return left === right;
    }
    return (
        left.id === right.id &&
        left.title === right.title &&
        left.updatedAt === right.updatedAt &&
        left.contentMarkdown === right.contentMarkdown
    );
}

function createSideUrlEntry(input: SidePanelUrlInput): SidePanelUrlEntry {
    return {
        id: `url:${input.url}`,
        title: input.title ?? null,
        type: "url",
        url: input.url,
    };
}

function clampActiveIndex(index: number, itemsLength: number): number {
    if (itemsLength === 0) {
        return 0;
    }
    return clamp(index, 0, itemsLength - 1);
}

function getNoteTabTitle(contentText: string | null): string | null {
    const firstLine = getArtifactNoteTitle(contentText ?? "");

    return (
        normalizeAndTruncateText(firstLine, SIDE_TAB_TITLE_LENGTH_MAX) || null
    );
}

function getSideTabId(entry: SidePanelEntry): string {
    return `side-tab-${entry.type}-${encodeURIComponent(entry.id)}`;
}

function toSideNote(note: ArtifactWithCollections): SidePanelNote {
    return {
        id: note.id,
        updatedAt: note.updatedAt.toISOString(),
        contentMarkdown: note.contentMarkdown,
        title: getNoteTabTitle(note.contentText),
    };
}

async function fetchSideNote([_key, _userId, itemId]: readonly [
    string,
    string,
    string,
]): Promise<SidePanelNote | null> {
    const result = await getArtifactsByIds({ itemIds: [itemId] });
    if (result.status !== ACTION_STATUS.SUCCESS) {
        throw new Error(result.message);
    }
    const note = result.items[0];
    return note?.kind === "document" ? toSideNote(note) : null;
}

function getSideStorageKeys(userId: string): SidePanelStorageKeys {
    const scopedKey = (baseKey: string) =>
        `${baseKey}:user:${encodeURIComponent(userId)}`;

    return {
        activeIndex: scopedKey(ACTIVE_INDEX_STORAGE_KEY),
        items: scopedKey(ITEMS_STORAGE_KEY),
    };
}

function deserializeSideItems(value: string): SidePanelEntry[] {
    let parsed: unknown;
    try {
        parsed = JSON.parse(value);
    } catch {
        log.warn("Failed to restore side tabs from storage.");
        return [];
    }

    if (!Array.isArray(parsed)) {
        return [];
    }

    return parsed.flatMap((rawItem): SidePanelEntry[] => {
        const item = STORED_SIDE_ENTRY_SCHEMA.safeParse(rawItem);
        if (!item.success) {
            return [];
        }

        if ("url" in item.data) {
            return [createSideUrlEntry(item.data)];
        }

        return [{ ...item.data, type: "note" }];
    });
}

function readSideItemsFromKey(storageKey: string): SidePanelEntry[] {
    try {
        const raw = localStorage.getItem(storageKey);
        return raw === null ? [] : deserializeSideItems(raw);
    } catch (error) {
        log.warn("Failed to read side tabs from storage.", error);
        return [];
    }
}

function readSideActiveIndexFromKey(storageKey: string): number {
    try {
        const parsed: unknown = JSON.parse(
            localStorage.getItem(storageKey) ?? "null"
        );
        return typeof parsed === "number" && !Number.isNaN(parsed) ? parsed : 0;
    } catch (error) {
        log.warn("Failed to read side tab index from storage.", error);
        return 0;
    }
}

function writeSideStorageValue(storageKey: string, value: string): void {
    try {
        localStorage.setItem(storageKey, value);
    } catch (error) {
        log.warn(
            isStorageQuotaExceededError(error)
                ? "Side tabs exceeded local storage quota; keeping the current tabs in memory."
                : "Failed to persist side tabs; keeping the current tabs in memory.",
            error
        );
    }
}

function writeSideActiveIndexForUser(storageKey: string, index: number): void {
    writeSideStorageValue(storageKey, JSON.stringify(index));
}

function isSideEntryPersisted(entry: SidePanelEntry): boolean {
    return entry.type === "url" || entry.note !== null;
}

function getPersistedActiveIndex(
    items: SidePanelEntry[],
    activeIndex: number
): number {
    const safeIndex = clampActiveIndex(activeIndex, items.length);
    const serializedPosition = items
        .slice(0, safeIndex)
        .filter(isSideEntryPersisted).length;
    const serializedLength = items.filter(isSideEntryPersisted).length;
    return clampActiveIndex(serializedPosition, serializedLength);
}

function writeSideItemsForUser(
    storageKey: string,
    items: SidePanelEntry[]
): void {
    writeSideStorageValue(
        storageKey,
        JSON.stringify(items.filter(isSideEntryPersisted))
    );
}

let sidePanelInteractionRevision = 0;

const {
    actions: sideStoreActions,
    getState: getSideStoreState,
    useStore: useSideStore,
} = createStore(
    {
        activeIndex: 0,
        isOpen: storage(false, {
            storageKey: OPEN_STORAGE_KEY,
        }),
        items: [] as SidePanelEntry[],
        preserveFocus: false,
    },
    ({ actions, getState }) => ({
        openWithEntries(entries: SidePanelEntry[], preserveFocus = false) {
            if (entries.length === 0) {
                return;
            }
            sidePanelInteractionRevision += 1;
            const { items } = getState();
            let nextItems = items;
            let activeIndex = 0;
            for (const [index, entry] of entries.entries()) {
                const tabs = addSideTabEntry(nextItems, entry);
                nextItems = tabs.items;
                if (index === 0) {
                    activeIndex = tabs.activeIndex;
                }
            }

            actions.setPreserveFocus(preserveFocus);
            actions.setItems(nextItems);
            actions.setActiveIndex(activeIndex);
            actions.setIsOpen(true);
        },
        close() {
            sidePanelInteractionRevision += 1;
            actions.setIsOpen(false);
        },
        toggle() {
            sidePanelInteractionRevision += 1;
            actions.setPreserveFocus(false);
            actions.setIsOpen((prev) => !prev);
        },
        removeTabById(id: string) {
            sidePanelInteractionRevision += 1;
            const { activeIndex, items } = getState();
            const tabs = removeSideTabEntry(
                items,
                activeIndex,
                items.findIndex((item) => item.id === id)
            );
            if (!tabs) {
                return;
            }
            actions.setItems(tabs.items);
            actions.setActiveIndex(tabs.activeIndex);
        },
        selectTabIndex(index: number) {
            const { items } = getState();
            if (index < 0 || index >= items.length) {
                return;
            }
            sidePanelInteractionRevision += 1;
            actions.setPreserveFocus(false);
            actions.setActiveIndex(index);
        },
        updateNoteEntry(id: string, note: SidePanelNote) {
            const { items } = getState();
            const index = items.findIndex(
                (item) => item.type === "note" && item.id === id
            );
            if (index === -1) {
                return;
            }

            const currentEntry = items[index];
            if (currentEntry?.type !== "note") {
                return;
            }

            const nextEntry: SidePanelNoteEntry = { ...currentEntry, note };
            if (areSideEntriesEqual(currentEntry, nextEntry)) {
                return;
            }

            actions.setItems(
                items.map((item, itemIndex) =>
                    itemIndex === index ? nextEntry : item
                )
            );
        },
    })
);

function useRecentSideItems(): Array<
    ArtifactWithCollections & { kind: "link" }
> {
    const { items } = useItemsStateContext();
    const { lastVisitedItemIds } = useLastVisited();

    const itemsById = new Map(items.map((item) => [item.id, item]));
    const recentItems: Array<ArtifactWithCollections & { kind: "link" }> = [];

    for (const itemId of lastVisitedItemIds) {
        if (recentItems.length === SIDE_RECENT_ITEMS_LIMIT) {
            break;
        }
        const item = itemsById.get(itemId);
        if (item?.kind === ITEM_KIND_LINK) {
            recentItems.push(item);
        }
    }
    return recentItems;
}

function useRecentItemView(item: ArtifactWithCollections & { kind: "link" }) {
    const caption = item.caption?.trim() || null;
    const title = caption ?? item.url;
    const label = caption ?? parseDisplayUrl(item.url);

    const handleOpen = useStableCallback(() => {
        openSidePanel({
            title,
            url: item.url,
        });
    });

    return { handleOpen, label, title };
}

function useSidePanelNote(item: SidePanelNoteEntry, isActive: boolean) {
    const { items: libraryItems } = useItemsStateContext();
    const { data: session } = useSession();
    const [hasBeenActivated, setHasBeenActivated] = useState(isActive);

    const noteItem = item.note;
    const needsMarkdown =
        noteItem !== null && noteItem.contentMarkdown === undefined;
    const note = parseSideNote(libraryItems, noteItem, needsMarkdown);
    const userId = session?.user.id;
    const shouldFetchNote =
        (isActive || hasBeenActivated) &&
        needsMarkdown &&
        !note &&
        !!userId &&
        !!noteItem.id;

    const {
        data: fetchedNote,
        error,
        mutate,
    } = useSWR(
        shouldFetchNote ? (["side-note", userId, noteItem.id] as const) : null,
        fetchSideNote
    );

    const hydratedNote = note ?? fetchedNote;
    const noteToHydrate = needsMarkdown ? (hydratedNote ?? null) : null;
    const hydrationTarget = noteToHydrate ? item : null;

    useEffect(() => {
        if (
            hydrationTarget &&
            noteToHydrate &&
            getSideStoreState().items.includes(hydrationTarget)
        ) {
            sideStoreActions.updateNoteEntry(hydrationTarget.id, noteToHydrate);
        }
    }, [hydrationTarget, noteToHydrate]);

    const retry = useStableCallback(() => {
        mutate().catch((loadError: unknown) => {
            log.warn("Failed to reload note tab.", loadError);
        });
    });

    if (isActive && !hasBeenActivated) {
        setHasBeenActivated(true);
    }

    return {
        hasBeenActivated,
        hydratedNote,
        needsRestore: needsMarkdown && !hydratedNote,
        isMissing: fetchedNote === null,
        error,
        retry,
    };
}

function parseSideNote(
    libraryItems: ArtifactWithCollections[],
    storedNote: SidePanelNote | null,
    needsMarkdown: boolean
): SidePanelNote | null {
    if (!storedNote) {
        return null;
    }
    const currentNote = libraryItems.find(
        (entry) => entry.id === storedNote.id
    );
    if (currentNote?.kind !== "document") {
        return null;
    }
    return needsMarkdown ||
        !storedNote.updatedAt ||
        currentNote.updatedAt.getTime() >= Date.parse(storedNote.updatedAt)
        ? toSideNote(currentNote)
        : null;
}

function useSideTab(): void {
    const { data: session, isPending } = useSession();
    const { activeIndex, items } = useSideStore();
    const hydratedUserIdRef = useRef<string | null | undefined>(undefined);

    const userId = session?.user?.id ?? null;

    // Persist after hydration. This effect runs before the hydration effect
    // below so a user switch never writes the previous user's tabs into the
    // next user's storage slot on the switching commit.
    useEffect(() => {
        if (isPending || userId === null) {
            return;
        }
        if (hydratedUserIdRef.current !== userId) {
            return;
        }
        const storageKeys = getSideStorageKeys(userId);
        writeSideItemsForUser(storageKeys.items, items);
        writeSideActiveIndexForUser(
            storageKeys.activeIndex,
            getPersistedActiveIndex(items, activeIndex)
        );
    }, [isPending, userId, items, activeIndex]);

    useEffect(() => {
        if (isPending) {
            return;
        }
        if (hydratedUserIdRef.current === userId) {
            return;
        }
        const previousUserId = hydratedUserIdRef.current;
        hydratedUserIdRef.current = userId;

        if (userId === null) {
            sideStoreActions.setItems([]);
            sideStoreActions.setActiveIndex(0);
            return;
        }

        const storageKeys = getSideStorageKeys(userId);
        const persistedItems = readSideItemsFromKey(storageKeys.items);
        const persistedIndex = clampActiveIndex(
            readSideActiveIndexFromKey(storageKeys.activeIndex),
            persistedItems.length
        );

        // A previous null means the user was logged out, so merge any
        // in-memory tabs like a first hydration. Only a previous user id
        // is a true account switch that must discard in-memory tabs.
        if (previousUserId !== undefined && previousUserId !== null) {
            sideStoreActions.setItems(persistedItems);
            sideStoreActions.setActiveIndex(persistedIndex);
            return;
        }

        const current = getSideStoreState();
        if (current.items.length === 0) {
            sideStoreActions.setItems(persistedItems);
            sideStoreActions.setActiveIndex(persistedIndex);
            return;
        }

        if (persistedItems.length === 0) {
            writeSideItemsForUser(storageKeys.items, current.items);
            writeSideActiveIndexForUser(
                storageKeys.activeIndex,
                getPersistedActiveIndex(current.items, current.activeIndex)
            );
            return;
        }

        let mergedItems = persistedItems;
        let mergedIndex = persistedIndex;
        for (const [index, entry] of current.items.entries()) {
            const tabs = addSideTabEntry(mergedItems, entry);
            mergedItems = tabs.items;
            if (index === current.activeIndex) {
                mergedIndex = tabs.activeIndex;
            }
        }
        sideStoreActions.setItems(mergedItems);
        sideStoreActions.setActiveIndex(mergedIndex);
    }, [isPending, userId]);

    useEffect(() => {
        if (isPending || userId === null) {
            return;
        }
        const storageKeys = getSideStorageKeys(userId);
        const handleStorage = (event: StorageEvent) => {
            if (
                event.key !== storageKeys.items &&
                event.key !== storageKeys.activeIndex
            ) {
                return;
            }
            if (hydratedUserIdRef.current !== userId) {
                return;
            }
            const current = getSideStoreState();
            const nextPersistedItems = readSideItemsFromKey(storageKeys.items);
            const persistedIndex = clampActiveIndex(
                readSideActiveIndexFromKey(storageKeys.activeIndex),
                nextPersistedItems.length
            );
            // Persisted tabs never include unsaved new-note drafts, so keep
            // this tab's in-memory drafts appended instead of dropping them.
            const unsavedEntries = current.items.filter(
                (item) => !isSideEntryPersisted(item)
            );
            const nextItems = [...nextPersistedItems, ...unsavedEntries];
            const activeEntry = current.items[current.activeIndex] ?? null;
            let nextIndex = persistedIndex;
            if (activeEntry && !isSideEntryPersisted(activeEntry)) {
                const unsavedIndex = nextItems.findIndex(
                    (item) => item.id === activeEntry.id
                );
                if (unsavedIndex !== -1) {
                    nextIndex = unsavedIndex;
                }
            }
            const haveItemsChanged =
                current.items.length !== nextItems.length ||
                current.items.some((item, itemIndex) => {
                    const nextItem = nextItems[itemIndex];
                    return !(nextItem && areSideEntriesEqual(item, nextItem));
                });
            if (!haveItemsChanged && current.activeIndex === nextIndex) {
                return;
            }
            sideStoreActions.setItems(nextItems);
            sideStoreActions.setActiveIndex(nextIndex);
        };
        window.addEventListener("storage", handleStorage);
        return () => {
            window.removeEventListener("storage", handleStorage);
        };
    }, [isPending, userId]);
}

export function openSideNote(note: ArtifactWithCollections | null) {
    const sideNote = note ? toSideNote(note) : null;
    sideStoreActions.openWithEntries([
        {
            id: sideNote?.id ?? `new-note:${crypto.randomUUID()}`,
            note: sideNote,
            type: "note",
        },
    ]);
}

export function openSidePanel(input: SidePanelUrlInput) {
    sideStoreActions.openWithEntries([createSideUrlEntry(input)]);
}

export function prepareSidePanelArtifactOpen() {
    const revision = sidePanelInteractionRevision;
    return (items: ArtifactWithCollections[]) => {
        if (
            revision !== sidePanelInteractionRevision ||
            getSideStoreState().isOpen
        ) {
            return;
        }

        const entries: SidePanelEntry[] = items.map((item) =>
            item.kind === ITEM_KIND_LINK
                ? createSideUrlEntry({ title: item.caption, url: item.url })
                : { id: item.id, note: toSideNote(item), type: "note" }
        );
        sideStoreActions.openWithEntries(entries, true);
    };
}

interface SidePanelProps extends React.PropsWithChildren {
    onSaveNote: EditorSaveHandler;
    onUrlPaste: EditorSavePastedUrlHandler;
}

export function SidePanel({
    children,
    onSaveNote,
    onUrlPaste,
}: SidePanelProps) {
    const noteCloseHandlersRef = useRefWithInit(
        () => new Map<string, () => void | Promise<void>>()
    ).current;

    const registerNoteClose = useStableCallback(
        (id: string, close: () => void | Promise<void>) => {
            noteCloseHandlersRef.set(id, close);
            return () => {
                if (noteCloseHandlersRef.get(id) === close) {
                    noteCloseHandlersRef.delete(id);
                }
            };
        }
    );

    const closeNoteTab = useStableCallback((id: string) => {
        sideStoreActions.removeTabById(id);
    });

    const onClosePreview = useStableCallback(() => {
        sideStoreActions.close();
    });

    const requestCloseTab = useStableCallback((item: SidePanelEntry) => {
        if (item.type === "note") {
            const closeNote = noteCloseHandlersRef.get(item.id);
            if (closeNote) {
                Promise.resolve(closeNote()).catch((error: unknown) => {
                    log.error("Failed to close editor tab", {
                        error,
                        tabId: item.id,
                    });
                });
                return;
            }
            sideStoreActions.removeTabById(item.id);
            return;
        }
        sideStoreActions.removeTabById(item.id);
    });

    const contextValue: SidePanelContext = {
        closeNoteTab,
        onClosePreview,
        onSaveNote,
        onUrlPaste,
        registerNoteClose,
        requestCloseTab,
    };

    return <SidePanelContext value={contextValue}>{children}</SidePanelContext>;
}

export function SidePanelContent() {
    const gt = useGT();
    const { activeIndex, isOpen, items, preserveFocus, selectTabIndex } =
        useSideStore();
    const { data: session } = useSession();
    const userId = session?.user?.id ?? null;

    useSideTab();

    const safeActiveIndex = clampActiveIndex(activeIndex, items.length);
    const activeEntry = items[safeActiveIndex] ?? null;
    const tabValue = isOpen && activeEntry ? getSideTabId(activeEntry) : null;
    const focusTabId =
        !preserveFocus && activeEntry?.type === "url" ? tabValue : null;

    const asideRef = useRef<HTMLElement | null>(null);
    const invokerRef = useRef<HTMLElement | null>(null);
    const prevIsOpenRef = useRef(isOpen);

    const handleToggleShortcut = useStableCallback(() => {
        sideStoreActions.toggle();
    });

    useHotkeys("mod+j, mod+i, mod+enter", handleToggleShortcut, {
        description: gt("Open or close preview"),
        ignoreEventWhen: isComposingEvent,
        preventDefault: true,
    });

    const handleKeyDown = useStableCallback(
        (event: React.KeyboardEvent<HTMLElement>) => {
            if (event.key === "Escape" && !event.defaultPrevented) {
                sideStoreActions.close();
            }
        }
    );

    const handleValueChange = useStableCallback((value: unknown) => {
        if (typeof value !== "string") {
            return;
        }
        const index = items.findIndex((item) => getSideTabId(item) === value);
        if (index !== -1) {
            selectTabIndex(index);
        }
    });

    useEffect(() => {
        if (isOpen) {
            return;
        }
        const aside = asideRef.current;
        const doc = getOwnerDocument(aside);
        const ownerWindow = getOwnerWindow(aside);
        const trackInvoker = (target: EventTarget | null) => {
            if (
                target instanceof ownerWindow.HTMLElement &&
                !contains(aside, target)
            ) {
                invokerRef.current = target;
            }
        };
        trackInvoker(activeElement(doc));
        const handleFocusIn = (event: FocusEvent) => {
            trackInvoker(getTarget(event));
        };
        doc.addEventListener("focusin", handleFocusIn);
        return () => {
            doc.removeEventListener("focusin", handleFocusIn);
        };
    }, [isOpen]);

    useEffect(() => {
        const prevIsOpen = prevIsOpenRef.current;
        prevIsOpenRef.current = isOpen;
        if (prevIsOpen === isOpen) {
            return;
        }
        const aside = asideRef.current;
        if (!aside) {
            return;
        }
        const doc = getOwnerDocument(aside);
        if (isOpen) {
            // Editor tabs move focus into the editor on activation. Only move
            // focus here for URL tabs so Escape on the aside stays reachable
            // and mobile screen readers enter the fixed panel.
            if (focusTabId !== null) {
                const tab = doc.querySelector<HTMLElement>(
                    `#${CSS.escape(focusTabId)}`
                );
                if (tab) {
                    tab.focus({ preventScroll: true });
                } else {
                    aside
                        .querySelector<HTMLElement>(
                            '[role="tabpanel"][tabindex="0"]'
                        )
                        ?.focus({ preventScroll: true });
                }
            }
            return;
        }
        const invoker = invokerRef.current;
        invokerRef.current = null;
        const focusedElement = activeElement(doc);
        if (contains(aside, focusedElement)) {
            if (
                invoker?.isConnected &&
                invoker !== doc.body &&
                invoker !== doc.documentElement
            ) {
                invoker.focus({ preventScroll: true });
            } else {
                doc.querySelector<HTMLElement>(
                    "[data-side-panel-trigger]"
                )?.focus({ preventScroll: true });
            }
        }
    }, [isOpen, focusTabId]);

    return (
        <aside
            aria-hidden={!isOpen}
            aria-label={gt("Preview")}
            className={cn(
                "group/side bg-background z-50 flex min-h-0 shrink-0 flex-col overflow-hidden border-s transition-[width,translate,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
                "fixed inset-y-0 right-0 w-[calc(100%-3rem)] max-w-lg max-lg:data-[state=collapsed]:translate-x-full",
                "lg:w-1/2 lg:max-w-full",
                "lg:sticky lg:top-0 lg:right-auto lg:h-dvh lg:max-h-dvh lg:data-[state=collapsed]:w-0 lg:data-[state=collapsed]:border-transparent lg:data-[state=collapsed]:opacity-0"
            )}
            data-side="right"
            data-slot="side"
            data-state={isOpen ? "expanded" : "collapsed"}
            inert={!isOpen}
            onKeyDown={handleKeyDown}
            ref={asideRef}
        >
            <Tabs.Root
                className="flex h-full min-h-0 min-w-0 flex-1 flex-col"
                onValueChange={handleValueChange}
                value={tabValue}
            >
                <SidePanelTabBar userId={userId} />
                <SidePanelList>
                    {(item, isActive) => (
                        <SidePanelListItem
                            focusOnActivation={!preserveFocus}
                            isActive={isActive}
                            item={item}
                            key={item.id}
                        />
                    )}
                </SidePanelList>
            </Tabs.Root>
        </aside>
    );
}

export function SidePanelTrigger() {
    const gt = useGT();
    const { isOpen } = useSideStore();
    const triggerTitle = useSidePanelTriggerTitle(isOpen);

    const handleClick = useStableCallback(() => {
        sideStoreActions.toggle();
    });

    return (
        <Button
            aria-expanded={isOpen}
            aria-label={isOpen ? gt("Close preview") : gt("Open preview")}
            className={cn(
                "fixed top-2 right-0.5 z-50 opacity-80 hover:opacity-100 lg:right-2",
                isOpen ? "cursor-e-resize" : "cursor-w-resize"
            )}
            data-side-panel-trigger=""
            onClick={handleClick}
            size="icon-sm"
            title={triggerTitle}
            variant={isOpen ? "secondary" : "ghost"}
        >
            <PanelRight aria-hidden className="size-4" focusable="false" />
        </Button>
    );
}

interface SidePanelTabBarProps {
    userId: string | null;
}

function SidePanelTabBar({ userId }: SidePanelTabBarProps) {
    const { activeIndex, isOpen, items } = useSideStore();

    const sideTabUrls = isOpen
        ? items.flatMap((item) => (item.type === "url" ? [item.url] : []))
        : [];
    const faviconsByUrl = useFavicon(
        userId,
        sideTabUrls.length > 0 ? sideTabUrls : null
    );

    const safeActiveIndex = clampActiveIndex(activeIndex, items.length);
    const activeEntry = items[safeActiveIndex] ?? null;

    return (
        <div
            className={cn("flex min-w-0 shrink-0 flex-col gap-2 p-2 pr-10", {
                "p-0": !activeEntry,
            })}
        >
            <div className="flex max-w-full min-w-0 flex-nowrap items-center gap-1">
                <SidePanelTabsList
                    items={items}
                    trailing={activeEntry ? <SidePanelTabNewMenu /> : null}
                >
                    {(item, index) => (
                        <SidePanelTabsListItem
                            faviconUrl={
                                item.type === "url"
                                    ? (faviconsByUrl[item.url] ?? null)
                                    : null
                            }
                            isActive={index === safeActiveIndex}
                            item={item}
                            key={item.id}
                        />
                    )}
                </SidePanelTabsList>
                {activeEntry?.type === "url" ? (
                    <SidePanelTabCopyLinkButton
                        key={activeEntry.url}
                        url={activeEntry.url}
                    />
                ) : null}
            </div>
        </div>
    );
}

interface SidePanelListProps {
    children: (item: SidePanelEntry, isActive: boolean) => ReactNode;
}

function SidePanelList({ children }: SidePanelListProps) {
    const { activeIndex, isOpen, items } = useSideStore();

    const safeActiveIndex = clampActiveIndex(activeIndex, items.length);
    const activeEntry = items[safeActiveIndex] ?? null;
    const activeId = isOpen ? (activeEntry?.id ?? null) : null;

    return (
        <>
            {/* Keep activated editors mounted so tab switches preserve editor history. */}
            {items.map((item) => children(item, item.id === activeId))}
            {activeId === null && isOpen ? <SidePanelEmpty /> : null}
        </>
    );
}

interface SidePanelItemProps {
    focusOnActivation: boolean;
    isActive: boolean;
    item: SidePanelEntry;
}

function SidePanelListItem({
    focusOnActivation,
    isActive,
    item,
}: SidePanelItemProps) {
    if (item.type === "note") {
        return (
            <SidePanelNotePanel
                focusOnActivation={focusOnActivation}
                isActive={isActive}
                item={item}
            />
        );
    }

    return (
        <Tabs.Panel
            className="relative min-h-0 min-w-0 flex-1"
            keepMounted
            value={getSideTabId(item)}
        >
            {isActive ? <Oembed title={item.title} url={item.url} /> : null}
        </Tabs.Panel>
    );
}

interface SidePanelNotePanelProps {
    focusOnActivation: boolean;
    isActive: boolean;
    item: SidePanelNoteEntry;
}

function SidePanelNotePanel({
    focusOnActivation,
    isActive,
    item,
}: SidePanelNotePanelProps) {
    const {
        closeNoteTab,
        onClosePreview,
        onSaveNote,
        onUrlPaste,
        registerNoteClose,
    } = useSidePanelContext();

    const {
        hasBeenActivated,
        hydratedNote,
        isMissing,
        error,
        needsRestore,
        retry,
    } = useSidePanelNote(item, isActive);

    const handleSaveNote = useStableCallback(
        async (
            draft: EditorDraft,
            noteId: string | null,
            context: EditorSaveContext
        ) => {
            const savedNote = await onSaveNote(draft, noteId, context);
            if (savedNote.status === "SUCCESS") {
                const nextNote = toSideNote(savedNote.item);
                if (!areSideNotesEqual(item.note, nextNote)) {
                    sideStoreActions.updateNoteEntry(item.id, nextNote);
                }
            }
            return savedNote;
        }
    );

    const isRestoring = hasBeenActivated && needsRestore;
    const isUnavailable = error !== undefined || isMissing;

    return (
        <Tabs.Panel
            className="relative flex min-h-0 min-w-0 flex-1 flex-col"
            keepMounted
            value={getSideTabId(item)}
        >
            {isRestoring && !isUnavailable && <EditorLoading />}
            {isRestoring && isUnavailable ? (
                <div className="flex items-center gap-2 p-4 text-sm">
                    <T>Note unavailable</T>
                    {!!error && (
                        <Button onClick={retry} size="xs" variant="outline">
                            <T>Retry</T>
                        </Button>
                    )}
                </div>
            ) : null}
            {hasBeenActivated && !isRestoring && (
                <LazyEditor
                    closeNoteTab={closeNoteTab}
                    focusOnActivation={focusOnActivation}
                    isActive={isActive}
                    note={hydratedNote ?? item.note}
                    onClosePreview={onClosePreview}
                    onSaveNote={handleSaveNote}
                    onUrlPaste={onUrlPaste}
                    registerNoteClose={registerNoteClose}
                    tabId={item.id}
                />
            )}
        </Tabs.Panel>
    );
}

function SidePanelEmpty() {
    const items = useRecentSideItems();

    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="min-h-0 flex-1">
                <Placeholder className="bg-background">
                    <Globe
                        aria-hidden
                        className="text-muted-foreground relative z-20 size-5.5"
                        focusable="false"
                    />
                </Placeholder>
            </div>
            {items.length > 0 ? (
                <section className="shrink-0 border-t p-4">
                    <h2 className="text-foreground text-sm font-medium">
                        <T>Recents</T>
                    </h2>
                    <ul className="mt-2 flex list-none flex-col gap-1">
                        {items.map((item) => (
                            <SidePanelRecentItem item={item} key={item.id} />
                        ))}
                    </ul>
                </section>
            ) : null}
        </div>
    );
}

interface SidePanelRecentItemProps {
    item: ArtifactWithCollections & { kind: "link" };
}

function SidePanelRecentItem({ item }: SidePanelRecentItemProps) {
    const gt = useGT();
    const { handleOpen, label, title } = useRecentItemView(item);

    return (
        <li>
            <Button
                aria-label={gt("Open {title} in Side", { title })}
                className="w-full justify-start text-left"
                onClick={handleOpen}
                size="sm"
                title={item.url}
                variant="ghost"
            >
                <Globe aria-hidden className="size-3.5" focusable="false" />
                <span className="min-w-0 truncate">{label}</span>
            </Button>
        </li>
    );
}

interface SidePanelTabsListProps {
    children: (item: SidePanelEntry, index: number) => ReactNode;
    items: SidePanelEntry[];
    trailing: ReactNode;
}

function SidePanelTabsList({
    children,
    items,
    trailing,
}: SidePanelTabsListProps) {
    const gt = useGT();

    return (
        <div className="flex min-w-0 flex-1 items-center gap-1">
            <ScrollAreaRoot className="h-fit min-w-0 flex-1">
                <Tabs.List
                    activateOnFocus
                    aria-label={gt("Preview tabs")}
                    className="min-w-full"
                    render={<ScrollAreaViewport />}
                    tabIndex={-1}
                >
                    <ScrollArea.Content
                        className="flex items-center gap-1"
                        data-slot="scroll-area-content"
                    >
                        {items.map(children)}
                    </ScrollArea.Content>
                </Tabs.List>
                <ScrollBar orientation="horizontal" />
            </ScrollAreaRoot>
            {trailing}
        </div>
    );
}

interface SidePanelTabsListItemProps {
    faviconUrl: string | null;
    isActive: boolean;
    item: SidePanelEntry;
}

function SidePanelTabsListItem({
    faviconUrl,
    isActive,
    item,
}: SidePanelTabsListItemProps) {
    const gt = useGT();
    const { requestCloseTab } = useSidePanelContext();

    const entryTitle =
        item.type === "note" ? (item.note?.title ?? null) : item.title;
    const normalizedTitle = normalizeAndTruncateText(
        entryTitle,
        SIDE_TAB_TITLE_LENGTH_MAX
    );
    let title: string;
    if (normalizedTitle) {
        title = normalizedTitle;
    } else if (item.type === "note") {
        title = item.note ? gt("Untitled") : gt("New");
    } else {
        title = gt("Preview");
    }
    const closeLabel = gt("Close {title}", { title });

    const handleRemove = useStableCallback(() => {
        requestCloseTab(item);
    });

    const handleRemoveKeyDown = useStableCallback(
        (event: React.KeyboardEvent<HTMLButtonElement>) => {
            if (
                event.key === "ArrowLeft" ||
                event.key === "ArrowRight" ||
                event.key === "ArrowUp" ||
                event.key === "ArrowDown" ||
                event.key === "Home" ||
                event.key === "End"
            ) {
                event.stopPropagation();
            }
        }
    );

    return (
        <div
            className={cn(
                "relative flex w-24 max-w-48 min-w-24 flex-1 basis-0 items-center rounded-lg",
                isActive ? "bg-secondary" : "hover:bg-accent"
            )}
        >
            <Tabs.Tab
                id={getSideTabId(item)}
                render={
                    <Button
                        className="min-w-0 flex-1 justify-start overflow-hidden px-2"
                        size="sm"
                        title={title}
                        variant="ghost"
                    />
                }
                value={getSideTabId(item)}
            >
                {item.type === "note" ? null : (
                    <SidePanelTabFavicon
                        faviconSrc={faviconUrl}
                        key={faviconUrl ?? "globe"}
                    />
                )}
                <TextMorph className="min-w-0 flex-1 truncate text-left font-medium">
                    {title}
                </TextMorph>
            </Tabs.Tab>
            <Button
                aria-label={closeLabel}
                className="shrink-0"
                onClick={handleRemove}
                onKeyDown={handleRemoveKeyDown}
                size="icon-sm"
                title={closeLabel}
                variant="ghost"
            >
                <XIcon className="size-3.5 shrink-0" />
            </Button>
        </div>
    );
}

interface SidePanelTabFaviconProps {
    faviconSrc: string | null;
}

function SidePanelTabFavicon({ faviconSrc }: SidePanelTabFaviconProps) {
    const [hasFailed, setHasFailed] = useState(false);

    const handleError = useStableCallback(() => setHasFailed(true));

    // `key={faviconUrl}` on the parent remounts this component when the URL
    // changes, so `hasFailed` resets without an effect.
    const showFavicon = !!faviconSrc && !hasFailed;

    return (
        <span aria-hidden className="size-3.5 shrink-0">
            {showFavicon ? (
                // biome-ignore lint/a11y/noNoninteractiveElementInteractions: image load errors are resource lifecycle events, not user interactions.
                <img
                    alt=""
                    className="size-full object-contain"
                    draggable={false}
                    height={14}
                    loading="lazy"
                    onError={handleError}
                    src={buildPreviewUrl(faviconSrc)}
                    width={14}
                />
            ) : (
                <Globe className="size-full" focusable="false" />
            )}
        </span>
    );
}

interface SidePanelTabCopyLinkButtonProps {
    url: string;
}

function SidePanelTabCopyLinkButton({ url }: SidePanelTabCopyLinkButtonProps) {
    const gt = useGT();
    const { copyToClipboard, isCopied } = useCopyToClipboard();

    const handleCopy = useStableCallback(() => copyToClipboard(url));

    const label = isCopied ? gt("Link copied") : gt("Copy link");

    return (
        <Button
            aria-label={label}
            onClick={handleCopy}
            size="icon-sm"
            title={label}
            variant="ghost"
        >
            {isCopied ? (
                <CheckIcon aria-hidden className="size-4" focusable="false" />
            ) : (
                <Copy aria-hidden className="size-3.5" focusable="false" />
            )}
        </Button>
    );
}

function SidePanelTabNewMenu() {
    const gt = useGT();
    const recentItems = useRecentSideItems();

    const triggerLabel = gt("Open recent tabs");

    const handleCreateNote = useStableCallback(() => openSideNote(null));

    return (
        <Menu>
            <MenuTrigger
                render={
                    <Button
                        aria-label={triggerLabel}
                        size="icon-sm"
                        title={triggerLabel}
                        variant="ghost"
                    />
                }
            >
                <PlusIcon aria-hidden className="size-4.5" focusable="false" />
            </MenuTrigger>
            <MenuPopup align="end" className="w-72">
                <MenuItem onClick={handleCreateNote}>
                    <SquarePen
                        aria-hidden
                        className="text-muted-foreground size-4"
                        focusable="false"
                    />
                    <T>Add new</T>
                </MenuItem>
                <MenuSeparator />
                <MenuGroup>
                    <MenuGroupLabel>
                        <T>Recents</T>
                    </MenuGroupLabel>
                    {recentItems.length > 0 ? (
                        recentItems.map((item) => (
                            <SidePanelNewMenuItem item={item} key={item.id} />
                        ))
                    ) : (
                        <MenuItem disabled>
                            <span className="text-muted-foreground flex-1">
                                <T>No recent tabs</T>
                            </span>
                        </MenuItem>
                    )}
                </MenuGroup>
            </MenuPopup>
        </Menu>
    );
}

interface SidePanelNewMenuItemProps {
    item: ArtifactWithCollections & { kind: "link" };
}

function SidePanelNewMenuItem({ item }: SidePanelNewMenuItemProps) {
    const gt = useGT();
    const { handleOpen, label, title } = useRecentItemView(item);

    return (
        <MenuItem onClick={handleOpen} title={item.url}>
            <Globe
                aria-hidden
                className="text-muted-foreground size-4 shrink-0"
                focusable="false"
            />
            <span className="min-w-0 flex-1 truncate">{label}</span>
            <span className="sr-only">
                {gt("Open {title} in Side", { title })}
            </span>
        </MenuItem>
    );
}

function EditorLoading() {
    return (
        <div
            aria-busy="true"
            className="flex min-h-96 flex-1 items-center justify-center"
        >
            <p
                className="shimmer shimmer-duration-1000 text-muted-foreground text-sm"
                role="status"
            >
                <T>Loading note editor…</T>
            </p>
        </div>
    );
}
