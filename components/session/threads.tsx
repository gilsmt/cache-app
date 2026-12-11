"use client";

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
    Search,
    Trash2,
    X,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";
import { flushSync } from "react-dom";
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
import { Input } from "@/components/ui/input";
import { useSystemControlKey } from "@/components/ui/kbd";
import {
    Menu,
    MenuGroupLabel,
    MenuPopup,
    MenuRadioGroup,
    MenuRadioItem,
    MenuTrigger,
} from "@/components/ui/menu";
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
import { createLogger } from "@/lib/common/logs/console/logger";
import { getTextMatchScore } from "@/lib/common/string";
import { normalizePathname } from "@/lib/common/url";
import {
    deleteThread,
    haveLiveThreadRunsChanged,
    setThreadArchived,
} from "@/lib/session/threads/actions";
import type { ThreadListItem } from "@/lib/session/threads/service";

const THREADS_OPEN_STORAGE_KEY = "cache:threads:open";
const THREADS_LIST_VIEW_STORAGE_KEY = "cache:threads:view:v1";
const THREADS_LIST_TEXT_MATCH_QUERY_STORAGE_KEY =
    "cache:threads:text-match-query";

const THREADS_LIST_GROUP_LABELS: Record<RelativeDateGroupId, React.ReactNode> =
    {
        "last-3-days": <T>Last 3 days</T>,
        "last-7-days": <T>Last 7 days</T>,
        "last-30-days": <T>Last 30 days</T>,
        older: <T>Older</T>,
        today: <T>Today</T>,
    };

type ThreadListView = "show-all" | "exclude-archives";

interface ThreadGroup {
    groupId: RelativeDateGroupId;
    threads: ThreadListItem[];
}

