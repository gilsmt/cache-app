"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { createStore } from "stan-js";
import { useCollectionsContext } from "@/components/collections/collections";
import { useItemsActionsContext } from "@/components/session/items";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogClose,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogPanel,
    DialogPopup,
    DialogTitle,
} from "@/components/ui/dialog";
import { ErrorMessage } from "@/components/ui/error-message";
import type { FILE_EXTENSION } from "@/lib/common/file";
import { fileOpen } from "@/lib/common/file";
import { createLogger } from "@/lib/common/logs/console/logger";
import type { MarkdownImportBatchData } from "@/lib/integrations/sources/markdown/actions";
import { importMarkdownBatch } from "@/lib/integrations/sources/markdown/actions";
import {
    MARKDOWN_FILE_SIZE_SKIP_MESSAGE,
    MAX_MARKDOWN_CLIENT_BATCH_SIZE_BYTES,
    MAX_MARKDOWN_FILE_SIZE_BYTES,
    MAX_MARKDOWN_FILES_PER_BATCH,
} from "@/lib/integrations/sources/markdown/quotas";
import type { MarkdownImportResult } from "@/lib/integrations/sources/markdown/service";

const MARKDOWN_FILE_EXTENSIONS: FILE_EXTENSION[] = ["md", "markdown"];

interface MarkdownFileEntry {
    markdown: string;
    relativePath: string;
}

interface SkippedMarkdownFile {
    message: string;
    relativePath: string;
}

interface MarkdownFileSelection {
    entries: MarkdownFileEntry[];
    skippedFiles: SkippedMarkdownFile[];
}

type MarkdownImportState =
    | { step: "choose"; selection: MarkdownFileSelection; error: string | null }
    | { step: "importing"; count: number }
    | { step: "done"; result: MarkdownImportResult };

const TEXT_ENCODER = new TextEncoder();

const STEP_TITLES: Record<MarkdownImportState["step"], string> = {
    choose: "Import Markdown files",
    done: "Import complete",
    importing: "Importing…",
};

const STEP_DESCRIPTIONS: Record<MarkdownImportState["step"], string> = {
    choose: "Choose Markdown files or a folder to add them as notes. Importing the same file again creates another note. Nested folders create matching collections.",
    done: "Review what was created, skipped, or failed.",
    importing: "This can take a moment for large folders.",
};

const UNSUPPORTED_CONSTRUCTS: ReadonlyArray<{
    description: string;
    key: keyof MarkdownImportResult["unsupportedReport"];
    singular: string;
}> = [
    {
        description: "skipped (alt text preserved)",
        key: "imageCount",
        singular: "image",
    },
    {
        description: "skipped (text preserved)",
        key: "tableCount",
        singular: "table",
    },
    {
        description: "skipped",
        key: "htmlCount",
        singular: "raw HTML block",
    },
    {
        description: "rendered as text markers",
        key: "taskListCount",
        singular: "task-list item",
    },
];

const log = createLogger("library:markdown-import-dialog");

const {
    useStore: useMarkdownImportStore,
    actions: markdownImportStoreActions,
} = createStore({
    isOpen: false,
});

export function openMarkdownImportDialog() {
    markdownImportStoreActions.setIsOpen(true);
}

function isMarkdownFile(fileName: string): boolean {
    const lowerCaseName = fileName.toLowerCase();
    return MARKDOWN_FILE_EXTENSIONS.some((extension) =>
        lowerCaseName.endsWith(`.${extension}`)
    );
}

function createEmptyFileSelection(): MarkdownFileSelection {
    return { entries: [], skippedFiles: [] };
}

function pluralize(count: number, singular: string): string {
    return count === 1 ? singular : `${singular}s`;
}

function getFileRelativePath(file: File, stripRootSegment: boolean): string {
    const relativePath = file.webkitRelativePath || file.name;
    if (!stripRootSegment) {
        return relativePath;
    }
    return relativePath.split("/").slice(1).join("/") || file.name;
}

