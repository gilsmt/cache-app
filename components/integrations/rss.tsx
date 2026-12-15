"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { Rss, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { createStore } from "stan-js";
import useSWR from "swr";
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
import { Input } from "@/components/ui/input";
import { createLogger } from "@/lib/common/logs/console/logger";
import type { FeedViewModel } from "@/lib/integrations/sources/rss/actions";
import {
    addFeed,
    listFeeds,
    removeFeed,
} from "@/lib/integrations/sources/rss/actions";

const FEEDS_SWR_KEY = "library:rss:feeds";

const log = createLogger("library:rss:manage-dialog");

const { useStore: useRssManageStore, actions: rssManageStoreActions } =
    createStore({
        isOpen: false,
    });

const RssFeedItemContext = React.createContext<FeedViewModel | null>(null);

function useRssFeedItemContext(): FeedViewModel {
    const context = React.use(RssFeedItemContext);
    if (!context) {
        throw new Error("RSS feed item parts must be used within RssFeedItem.");
    }
    return context;
}

export function openRssManageDialog() {
    rssManageStoreActions.setIsOpen(true);
}

async function fetchFeeds(): Promise<FeedViewModel[]> {
    const result = await listFeeds();
    if (result.status !== "SUCCESS") {
        throw new Error(result.message);
    }
    return result.feeds;
}

export function RssManageDialog() {
    const { isOpen, setIsOpen } = useRssManageStore();
    const router = useRouter();
    const [removingFeedIds, setRemovingFeedIds] = React.useState<Set<string>>(
        () => new Set()
    );
    const [removeError, setRemoveError] = React.useState<string | null>(null);

    const {
        data: feeds = [],
        error,
        isLoading,
        mutate,
    } = useSWR<FeedViewModel[], Error>(
        isOpen ? FEEDS_SWR_KEY : null,
        fetchFeeds
    );

    const refreshFeeds = useStableCallback(() => {
        mutate().catch((refreshError: unknown) => {
            log.error("Refresh feeds failed", refreshError);
        });
        // The connected integrations live in the server-rendered page, so the
        // list has to re-render after a feed is added or removed.
        router.refresh();
    });

    const handleRemove = useStableCallback(async (feedId: string) => {
        setRemovingFeedIds((prev) => new Set(prev).add(feedId));
        setRemoveError(null);

        try {
            const result = await removeFeed({ feedId });
            if (result.status === "SUCCESS") {
                await mutate(
                    (currentFeeds) =>
                        (currentFeeds ?? []).filter(
                            (feed) => feed.id !== feedId
                        ),
                    { revalidate: false }
                );
                router.refresh();
            } else {
                log.error("Remove feed failed", result);
                setRemoveError(result.message);
            }
        } catch (unexpectedError) {
            log.error("Remove feed failed unexpectedly", unexpectedError);
            setRemoveError("We couldn't remove this feed right now.");
        } finally {
            setRemovingFeedIds((prev) => {
                const next = new Set(prev);
                next.delete(feedId);
                return next;
            });
        }
    });

    return (
        <Dialog onOpenChange={setIsOpen} open={isOpen}>
            <DialogPopup>
                <DialogHeader>
                    <DialogTitle>Manage RSS feeds</DialogTitle>
                    <DialogDescription>
                        Add or remove RSS feeds to import entries into your
                        library.
                    </DialogDescription>
                </DialogHeader>
                <DialogPanel className="space-y-2">
                    <RssAddFeedForm onFeedAdded={refreshFeeds} />
                    <ErrorMessage className="pt-2">{removeError}</ErrorMessage>
                    <RssFeedList
                        error={error}
                        feeds={feeds}
                        isLoading={isLoading}
                        onRetry={refreshFeeds}
                    >
                        {(feed) => (
                            <RssFeedItem feed={feed} key={feed.id}>
                                <RssFeedItemValue />
                                <RssFeedItemControls
                                    isRemoving={removingFeedIds.has(feed.id)}
                                    onRemove={handleRemove}
                                />
                            </RssFeedItem>
                        )}
                    </RssFeedList>
                </DialogPanel>
                <DialogFooter>
                    <DialogClose render={<Button variant="ghost" />}>
                        Close
                    </DialogClose>
                </DialogFooter>
            </DialogPopup>
        </Dialog>
    );
}

interface RssFeedListProps {
    children: (feed: FeedViewModel, index: number) => React.ReactNode;
    error: Error | undefined;
    feeds: FeedViewModel[];
    isLoading: boolean;
    onRetry: () => void;
}

