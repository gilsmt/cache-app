"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { cn } from "cn";
import { T, Var } from "gt-next";
import { RotateCcw, Trash } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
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
import { Spinner } from "@/components/ui/spinner";
import {
    purgeAllRecentlyDeletedItems,
    purgeArtifact,
    restoreArtifact,
} from "@/lib/artifacts/actions";
import {
    getArtifactDisplayUrl,
    getArtifactLabel,
} from "@/lib/artifacts/display";
import type { ArtifactWithCollections } from "@/lib/artifacts/service";
import {
    ACTION_STATUS,
    ARTIFACT_TRASH_WINDOW_DAYS,
} from "@/lib/common/constants";
import { parseDate } from "@/lib/common/date";
import { createLogger } from "@/lib/common/logs/console/logger";
import { getHostIcon } from "@/lib/integrations/resolver";

const log = createLogger("recently-deleted");

const DAY_IN_MS = 24 * 60 * 60 * 1000;

const RECENTLY_DELETED_EXPIRES_SOON_DAYS = 7;

type ActionFailureKind = "purge" | "purge-all" | "restore";

interface ActionFailure {
    kind: ActionFailureKind;
    /** Message returned by the action, shown verbatim when present. */
    serverMessage?: string;
}

interface PendingAction {
    item: ArtifactWithCollections;
    kind: "purge" | "restore";
}

interface RecentlyDeletedListContext {
    isActionPending: boolean;
    items: ArtifactWithCollections[];
    onRequestAction: (
        item: ArtifactWithCollections,
        kind: PendingAction["kind"]
    ) => void;
    onRequestDeleteAll: () => void;
}

const RecentlyDeletedListContext =
    React.createContext<RecentlyDeletedListContext | null>(null);

function useRecentlyDeletedListContext(): RecentlyDeletedListContext {
    const context = React.use(RecentlyDeletedListContext);
    if (!context) {
        throw new Error(
            "RecentlyDeletedList compound components must be used within RecentlyDeletedList."
        );
    }
    return context;
}

function displayTitle(item: ArtifactWithCollections): string {
    return getArtifactLabel(item) || item.url?.trim() || "Untitled";
}

function formatCountdownCopy(daysRemaining: number): React.ReactNode {
    if (daysRemaining <= 0) {
        return <T>Deletes today</T>;
    }
    if (daysRemaining === 1) {
        return <T>Deletes in 1 day</T>;
    }
    return (
        <T>
            Deletes in <Var>{daysRemaining}</Var> days
        </T>
    );
}

function getRecentlyDeletedDaysRemaining(
    deletedAt: Date | string | null | undefined,
    nowMs = Date.now()
): number {
    const deletedAtMs = parseDate(deletedAt)?.getTime() ?? nowMs;
    const expiresAtMs = deletedAtMs + ARTIFACT_TRASH_WINDOW_DAYS * DAY_IN_MS;
    return Math.max(0, Math.round((expiresAtMs - nowMs) / DAY_IN_MS));
}

interface RecentlyDeletedListProps {
    items: ArtifactWithCollections[];
}

