"use client";

import { useIsoLayoutEffect } from "@base-ui/utils/useIsoLayoutEffect";
import { useMergedRefs } from "@base-ui/utils/useMergedRefs";
import { useRefWithInit } from "@base-ui/utils/useRefWithInit";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import {
    AriaLiveRegionExtension,
    FocusManagerExtension,
    HistoryAnnounceExtension,
    RovingTabIndexExtension,
} from "@lexical/a11y";
import type { InitialEditorStateType } from "@lexical/extension";
import {
    configExtension,
    defineExtension,
    HorizontalRuleNode,
} from "@lexical/extension";
import { HistoryExtension } from "@lexical/history";
import { LinkExtension } from "@lexical/link";
import { ListExtension } from "@lexical/list";
import {
    $convertFromMarkdownString,
    $convertToMarkdownString,
    MdastAutolinkLiteralExtension,
    MdastCommonMarkExtension,
    MdastExtension,
    MdastShadowRootQuoteExtension,
    MdastShortcutsExtension,
    MdastStrikethroughExtension,
} from "@lexical/mdast";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalExtensionComposer } from "@lexical/react/LexicalExtensionComposer";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { useLexicalEditable } from "@lexical/react/useLexicalEditable";
import { useLexicalFocusManagerRef } from "@lexical/react/useLexicalFocusManagerRef";
import { useLexicalIsTextContentEmpty } from "@lexical/react/useLexicalIsTextContentEmpty";
import { useLexicalRovingTabIndexRef } from "@lexical/react/useLexicalRovingTabIndexRef";
import {
    $createHeadingNode,
    $isHeadingNode,
    HeadingAnnounceExtension,
    RichTextExtension,
} from "@lexical/rich-text";
import { $setBlocksType } from "@lexical/selection";
import { cn } from "cn";
import { T, useGT, Var } from "gt-next";
import type {
    EditorState,
    LexicalEditor,
    PasteCommandType,
    RangeSelection,
} from "lexical";
import {
    $createParagraphNode,
    $getRoot,
    $getSelection,
    $isRangeSelection,
    $isRootNode,
    $nodesOfType,
    COMMAND_PRIORITY_LOW,
    FORMAT_TEXT_COMMAND,
    LineBreakNode,
    mergeRegister,
    PASTE_COMMAND,
    SELECTION_CHANGE_COMMAND,
} from "lexical";
import type { LucideIcon } from "lucide-react";
import {
    BoldIcon,
    CheckIcon,
    ChevronDownIcon,
    Copy,
    DownloadIcon,
    ExternalLinkIcon,
    FileTextIcon,
    ItalicIcon,
    MessageCircleIcon,
    StrikethroughIcon,
} from "lucide-react";
import type * as React from "react";
import type { ComponentType, ReactNode, SVGProps } from "react";
import {
    createContext,
    use,
    useEffect,
    useRef,
    useState,
    useTransition,
} from "react";
import { TextMorph } from "torph/react";
import type {
    EditorDraft,
    EditorSaveHandler,
    EditorSavePastedUrlHandler,
    SidePanelNote,
} from "@/components/artifacts/panel";
import { ItemCollectionsCombobox } from "@/components/collections/collections";
import type { AutosaveStatus } from "@/components/hooks/use-autosave";
import { useAutosave } from "@/components/hooks/use-autosave";
import { useCopyToClipboard } from "@/components/hooks/use-copy-to-clipboard";
import { useItemsStateContext } from "@/components/session/items";
import { Button } from "@/components/ui/button";
import {
    ClaudeIcon,
    CursorIcon,
    GoogleDocsIcon,
    NotionIcon,
    OpenAIIcon,
    V0Icon,
} from "@/components/ui/icons";
import { CmdKbd } from "@/components/ui/kbd";
import {
    Menu,
    MenuItem,
    MenuPopup,
    MenuSeparator,
    MenuTrigger,
} from "@/components/ui/menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { getArtifactNoteTitle } from "@/lib/artifacts/display";
import { buildArtifactNoteMarkdownExport } from "@/lib/artifacts/export";
import { ACTION_STATUS } from "@/lib/common/constants";
import { getOwnerDocument } from "@/lib/common/dom";
import { saveFile } from "@/lib/common/file";
import { isComposingEvent } from "@/lib/common/keyboard";
import { createLogger } from "@/lib/common/logs/console/logger";
import { getMarkdownTextMetrics } from "@/lib/common/markdown";
import { openExternalUrl, parseStandaloneUrl } from "@/lib/common/url";
import { sendNoteToNotion } from "@/lib/integrations/notion/actions";

const EDITOR_NAMESPACE = "cache-library-note";
const EDITOR_READING_WORDS_PER_MINUTE = 250;
const EDITOR_WORD_SEPARATOR = /\s+/u;

const EDITOR_HISTORY_ANNOUNCE_UNDONE = "Undone";
const EDITOR_HISTORY_ANNOUNCE_REDONE = "Redone";

const EDITOR_HEADING_ANNOUNCE_CREATED = "Heading level %s";
const EDITOR_HEADING_ANNOUNCE_DESTROYED = "Heading level %s removed";

