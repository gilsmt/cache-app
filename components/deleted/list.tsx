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
    DialogTrigger,
} from "@/components/ui/dialog";
import { ErrorMessage } from "@/components/ui/error-message";
import { Spinner } from "@/components/ui/spinner";
import {
    purgeArtifact,
    purgeTrashedArtifacts,
    restoreArtifact,
} from "@/lib/artifacts/actions";
import {
    getArtifactDisplayUrl,
    getArtifactLabel,
} from "@/lib/artifacts/display";
import type { ArtifactWithCollections } from "@/lib/artifacts/record";
import {
    ACTION_STATUS,
    ARTIFACT_TRASH_WINDOW_DAYS,
} from "@/lib/common/constants";
import { parseDate } from "@/lib/common/date";
import { createLogger } from "@/lib/common/logs/console/logger";
import { getHostIcon } from "@/lib/integrations/resolver";

const log = createLogger("deleted");

const DAY_IN_MS = 24 * 60 * 60 * 1000;

const DELETED_EXPIRES_SOON_DAYS = 7;

type TrashAction =
    | { kind: "purge-all" }
    | { item: ArtifactWithCollections; kind: "purge" | "restore" };

interface ActionFailure {
    kind: TrashAction["kind"];
    /** Message returned by the action, shown verbatim when present. */
    serverMessage?: string;
}

function displayTitle(item: ArtifactWithCollections): string {
    return getArtifactLabel(item) || item.url?.trim() || "Untitled";
}