export function RecentlyDeletedList({ items }: RecentlyDeletedListProps) {
    const router = useRouter();
    const [isConfirmPending, startConfirmTransition] = React.useTransition();
    const [isDeleteAllPending, startDeleteAllTransition] =
        React.useTransition();
    const isActionPending = isConfirmPending || isDeleteAllPending;
    const [activeAction, setActiveAction] =
        React.useState<PendingAction | null>(null);
    const [isConfirmOpen, setIsConfirmOpen] = React.useState(false);
    const [confirmFailure, setConfirmFailure] =
        React.useState<ActionFailure | null>(null);
    const [deleteAllFailure, setDeleteAllFailure] =
        React.useState<ActionFailure | null>(null);
    const [hiddenItemIds, setHiddenItemIds] = React.useState<Set<string>>(
        () => new Set()
    );
    const [showDeleteAllDialog, setShowDeleteAllDialog] = React.useState(false);

    const visibleItems = items.filter((item) => !hiddenItemIds.has(item.id));

    React.useEffect(() => {
        setHiddenItemIds((current) => {
            if (current.size === 0) {
                return current;
            }
            const liveIds = new Set(items.map((item) => item.id));
            const next = new Set([...current].filter((id) => liveIds.has(id)));
            return next.size === current.size ? current : next;
        });
    }, [items]);

    const handleRequestAction = useStableCallback(
        (item: ArtifactWithCollections, kind: PendingAction["kind"]) => {
            if (isActionPending) {
                return;
            }
            setConfirmFailure(null);
            setActiveAction({ item, kind });
            setIsConfirmOpen(true);
        }
    );

    const handleConfirmOpenChange = useStableCallback((open: boolean) => {
        if (open || isConfirmPending) {
            return;
        }
        setIsConfirmOpen(false);
    });

    const handleConfirmOpenChangeComplete = useStableCallback(
        (isOpen: boolean) => {
            if (isOpen) {
                return;
            }
            setActiveAction(null);
            setConfirmFailure(null);
        }
    );

    const handleConfirmAction = useStableCallback(() => {
        const target = activeAction;

        if (!target || isActionPending) {
            return;
        }

        setConfirmFailure(null);
        startConfirmTransition(async () => {
            try {
                const response =
                    target.kind === "restore"
                        ? await restoreArtifact(target.item.id)
                        : await purgeArtifact(target.item.id);

                if (
                    response.status === ACTION_STATUS.RESTORED ||
                    response.status === ACTION_STATUS.DELETED
                ) {
                    setHiddenItemIds((current) =>
                        new Set(current).add(target.item.id)
                    );
                    setIsConfirmOpen(false);
                    router.refresh();
                    return;
                }
                setConfirmFailure({
                    kind: target.kind,
                    serverMessage: response.message,
                });
            } catch (error) {
                log.error(`Failed to ${target.kind} recently deleted item`, {
                    error,
                    itemId: target.item.id,
                });
                setConfirmFailure({ kind: target.kind });
            }
        });
    });

    const handleDeleteAll = useStableCallback(() => {
        if (isActionPending) {
            return;
        }

        setDeleteAllFailure(null);
        startDeleteAllTransition(async () => {
            try {
                const response = await purgeAllRecentlyDeletedItems();
                if (response.status === ACTION_STATUS.DELETED) {
                    setHiddenItemIds(
                        (current) =>
                            new Set([...current, ...response.purgedItemIds])
                    );
                    setShowDeleteAllDialog(false);
                    router.refresh();
                    return;
                }
                setDeleteAllFailure({
                    kind: "purge-all",
                    serverMessage: response.message,
                });
            } catch (error) {
                log.error("Failed to purge all recently deleted items", {
                    error,
                });
                setDeleteAllFailure({ kind: "purge-all" });
            }
        });
    });

    const handleRequestDeleteAll = useStableCallback(() => {
        if (isActionPending) {
            return;
        }
        setDeleteAllFailure(null);
        setShowDeleteAllDialog(true);
    });

    const handleDeleteAllDialogOpenChange = useStableCallback(
        (isOpen: boolean) => {
            if (isOpen || isDeleteAllPending) {
                return;
            }
            setShowDeleteAllDialog(false);
        }
    );

    const handleDeleteAllDialogOpenChangeComplete = useStableCallback(
        (isOpen: boolean) => {
            if (isOpen) {
                return;
            }
            setDeleteAllFailure(null);
        }
    );

    const contextValue: RecentlyDeletedListContext = {
        isActionPending,
        items: visibleItems,
        onRequestAction: handleRequestAction,
        onRequestDeleteAll: handleRequestDeleteAll,
    };

    return (
        <RecentlyDeletedListContext value={contextValue}>
            <div className="flex flex-col gap-3">
                <RecentlyDeletedListEmpty />
                <RecentlyDeletedListToolbar />
                <RecentlyDeletedListContent>
                    {(item) => (
                        <RecentlyDeletedListItem item={item} key={item.id} />
                    )}
                </RecentlyDeletedListContent>
            </div>
            <RecentlyDeletedConfirmDialog
                activeAction={activeAction}
                failure={confirmFailure}
                isPending={isConfirmPending}
                onConfirm={handleConfirmAction}
                onOpenChange={handleConfirmOpenChange}
                onOpenChangeComplete={handleConfirmOpenChangeComplete}
                open={isConfirmOpen}
            />
            <RecentlyDeletedDeleteAllDialog
                failure={deleteAllFailure}
                isPending={isDeleteAllPending}
                onDeleteAll={handleDeleteAll}
                onOpenChange={handleDeleteAllDialogOpenChange}
                onOpenChangeComplete={handleDeleteAllDialogOpenChangeComplete}
                open={showDeleteAllDialog}
            />
        </RecentlyDeletedListContext>
    );
}

interface RecentlyDeletedListContentProps {
    children: (item: ArtifactWithCollections, index: number) => React.ReactNode;
}