const EDITOR_THEME = {
    heading: {
        h1: "mb-3 mt-0 text-[2rem] font-semibold leading-tight tracking-tight",
        h2: "mb-3 mt-6 text-[1.5rem] font-semibold leading-tight tracking-tight",
        h3: "mb-2 mt-5 text-[1.2rem] font-semibold leading-tight tracking-tight",
    },
    paragraph: "my-0 min-h-[1.75rem] leading-7",
    link: "text-primary underline underline-offset-2",
    list: {
        ul: "my-2 list-disc pl-6",
        ol: "my-2 list-decimal pl-6",
        listitem: "leading-7",
    },
    text: {
        bold: "font-semibold",
        italic: "italic",
        strikethrough: "line-through",
    },
};

interface EditorFormatState {
    blockType: EditorBlockType;
    bold: boolean;
    italic: boolean;
    strikethrough: boolean;
}

interface EditorTextMetrics {
    characterCount: number;
    paragraphCount: number;
    plainText: string;
    readMinuteCount: number;
    wordCount: number;
}

interface EditorDraftSnapshot extends EditorDraft {
    canCreateNote: boolean;
}

interface EditorSavedDraft extends EditorDraft {
    noteId: string | null;
    updatedAt: string | null;
}

interface EditorActionsContext {
    contentEditableRef: React.RefObject<HTMLDivElement | null>;
    onDraftChange: (draft: EditorDraftSnapshot) => void;
    onUrlPaste: (url: string) => Promise<void>;
    shouldCreateBookmarkFromUrlPaste: () => boolean;
}

interface EditorDraftContext {
    contentMarkdown: string;
    isDirty: boolean;
    noteId: string | null;
    saveError: string | null;
    saveStatus: AutosaveStatus;
    textMetrics: EditorTextMetrics;
}

interface EditorExportProvider {
    createUrl: (plainText: string) => string;
    icon: ComponentType<SVGProps<SVGSVGElement>>;
    id:
        | "chatgpt"
        | "claude"
        | "codex"
        | "cursor"
        | "google-docs"
        | "t3-chat"
        | "v0";
}

type EditorBlockType = "h1" | "h2" | "h3" | "paragraph";

type EditorInlineFormat = Exclude<keyof EditorFormatState, "blockType">;

const log = createLogger("library:side");

const INITIAL_FORMAT_STATE: EditorFormatState = {
    blockType: "paragraph",
    bold: false,
    italic: false,
    strikethrough: false,
};

const EDITOR_BLOCK_VALUES = [
    "paragraph",
    "h1",
    "h2",
    "h3",
] as const satisfies readonly EditorBlockType[];

const EDITOR_TEXT_FORMAT_OPTIONS = [
    {
        format: "bold",
        icon: BoldIcon,
    },
    {
        format: "italic",
        icon: ItalicIcon,
    },
    {
        format: "strikethrough",
        icon: StrikethroughIcon,
    },
] satisfies ReadonlyArray<{
    format: EditorInlineFormat;
    icon: LucideIcon;
}>;

const EXPORT_CONTENT_PROVIDERS: readonly EditorExportProvider[] = [
    {
        createUrl: (plainText) =>
            `https://chatgpt.com/?${new URLSearchParams({ hints: "search", prompt: plainText })}`,
        icon: OpenAIIcon,
        id: "chatgpt",
    },
    {
        createUrl: (plainText) =>
            `https://claude.ai/new?${new URLSearchParams({ q: plainText })}`,
        icon: ClaudeIcon,
        id: "claude",
    },
    {
        createUrl: (plainText) =>
            `https://cursor.com/link/prompt?${new URLSearchParams({ text: plainText })}`,
        icon: CursorIcon,
        id: "cursor",
    },
    {
        createUrl: (plainText) =>
            `codex://new?${new URLSearchParams({ prompt: plainText })}`,
        icon: OpenAIIcon,
        id: "codex",
    },
    {
        createUrl: (plainText) =>
            `https://t3.chat/new?${new URLSearchParams({ q: plainText })}`,
        icon: MessageCircleIcon,
        id: "t3-chat",
    },
    {
        createUrl: (plainText) =>
            `https://v0.app?${new URLSearchParams({ q: plainText })}`,
        icon: V0Icon,
        id: "v0",
    },
    {
        createUrl: () => "https://docs.new",
        icon: GoogleDocsIcon,
        id: "google-docs",
    },
];

const EDITOR_EXTENSION = defineExtension({
    dependencies: [
        RichTextExtension,
        LinkExtension,
        MdastCommonMarkExtension,
        MdastShadowRootQuoteExtension,
        MdastAutolinkLiteralExtension,
        MdastStrikethroughExtension,
        configExtension(MdastExtension, {
            exportRules: [
                {
                    type: LineBreakNode,
                    $export: (_node, context) => {
                        const nodes = context.next();
                        for (const node of nodes) {
                            if (
                                node.type === "break" &&
                                !node.data?.mdastBreak
                            ) {
                                node.data = { ...node.data, mdastBreak: "\\" };
                            }
                        }
                        return nodes;
                    },
                },
            ],
            importPunctuation: "strict-commonmark",
        }),
        MdastShortcutsExtension,
        ListExtension,
        HistoryExtension,
        configExtension(AriaLiveRegionExtension, {
            owner: null,
            politeness: "polite",
        }),
        configExtension(HistoryAnnounceExtension, {
            redone: EDITOR_HISTORY_ANNOUNCE_REDONE,
            undone: EDITOR_HISTORY_ANNOUNCE_UNDONE,
        }),
        configExtension(HeadingAnnounceExtension, {
            created: EDITOR_HEADING_ANNOUNCE_CREATED,
            destroyed: EDITOR_HEADING_ANNOUNCE_DESTROYED,
        }),
        RovingTabIndexExtension,
        FocusManagerExtension,
    ],
    name: EDITOR_NAMESPACE,
    namespace: EDITOR_NAMESPACE,
    onError(error: Error) {
        log.error("Unexpected editor error", error);
    },
    theme: EDITOR_THEME,
});