function formatCountdownCopy(daysRemaining: number): React.ReactNode {
    if (daysRemaining <= 0) {
        return <T>Deletes in less than a day</T>;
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

function getDeletedDaysRemaining(
    deletedAt: Date | string | null | undefined,
    nowMs = Date.now()
): number {
    const deletedAtMs = parseDate(deletedAt)?.getTime() ?? nowMs;
    const expiresAtMs = deletedAtMs + ARTIFACT_TRASH_WINDOW_DAYS * DAY_IN_MS;
    return Math.max(0, Math.round((expiresAtMs - nowMs) / DAY_IN_MS));
}

/** Only hide rows the server actually restored or deleted. */
async function applyTrashAction(action: TrashAction) {
    if (action.kind === "purge-all") {
        const response = await purgeTrashedArtifacts();
        return response.status === ACTION_STATUS.DELETED
            ? { removedIds: response.purgedItemIds }
            : {
                  failure: {
                      kind: action.kind,
                      serverMessage: response.message,
                  },
              };
    }

    const response =
        action.kind === "restore"
            ? await restoreArtifact(action.item.id)
            : await purgeArtifact(action.item.id);

    return response.status === ACTION_STATUS.RESTORED ||
        response.status === ACTION_STATUS.DELETED
        ? { removedIds: [action.item.id] }
        : { failure: { kind: action.kind, serverMessage: response.message } };
}

function useDeletedActions(items: ArtifactWithCollections[]) {
    const router = useRouter();
    const [open, setOpen] = React.useState(false);
    const [failure, setFailure] = React.useState<ActionFailure | null>(null);
    const [isPending, startTransition] = React.useTransition();
    const submitting = React.useRef(false);
    const [removedDeletions, setRemovedDeletions] = React.useState<
        Map<string, number | null>
    >(() => new Map());

    const onOpenChange = useStableCallback<
        NonNullable<React.ComponentProps<typeof Dialog>["onOpenChange"]>
    >((nextOpen, details) => {
        if (isPending || submitting.current) {
            details.cancel();
            return;
        }
        if (nextOpen) {
            setFailure(null);
        }
        setOpen(nextOpen);
    });

    const confirm = useStableCallback((action: TrashAction) => {
        if (!open || isPending || submitting.current) {
            return;
        }
        submitting.current = true;
        setFailure(null);
        startTransition(async () => {
            try {
                const result = await applyTrashAction(action);
                if (result.failure) {
                    setFailure(result.failure);
                    return;
                }
                const removedIds = new Set(result.removedIds);
                // Match the deletion we acted on, not a later deletion of the same item.
                setRemovedDeletions((current) => {
                    const next = new Map<string, number | null>();
                    for (const item of items) {
                        const deletedAt =
                            parseDate(item.deletedAt)?.getTime() ?? null;
                        if (
                            removedIds.has(item.id) ||
                            current.get(item.id) === deletedAt
                        ) {
                            next.set(item.id, deletedAt);
                        }
                    }
                    return next;
                });
                setOpen(false);
                router.refresh();
            } catch (error) {
                log.error("Failed to complete recently deleted action", {
                    error,
                    kind: action.kind,
                    itemId:
                        action.kind === "purge-all"
                            ? undefined
                            : action.item.id,
                });
                setFailure({ kind: action.kind });
            } finally {
                submitting.current = false;
            }
        });
    });

    return {
        confirm,
        failure,
        isPending,
        onOpenChange,
        open,
        items: items.filter(
            (item) =>
                removedDeletions.get(item.id) !==
                (parseDate(item.deletedAt)?.getTime() ?? null)
        ),
    };
}

type DeletedListContext = ReturnType<typeof useDeletedActions> | null;

const DeletedListContext = React.createContext<DeletedListContext>(null);

function useDeletedList() {
    const context = React.use(DeletedListContext);
    if (!context) {
        throw new Error("Recently deleted list parts require their provider.");
    }
    return context;
}

interface DeletedListProps {
    items: ArtifactWithCollections[];
}

export function DeletedList({ items }: DeletedListProps) {
    return (
        <DeletedListRoot items={items}>
            <div className="flex flex-col gap-3">
                <DeletedListDeleteAllButton />
                <DeletedListEmpty />
                <DeletedListContent>
                    {(item) => (
                        <DeletedListItem item={item} key={item.id}>
                            <DeletedListItemIcon />
                            <DeletedListItemValue />
                            <DeletedListItemControls />
                        </DeletedListItem>
                    )}
                </DeletedListContent>
            </div>
        </DeletedListRoot>
    );
}

interface DeletedListRootProps {
    children: React.ReactNode;
    items: ArtifactWithCollections[];
}

function DeletedListRoot({ children, items }: DeletedListRootProps) {
    const state = useDeletedActions(items);

    return (
        <DeletedListContext value={state}>
            <Dialog<TrashAction>
                onOpenChange={state.onOpenChange}
                open={state.open}
            >
                {({ payload }) => (
                    <>
                        {children}
                        {!!payload && (
                            <DeletedListConfirmDialog action={payload} />
                        )}
                    </>
                )}
            </Dialog>
        </DeletedListContext>
    );
}

interface DeletedListContentProps {
    children: (item: ArtifactWithCollections) => React.ReactNode;
}

function DeletedListContent({ children }: DeletedListContentProps) {
    const { items } = useDeletedList();

    if (items.length === 0) {
        return null;
    }

    return (
        <ul className="flex list-none flex-col gap-3">{items.map(children)}</ul>
    );
}

const DeletedListItemContext =
    React.createContext<ArtifactWithCollections | null>(null);

function useDeletedListItem() {
    const item = React.use(DeletedListItemContext);

    if (!item) {
        throw new Error(
            "Recently deleted item parts require their item provider."
        );
    }

    return item;
}

interface DeletedListItemProps {
    children: React.ReactNode;
    item: ArtifactWithCollections;
}

function DeletedListItem({ children, item }: DeletedListItemProps) {
    return (
        <DeletedListItemContext value={item}>
            <li className="bg-muted/60 flex list-none items-start gap-4 rounded-2xl p-4">
                {children}
            </li>
        </DeletedListItemContext>
    );
}

function DeletedListDeleteAllButton() {
    const { isPending, items } = useDeletedList();

    if (items.length === 0) {
        return null;
    }

    return (
        <DialogTrigger
            disabled={isPending}
            payload={{ kind: "purge-all" } satisfies TrashAction}
            render={
                <Button
                    className="self-end"
                    size="sm"
                    variant="destructive-outline"
                />
            }
        >
            <Trash aria-hidden className="size-4" focusable="false" />
            <T>Delete all</T>
        </DialogTrigger>
    );
}

function DeletedListEmpty() {
    const { isPending, items } = useDeletedList();

    if (items.length > 0) {
        return null;
    }

    if (isPending) {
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

function DeletedListItemIcon() {
    const { host } = useDeletedListItem();

    const HostIcon = getHostIcon(host) ?? Trash;

    return (
        <div className="bg-muted text-muted-foreground flex size-12 shrink-0 items-center justify-center rounded-lg">
            <HostIcon aria-hidden className="size-5" focusable="false" />
        </div>
    );
}

function DeletedListItemValue() {
    const item = useDeletedListItem();

    const title = displayTitle(item);
    const displayUrl = getArtifactDisplayUrl(item);
    const shouldShowDisplayUrl = displayUrl !== "" && displayUrl !== title;
    const daysRemaining = getDeletedDaysRemaining(item.deletedAt);
    const expiresSoon = daysRemaining <= DELETED_EXPIRES_SOON_DAYS;

    return (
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
                                <Var>{item.collections.length}</Var> collections
                            </T>
                        )}
                    </span>
                )}
            </div>
        </div>
    );
}