function RecentlyDeletedListContent({
    children,
}: RecentlyDeletedListContentProps) {
    const { items } = useRecentlyDeletedListContext();

    if (items.length === 0) {
        return null;
    }

    return (
        <ul className="flex list-none flex-col gap-3">{items.map(children)}</ul>
    );
}

function RecentlyDeletedListToolbar() {
    const { isActionPending, items, onRequestDeleteAll } =
        useRecentlyDeletedListContext();

    if (items.length === 0) {
        return null;
    }

    return (
        <Button
            className="self-end"
            disabled={isActionPending}
            onClick={onRequestDeleteAll}
            size="sm"
            variant="destructive-outline"
        >
            <Trash aria-hidden className="size-4" focusable="false" />
            <T>Delete all</T>
        </Button>
    );
}

function RecentlyDeletedListEmpty() {
    const { isActionPending, items } = useRecentlyDeletedListContext();

    if (items.length > 0) {
        return null;
    }

    if (isActionPending) {
        return (
            <div
                className="text-muted-foreground flex min-h-64 items-center justify-center gap-2 text-sm"
                role="status"
            >
                <Spinner aria-hidden className="size-4" />
                <T>Updating items…</T>
            </div>
        );
    }

    return (
        <div className="bg-muted/50 flex min-h-64 flex-col items-center justify-center gap-2 rounded-2xl p-8 text-center">
            <RotateCcw
                aria-hidden
                className="text-muted-foreground size-5"
                focusable="false"
            />
            <p className="text-foreground text-sm font-medium">
                <T>Nothing to restore right now</T>
            </p>
            <p className="text-muted-foreground text-xs">
                <T>
                    Items you remove from your library stay here for 30 days
                    before being deleted forever.
                </T>
            </p>
        </div>
    );
}

interface RecentlyDeletedListItemProps {
    item: ArtifactWithCollections;
}

function RecentlyDeletedListItem({ item }: RecentlyDeletedListItemProps) {
    const { isActionPending, onRequestAction } =
        useRecentlyDeletedListContext();

    const HostIcon = getHostIcon(item.host) ?? Trash;
    const title = displayTitle(item);
    const displayUrl = getArtifactDisplayUrl(item);
    const shouldShowDisplayUrl = displayUrl !== "" && displayUrl !== title;

    const handleRestore = useStableCallback(() => {
        onRequestAction(item, "restore");
    });
    const handlePurge = useStableCallback(() => {
        onRequestAction(item, "purge");
    });

    const daysRemaining = getRecentlyDeletedDaysRemaining(item.deletedAt);
    const expiresSoon = daysRemaining <= RECENTLY_DELETED_EXPIRES_SOON_DAYS;

    return (
        <li className="bg-muted/60 flex list-none items-start gap-4 rounded-2xl p-4">
            <div className="bg-muted text-muted-foreground flex size-12 shrink-0 items-center justify-center rounded-lg">
                <HostIcon aria-hidden className="size-5" focusable="false" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="text-foreground truncate text-sm font-medium">
                    {title}
                </p>
                {shouldShowDisplayUrl ? (
                    <p className="text-muted-foreground truncate text-xs">
                        {displayUrl}
                    </p>
                ) : null}
                <div className="flex items-center gap-2 text-xs">
                    <span
                        className={cn(
                            "rounded-full px-2 py-0.5 font-medium",
                            expiresSoon
                                ? "bg-destructive/10 text-destructive"
                                : "bg-muted text-muted-foreground"
                        )}
                    >
                        {formatCountdownCopy(daysRemaining)}
                    </span>
                    {item.collections.length === 0 ? null : (
                        <span className="text-muted-foreground truncate text-xs">
                            {item.collections.length === 1 ? (
                                <T>
                                    <Var>{1}</Var> collection
                                </T>
                            ) : (
                                <T>
                                    <Var>{item.collections.length}</Var>{" "}
                                    collections
                                </T>
                            )}
                        </span>
                    )}
                </div>
            </div>
            <RecentlyDeletedListItemControls
                disabled={isActionPending}
                onPurge={handlePurge}
                onRestore={handleRestore}
            />
        </li>
    );
}

interface RecentlyDeletedListItemControlsProps {
    disabled?: boolean;
    onPurge: () => void;
    onRestore: () => void;
}