const EditorActionsContext = createContext<EditorActionsContext | null>(null);

function useEditorActionsContext(): EditorActionsContext {
    const context = use(EditorActionsContext);
    if (!context) {
        throw new Error("Editor components must be used inside <Editor>.");
    }
    return context;
}

const EditorDraftContext = createContext<EditorDraftContext | null>(null);

function useEditorDraftContext(): EditorDraftContext {
    const context = use(EditorDraftContext);
    if (!context) {
        throw new Error("Editor components must be used inside <Editor>.");
    }
    return context;
}

function editorDraftFromItem(note: SidePanelNote | null): EditorDraftSnapshot {
    return {
        canCreateNote: false,
        contentMarkdown: note?.contentMarkdown ?? "",
    };
}

function getEditorTextMetrics(markdown: string): EditorTextMetrics {
    const { paragraphCount, plainText } = getMarkdownTextMetrics(markdown);
    const wordCount =
        plainText.length === 0
            ? 0
            : plainText.split(EDITOR_WORD_SEPARATOR).filter(Boolean).length;

    return {
        characterCount: plainText.length,
        paragraphCount,
        plainText,
        readMinuteCount: Math.ceil(wordCount / EDITOR_READING_WORDS_PER_MINUTE),
        wordCount,
    };
}

function haveDraftsChanged(left: EditorDraft, right: EditorDraft): boolean {
    return left.contentMarkdown !== right.contentMarkdown;
}

function shouldCloseWithoutSaving(
    currentDraft: EditorDraftSnapshot,
    savedDraft: EditorSavedDraft
): boolean {
    if (!haveDraftsChanged(currentDraft, savedDraft)) {
        return true;
    }
    return !(savedDraft.noteId !== null || currentDraft.canCreateNote);
}

interface EditorDraftSync {
    nextDraft: EditorDraftSnapshot;
    shouldAdoptBaseline: boolean;
    shouldReset: boolean;
}

// Decides what an incoming note prop means for the mounted editor. A save
// echoes the note back through the store, so a draft the user is ahead of
// must survive that echo; anything else that differs resets the session.
function resolveEditorDraftSync(
    note: SidePanelNote | null,
    latestDraft: EditorDraft,
    savedDraft: EditorSavedDraft
): EditorDraftSync {
    const nextDraft = editorDraftFromItem(note);
    const noteId = note?.id ?? null;
    const shouldPreserveLocalDraft =
        noteId !== null &&
        noteId === savedDraft.noteId &&
        haveDraftsChanged(latestDraft, savedDraft) &&
        haveDraftsChanged(nextDraft, latestDraft);

    return {
        nextDraft,
        shouldAdoptBaseline: !(
            shouldPreserveLocalDraft && haveDraftsChanged(nextDraft, savedDraft)
        ),
        shouldReset:
            !shouldPreserveLocalDraft &&
            haveDraftsChanged(nextDraft, latestDraft),
    };
}

function preserveEditorSelection(event: React.MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
}

function getSelectionBlockType(selection: RangeSelection): EditorBlockType {
    const anchorNode = selection.anchor.getNode();
    const topLevelNode = $isRootNode(anchorNode)
        ? anchorNode
        : anchorNode.getTopLevelElement();

    if (!(topLevelNode && $isHeadingNode(topLevelNode))) {
        return "paragraph";
    }

    const headingTag = topLevelNode.getTag();
    if (headingTag === "h1" || headingTag === "h2" || headingTag === "h3") {
        return headingTag;
    }
    return "paragraph";
}

function getInitialEditorState(
    initialDraft: EditorDraft
): InitialEditorStateType {
    return initialDraft.contentMarkdown
        ? () => $convertFromMarkdownString(initialDraft.contentMarkdown)
        : null;
}

function createEditorSessionExtension(initialDraft: EditorDraft) {
    return defineExtension({
        $initialEditorState: getInitialEditorState(initialDraft),
        dependencies: [EDITOR_EXTENSION],
        name: `${EDITOR_NAMESPACE}-session`,
        namespace: EDITOR_NAMESPACE,
    });
}

interface EditorProps {
    children?: ReactNode;
    closeNoteTab: (id: string) => void;
    focusOnActivation?: boolean;
    isActive: boolean;
    note: SidePanelNote | null;
    onClosePreview: () => void;
    onSaveNote: EditorSaveHandler;
    onUrlPaste: EditorSavePastedUrlHandler;
    registerNoteClose: (
        id: string,
        close: () => void | Promise<void>
    ) => () => void;
    tabId: string;
}

export function NoteEditor(props: EditorProps) {
    return (
        <Editor {...props}>
            <ScrollArea className="min-w-0 flex-1">
                <div className="w-full min-w-0 p-4 pt-0">
                    <div className="mt-2 mb-3 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <EditorFormatControls />
                        <EditorExportControls />
                    </div>
                    <EditorSaveError />
                    <EditorContent />
                    <EditorFooter />
                </div>
            </ScrollArea>
        </Editor>
    );
}