function DeletedListItemControls() {
    const item = useDeletedListItem();
    const { isPending } = useDeletedList();

    return (
        <div className="flex shrink-0 items-center gap-2">
            <DialogTrigger
                disabled={isPending}
                payload={{ kind: "restore", item } satisfies TrashAction}
                render={<Button size="sm" variant="outline" />}
            >
                <RotateCcw aria-hidden className="size-4" focusable="false" />
                <T>Restore</T>
            </DialogTrigger>
            <DialogTrigger
                disabled={isPending}
                payload={{ kind: "purge", item } satisfies TrashAction}
                render={<Button size="sm" variant="destructive" />}
            >
                <Trash aria-hidden className="size-4" focusable="false" />
                <T>Delete forever</T>
            </DialogTrigger>
        </div>
    );
}

interface DeletedListConfirmDialogProps {
    action: TrashAction;
}

function DeletedListConfirmDialog({ action }: DeletedListConfirmDialogProps) {
    const { confirm, failure, isPending } = useDeletedList();

    const cancelRef = React.useRef<HTMLButtonElement>(null);
    const handleConfirm = useStableCallback(() => confirm(action));

    return (
        <DialogPopup initialFocus={cancelRef}>
            <DeletedListConfirmHeader action={action} />
            <ErrorMessage className="px-6 pt-2">
                {failure ? <ActionFailureMessage failure={failure} /> : null}
            </ErrorMessage>
            <DialogFooter>
                <DialogClose
                    disabled={isPending}
                    ref={cancelRef}
                    render={<Button variant="ghost" />}
                >
                    <T>Cancel</T>
                </DialogClose>
                <Button
                    isLoading={isPending}
                    onClick={handleConfirm}
                    variant={
                        action.kind === "restore" ? "default" : "destructive"
                    }
                >
                    {getConfirmLabel(action.kind)}
                </Button>
            </DialogFooter>
        </DialogPopup>
    );
}

interface DeletedListConfirmHeaderProps {
    action: TrashAction;
}

function DeletedListConfirmHeader({ action }: DeletedListConfirmHeaderProps) {
    if (action.kind === "purge-all") {
        return (
            <DialogHeader>
                <DialogTitle>
                    <T>Delete all items forever?</T>
                </DialogTitle>
                <DialogDescription>
                    <T>
                        Permanently delete all items from Recently deleted. This
                        cannot be undone.
                    </T>
                </DialogDescription>
            </DialogHeader>
        );
    }

    const title = displayTitle(action.item);
    return (
        <DialogHeader>
            <DialogTitle>
                {action.kind === "restore" ? (
                    <T>Restore this saved item?</T>
                ) : (
                    <T>Delete forever?</T>
                )}
            </DialogTitle>
            <DialogDescription>
                {action.kind === "restore" ? (
                    <T>
                        Move <Var>{title}</Var> back to your library.
                        Collections and previews come back intact.
                    </T>
                ) : (
                    <T>
                        Permanently delete <Var>{title}</Var> from Cache. This
                        cannot be undone.
                    </T>
                )}
            </DialogDescription>
        </DialogHeader>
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

function getConfirmLabel(kind: TrashAction["kind"]) {
    switch (kind) {
        case "restore":
            return <T>Restore</T>;
        case "purge":
            return <T>Delete forever</T>;
        default:
            return <T>Delete all</T>;
    }
}