interface ThreadsListContext {
    onClearSearch: () => void;
    textMatchQuery: string;
    threads: ThreadListItem[];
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

const ThreadsListItemContext = React.createContext<ThreadListItem | null>(null);

function useThreadsListItemContext(): ThreadListItem {
    const item = React.use(ThreadsListItemContext);

    if (!item) {
        throw new Error(
            "ThreadsListItem compound components must be used within ThreadsListItem."
        );
    }

    return item;
}

const { useStore: useThreadsListStore } = createStore({
    isOpen: storage(true, {
        storageKey: THREADS_OPEN_STORAGE_KEY,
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
    const deadline = performance.now() + delay;
    let timer: number | undefined;

    function refreshWhenDue() {
        window.clearTimeout(timer);

        const remaining = deadline - performance.now();
        if (remaining > 0) {
            timer = window.setTimeout(
                refreshWhenDue,
                Math.min(remaining + 100, 2_147_483_647)
            );
            return;
        }

        if (document.visibilityState === "visible") {
            refresh();
            timer = window.setTimeout(refreshWhenDue, 10_000);
        }
    }

    refreshWhenDue();
    document.addEventListener("visibilitychange", refreshWhenDue);

    return () => {
        window.clearTimeout(timer);
        document.removeEventListener("visibilitychange", refreshWhenDue);
    };
}

function useLiveAutomationRunRefresh({
    nextScheduledRunInMs,
    threads,
}: ThreadsProps) {
    const router = useRouter();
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
                if (hasChanged && document.visibilityState === "visible") {
                    router.refresh();
                }
            },
            refreshInterval: 10_000,
        }
    );

    React.useEffect(() => {
        if (nextScheduledRunInMs === null) {
            return;
        }

        return scheduleAutomationRunRefresh(nextScheduledRunInMs, () =>
            router.refresh()
        );
    }, [nextScheduledRunInMs, router]);
}

interface ThreadsProps {
    nextScheduledRunInMs: number | null;
    threads: ThreadListItem[];
}

export function Threads({ nextScheduledRunInMs, threads }: ThreadsProps) {
    const { setTextMatchQuery, textMatchQuery, view } = useThreadsListStore();

    useLiveAutomationRunRefresh({ nextScheduledRunInMs, threads });

    const visibleThreads = getVisibleThreads(threads, view, textMatchQuery);

    const onClearSearch = useStableCallback(() => setTextMatchQuery(""));

    const contextValue: ThreadsListContext = {
        onClearSearch,
        textMatchQuery,
        threads,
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
                    <ThreadsListSearch />
                    <ThreadsListFilterMenu />
                </div>
                <ThreadsListPanel>
                    <ThreadsListEmpty />
                    <ThreadsListContent>
                        {(item) =>
                            item.liveRunStatus ? (
                                <ThreadsListLiveRun
                                    key={`run:${item.automationRunId}`}
                                    status={item.liveRunStatus}
                                    title={item.title}
                                />
                            ) : (
                                <ThreadsListItem
                                    item={item}
                                    key={
                                        item.automationRunId
                                            ? `run:${item.automationRunId}`
                                            : item.id
                                    }
                                >
                                    <ThreadsListItemTrigger>
                                        <ThreadsListItemIcon />
                                        <ThreadsListItemValue>
                                            {item.title}
                                        </ThreadsListItemValue>
                                    </ThreadsListItemTrigger>
                                    <ThreadsListItemControls />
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
            <ChevronDownFilledIcon
                aria-hidden
                className="-ml-0.5"
                focusable="false"
            />
        </CollapsibleTrigger>
    );
}

function ThreadsListFilterMenu(
    props: React.ComponentProps<typeof MenuTrigger>
) {
    const gt = useGT();
    const { setView, view } = useThreadsListStore();

    const handleViewChange = useStableCallback((value: unknown) => {
        if (value === "show-all" || value === "exclude-archives") {
            setView(value);
        }
    });

    return (
        <Menu>
            <MenuTrigger
                {...props}
                render={
                    <Button
                        aria-label={gt("Filter chats")}
                        size="icon-xs"
                        title={gt("Filter chats")}
                        variant="ghost"
                    />
                }
            >
                <ListFilter
                    aria-hidden
                    className="size-3.5"
                    focusable="false"
                />
            </MenuTrigger>
            <MenuPopup align="start" positionMethod="fixed" side="bottom">
                <MenuRadioGroup onValueChange={handleViewChange} value={view}>
                    <MenuGroupLabel>
                        <T>Show</T>
                    </MenuGroupLabel>
                    <MenuRadioItem value="show-all">
                        <span className="flex items-center gap-2">
                            <LayoutList
                                aria-hidden
                                className="text-muted-foreground size-4"
                                focusable="false"
                            />
                            <T>Show all</T>
                        </span>
                    </MenuRadioItem>
                    <MenuRadioItem value="exclude-archives">
                        <span className="flex items-center gap-2">
                            <ArchiveX
                                aria-hidden
                                className="text-muted-foreground size-4"
                                focusable="false"
                            />
                            <T>Exclude archives</T>
                        </span>
                    </MenuRadioItem>
                </MenuRadioGroup>
            </MenuPopup>
        </Menu>
    );
}

function ThreadsListSearch() {
    const controlKey = useSystemControlKey();
    const gt = useGT();
    const { setIsOpen, setTextMatchQuery, textMatchQuery } =
        useThreadsListStore();
    const { onClearSearch } = useThreadsListContext();

    const [isEditing, setIsEditing] = React.useState(false);
    const inputRef = React.useRef<HTMLInputElement>(null);
    const buttonRef = React.useRef<HTMLButtonElement>(null);

    const openSearch = useStableCallback(() => {
        flushSync(() => {
            setIsOpen(true);
            setIsEditing(true);
        });
        inputRef.current?.focus();
    });

    const clearSearch = useStableCallback(() => {
        flushSync(() => {
            onClearSearch();
            setIsEditing(false);
        });
        buttonRef.current?.focus();
    });

    const handleChange = useStableCallback(
        (event: React.ChangeEvent<HTMLInputElement>) => {
            setIsEditing(true);
            setTextMatchQuery(event.target.value);
        }
    );

    const handleKeyDown = useStableCallback(
        (event: React.KeyboardEvent<HTMLInputElement>) => {
            if (event.key === "Escape") {
                event.preventDefault();
                clearSearch();
            }
        }
    );

    useHotkeys("mod+f", openSearch, {
        description: "Search threads",
        preventDefault: true,
    });

    if (isEditing || textMatchQuery.length > 0) {
        return (
            <div className="relative min-w-0 flex-1">
                <Input
                    aria-label={gt("Search chats")}
                    className="[&_input]:pe-7"
                    onChange={handleChange}
                    onKeyDown={handleKeyDown}
                    placeholder={gt("Filter chat titles…")}
                    ref={inputRef}
                    size="sm"
                    type="search"
                    value={textMatchQuery}
                />
                <ThreadsListSearchClear onClick={clearSearch} />
            </div>
        );
    }

    return (
        <Button
            aria-label={gt("Search chats")}
            onClick={openSearch}
            ref={buttonRef}
            size="icon-xs"
            title={
                controlKey
                    ? `${gt("Search chats")} (${controlKey}F)`
                    : gt("Search chats")
            }
            variant="ghost"
        >
            <Search aria-hidden className="size-3.5" focusable="false" />
        </Button>
    );
}

function ThreadsListSearchClear({
    onClick,
}: Pick<React.ComponentProps<typeof Button>, "onClick">) {
    const gt = useGT();

    return (
        <Button
            aria-label={gt("Clear search")}
            className="absolute inset-e-1 top-1/2 -translate-y-1/2"
            onClick={onClick}
            size="icon-xs"
            title={gt("Clear search")}
            variant="ghost"
        >
            <X aria-hidden className="size-3.5" focusable="false" />
        </Button>
    );
}

interface ThreadsListContentProps {
    children: (item: ThreadListItem, index: number) => React.ReactNode;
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
                        <div className="relative flex w-full min-w-0 flex-col gap-1 ps-1.25">
                            {group.threads.map(children)}
                        </div>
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
                    <CollapsibleListVertical className="ps-1.25" maxVisible={5}>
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
                "bg-background sticky -top-9 flex items-center justify-between gap-2 p-2.5",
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
    const { onClearSearch, threads, textMatchQuery, visibleThreads } =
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
                "border-border/30 flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed px-4 py-7 text-center",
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
    item: ThreadListItem;
}

function ThreadsListItem({ className, item, ...props }: ThreadsListItemProps) {
    return (
        <ThreadsListItemContext value={item}>
            <div
                {...props}
                className={cn("group/thread-item relative", className)}
            />
        </ThreadsListItemContext>
    );
}

function ThreadsListItemIcon() {
    return (
        <span className="bg-muted/90 pointer-events-none absolute top-1/2 left-1.25 z-10 flex size-6 -translate-y-1/2 items-center justify-center rounded-md">
            <MessageCircle aria-hidden className="size-4" focusable="false" />
        </span>
    );
}

function ThreadsListItemControls({
    className,
    ...props
}: React.ComponentProps<"div">) {
    const gt = useGT();
    const { id, isArchived, updatedAt } = useThreadsListItemContext();
    const { errorMessage, isPending, setArchived } = useArchiveThread(
        id,
        !isArchived
    );
    const { setPendingDeleteThreadId } = useThreadsListStore();

    const requestDelete = useStableCallback(() => setPendingDeleteThreadId(id));

    const label = isArchived ? gt("Unarchive chat") : gt("Archive chat");
    const deleteLabel = gt("Delete chat");

    return (
        <>
            <div
                {...props}
                className={cn(
                    "absolute top-1/2 right-1 flex h-9 -translate-y-1/2 items-center justify-end",
                    className
                )}
            >
                <time
                    className={cn(
                        "text-muted-foreground/80 pointer-events-none min-w-5 shrink-0 text-[11px] text-nowrap tabular-nums pointer-fine:group-focus-within/thread-item:opacity-0 pointer-fine:group-hover/thread-item:opacity-0",
                        isPending && "opacity-0",
                        isArchived && "pointer-coarse:hidden"
                    )}
                    data-sidebar-collapsible=""
                    dateTime={updatedAt.toISOString()}
                    title={dayjs(updatedAt).format("MMM DD, YYYY, h:mm A")}
                >
                    {dayjs(updatedAt).fromNow(true)}&nbsp;
                </time>
                <div className="absolute inline-flex items-center gap-px">
                    <Button
                        aria-label={label}
                        className={cn(
                            "relative size-6 shrink-0 group-focus-within/thread-item:pointer-events-auto group-focus-within/thread-item:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 pointer-fine:pointer-events-none pointer-fine:opacity-0 pointer-fine:group-hover/thread-item:pointer-events-auto pointer-fine:group-hover/thread-item:opacity-100",
                            isPending &&
                                "pointer-fine:pointer-events-auto pointer-fine:opacity-100"
                        )}
                        isLoading={isPending}
                        onClick={setArchived}
                        size="icon-xs"
                        title={label}
                        variant="ghost"
                    >
                        {isArchived ? (
                            <ArchiveRestore
                                aria-hidden
                                className="size-3.5"
                                focusable="false"
                            />
                        ) : (
                            <Archive
                                aria-hidden
                                className="size-3.5"
                                focusable="false"
                            />
                        )}
                    </Button>
                    {isArchived ? (
                        <Button
                            aria-label={deleteLabel}
                            className="relative size-6 shrink-0 group-focus-within/thread-item:pointer-events-auto group-focus-within/thread-item:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 pointer-fine:pointer-events-none pointer-fine:opacity-0 pointer-fine:group-hover/thread-item:pointer-events-auto pointer-fine:group-hover/thread-item:opacity-100"
                            onClick={requestDelete}
                            size="icon-xs"
                            title={deleteLabel}
                            variant="ghost"
                        >
                            <Trash2
                                aria-hidden
                                className="size-3.5"
                                focusable="false"
                            />
                        </Button>
                    ) : null}
                </div>
            </div>
            <ErrorMessage className="px-2 py-1 text-[11px]">
                {errorMessage}
            </ErrorMessage>
        </>
    );
}

function ThreadsListItemTrigger({
    render,
    ...props
}: React.ComponentProps<typeof PreviewCardTrigger>) {
    const item = useThreadsListItemContext();
    const localizeHref = useLocalizeHref();

    const href = `/c/${item.id}`;

    return (
        <PreviewCard>
            <PreviewCardTrigger
                {...props}
                render={
                    render ?? (
                        <SidebarItem
                            className={cn(
                                "pr-15 pl-8.5 pointer-fine:pr-8",
                                item.isArchived &&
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
                        {item.preview.kind === "automation"
                            ? item.preview.automationTitle
                            : item.title}
                    </PreviewCardTitle>
                    <PreviewCardDescription className="line-clamp-4 border-t pt-2">
                        {item.preview.text || <T>No preview available.</T>}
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
    const { threads } = useThreadsListContext();
    const { pendingDeleteThreadId, setPendingDeleteThreadId } =
        useThreadsListStore();

    const handleDeleted = useStableCallback(() => {
        setPendingDeleteThreadId(null);
    });

    const { clearFailure, errorMessage, isPending, removeThread } =
        useDeleteThread(pendingDeleteThreadId, handleDeleted);

    const thread = threads.find((item) => item.id === pendingDeleteThreadId);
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
                            <Var>{thread?.title ?? "this chat"}</Var> from your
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
                        render={<Button variant="ghost" />}
                    >
                        <T>Cancel</T>
                    </DialogClose>
                    <Button
                        isLoading={isPending}
                        onClick={handleConfirm}
                        variant="destructive"
                    >
                        <T>Delete</T>
                    </Button>
                </DialogFooter>
            </DialogPopup>
        </Dialog>
    );
}