function Editor({
    children,
    closeNoteTab,
    focusOnActivation = true,
    isActive,
    note,
    onClosePreview,
    onSaveNote,
    onUrlPaste,
    registerNoteClose,
    tabId,
}: EditorProps) {
    const gt = useGT();
    const noteId = note?.id ?? null;
    const [draft, setDraft] = useState(() => editorDraftFromItem(note));
    const [savedContent, setSavedContent] = useState(draft.contentMarkdown);
    const [hasPendingCreation, setHasPendingCreation] = useState(false);
    // The extension object carries the initial editor state, so a reset must
    // swap both atomically. One state keeps the key and the extension in
    // agreement with no render-phase sync.
    const [session, setSession] = useState(() => ({
        extension: createEditorSessionExtension(draft),
        key: 0,
    }));
    const isClosingRef = useRef(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const contentEditableRef = useRef<HTMLDivElement | null>(null);
    const hasFocusedOnActivationRef = useRef(false);

    const savedDraftRef = useRef<EditorSavedDraft>({
        contentMarkdown: savedContent,
        noteId,
        updatedAt: note?.updatedAt ?? null,
    });
    const latestDraftRef = useRef(draft);
    const pendingCreationDraftRef = useRef<EditorDraftSnapshot | null>(null);
    const createKey = useRefWithInit(() => crypto.randomUUID()).current;
    const observedNoteRef = useRef({
        note,
        isDeferred: false,
    });

    useIsoLayoutEffect(() => {
        if (!isActive) {
            hasFocusedOnActivationRef.current = false;
        }

        const observedNote = observedNoteRef.current;
        const latestDraft = latestDraftRef.current;
        const savedDraft = savedDraftRef.current;
        const shouldSyncNote =
            note !== observedNote.note ||
            (observedNote.isDeferred &&
                !haveDraftsChanged(latestDraft, savedDraft));

        if (shouldSyncNote) {
            const sync = resolveEditorDraftSync(note, latestDraft, savedDraft);
            observedNoteRef.current = {
                note,
                isDeferred: !sync.shouldAdoptBaseline,
            };
            if (sync.shouldAdoptBaseline) {
                savedDraftRef.current = {
                    contentMarkdown: sync.nextDraft.contentMarkdown,
                    noteId,
                    updatedAt: note?.updatedAt ?? null,
                };
                setSavedContent(sync.nextDraft.contentMarkdown);
            }

            if (sync.shouldReset) {
                setSaveError(null);
                latestDraftRef.current = sync.nextDraft;
                setDraft(sync.nextDraft);
                setSession((current) => ({
                    extension: createEditorSessionExtension(sync.nextDraft),
                    key: current.key + 1,
                }));
                return;
            }
        }

        // Activating a tab must land the caret in the editor, so the notes panel
        // is the only one that does not move focus to the tab itself.
        if (isActive && !hasFocusedOnActivationRef.current) {
            hasFocusedOnActivationRef.current = true;
            if (focusOnActivation) {
                contentEditableRef.current?.focus({ preventScroll: true });
            }
        }
    });

    const handleDraftChange = useStableCallback(
        (nextDraft: EditorDraftSnapshot) => {
            if (
                !haveDraftsChanged(nextDraft, latestDraftRef.current) &&
                nextDraft.canCreateNote === latestDraftRef.current.canCreateNote
            ) {
                return;
            }
            latestDraftRef.current = nextDraft;
            if (
                pendingCreationDraftRef.current === null &&
                !haveDraftsChanged(nextDraft, savedDraftRef.current)
            ) {
                setSaveError(null);
            }
            setDraft(nextDraft);
        }
    );

    const shouldCreateBookmarkFromUrlPaste = useStableCallback(
        () =>
            savedDraftRef.current.noteId === null &&
            pendingCreationDraftRef.current === null &&
            latestDraftRef.current.contentMarkdown.trim().length === 0
    );

    const handleUrlPaste = useStableCallback(async (url: string) => {
        setSaveError(null);
        try {
            const result = await onUrlPaste(url);
            if (result.status !== ACTION_STATUS.SUCCESS) {
                setSaveError(result.message);
                return;
            }
            if (shouldCreateBookmarkFromUrlPaste()) {
                closeNoteTab(tabId);
            }
        } catch (error) {
            log.error("Failed to save pasted URL in Library", error);
            setSaveError(gt("We couldn't save this URL right now."));
        }
    });

    function setPendingCreationDraft(nextDraft: EditorDraftSnapshot | null) {
        pendingCreationDraftRef.current = nextDraft;
        setHasPendingCreation(nextDraft !== null);
    }

    const onSave = useStableCallback(async () => {
        const latestDraft = latestDraftRef.current;
        const currentSavedDraft = savedDraftRef.current;
        if (
            pendingCreationDraftRef.current === null &&
            shouldCloseWithoutSaving(latestDraft, currentSavedDraft)
        ) {
            return currentSavedDraft.contentMarkdown;
        }

        // A lost response must retry the same creation payload before newer
        // typing can be saved against the acknowledged note identity.
        if (
            currentSavedDraft.noteId === null &&
            pendingCreationDraftRef.current === null
        ) {
            setPendingCreationDraft(latestDraft);
        }
        const draftToSave = pendingCreationDraftRef.current ?? latestDraft;
        const result = await onSaveNote(draftToSave, currentSavedDraft.noteId, {
            createKey,
            expectedUpdatedAt: currentSavedDraft.updatedAt,
        });
        if (result.status !== "SUCCESS") {
            if (result.status === "INVALID") {
                setPendingCreationDraft(null);
            }
            if (
                pendingCreationDraftRef.current === null &&
                !haveDraftsChanged(
                    latestDraftRef.current,
                    savedDraftRef.current
                )
            ) {
                setSaveError(null);
                return false;
            }
            setSaveError(
                result.status === "CONFLICT"
                    ? `${result.message} Your draft is still here. Copy your changes before reloading this page.`
                    : result.message
            );
            return false;
        }

        setSaveError(null);
        setPendingCreationDraft(null);
        const nextSavedDraft = {
            contentMarkdown: draftToSave.contentMarkdown,
            noteId: result.item.id,
            updatedAt: result.item.updatedAt.toISOString(),
        };
        savedDraftRef.current = nextSavedDraft;
        setSavedContent(nextSavedDraft.contentMarkdown);

        return draftToSave.contentMarkdown;
    });

    const autosaveContent =
        noteId === null && !draft.canCreateNote ? "" : draft.contentMarkdown;

    const {
        isDirty,
        saveImmediately,
        status: saveStatus,
    } = useAutosave({
        content: autosaveContent,
        onSave,
        pendingChanges: {
            check: () => pendingCreationDraftRef.current !== null,
            isPending: hasPendingCreation,
        },
        savedContent,
    });

    const handleSaveShortcut = useStableCallback((event: KeyboardEvent) => {
        if (
            event.defaultPrevented ||
            !(event.metaKey || event.ctrlKey) ||
            event.key.toLowerCase() !== "s"
        ) {
            return;
        }

        event.preventDefault();
        saveImmediately().catch((error: unknown) => {
            log.error("Unexpected note shortcut save failure", error);
        });
    });

    // The keydown listener lives on the owner document of the editor, so a
    // tab that stays mounted still saves while its editor holds focus.
    useEffect(() => {
        if (!isActive) {
            return;
        }

        const ownerDocument = getOwnerDocument(contentEditableRef.current);
        ownerDocument.addEventListener("keydown", handleSaveShortcut);
        return () => {
            ownerDocument.removeEventListener("keydown", handleSaveShortcut);
        };
    }, [handleSaveShortcut, isActive]);

    const handleClose = useStableCallback(async () => {
        if (isClosingRef.current) {
            return;
        }

        const currentDraft = latestDraftRef.current;
        const shouldSkipSave =
            pendingCreationDraftRef.current === null &&
            shouldCloseWithoutSaving(currentDraft, savedDraftRef.current);

        if (shouldSkipSave) {
            closeNoteTab(tabId);
            return;
        }

        isClosingRef.current = true;
        try {
            const isSaved = await saveImmediately();
            if (isSaved) {
                closeNoteTab(tabId);
            }
        } finally {
            isClosingRef.current = false;
        }
    });

    // The tab's close button removes this panel, so the registered handler
    // must flush the draft first: only this component owns the save state.
    useIsoLayoutEffect(
        () => registerNoteClose(tabId, handleClose),
        [handleClose, registerNoteClose, tabId]
    );

    const handleEnterShortcut = useStableCallback((event: KeyboardEvent) => {
        if (
            event.defaultPrevented ||
            isComposingEvent(event) ||
            event.key !== "Enter"
        ) {
            return;
        }

        const isToggleShortcut =
            (event.metaKey || event.ctrlKey) &&
            !event.altKey &&
            !event.shiftKey;

        if (!isToggleShortcut) {
            return;
        }

        event.preventDefault();
        // Stop modified Enter before Lexical runs its block-splitting handler
        // and before the global toggle shortcut sees the same keystroke.
        event.stopPropagation();
        saveImmediately().then(
            () => {
                onClosePreview();
            },
            (error: unknown) => {
                log.error("Unexpected note shortcut close failure", error);
                onClosePreview();
            }
        );
    });

    // The keydown listener lives on the owner document of the editor, so the
    // shortcut works from anywhere in an active editor tab.
    useEffect(() => {
        if (!isActive) {
            return;
        }

        const ownerDocument = getOwnerDocument(contentEditableRef.current);
        ownerDocument.addEventListener("keydown", handleEnterShortcut, true);
        return () => {
            ownerDocument.removeEventListener(
                "keydown",
                handleEnterShortcut,
                true
            );
        };
    }, [handleEnterShortcut, isActive]);

    const textMetrics = getEditorTextMetrics(draft.contentMarkdown);

    const actionsContextValue = useRefWithInit(() => ({
        contentEditableRef,
        onDraftChange: handleDraftChange,
        onUrlPaste: handleUrlPaste,
        shouldCreateBookmarkFromUrlPaste,
    })).current;

    const draftContextValue: EditorDraftContext = {
        contentMarkdown: draft.contentMarkdown,
        isDirty,
        noteId,
        saveStatus,
        saveError,
        textMetrics,
    };

    return (
        <LexicalExtensionComposer
            contentEditable={null}
            extension={session.extension}
            key={session.key}
        >
            <EditorActionsContext value={actionsContextValue}>
                <EditorDraftContext value={draftContextValue}>
                    {children}
                </EditorDraftContext>
            </EditorActionsContext>
        </LexicalExtensionComposer>
    );
}

function EditorExportControls() {
    const gt = useGT();
    const { contentMarkdown, noteId, textMetrics } = useEditorDraftContext();
    const { plainText } = textMetrics;
    const { copyToClipboard, isCopied } = useCopyToClipboard();
    const { items } = useItemsStateContext();

    const [isSendingToNotion, startSendToNotion] = useTransition();
    const [notionStatus, setNotionStatus] = useState<{
        message: string;
        tone: "error" | "success";
    } | null>(null);

    const hasPlainText = plainText.length > 0;

    // Collection assignment needs the persisted library item, so an unsaved
    // draft offers no combobox until its first autosave creates the note.
    const noteItem =
        noteId === null
            ? null
            : (items.find((item) => item.id === noteId) ?? null);

    const assignedCollectionCount = noteItem?.collections.length ?? 0;
    const assignCollectionsLabel =
        assignedCollectionCount === 0
            ? gt("Assign collections")
            : gt("Change or add collections ({count} selected)", {
                  count: assignedCollectionCount,
              });

    const handleCopyNote = useStableCallback(() => {
        if (!hasPlainText) {
            return;
        }
        copyToClipboard(plainText);
    });

    const handleExportMarkdown = useStableCallback(() => {
        const { blob, name } = buildArtifactNoteMarkdownExport(
            contentMarkdown,
            plainText
        );
        saveFile(blob, {
            description: gt("Markdown file"),
            extension: "md",
            name,
        }).catch((error: unknown) => {
            log.error("Unexpected Markdown export failure", error);
        });
    });

    const handleSendToNotion = useStableCallback(() => {
        if (!hasPlainText || isSendingToNotion) {
            return;
        }

        setNotionStatus(null);
        startSendToNotion(async () => {
            const result = await sendNoteToNotion({
                contentMarkdown,
                title: getArtifactNoteTitle(plainText),
            }).catch(() => null);

            if (result === null || result.status === "UNCONFIRMED") {
                setNotionStatus({
                    message: gt(
                        "We couldn't confirm the send. Check Notion before trying again."
                    ),
                    tone: "error",
                });
                return;
            }

            if (result.status === "SUCCESS") {
                setNotionStatus({
                    message: gt("Sent to Notion."),
                    tone: "success",
                });
                openExternalUrl(result.pageUrl);
                return;
            }

            setNotionStatus({
                message: result.message,
                tone: "error",
            });
        });
    });

    return (
        <div className="ms-auto inline-flex items-center justify-end gap-px">
            <EditorStatus />
            {noteItem ? (
                <ItemCollectionsCombobox
                    items={[noteItem]}
                    render={
                        <Button
                            aria-label={assignCollectionsLabel}
                            size="icon-sm"
                            variant="ghost"
                        />
                    }
                />
            ) : null}
            <Button
                aria-label={isCopied ? gt("Copied") : gt("Copy note")}
                disabled={!hasPlainText}
                onClick={handleCopyNote}
                size="icon-sm"
                variant="ghost"
            >
                {isCopied ? (
                    <CheckIcon
                        aria-hidden
                        className="size-3.5"
                        focusable="false"
                    />
                ) : (
                    <Copy aria-hidden className="size-3.5" focusable="false" />
                )}
            </Button>
            <Menu>
                <MenuTrigger
                    render={
                        <Button
                            disabled={!hasPlainText}
                            size="sm"
                            variant="ghost"
                        />
                    }
                >
                    <T>Open in</T>
                    <ChevronDownIcon className="size-3.5 opacity-50" />
                </MenuTrigger>
                <MenuPopup align="start" className="w-60">
                    {EXPORT_CONTENT_PROVIDERS.map((provider) => (
                        <EditorExportMenuItem
                            hasPlainText={hasPlainText}
                            key={provider.id}
                            plainText={plainText}
                            provider={provider}
                        />
                    ))}
                    <MenuItem
                        disabled={!hasPlainText || isSendingToNotion}
                        onClick={handleSendToNotion}
                    >
                        <NotionIcon className="text-muted-foreground size-4" />
                        <TextMorph className="flex-1">
                            {isSendingToNotion
                                ? gt("Sending to Notion…")
                                : gt("Send to Notion")}
                        </TextMorph>
                        <ExternalLinkIcon className="text-muted-foreground size-4" />
                    </MenuItem>
                    {notionStatus ? (
                        <p
                            aria-live={
                                notionStatus.tone === "error"
                                    ? "assertive"
                                    : "polite"
                            }
                            className={cn(
                                "px-2 py-1 text-xs leading-tight",
                                notionStatus.tone === "error"
                                    ? "text-destructive"
                                    : "text-muted-foreground"
                            )}
                            role={
                                notionStatus.tone === "error"
                                    ? "alert"
                                    : "status"
                            }
                        >
                            {notionStatus.message}
                        </p>
                    ) : null}
                    <MenuSeparator />
                    <MenuItem
                        disabled={!hasPlainText}
                        onClick={handleExportMarkdown}
                    >
                        <FileTextIcon className="text-muted-foreground size-4" />
                        <span className="flex-1">
                            <T>Export to Markdown</T>
                        </span>
                        <DownloadIcon className="text-muted-foreground size-4" />
                    </MenuItem>
                </MenuPopup>
            </Menu>
        </div>
    );
}

function EditorFooter() {
    const { textMetrics } = useEditorDraftContext();

    const shouldShowReadTime = textMetrics.readMinuteCount >= 2;

    return (
        <div className="border-border/60 text-muted-foreground mt-3 flex items-center justify-end gap-4 border-t pt-3 text-xs">
            <T>
                <span className="mr-auto">
                    <Var>
                        <CmdKbd />
                        +Enter
                    </Var>{" "}
                    to close
                </span>
            </T>
            {shouldShowReadTime ? (
                <T>
                    <span>
                        <Var>{textMetrics.readMinuteCount}</Var> minute read
                    </span>
                </T>
            ) : null}
            <T>
                <span>
                    <Var>{textMetrics.wordCount}</Var> words
                </span>
            </T>
            <T>
                <span>
                    <Var>{textMetrics.paragraphCount}</Var> paragraphs
                </span>
            </T>
            <T>
                <span>
                    <Var>{textMetrics.characterCount}</Var> characters
                </span>
            </T>
        </div>
    );
}

function EditorStatus() {
    const gt = useGT();
    const { isDirty, saveStatus } = useEditorDraftContext();

    let message = "";
    let isError = false;

    if (saveStatus === "saving") {
        message = gt("Saving…");
    } else if (saveStatus === "error") {
        message = gt("Not saved");
        isError = true;
    } else if (saveStatus === "saved") {
        message = gt("Saved");
    } else if (isDirty) {
        message = gt("Unsaved");
    }

    if (!message) {
        return null;
    }

    return (
        <span
            aria-live={isError ? "assertive" : "polite"}
            className={cn(
                "px-1 text-xs",
                isError ? "text-destructive" : "text-muted-foreground"
            )}
            role={isError ? "alert" : "status"}
        >
            <TextMorph>{message}</TextMorph>
        </span>
    );
}

interface EditorExportMenuItemProps {
    hasPlainText: boolean;
    plainText: string;
    provider: EditorExportProvider;
}

function EditorExportMenuItem({
    hasPlainText,
    plainText,
    provider,
}: EditorExportMenuItemProps) {
    const gt = useGT();

    const ProviderIcon = provider.icon;
    const href = provider.createUrl(plainText);

    let label: string;
    switch (provider.id) {
        case "chatgpt":
            label = gt("Open in ChatGPT");
            break;
        case "claude":
            label = gt("Open in Claude");
            break;
        case "codex":
            label = gt("Open in Codex");
            break;
        case "cursor":
            label = gt("Open in Grok Build");
            break;
        case "google-docs":
            label = gt("Open in Google Docs");
            break;
        case "t3-chat":
            label = gt("Open in T3 Chat");
            break;
        case "v0":
            label = gt("Open in v0");
            break;
        default:
            throw new Error(
                `Unknown export provider: ${provider.id satisfies never}`
            );
    }

    return (
        <MenuItem
            disabled={!hasPlainText}
            render={<a href={href} rel="noopener noreferrer" target="_blank" />}
        >
            <ProviderIcon className="text-muted-foreground size-4" />
            <span className="flex-1">{label}</span>
            <ExternalLinkIcon className="text-muted-foreground size-4" />
        </MenuItem>
    );
}

function EditorFormatControls() {
    const gt = useGT();
    const [editor] = useLexicalComposerContext();
    const [formats, setFormats] =
        useState<EditorFormatState>(INITIAL_FORMAT_STATE);

    const rovingTabIndexRef = useLexicalRovingTabIndexRef();
    const focusManagerRef = useLexicalFocusManagerRef();
    const mergedRefs = useMergedRefs(rovingTabIndexRef, focusManagerRef);

    const commitFormats = useStableCallback(
        (nextFormats: EditorFormatState) => {
            setFormats((current) =>
                current.blockType === nextFormats.blockType &&
                current.bold === nextFormats.bold &&
                current.italic === nextFormats.italic &&
                current.strikethrough === nextFormats.strikethrough
                    ? current
                    : nextFormats
            );
        }
    );

    const syncToolbarSelection = useStableCallback(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) {
            commitFormats(INITIAL_FORMAT_STATE);
            return;
        }

        commitFormats({
            blockType: getSelectionBlockType(selection),
            bold: selection.hasFormat("bold"),
            italic: selection.hasFormat("italic"),
            strikethrough: selection.hasFormat("strikethrough"),
        });
    });

    const updateToolbarState = useStableCallback(() => {
        editor.getEditorState().read(syncToolbarSelection);
    });

    useEffect(() => {
        updateToolbarState();

        return mergeRegister(
            editor.registerUpdateListener(({ editorState }) => {
                editorState.read(syncToolbarSelection);
            }),
            // SELECTION_CHANGE_COMMAND runs before reconciliation in the
            // pending update, so read the pending selection directly.
            // Reading through getEditorState() here would return the last
            // committed selection instead.
            editor.registerCommand(
                SELECTION_CHANGE_COMMAND,
                () => {
                    syncToolbarSelection();
                    return false;
                },
                COMMAND_PRIORITY_LOW
            )
        );
    }, [editor, syncToolbarSelection, updateToolbarState]);

    return (
        <div
            aria-label={gt("Text formatting")}
            aria-orientation="horizontal"
            className="flex min-w-0 flex-wrap items-center justify-start gap-3"
            ref={mergedRefs}
            role="toolbar"
        >
            {EDITOR_BLOCK_VALUES.map((value) => (
                <EditorBlockTypeButton
                    isActive={formats.blockType === value}
                    key={value}
                    value={value}
                />
            ))}
            {EDITOR_TEXT_FORMAT_OPTIONS.map((option) => (
                <EditorInlineFormatButton
                    isActive={formats[option.format]}
                    key={option.format}
                    option={option}
                />
            ))}
        </div>
    );
}