async function readMarkdownFileEntries(
    files: File[],
    stripRootSegment: boolean
): Promise<MarkdownFileSelection> {
    const entries: MarkdownFileEntry[] = [];
    const skippedFiles: SkippedMarkdownFile[] = [];
    for (const file of files) {
        if (!isMarkdownFile(file.name)) {
            continue;
        }
        const relativePath = getFileRelativePath(file, stripRootSegment);
        if (file.size > MAX_MARKDOWN_FILE_SIZE_BYTES) {
            skippedFiles.push({
                message: MARKDOWN_FILE_SIZE_SKIP_MESSAGE,
                relativePath,
            });
            continue;
        }
        const markdown = await file.text();
        if (markdown.trim().length === 0) {
            skippedFiles.push({
                message: "This file is empty.",
                relativePath,
            });
            continue;
        }
        entries.push({ markdown, relativePath });
    }
    return { entries, skippedFiles };
}

function buildImportBatches(
    entries: MarkdownFileEntry[]
): MarkdownFileEntry[][] {
    const batches: MarkdownFileEntry[][] = [];
    let currentBatch: MarkdownFileEntry[] = [];
    let currentBatchBytes = 0;
    for (const file of entries) {
        const fileBytes = TEXT_ENCODER.encode(file.markdown).length;
        if (
            currentBatch.length > 0 &&
            (currentBatch.length >= MAX_MARKDOWN_FILES_PER_BATCH ||
                currentBatchBytes + fileBytes >
                    MAX_MARKDOWN_CLIENT_BATCH_SIZE_BYTES)
        ) {
            batches.push(currentBatch);
            currentBatch = [];
            currentBatchBytes = 0;
        }
        currentBatch.push(file);
        currentBatchBytes += fileBytes;
    }
    if (currentBatch.length > 0) {
        batches.push(currentBatch);
    }
    return batches;
}

function isPickerAbortError(error: unknown): boolean {
    return error instanceof Error && error.name === "AbortError";
}

function createImportResult(
    skippedFiles: SkippedMarkdownFile[]
): MarkdownImportResult {
    return {
        createdCount: 0,
        errors: [],
        failedCount: 0,
        items: [],
        skipped: [...skippedFiles],
        skippedCount: skippedFiles.length,
        unsupportedReport: {
            htmlCount: 0,
            imageCount: 0,
            tableCount: 0,
            taskListCount: 0,
        },
    };
}

function mergeImportResult(
    target: MarkdownImportResult,
    source: MarkdownImportResult
): void {
    target.createdCount += source.createdCount;
    target.skippedCount += source.skippedCount;
    target.failedCount += source.failedCount;
    target.items.push(...source.items);
    target.skipped.push(...source.skipped);
    target.errors.push(...source.errors);
    target.unsupportedReport.imageCount += source.unsupportedReport.imageCount;
    target.unsupportedReport.tableCount += source.unsupportedReport.tableCount;
    target.unsupportedReport.htmlCount += source.unsupportedReport.htmlCount;
    target.unsupportedReport.taskListCount +=
        source.unsupportedReport.taskListCount;
}

function addBatchFailure(
    result: MarkdownImportResult,
    files: MarkdownFileEntry[],
    message: string
): void {
    result.failedCount += files.length;
    for (const file of files) {
        result.errors.push({ message, relativePath: file.relativePath });
    }
}

async function importMarkdownSelection(selection: MarkdownFileSelection) {
    const result = createImportResult(selection.skippedFiles);
    let collections: MarkdownImportBatchData["collections"] | null = null;
    for (const batch of buildImportBatches(selection.entries)) {
        try {
            const response = await importMarkdownBatch({ files: batch });
            if (response.status !== "SUCCESS") {
                addBatchFailure(result, batch, response.message);
                continue;
            }
            mergeImportResult(result, response.data);
            collections = response.data.collections;
        } catch (error) {
            log.error("Failed to import markdown batch", error);
            addBatchFailure(result, batch, "We couldn't import these files.");
        }
    }
    return { collections, result };
}

function initialImportState(): MarkdownImportState {
    return {
        step: "choose",
        selection: createEmptyFileSelection(),
        error: null,
    };
}