function RecentlyDeletedListItemControls({
    disabled,
    onPurge,
    onRestore,
}: RecentlyDeletedListItemControlsProps) {
    return (
        <div className="flex shrink-0 items-center gap-2">
            <Button
                disabled={disabled}
                onClick={onRestore}
                size="sm"
                variant="outline"
            >
                <RotateCcw aria-hidden className="size-4" focusable="false" />
                <T>Restore</T>
            </Button>
            <Button
                disabled={disabled}
                onClick={onPurge}
                size="sm"
                variant="destructive"
            >
                <Trash aria-hidden className="size-4" focusable="false" />
                <T>Delete forever</T>
            </Button>
        </div>
    );
}

interface RecentlyDeletedConfirmDialogProps {
    activeAction: PendingAction | null;
    failure: ActionFailure | null;
    isPending: boolean;
    onConfirm: () => void;
    onOpenChange: (open: boolean) => void;
    onOpenChangeComplete: (isOpen: boolean) => void;
    open: boolean;
}

function RecentlyDeletedConfirmDialog({
    activeAction,
    failure,
    isPending,
    onConfirm,
    onOpenChange,
    onOpenChangeComplete,
    open,
}: RecentlyDeletedConfirmDialogProps) {
    return (
        <Dialog
            onOpenChange={onOpenChange}
            onOpenChangeComplete={onOpenChangeComplete}
            open={open}
        >
            <DialogPopup>
                {activeAction ? (
                    <>
                        <DialogHeader>
                            <DialogTitle>
                                {activeAction.kind === "restore" ? (
                                    <T>Restore this saved item?</T>
                                ) : (
                                    <T>Delete forever?</T>
                                )}
                            </DialogTitle>
                            <DialogDescription>
                                {activeAction.kind === "restore" ? (
                                    <T>
                                        Move{" "}
                                        <Var>
                                            {displayTitle(activeAction.item)}
                                        </Var>{" "}
                                        back to your library. Collections and
                                        previews come back intact.
                                    </T>
                                ) : (
                                    <T>
                                        Permanently delete{" "}
                                        <Var>
                                            {displayTitle(activeAction.item)}
                                        </Var>{" "}
                                        from Cache. This cannot be undone.
                                    </T>
                                )}
                            </DialogDescription>
                        </DialogHeader>
                        {failure ? (
                            <ErrorMessage className="px-6 pt-2">
                                <ActionFailureMessage failure={failure} />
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
                                onClick={onConfirm}
                                variant={
                                    activeAction.kind === "purge"
                                        ? "destructive"
                                        : "default"
                                }
                            >
                                {activeAction.kind === "restore" ? (
                                    <T>Restore</T>
                                ) : (
                                    <T>Delete forever</T>
                                )}
                            </Button>
                        </DialogFooter>
                    </>
                ) : null}
            </DialogPopup>
        </Dialog>
    );
}

interface RecentlyDeletedDeleteAllDialogProps {
    failure: ActionFailure | null;
    isPending: boolean;
    onDeleteAll: () => void;
    onOpenChange: (isOpen: boolean) => void;
    onOpenChangeComplete: (isOpen: boolean) => void;
    open: boolean;
}

function RecentlyDeletedDeleteAllDialog({
    failure,
    isPending,
    onDeleteAll,
    onOpenChange,
    onOpenChangeComplete,
    open,
}: RecentlyDeletedDeleteAllDialogProps) {
    return (
        <Dialog
            onOpenChange={onOpenChange}
            onOpenChangeComplete={onOpenChangeComplete}
            open={open}
        >
            <DialogPopup>
                <DialogHeader>
                    <DialogTitle>
                        <T>Delete all items forever?</T>
                    </DialogTitle>
                    <DialogDescription>
                        <T>
                            Permanently delete all items from Recently deleted.
                            This cannot be undone.
                        </T>
                    </DialogDescription>
                </DialogHeader>
                {failure ? (
                    <ErrorMessage className="px-6 pt-2">
                        <ActionFailureMessage failure={failure} />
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
                        onClick={onDeleteAll}
                        variant="destructive"
                    >
                        <T>Delete all</T>
                    </Button>
                </DialogFooter>
            </DialogPopup>
        </Dialog>
    );
}

interface ActionFailureMessageProps {
    failure: ActionFailure;
}

function ActionFailureMessage({ failure }: ActionFailureMessageProps) {
    if (failure.serverMessage) {
        return <>{failure.serverMessage}</>;
    }
    switch (failure.kind) {
        case "purge":
            return (
                <T>We couldn't permanently delete this saved item right now.</T>
            );
        case "purge-all":
            return <T>We couldn't permanently delete your items right now.</T>;
        case "restore":
            return <T>We couldn't restore this saved item right now.</T>;
        default:
            throw new Error(`Unhandled action failure kind: ${failure.kind}.`);
    }
}