interface EditorBlockTypeButtonProps {
    isActive: boolean;
    value: EditorBlockType;
}

function EditorBlockTypeButton({
    isActive,
    value,
}: EditorBlockTypeButtonProps) {
    const gt = useGT();
    const [editor] = useLexicalComposerContext();

    const handleClick = useStableCallback(() => {
        editor.update(() => {
            const selection = $getSelection();
            if (!$isRangeSelection(selection)) {
                return;
            }
            if (value === "paragraph") {
                $setBlocksType(selection, () => $createParagraphNode());
                return;
            }
            $setBlocksType(selection, () => $createHeadingNode(value));
        });
    });

    let ariaLabel: string;
    let label: string;
    switch (value) {
        case "h1":
            ariaLabel = gt("Heading 1");
            label = "H1";
            break;
        case "h2":
            ariaLabel = gt("Heading 2");
            label = "H2";
            break;
        case "h3":
            ariaLabel = gt("Heading 3");
            label = "H3";
            break;
        case "paragraph":
            ariaLabel = gt("Paragraph");
            label = "Text";
            break;
        default:
            throw new Error(
                `Unknown note block type: ${value satisfies never}`
            );
    }

    return (
        <Button
            aria-label={ariaLabel}
            onClick={handleClick}
            onMouseDown={preserveEditorSelection}
            size="xs"
            variant={isActive ? "secondary" : "ghost"}
        >
            {label}
        </Button>
    );
}