function RssFeedList({
    children,
    error,
    feeds,
    isLoading,
    onRetry,
}: RssFeedListProps) {
    if (isLoading) {
        return <RssFeedListLoading />;
    }

    if (error && feeds.length === 0) {
        return (
            <RssFeedListError onRetry={onRetry}>
                {error.message}
            </RssFeedListError>
        );
    }

    if (feeds.length === 0) {
        return <RssFeedListEmpty />;
    }

    return <div className="flex flex-col gap-2">{feeds.map(children)}</div>;
}

function RssFeedListLoading() {
    return (
        <p
            className="shimmer shimmer-duration-1000 text-muted-foreground text-sm"
            role="status"
        >
            Loading feeds…
        </p>
    );
}

interface RssFeedListErrorProps {
    children: React.ReactNode;
    onRetry: () => void;
}

function RssFeedListError({ children, onRetry }: RssFeedListErrorProps) {
    return (
        <div className="flex flex-col items-start gap-1.5">
            <ErrorMessage className="text-sm">{children}</ErrorMessage>
            <Button onClick={onRetry} size="sm" variant="ghost">
                Try again
            </Button>
        </div>
    );
}

function RssFeedListEmpty() {
    return (
        <p className="text-muted-foreground text-sm">
            No feeds added yet. Paste a feed URL above to get started.
        </p>
    );
}

interface RssFeedItemProps {
    children: React.ReactNode;
    feed: FeedViewModel;
}

function RssFeedItem({ children, feed }: RssFeedItemProps) {
    return (
        <RssFeedItemContext value={feed}>
            <div className="bg-muted flex items-center gap-3 rounded-lg p-3 text-sm">
                <Rss
                    aria-hidden
                    className="text-muted-foreground size-4 shrink-0"
                    focusable="false"
                />
                {children}
            </div>
        </RssFeedItemContext>
    );
}

function RssFeedItemValue() {
    const feed = useRssFeedItemContext();

    return (
        <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{feed.title ?? feed.feedUrl}</p>
            {feed.title ? (
                <p className="text-muted-foreground truncate">{feed.feedUrl}</p>
            ) : null}
            {feed.lastError ? (
                <p className="text-destructive text-xs">{feed.lastError}</p>
            ) : null}
        </div>
    );
}

interface RssFeedItemControlsProps {
    isRemoving: boolean;
    onRemove: (feedId: string) => void;
}

function RssFeedItemControls({
    isRemoving,
    onRemove,
}: RssFeedItemControlsProps) {
    const feed = useRssFeedItemContext();

    const handleRemove = useStableCallback(() => onRemove(feed.id));

    return (
        <Button
            aria-label={`Remove ${feed.title ?? feed.feedUrl}`}
            isLoading={isRemoving}
            onClick={handleRemove}
            size="icon"
            variant="ghost"
        >
            <Trash2 aria-hidden className="size-4" focusable="false" />
        </Button>
    );
}

interface RssAddFeedFormProps {
    onFeedAdded: () => void;
}

function RssAddFeedForm({ onFeedAdded }: RssAddFeedFormProps) {
    const [url, setUrl] = React.useState("");
    const [error, setError] = React.useState<string | null>(null);
    const [isPending, startTransition] = React.useTransition();

    const handleChange = useStableCallback(
        (event: React.ChangeEvent<HTMLInputElement>) => {
            setUrl(event.currentTarget.value);
            setError(null);
        }
    );

    const handleSubmit = useStableCallback(
        (event: React.ChangeEvent<HTMLFormElement>) => {
            event.preventDefault();
            if (isPending) {
                return;
            }

            setError(null);
            startTransition(async () => {
                try {
                    const result = await addFeed({ feedUrl: url.trim() });
                    if (result.status !== "SUCCESS") {
                        setError(result.message);
                        return;
                    }
                    setUrl("");
                    onFeedAdded();
                } catch (unexpectedError) {
                    log.error("Add feed failed unexpectedly", unexpectedError);
                    setError("We couldn't add this feed right now.");
                }
            });
        }
    );

    return (
        <form className="flex flex-col gap-2" onSubmit={handleSubmit}>
            <div className="flex gap-2">
                <Input
                    aria-describedby={error ? "add-feed-error" : undefined}
                    aria-invalid={error ? true : undefined}
                    aria-label="Feed URL"
                    autoFocus
                    className="flex-1"
                    onChange={handleChange}
                    placeholder="Paste feed URL"
                    required
                    type="url"
                    value={url}
                />
                <Button isLoading={isPending} type="submit">
                    Add feed
                </Button>
            </div>
            <ErrorMessage className="pt-2" id="add-feed-error">
                {error}
            </ErrorMessage>
        </form>
    );
}
