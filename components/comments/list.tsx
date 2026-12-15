"use client";

import { cn } from "cn";
import { T } from "gt-next";
import { MessageSquare } from "lucide-react";
import * as React from "react";
import {
    getArtifactDisplayUrl,
    getArtifactLabel,
} from "@/lib/artifacts/display";
import type { ItemCommentWithItem } from "@/lib/comments/service";
import { FALLBACK_URL, ITEM_KIND_DOCUMENT } from "@/lib/common/constants";
import { dayjs } from "@/lib/common/dayjs";
import { toValidUrl } from "@/lib/common/url";
import { getHostIcon } from "@/lib/integrations/resolver";

interface CommentsListContext {
    comments: ItemCommentWithItem[];
}

const CommentsListContext = React.createContext<CommentsListContext | null>(
    null
);

function useCommentsListContext(): CommentsListContext {
    const context = React.use(CommentsListContext);
    if (!context) {
        throw new Error(
            "CommentsList compound components must be used within CommentsList."
        );
    }
    return context;
}

interface CommentsListProps {
    comments: ItemCommentWithItem[];
}

export function CommentsList({ comments }: CommentsListProps) {
    const contextValue: CommentsListContext = { comments };

    return (
        <CommentsListContext value={contextValue}>
            <CommentsListEmpty />
            <CommentsListContent>
                {(comment) => (
                    <CommentsListItem comment={comment} key={comment.id}>
                        <CommentsListItemIcon />
                        <CommentsListItemValue>
                            <CommentsListItemHeader />
                            <CommentsListItemBody>
                                {comment.contentText}
                            </CommentsListItemBody>
                            <CommentsListItemTimestamp />
                        </CommentsListItemValue>
                    </CommentsListItem>
                )}
            </CommentsListContent>
        </CommentsListContext>
    );
}

interface CommentsListContentProps {
    children: (comment: ItemCommentWithItem, index: number) => React.ReactNode;
}

function CommentsListContent({ children }: CommentsListContentProps) {
    const { comments } = useCommentsListContext();

    if (comments.length === 0) {
        return null;
    }

    return (
        <ul className="flex list-none flex-col gap-3">
            {comments.map(children)}
        </ul>
    );
}

function CommentsListEmpty() {
    const { comments } = useCommentsListContext();

    if (comments.length > 0) {
        return null;
    }

    return (
        <div className="bg-muted/50 flex min-h-64 flex-col items-center justify-center gap-2 rounded-2xl p-8 text-center">
            <MessageSquare
                aria-hidden
                className="text-muted-foreground size-5"
                focusable="false"
            />
            <p className="text-foreground text-sm font-medium">
                <T>No comments yet</T>
            </p>
            <p className="text-muted-foreground text-xs">
                <T>Add a comment to any saved item and it will show up here.</T>
            </p>
        </div>
    );
}

interface CommentsListItemContext {
    comment: ItemCommentWithItem;
}

const CommentsListItemContext =
    React.createContext<CommentsListItemContext | null>(null);

function useCommentsListItemContext(): CommentsListItemContext {
    const context = React.use(CommentsListItemContext);

    if (!context) {
        throw new Error(
            "CommentsListItem compound components must be used within CommentsListItem."
        );
    }

    return context;
}

interface CommentsListItemProps {
    children: React.ReactNode;
    comment: ItemCommentWithItem;
}

function CommentsListItem({ children, comment }: CommentsListItemProps) {
    const { item } = comment;
    const href =
        item.kind === ITEM_KIND_DOCUMENT ? FALLBACK_URL : toValidUrl(item.url);

    const contextValue: CommentsListItemContext = { comment };

    return (
        <CommentsListItemContext value={contextValue}>
            <li className="bg-muted/60 list-none rounded-2xl">
                {href === FALLBACK_URL ? (
                    <div className="flex items-start gap-4 p-4">{children}</div>
                ) : (
                    <a
                        className="hover:bg-muted flex items-start gap-4 rounded-2xl p-4"
                        href={href}
                        rel="noopener noreferrer"
                        target="_blank"
                    >
                        {children}
                    </a>
                )}
            </li>
        </CommentsListItemContext>
    );
}

function CommentsListItemIcon() {
    const { comment } = useCommentsListItemContext();

    const HostIcon = getHostIcon(comment.item.host) ?? MessageSquare;

    return (
        <div className="bg-muted text-muted-foreground flex size-12 shrink-0 items-center justify-center rounded-lg">
            <HostIcon aria-hidden className="size-5" focusable="false" />
        </div>
    );
}

function CommentsListItemValue({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            {...props}
            className={cn("flex min-w-0 flex-1 flex-col gap-1", className)}
        />
    );
}

function CommentsListItemHeader() {
    const { comment } = useCommentsListItemContext();
    const { item } = comment;

    const displayUrl = getArtifactDisplayUrl(item);
    const title =
        item.kind === ITEM_KIND_DOCUMENT
            ? getArtifactLabel(item)
            : item.caption?.trim() || displayUrl;

    return (
        <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-foreground truncate text-sm font-medium">
                {title}
            </p>
            {displayUrl && displayUrl !== title ? (
                <p className="text-muted-foreground truncate text-xs">
                    {displayUrl}
                </p>
            ) : null}
        </div>
    );
}

function CommentsListItemBody({
    className,
    ...props
}: React.ComponentProps<"p">) {
    return (
        <p
            {...props}
            className={cn(
                "wrap-break-words text-foreground text-sm whitespace-pre-wrap",
                className
            )}
        />
    );
}

function CommentsListItemTimestamp() {
    const { comment } = useCommentsListItemContext();

    const { updatedAt } = comment;

    return (
        <time
            className="text-muted-foreground text-xs"
            dateTime={updatedAt.toISOString()}
            suppressHydrationWarning
            title={dayjs(updatedAt).format("MMM DD, YYYY, h:mm A")}
        >
            {updatedAt.toLocaleDateString(undefined, {
                day: "numeric",
                month: "short",
                year: "numeric",
            })}
        </time>
    );
}