interface EditorInlineFormatButtonProps {
    isActive: boolean;
    option: (typeof EDITOR_TEXT_FORMAT_OPTIONS)[number];
}

function EditorInlineFormatButton({
    isActive,
    option,
}: EditorInlineFormatButtonProps) {
    const gt = useGT();
    const [editor] = useLexicalComposerContext();

    const Icon = option.icon;

    const handleClick = useStableCallback(() => {
        editor.dispatchCommand(FORMAT_TEXT_COMMAND, option.format);
    });

    let ariaLabel: string;
    const format = option.format;
    switch (format) {
        case "bold":
            ariaLabel = gt("Bold");
            break;
        case "italic":
            ariaLabel = gt("Italic");
            break;
        case "strikethrough":
            ariaLabel = gt("Strikethrough");
            break;
        default:
            throw new Error(
                `Unknown note text format: ${format satisfies never}`
            );
    }

    return (
        <Button
            aria-label={ariaLabel}
            className={cn(isActive && "bg-accent")}
            onClick={handleClick}
            onMouseDown={preserveEditorSelection}
            size="icon-xs"
            variant="ghost"
        >
            <Icon className="size-4" />
        </Button>
    );
}

function EditorContent() {
    const { contentEditableRef } = useEditorActionsContext();

    return (
        <div className="relative min-h-96 w-full min-w-0 flex-1">
            <ContentEditable
                className={cn(
                    "prose prose-stone min-h-96 w-full max-w-full min-w-0 text-[15px] leading-7 wrap-anywhere whitespace-pre-wrap outline-none",
                    "prose-p:my-0 prose-p:min-h-[1.75rem]",
                    "prose-strong:font-semibold prose-em:italic prose-s:line-through"
                )}
                ref={contentEditableRef}
            />
            <EditorPlaceholder />
            <EditorChangeReporter />
            <EditorUrlPasteHandler />
        </div>
    );
}