function getSelectionError(
    selection: MarkdownFileSelection,
    source: "files" | "folder"
) {
    if (selection.entries.length > 0) {
        return null;
    }
    if (selection.skippedFiles.length > 0) {
        return "None of the selected files can be imported. Check the file sizes and content.";
    }
    return source === "files"
        ? "No Markdown files selected. Choose .md or .markdown files."
        : "No Markdown files found there. Choose a folder that contains .md or .markdown files.";
}

function useMarkdownImport() {
    const [state, setState] = React.useState(initialImportState);
    const { replaceCollections } = useCollectionsContext();
    const { mergeImportedItems } = useItemsActionsContext();
    const router = useRouter();
    const operationId = React.useRef(0);
    const submitting = React.useRef(false);

    const reset = useStableCallback(() => {
        operationId.current += 1;
        submitting.current = false;
        setState(initialImportState());
    });

    const pick = useStableCallback(async (source: "files" | "folder") => {
        if (state.step !== "choose" || submitting.current) {
            return;
        }
        operationId.current += 1;
        const id = operationId.current;
        setState({ ...state, error: null });
        try {
            const files =
                source === "files"
                    ? await fileOpen({
                          description: "Markdown files",
                          extensions: MARKDOWN_FILE_EXTENSIONS,
                          multiple: true,
                      })
                    : await (await import("browser-fs-access")).directoryOpen({
                          recursive: true,
                      });
            const selection = await readMarkdownFileEntries(
                files,
                source === "folder"
            );
            if (id === operationId.current) {
                setState({
                    step: "choose",
                    selection,
                    error: getSelectionError(selection, source),
                });
            }
        } catch (error) {
            if (id !== operationId.current || isPickerAbortError(error)) {
                return;
            }
            log.error(`Failed to pick Markdown ${source}`, error);
            setState({
                ...state,
                error:
                    source === "files"
                        ? "We couldn't open those files. Try again."
                        : "We couldn't open that folder. Try again.",
            });
        }
    });

    const submit = useStableCallback(async () => {
        if (
            state.step !== "choose" ||
            state.selection.entries.length === 0 ||
            submitting.current
        ) {
            return;
        }
        operationId.current += 1;
        const id = operationId.current;
        submitting.current = true;
        setState({ step: "importing", count: state.selection.entries.length });
        try {
            const { collections, result } = await importMarkdownSelection(
                state.selection
            );
            if (result.items.length > 0) {
                mergeImportedItems(result.items);
            }
            if (collections !== null) {
                replaceCollections(collections);
            }
            router.refresh();
            // The import still updates the library if the dialog was dismissed.
            if (id === operationId.current) {
                setState({ step: "done", result });
            }
        } finally {
            if (id === operationId.current) {
                submitting.current = false;
            }
        }
    });

    return { state, reset, pick, submit };
}

export function MarkdownImportDialog() {
    const { isOpen, setIsOpen } = useMarkdownImportStore();
    const { state, reset, pick, submit } = useMarkdownImport();

    const handleOpenChange = useStableCallback((open: boolean) => {
        setIsOpen(open);
        if (!open) {
            reset();
        }
    });

    return (
        <Dialog onOpenChange={handleOpenChange} open={isOpen}>
            <DialogPopup>
                <DialogHeader>
                    <DialogTitle>{STEP_TITLES[state.step]}</DialogTitle>
                    <DialogDescription>
                        {STEP_DESCRIPTIONS[state.step]}
                    </DialogDescription>
                </DialogHeader>
                <DialogPanel>
                    {state.step === "choose" && (
                        <MarkdownImportChoose
                            error={state.error}
                            onPick={pick}
                            selection={state.selection}
                        />
                    )}
                    {state.step === "importing" && (
                        <MarkdownImportProgress count={state.count} />
                    )}
                    {state.step === "done" && (
                        <MarkdownImportReport result={state.result} />
                    )}
                </DialogPanel>
                <DialogFooter>
                    {state.step === "choose" &&
                        state.selection.entries.length > 0 && (
                            <Button onClick={submit} size="sm">
                                Import {state.selection.entries.length}{" "}
                                {pluralize(
                                    state.selection.entries.length,
                                    "file"
                                )}
                            </Button>
                        )}
                    {state.step === "done" && (
                        <DialogClose render={<Button size="sm" />}>
                            Close
                        </DialogClose>
                    )}
                </DialogFooter>
            </DialogPopup>
        </Dialog>
    );
}

