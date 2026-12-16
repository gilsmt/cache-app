"use client";

import type { BaseUIEvent } from "@base-ui/react";
import { Combobox as BaseUICombobox } from "@base-ui/react/combobox";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { cn } from "cn";
import { T, useGT, useLocale, Var } from "gt-next";
import Link, { useLocalizeHref } from "gt-next/link";
import {
    Archive,
    ArchiveRestore,
    ArchiveX,
    LayoutList,
    ListFilter,
    MessageCircle,
    Trash2,
    X,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { createStore } from "stan-js";
import { storage } from "stan-js/storage";
import useSWR from "swr";
import { ActivePathname } from "@/components/ui/active-pathname";
import { Button } from "@/components/ui/button";
import {
    Collapsible,
    CollapsiblePanel,
    CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { CollapsibleListVertical } from "@/components/ui/collapsible-list";
import {
    Combobox,
    ComboboxCollection,
    ComboboxEmpty,
    ComboboxInput,
    ComboboxItem,
    ComboboxItemValue,
    ComboboxList,
    ComboboxPopup,
    ComboboxTrigger,
} from "@/components/ui/combobox";
import {
    Dialog,
    DialogClose,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogPopup,
    DialogTitle,
} from "@/components/ui/dialog";
import { ErrorMessage } from "@/components/ui/error-message";
import { HighlightMark } from "@/components/ui/highlight-mark";
import { ChevronDownFilledIcon } from "@/components/ui/icons";
import { CmdKbd, Kbd, useSystemControlKey } from "@/components/ui/kbd";
import {
    PreviewCard,
    PreviewCardDescription,
    PreviewCardPopup,
    PreviewCardTitle,
    PreviewCardTrigger,
} from "@/components/ui/preview-card";
import { Separator } from "@/components/ui/separator";
import { SidebarItem, SidebarItemValue } from "@/components/ui/sidebar";
import { Ticker } from "@/components/ui/ticker";
import type { RelativeDateGroupId } from "@/lib/collections/groups";
import {
    RELATIVE_DATE_GROUP_IDS,
    resolveRelativeDateGroupId,
} from "@/lib/collections/groups";
import { ACTION_STATUS } from "@/lib/common/constants";
import type { Dayjs } from "@/lib/common/dayjs";
import { dayjs } from "@/lib/common/dayjs";
import { getOwnerDocument, getOwnerWindow } from "@/lib/common/dom";
import { createLogger } from "@/lib/common/logs/console/logger";
import { getTextMatchScore } from "@/lib/common/string";
import { normalizePathname } from "@/lib/common/url";
import {
    deleteThread,
    haveLiveThreadRunsChanged,
    setThreadArchived,
} from "@/lib/session/threads/actions";
import type { ThreadListItem } from "@/lib/session/threads/service";

const THREADS_LIST_OPEN_STORAGE_KEY = "cache:threads:open";
const THREADS_LIST_VIEW_STORAGE_KEY = "cache:threads:view:v1";
const THREADS_LIST_TEXT_MATCH_QUERY_STORAGE_KEY =
    "cache:threads:text-match-query";

const THREADS_LIST_GROUP_LABELS = {
    "last-3-days": <T>Last 3 days</T>,
    "last-7-days": <T>Last 7 days</T>,
    "last-30-days": <T>Last 30 days</T>,
    older: <T>Older</T>,
    today: <T>Today</T>,
} satisfies Record<RelativeDateGroupId, React.ReactNode>;

type ThreadListView = "show-all" | "exclude-archives";

interface ThreadGroup {
    groupId: RelativeDateGroupId;
    threads: ThreadListItem[];
}

interface ThreadsListContext {
    onClearFilters: () => void;
    onClearSearch: () => void;
    textMatchQuery: string;
    threads: ThreadListItem[];
    view: ThreadListView;
    visibleThreads: ThreadListItem[];
}

const log = createLogger("threads:list");

const ThreadsListContext = React.createContext<ThreadsListContext | null>(null);

function useThreadsListContext(): ThreadsListContext {
    const context = React.use(ThreadsListContext);
    if (!context) {
        throw new Error(
            "ThreadsList compound components must be used within Threads."
        );
    }
    return context;
}

interface ThreadsListItemContext {
    isArchivePending: boolean;
    onToggleArchive: () => void;
    thread: ThreadListItem;
}

const ThreadsListItemContext =
    React.createContext<ThreadsListItemContext | null>(null);

function useThreadsListItemContext(): ThreadsListItemContext {
    const context = React.use(ThreadsListItemContext);
    if (!context) {
        throw new Error(
            "ThreadsListItem compound components must be used within ThreadsListItem."
        );
    }
    return context;
}

const { useStore: useThreadsListStore } = createStore({
    isOpen: storage(true, {
        storageKey: THREADS_LIST_OPEN_STORAGE_KEY,
    }),
    pendingDeleteThreadId: null as string | null,
    textMatchQuery: storage("", {
        storageKey: THREADS_LIST_TEXT_MATCH_QUERY_STORAGE_KEY,
    }),
    view: storage<ThreadListView>("exclude-archives", {
        storageKey: THREADS_LIST_VIEW_STORAGE_KEY,
    }),
});

function getVisibleThreads(
    threads: ThreadListItem[],
    view: ThreadListView,
    textMatchQuery: string
): ThreadListItem[] {
    const normalizedQuery = textMatchQuery.trim().toLowerCase();
    const includesArchives = view === "show-all";

    if (normalizedQuery.length === 0) {
        return includesArchives
            ? threads
            : threads.filter((thread) => !thread.isArchived);
    }

    const matches: { score: number; thread: ThreadListItem }[] = [];

    for (const thread of threads) {
        if (!includesArchives && thread.isArchived) {
            continue;
        }

        const score = getTextMatchScore(
            thread.title.trim().toLowerCase(),
            normalizedQuery
        );

        if (score > 0) {
            matches.push({ score, thread });
        }
    }

    matches.sort((left, right) => right.score - left.score);

    return matches.map(({ thread }) => thread);
}

function groupThreadsByUpdatedAt(
    threads: ThreadListItem[],
    now: Dayjs
): ThreadGroup[] {
    const groups = RELATIVE_DATE_GROUP_IDS.map((groupId) => ({
        groupId,
        threads: [] as ThreadListItem[],
    }));

    const groupById = new Map<RelativeDateGroupId, ThreadGroup>(
        groups.map((group) => [group.groupId, group])
    );

    for (const thread of threads) {
        const groupId = resolveRelativeDateGroupId(thread.updatedAt, now);
        const group = groupById.get(groupId);
        if (group === undefined) {
            throw new Error(
                `Thread grouping resolved "${groupId}", which is not a declared relative date group.`
            );
        }
        group.threads.push(thread);
    }

    return groups.filter((group) => group.threads.length > 0);
}

function useArchiveThread(threadId: string, isArchived: boolean) {
    const gt = useGT();
    const router = useRouter();
    const [isPending, startTransition] = React.useTransition();
    const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

    const setArchived = useStableCallback(() => {
        setErrorMessage(null);
        startTransition(async () => {
            try {
                const result = await setThreadArchived({
                    isArchived,
                    threadId,
                });
                if (result.status !== ACTION_STATUS.UPDATED) {
                    setErrorMessage(result.message);
                    return;
                }
                router.refresh();
            } catch (error) {
                log.error(
                    isArchived
                        ? "Failed to archive thread"
                        : "Failed to unarchive thread",
                    {
                        error,
                        threadId,
                    }
                );
                setErrorMessage(
                    isArchived
                        ? gt("We couldn't archive this chat right now.")
                        : gt("We couldn't unarchive this chat right now.")
                );
            }
        });
    });

    return { errorMessage, isPending, setArchived };
}

function useDeleteThread(threadId: string | null, onDeleted: () => void) {
    const gt = useGT();
    const localizeHref = useLocalizeHref();
    const router = useRouter();
    const pathname = usePathname();
    const [isPending, startTransition] = React.useTransition();
    const [failure, setFailure] = React.useState<{
        message: string;
        threadId: string;
    } | null>(null);

    const removeThread = useStableCallback(() => {
        if (!threadId) {
            return;
        }
        setFailure(null);
        startTransition(async () => {
            try {
                const result = await deleteThread({ threadId });
                if (result.status !== ACTION_STATUS.DELETED) {
                    setFailure({ message: result.message, threadId });
                    return;
                }
                onDeleted();
                if (
                    normalizePathname(pathname ?? "/") ===
                    normalizePathname(localizeHref(`/c/${threadId}`))
                ) {
                    router.replace(localizeHref("/library"));
                } else {
                    router.refresh();
                }
            } catch (error) {
                log.error("Failed to delete thread", { error, threadId });
                setFailure({
                    message: gt("We couldn't delete this chat right now."),
                    threadId,
                });
            }
        });
    });

    const errorMessage =
        failure && failure.threadId === threadId ? failure.message : null;

    return {
        clearFailure: () => setFailure(null),
        errorMessage,
        isPending,
        removeThread,
    };
}

function scheduleAutomationRunRefresh(delay: number, refresh: () => void) {
    // The server provides the delay so a skewed browser clock cannot
    // hide a due run or cause repeated early refreshes.
    const ownerDocument = getOwnerDocument();
    const ownerWindow = getOwnerWindow();
    const deadline = performance.now() + delay;
    let timer: number | undefined;

    function refreshWhenDue() {
        ownerWindow.clearTimeout(timer);

        const remaining = deadline - performance.now();
        if (remaining > 0) {
            timer = ownerWindow.setTimeout(
                refreshWhenDue,
                Math.min(remaining + 100, 2_147_483_647)
            );
            return;
        }

        if (ownerDocument.visibilityState === "visible") {
            refresh();
            timer = ownerWindow.setTimeout(refreshWhenDue, 10_000);
        }
    }

    refreshWhenDue();
    ownerDocument.addEventListener("visibilitychange", refreshWhenDue);

    return () => {
        ownerWindow.clearTimeout(timer);
        ownerDocument.removeEventListener("visibilitychange", refreshWhenDue);
    };
}

interface ThreadsProps {
    nextScheduledRunInMs: number | null;
    threads: ThreadListItem[];
}

function useLiveAutomationRunRefresh({
    nextScheduledRunInMs,
    threads,
}: ThreadsProps) {
    const { refresh } = useRouter();
    const pendingIds: string[] = [];
    const runningIds: string[] = [];

    for (const { automationRunId, liveRunStatus } of threads) {
        if (automationRunId && liveRunStatus) {
            (liveRunStatus === "pending" ? pendingIds : runningIds).push(
                automationRunId
            );
        }
    }

    useSWR(
        pendingIds.length || runningIds.length
            ? (["threads:automation-runs", pendingIds, runningIds] as const)
            : null,
        ([, pending, running]) =>
            haveLiveThreadRunsChanged({
                pendingIds: pending,
                runningIds: running,
            }),
        {
            onSuccess(hasChanged) {
                if (
                    hasChanged &&
                    getOwnerDocument().visibilityState === "visible"
                ) {
                    refresh();
                }
            },
            refreshInterval: 10_000,
        }
    );

    React.useEffect(() => {
        if (nextScheduledRunInMs === null) {
            return;
        }

        return scheduleAutomationRunRefresh(nextScheduledRunInMs, refresh);
    }, [nextScheduledRunInMs, refresh]);
}

export function Threads({ nextScheduledRunInMs, threads }: ThreadsProps) {
    const locale = useLocale();
    const { setTextMatchQuery, setView, textMatchQuery, view } =
        useThreadsListStore();

    useLiveAutomationRunRefresh({ nextScheduledRunInMs, threads });

    const visibleThreads = getVisibleThreads(threads, view, textMatchQuery);

    const onClearFilters = useStableCallback(() => {
        setTextMatchQuery("");
        setView("exclude-archives");
    });

    const onClearSearch = useStableCallback(() => setTextMatchQuery(""));

    const contextValue: ThreadsListContext = {
        onClearFilters,
        onClearSearch,
        textMatchQuery,
        threads,
        view,
        visibleThreads,
    };

    return (
        <ThreadsListContext value={contextValue}>
            <ThreadsList
                className="group/collapsible"
                data-sidebar-collapsible=""
            >
                <div className="group relative flex w-full items-center justify-between gap-2">
                    <ThreadsListTrigger>
                        <T>Recents</T>
                    </ThreadsListTrigger>
                    <div className="pointer-events-none absolute right-1 flex items-center justify-end gap-1 text-nowrap">
                        <ThreadsListClear className="pointer-events-auto" />
                        <ThreadsListCombobox className="pointer-events-auto" />
                    </div>
                </div>
                <ThreadsListPanel>
                    <ThreadsListEmpty />
                    <ThreadsListContent>
                        {(thread) =>
                            thread.liveRunStatus ? (
                                <ThreadsListLiveRun
                                    key={`run:${thread.automationRunId}`}
                                    status={thread.liveRunStatus}
                                    title={thread.title}
                                />
                            ) : (
                                <ThreadsListItem
                                    key={
                                        thread.automationRunId
                                            ? `run:${thread.automationRunId}`
                                            : thread.id
                                    }
                                    thread={thread}
                                >
                                    <ThreadsListItemTrigger>
                                        <ThreadsListItemIcon />
                                        <ThreadsListItemValue>
                                            {thread.title}
                                        </ThreadsListItemValue>
                                    </ThreadsListItemTrigger>
                                    <ThreadsListItemControls>
                                        <ThreadsListItemMeta>
                                            {dayjs(thread.updatedAt)
                                                .locale(locale)
                                                .fromNow(true)}
                                        </ThreadsListItemMeta>
                                        <ThreadsListItemActions />
                                    </ThreadsListItemControls>
                                </ThreadsListItem>
                            )
                        }
                    </ThreadsListContent>
                </ThreadsListPanel>
            </ThreadsList>
            <ThreadsListDeleteDialog />
        </ThreadsListContext>
    );
}

function ThreadsList(props: React.ComponentProps<typeof Collapsible>) {
    const { isOpen, setIsOpen } = useThreadsListStore();

    return <Collapsible {...props} onOpenChange={setIsOpen} open={isOpen} />;
}

function ThreadsListPanel(
    props: React.ComponentProps<typeof CollapsiblePanel>
) {
    return <CollapsiblePanel {...props} />;
}

function ThreadsListTrigger({
    children,
    render,
    ...props
}: React.ComponentProps<typeof CollapsibleTrigger>) {
    return (
        <CollapsibleTrigger
            {...props}
            render={render ?? <SidebarItem render={<button type="button" />} />}
        >
            <span className="min-w-0 text-xs">{children}</span>
            <ChevronDownFilledIcon aria-hidden className="-ml-0.5" />
        </CollapsibleTrigger>
    );
}

function ThreadsListClear({
    onClick: onClickProp,
    ...props
}: React.ComponentProps<typeof Button>) {
    const gt = useGT();
    const { onClearFilters, textMatchQuery, view } = useThreadsListContext();

    const hasActiveFilters =
        textMatchQuery.trim().length > 0 || view !== "exclude-archives";
    const clearLabel = gt("Clear search and filters");

    const onClick = useStableCallback(onClickProp);
    const handleClick = useStableCallback(
        (event: BaseUIEvent<React.MouseEvent<HTMLButtonElement>>) => {
            onClick?.(event);
            if (event.defaultPrevented || event.baseUIHandlerPrevented) {
                return;
            }
            onClearFilters();
        }
    );

    if (!hasActiveFilters) {
        return null;
    }

    return (
        <Button
            {...props}
            aria-label={clearLabel}
            onClick={handleClick}
            size="icon-xs"
            title={clearLabel}
            variant="ghost"
        >
            <X aria-hidden className="inline-block size-3.5 shrink-0" />
        </Button>
    );
}

interface ThreadListViewOption {
    icon: React.ElementType;
    label: string;
    value: ThreadListView;
}

interface ThreadListSearchOption {
    icon: React.ElementType;
    label: string;
    value: "text-match";
}

type ThreadListFilterOption = ThreadListSearchOption | ThreadListViewOption;

function ThreadsListCombobox({
    render,
    ...props
}: React.ComponentProps<typeof ComboboxTrigger>) {
    const gt = useGT();
    const controlKey = useSystemControlKey();
    const { setIsOpen, setTextMatchQuery, setView, view } =
        useThreadsListStore();

    const [inputValue, setInputValue] = React.useState("");
    const [isFilterOpen, setIsFilterOpen] = React.useState(false);

    const query = inputValue.trim();
    const normalizedQuery = query.toLowerCase();
    const viewOptions: ThreadListFilterOption[] = [
        { icon: LayoutList, label: gt("Show all"), value: "show-all" },
        {
            icon: ArchiveX,
            label: gt("Exclude archives"),
            value: "exclude-archives",
        },
    ];
    const comboboxItems = BaseUICombobox.createItems(viewOptions, {
        getLabel: (option) => option.label,
        getValue: (option) => option.value,
    });
    const searchQuery = normalizedQuery.length > 0 ? query : null;
    const filteredItems: ThreadListFilterOption[] = viewOptions.filter(
        (option) => option.label.toLowerCase().includes(normalizedQuery)
    );
    if (searchQuery !== null) {
        filteredItems.push({
            icon: ListFilter,
            label: `\u201c${searchQuery}\u201d`,
            value: "text-match",
        });
    }

    const handleValueChange = useStableCallback(
        (nextValue: ThreadListFilterOption["value"] | null) => {
            if (nextValue === "text-match") {
                if (searchQuery !== null) {
                    setTextMatchQuery(searchQuery);
                }
            } else if (nextValue && nextValue !== view) {
                setView(nextValue);
            }
            setInputValue("");
            setIsFilterOpen(false);
        }
    );

    const handleOpenChange = useStableCallback((nextOpen: boolean) => {
        setIsFilterOpen(nextOpen);
        if (nextOpen) {
            setIsOpen(true);
        }
    });

    const handleFilterShortcutPress = useStableCallback(
        (event: KeyboardEvent) => {
            event.preventDefault();
            setIsOpen(true);
            setIsFilterOpen(true);
        }
    );

    useHotkeys("mod+f", handleFilterShortcutPress, {
        description: "Filter chats",
        enableOnContentEditable: true,
        enableOnFormTags: true,
        enabled: !isFilterOpen,
        preventDefault: true,
    });

    const filterLabel = gt("Filter chats");

    return (
        <Combobox
            autoHighlight
            filter={null}
            filteredItems={filteredItems}
            inputValue={inputValue}
            items={comboboxItems}
            onInputValueChange={setInputValue}
            onOpenChange={handleOpenChange}
            onValueChange={handleValueChange}
            open={isFilterOpen}
            value={view}
        >
            <ComboboxTrigger
                {...props}
                render={
                    render ?? (
                        <Button
                            aria-label={filterLabel}
                            size="icon-xs"
                            title={
                                controlKey
                                    ? gt("Filter chats ({key}F)", {
                                          key: controlKey,
                                      })
                                    : filterLabel
                            }
                            variant="ghost"
                        />
                    )
                }
            >
                <ListFilter
                    aria-hidden
                    className="inline-block size-3.5 shrink-0"
                />
            </ComboboxTrigger>
            <ComboboxPopup
                align="start"
                aria-label={filterLabel}
                positionMethod="fixed"
                side="right"
            >
                <ComboboxInput
                    aria-label={gt("Search or filter chats")}
                    placeholder={gt("Search or filter…")}
                    trailing={
                        <Kbd>
                            <CmdKbd />F
                        </Kbd>
                    }
                />
                <ComboboxEmpty>
                    <T>No matching options</T>
                </ComboboxEmpty>
                <ComboboxList>
                    <ComboboxCollection>
                        {(option: ThreadListFilterOption) => (
                            <ComboboxItem
                                key={option.value}
                                shouldShowIndicatorLast
                                value={option.value}
                            >
                                <ComboboxItemValue icon={option.icon}>
                                    {option.label}
                                </ComboboxItemValue>
                            </ComboboxItem>
                        )}
                    </ComboboxCollection>
                </ComboboxList>
            </ComboboxPopup>
        </Combobox>
    );
}

interface ThreadsListContentProps {
    children: (thread: ThreadListItem, index: number) => React.ReactNode;
}

function ThreadsListContent({ children }: ThreadsListContentProps) {
    const { visibleThreads } = useThreadsListContext();
    const groupLabelId = React.useId();

    const activeThreads: ThreadListItem[] = [];
    const archivedThreads: ThreadListItem[] = [];

    for (const thread of visibleThreads) {
        (thread.isArchived ? archivedThreads : activeThreads).push(thread);
    }

    const groups = groupThreadsByUpdatedAt(activeThreads, dayjs());

    return (
        <>
            {groups.map((group) => {
                const labelId = `${groupLabelId}-${group.groupId}`;

                return (
                    <ThreadsListGroup
                        aria-labelledby={labelId}
                        key={group.groupId}
                    >
                        <ThreadsListGroupLabel
                            count={group.threads.length}
                            labelId={labelId}
                        >
                            {THREADS_LIST_GROUP_LABELS[group.groupId]}
                        </ThreadsListGroupLabel>
                        <CollapsibleListVertical
                            className="ps-1.25"
                            maxVisible={10}
                        >
                            {group.threads.map(children)}
                        </CollapsibleListVertical>
                    </ThreadsListGroup>
                );
            })}
            {archivedThreads.length > 0 ? (
                <ThreadsListGroup aria-labelledby={`${groupLabelId}-archived`}>
                    <ThreadsListGroupLabel
                        count={archivedThreads.length}
                        labelId={`${groupLabelId}-archived`}
                    >
                        <T>Archived</T>
                    </ThreadsListGroupLabel>
                    <CollapsibleListVertical
                        className="ps-1.25"
                        maxVisible={10}
                    >
                        {archivedThreads.map(children)}
                    </CollapsibleListVertical>
                </ThreadsListGroup>
            ) : null}
        </>
    );
}

function ThreadsListGroup({
    className,
    ...props
}: React.ComponentProps<"section">) {
    return (
        <section
            {...props}
            className={cn("group/group-header flex flex-col", className)}
        />
    );
}

interface ThreadsListGroupLabelProps extends React.ComponentProps<"div"> {
    count: number;
    labelId: string;
}

function ThreadsListGroupLabel({
    children,
    className,
    count,
    labelId,
    ...props
}: ThreadsListGroupLabelProps) {
    const locale = useLocale();

    return (
        <div
            {...props}
            className={cn(
                "bg-background sticky -top-9 flex items-center justify-between gap-3 p-2.5 pr-1",
                className
            )}
        >
            <span
                className="text-muted-foreground min-w-0 truncate text-xs"
                id={labelId}
            >
                {children}
            </span>
            <Separator
                aria-hidden
                className="flex-1 opacity-0 group-focus-within/group-header:opacity-100 group-hover/group-header:opacity-100 pointer-coarse:opacity-100"
                role="none"
            />
            <span className="text-muted-foreground shrink-0 text-xs tabular-nums opacity-0 group-focus-within/group-header:opacity-100 group-hover/group-header:opacity-100 pointer-coarse:opacity-100">
                {count.toLocaleString(locale)}
            </span>
        </div>
    );
}

function ThreadsListEmpty({
    className,
    ...props
}: React.ComponentProps<"div">) {
    const { onClearSearch, textMatchQuery, threads, visibleThreads } =
        useThreadsListContext();
    const { setView } = useThreadsListStore();

    const handleShowAll = useStableCallback(() => setView("show-all"));

    if (visibleThreads.length > 0) {
        return null;
    }

    return (
        <div
            {...props}
            className={cn(
                "border-border/30 text-muted-foreground flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed px-4 py-7 text-center italic",
                className
            )}
        >
            {threads.length > 0 ? (
                <>
                    <p className="text-muted-foreground text-xs leading-tight font-medium">
                        {textMatchQuery.trim().length > 0 ? (
                            <T>No chats match your search.</T>
                        ) : (
                            <T>No chats match this view.</T>
                        )}
                    </p>
                    {textMatchQuery.trim().length > 0 ? (
                        <Button
                            onClick={onClearSearch}
                            size="xs"
                            variant="outline"
                        >
                            <T>Clear search</T>
                        </Button>
                    ) : (
                        <Button
                            onClick={handleShowAll}
                            size="xs"
                            variant="outline"
                        >
                            <T>Show all chats</T>
                        </Button>
                    )}
                </>
            ) : (
                <>
                    <p className="text-muted-foreground truncate text-xs leading-tight font-medium">
                        <T>No chats... Yet.</T>
                    </p>
                    <p className="text-muted-foreground/70 truncate text-[11px] leading-tight">
                        <T>Recent sessions will show up here.</T>
                    </p>
                </>
            )}
        </div>
    );
}

interface ThreadsListLiveRunProps {
    status: NonNullable<ThreadListItem["liveRunStatus"]>;
    title: string;
}

function ThreadsListLiveRun({ status, title }: ThreadsListLiveRunProps) {
    return (
        <SidebarItem aria-live="polite" className="pl-8.5">
            <ThreadsListItemIcon />
            <ThreadsListItemValue>{title}</ThreadsListItemValue>
            <span className="text-muted-foreground ml-auto shrink-0 text-[11px]">
                {status === "pending" ? <T>Pending</T> : <T>Running</T>}
            </span>
        </SidebarItem>
    );
}

interface ThreadsListItemProps extends React.ComponentProps<"div"> {
    thread: ThreadListItem;
}

function ThreadsListItem({
    children,
    className,
    thread,
    ...props
}: ThreadsListItemProps) {
    const { errorMessage, isPending, setArchived } = useArchiveThread(
        thread.id,
        !thread.isArchived
    );

    const onToggleArchive = useStableCallback(() => setArchived());

    const contextValue: ThreadsListItemContext = {
        isArchivePending: isPending,
        onToggleArchive,
        thread,
    };

    return (
        <ThreadsListItemContext value={contextValue}>
            <div
                {...props}
                className={cn("group/thread-item relative", className)}
            >
                {children}
                <ErrorMessage className="px-2 py-1 text-[11px]">
                    {errorMessage}
                </ErrorMessage>
            </div>
        </ThreadsListItemContext>
    );
}

function ThreadsListItemIcon() {
    return (
        <span className="bg-muted/90 pointer-events-none absolute top-1/2 left-1.25 z-10 flex size-6 -translate-y-1/2 items-center justify-center rounded-md">
            <MessageCircle aria-hidden className="size-4" />
        </span>
    );
}

function ThreadsListItemControls({ children }: React.PropsWithChildren) {
    return (
        <div className="absolute top-1/2 right-1 flex h-9 -translate-y-1/2 items-center justify-end">
            {children}
        </div>
    );
}

function ThreadsListItemMeta({
    children,
    className,
    ...props
}: React.ComponentProps<"time">) {
    const locale = useLocale();
    const { isArchivePending, thread } = useThreadsListItemContext();

    const { isArchived, updatedAt } = thread;

    return (
        <time
            {...props}
            className={cn(
                "text-muted-foreground/80 pointer-events-none min-w-5 shrink-0 text-[11px] text-nowrap pointer-fine:group-focus-within/thread-item:opacity-0 pointer-fine:group-hover/thread-item:opacity-0",
                isArchivePending && "opacity-0",
                isArchived && "pointer-coarse:hidden",
                className
            )}
            data-sidebar-collapsible=""
            dateTime={updatedAt.toISOString()}
            title={dayjs(updatedAt).locale(locale).format("LLL")}
        >
            {children}&nbsp;
        </time>
    );
}

function ThreadsListItemActions() {
    const gt = useGT();
    const { isArchivePending, onToggleArchive, thread } =
        useThreadsListItemContext();
    const { setPendingDeleteThreadId } = useThreadsListStore();

    const requestDelete = useStableCallback(() =>
        setPendingDeleteThreadId(thread.id)
    );

    const label = thread.isArchived ? gt("Unarchive chat") : gt("Archive chat");
    const deleteLabel = gt("Delete chat");

    return (
        <div className="absolute inline-flex items-center gap-px">
            <Button
                aria-label={label}
                className={cn(
                    "relative size-6 shrink-0 group-focus-within/thread-item:pointer-events-auto group-focus-within/thread-item:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 pointer-fine:pointer-events-none pointer-fine:opacity-0 pointer-fine:group-hover/thread-item:pointer-events-auto pointer-fine:group-hover/thread-item:opacity-100",
                    isArchivePending &&
                        "pointer-fine:pointer-events-auto pointer-fine:opacity-100"
                )}
                isLoading={isArchivePending}
                onClick={onToggleArchive}
                size="icon-xs"
                title={label}
                variant="ghost"
            >
                {thread.isArchived ? (
                    <ArchiveRestore aria-hidden className="size-3.5" />
                ) : (
                    <Archive aria-hidden className="size-3.5" />
                )}
            </Button>
            {thread.isArchived ? (
                <Button
                    aria-label={deleteLabel}
                    className="relative size-6 shrink-0 group-focus-within/thread-item:pointer-events-auto group-focus-within/thread-item:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 pointer-fine:pointer-events-none pointer-fine:opacity-0 pointer-fine:group-hover/thread-item:pointer-events-auto pointer-fine:group-hover/thread-item:opacity-100"
                    onClick={requestDelete}
                    size="icon-xs"
                    title={deleteLabel}
                    variant="ghost"
                >
                    <Trash2 aria-hidden className="size-3.5" />
                </Button>
            ) : null}
        </div>
    );
}

function ThreadsListItemTrigger({
    render,
    ...props
}: React.ComponentProps<typeof PreviewCardTrigger>) {
    const { thread } = useThreadsListItemContext();
    const localizeHref = useLocalizeHref();

    const href = `/c/${thread.id}`;

    return (
        <PreviewCard>
            <PreviewCardTrigger
                {...props}
                render={
                    render ?? (
                        <SidebarItem
                            className={cn(
                                "pr-15 pl-8.5 pointer-fine:pr-8",
                                thread.isArchived &&
                                    "pointer-fine:group-focus-within/thread-item:pr-13.5 pointer-fine:group-hover/thread-item:pr-13.5"
                            )}
                            render={
                                <ActivePathname
                                    href={localizeHref(href)}
                                    render={<Link href={href} />}
                                />
                            }
                        />
                    )
                }
            />
            <PreviewCardPopup
                align="start"
                className="p-3"
                positionMethod="fixed"
                side="right"
            >
                <div className="flex min-w-0 flex-col gap-2">
                    <PreviewCardTitle className="truncate">
                        {thread.preview.kind === "automation"
                            ? thread.preview.automationTitle
                            : thread.title}
                    </PreviewCardTitle>
                    <PreviewCardDescription className="line-clamp-4 border-t pt-2">
                        {thread.preview.text || <T>No preview available.</T>}
                    </PreviewCardDescription>
                </div>
            </PreviewCardPopup>
        </PreviewCard>
    );
}

interface ThreadsListItemValueProps {
    children: string;
}

function ThreadsListItemValue({ children }: ThreadsListItemValueProps) {
    const { textMatchQuery } = useThreadsListContext();

    return (
        <SidebarItemValue className="mask-r-from-90%">
            <Ticker className="text-sm leading-none font-medium tracking-tight [--accent-color:var(--primary)]">
                <HighlightMark query={textMatchQuery}>{children}</HighlightMark>
            </Ticker>
        </SidebarItemValue>
    );
}

function ThreadsListDeleteDialog() {
    const gt = useGT();
    const { threads } = useThreadsListContext();
    const { pendingDeleteThreadId, setPendingDeleteThreadId } =
        useThreadsListStore();

    const handleThreadDeleted = useStableCallback(() => {
        setPendingDeleteThreadId(null);
    });

    const { clearFailure, errorMessage, isPending, removeThread } =
        useDeleteThread(pendingDeleteThreadId, handleThreadDeleted);

    const thread = threads.find((entry) => entry.id === pendingDeleteThreadId);
    const shouldOpen = thread !== undefined;

    const handleOpenChange = useStableCallback((isOpen: boolean) => {
        if (isOpen || isPending) {
            return;
        }
        clearFailure();
        setPendingDeleteThreadId(null);
    });

    const handleConfirm = useStableCallback(() => {
        if (!thread || isPending) {
            return;
        }
        removeThread();
    });

    return (
        <Dialog onOpenChange={handleOpenChange} open={shouldOpen}>
            <DialogPopup>
                <DialogHeader>
                    <DialogTitle>
                        <T>Delete chat?</T>
                    </DialogTitle>
                    <DialogDescription>
                        <T>
                            This will permanently delete{" "}
                            <Var>{thread?.title ?? gt("this chat")}</Var> from
                            Cache.
                        </T>
                    </DialogDescription>
                </DialogHeader>
                {errorMessage ? (
                    <ErrorMessage className="px-6 pt-2">
                        {errorMessage}
                    </ErrorMessage>
                ) : null}
                <DialogFooter>
                    <DialogClose
                        disabled={isPending}
                        render={<Button size="sm" variant="ghost" />}
                    >
                        <T>Cancel</T>
                    </DialogClose>
                    <Button
                        isLoading={isPending}
                        onClick={handleConfirm}
                        size="sm"
                        variant="destructive"
                    >
                        <T>Delete</T>
                    </Button>
                </DialogFooter>
            </DialogPopup>
        </Dialog>
    );
}