function EditorPlaceholder() {
    const [editor] = useLexicalComposerContext();
    const isEmpty = useLexicalIsTextContentEmpty(editor, true);
    const isEditable = useLexicalEditable();

    if (!(isEditable && isEmpty)) {
        return null;
    }

    return (
        <div
            aria-hidden
            className="text-muted-foreground pointer-events-none absolute inset-0 text-[15px] leading-7"
        >
            <T>Start writing, or paste a link to add</T>
        </div>
    );
}

function EditorChangeReporter() {
    const { onDraftChange } = useEditorActionsContext();

    const handleChange = useStableCallback(
        (editorState: EditorState, editor: LexicalEditor) => {
            const draft = editorState.read(
                () => ({
                    canCreateNote:
                        $getRoot().getTextContent().trim().length > 0 ||
                        $nodesOfType(HorizontalRuleNode).length > 0,
                    contentMarkdown: $convertToMarkdownString(),
                }),
                { editor }
            );
            onDraftChange(draft);
        }
    );

    return <OnChangePlugin ignoreSelectionChange onChange={handleChange} />;
}

function EditorUrlPasteHandler() {
    const { onUrlPaste, shouldCreateBookmarkFromUrlPaste } =
        useEditorActionsContext();
    const [editor] = useLexicalComposerContext();

    const handlePaste = useStableCallback((event: PasteCommandType) => {
        if (!shouldCreateBookmarkFromUrlPaste()) {
            return false;
        }

        if (!("clipboardData" in event && event.clipboardData)) {
            return false;
        }

        const pastedText = event.clipboardData.getData("text/plain");
        const parsedUrl = parseStandaloneUrl(pastedText);
        if (!parsedUrl) {
            return false;
        }

        event.preventDefault();
        onUrlPaste(parsedUrl.href).catch((error: unknown) => {
            log.error("Unexpected editor URL paste failure", error);
        });
        return true;
    });

    useEffect(
        () =>
            editor.registerCommand(
                PASTE_COMMAND,
                handlePaste,
                COMMAND_PRIORITY_LOW
            ),
        [editor, handlePaste]
    );

    return null;
}

function EditorSaveError() {
    const { saveError } = useEditorDraftContext();
    if (saveError === null) {
        return null;
    }
    return (
        <p className="text-destructive mb-3 text-sm" role="alert">
            {saveError}
        </p>
    );
}