interface MarkdownImportChooseProps {
    error: string | null;
    onPick: (source: "files" | "folder") => void;
    selection: MarkdownFileSelection;
}

function MarkdownImportChoose({
    error,
    selection,
    onPick,
}: MarkdownImportChooseProps) {
    const count = selection.entries.length;

    const handlePickFiles = useStableCallback(() => onPick("files"));
    const handlePickFolder = useStableCallback(() => onPick("folder"));

    return (
        <div className="flex flex-col gap-3 py-2">
            <Button onClick={handlePickFiles} size="sm">
                Choose files
            </Button>
            <Button onClick={handlePickFolder} size="sm" variant="outline">
                Choose folder
            </Button>
            {count > 0 && (
                <p className="text-muted-foreground text-sm">
                    {count} Markdown {pluralize(count, "file")} ready
                    {selection.skippedFiles.length > 0
                        ? ` · ${selection.skippedFiles.length} skipped`
                        : ""}
                </p>
            )}
            <ErrorMessage className="pt-2">{error}</ErrorMessage>
        </div>
    );
}

interface MarkdownImportProgressProps {
    count: number;
}

function MarkdownImportProgress({ count }: MarkdownImportProgressProps) {
    return (
        <div
            className="flex items-center justify-center gap-2 py-6"
            role="status"
        >
            <Loader2 aria-hidden className="size-5 animate-spin" />
            <span className="text-muted-foreground text-sm">
                Importing {count} {pluralize(count, "file")}…
            </span>
        </div>
    );
}

interface MarkdownImportReportProps {
    result: MarkdownImportResult;
}

function MarkdownImportReport({ result }: MarkdownImportReportProps) {
    return (
        <div className="flex flex-col gap-2 py-2 text-sm">
            <p>
                <strong>{result.createdCount}</strong> created
                {result.skippedCount > 0 && (
                    <span>
                        , <strong>{result.skippedCount}</strong> skipped
                    </span>
                )}
                {result.failedCount > 0 && (
                    <span>
                        , <strong>{result.failedCount}</strong> failed
                    </span>
                )}
            </p>
            {UNSUPPORTED_CONSTRUCTS.map((construct) => {
                const count = result.unsupportedReport[construct.key];
                if (count === 0) {
                    return null;
                }
                return (
                    <p className="text-muted-foreground" key={construct.key}>
                        {count} {pluralize(count, construct.singular)}{" "}
                        {construct.description}
                    </p>
                );
            })}
            {result.skipped.length > 0 && (
                <MarkdownImportFileDetails files={result.skipped}>
                    {result.skipped.length}{" "}
                    {pluralize(result.skipped.length, "file")} left out
                </MarkdownImportFileDetails>
            )}
            {result.errors.length > 0 && (
                <MarkdownImportFileDetails files={result.errors} isError>
                    {result.errors.length}{" "}
                    {pluralize(result.errors.length, "error")}
                </MarkdownImportFileDetails>
            )}
        </div>
    );
}

interface MarkdownImportFileDetailsProps {
    children: React.ReactNode;
    files: { message: string; relativePath: string }[];
    isError?: boolean;
}

function MarkdownImportFileDetails({
    children,
    files,
    isError,
}: MarkdownImportFileDetailsProps) {
    return (
        <details className="mt-1">
            <summary
                className={
                    isError
                        ? "text-destructive cursor-pointer text-xs"
                        : "text-muted-foreground cursor-pointer text-xs"
                }
            >
                {children}
            </summary>
            <ul className="text-muted-foreground mt-1 max-h-32 list-none space-y-1 overflow-y-auto text-xs">
                {files.map((file) => (
                    <li
                        className="list-none"
                        key={`${file.relativePath}-${file.message}`}
                    >
                        <code>{file.relativePath}</code>: {file.message}
                    </li>
                ))}
            </ul>
        </details>
    );
}
