"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { T, useGT } from "gt-next";
import * as React from "react";
import useSWR from "swr";
import { useAutosave } from "@/components/hooks/use-autosave";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
    getArtifactComments,
    saveArtifactComment,
} from "@/lib/comments/actions";
import { COMMENT_TEXT_MAX_LENGTH } from "@/lib/comments/utils";
import { updateById } from "@/lib/common/array";
import { ACTION_STATUS } from "@/lib/common/constants";
import { stopPropagationForMenuTextInputKeys } from "@/lib/common/dom";

type ArtifactComment = Awaited<
    ReturnType<typeof fetchArtifactComments>
>[number];

type CommentComposerContext = ReturnType<typeof useCommentComposerState> | null;

const CommentComposerContext =
    React.createContext<CommentComposerContext>(null);

function useCommentComposerContext() {
    const context = React.use(CommentComposerContext);
    if (!context) {
        throw new Error(
            "Comment composer parts require a CommentComposerRoot."
        );
    }
    return context;
}

async function fetchArtifactComments([_key, itemId]: readonly [
    string,
    string,
]) {
    const result = await getArtifactComments(itemId);
    if (result.status !== ACTION_STATUS.SUCCESS) {
        throw new Error(result.message);
    }
    return result.data;
}

function reconcileSavedComment(
    comments: ArtifactComment[],
    saved: ArtifactComment | null,
    previousId: string | undefined
) {
    if (!saved) {
        return comments.filter((comment) => comment.id !== previousId);
    }
    if (comments.some((comment) => comment.id === saved.id)) {
        return updateById(comments, saved.id, () => saved);
    }
    return [...comments, saved];
}

function useCommentComposerState(itemId: string) {
    const gt = useGT();
    const { data, error, isLoading, mutate } = useSWR(
        ["artifact-comments", itemId] as const,
        fetchArtifactComments
    );

    const [content, setContent] = React.useState("");
    const [savedComment, setSavedComment] =
        React.useState<ArtifactComment | null>(null);
    const [saveError, setSaveError] = React.useState<string>();

    // A queued autosave can flush after unmount, before React renders the ID
    // assigned to a just-created comment. It must update that same comment.
    const commentIdRef = React.useRef<string>(undefined);

    const selectComment = useStableCallback(
        (comment: ArtifactComment | null) => {
            commentIdRef.current = comment?.id;
            setSavedComment(comment);
            setContent(comment?.contentText ?? "");
            setSaveError(undefined);
        }
    );

    async function save(contentToSave: string) {
        const previousId = commentIdRef.current;
        if (!(previousId || contentToSave)) {
            return "";
        }

        setSaveError(undefined);
        try {
            const result = await saveArtifactComment({
                commentId: previousId,
                contentText: contentToSave || null,
                itemId,
            });
            if (result.status !== ACTION_STATUS.SUCCESS) {
                setSaveError(result.message);
                return false;
            }

            const saved = result.data;
            commentIdRef.current = saved?.id;
            setSavedComment(saved);
            await mutate(
                (current = []) =>
                    reconcileSavedComment(current, saved, previousId),
                { revalidate: false }
            );
            return saved?.contentText ?? "";
        } catch {
            setSaveError(gt("Could not save your changes. Try again."));
            return false;
        }
    }

    const { isDirty, status, saveImmediately } = useAutosave({
        content: content.trim(),
        onSave: save,
        savedContent: savedComment?.contentText ?? "",
    });

    const isSaving = status === "saving";

    return {
        comments: data,
        content,
        isEditing: savedComment !== null,
        isLoading,
        isSaving,
        isSelectionLocked: isDirty || isSaving,
        isUnavailable: !!error && data === undefined,
        saveError: isDirty ? saveError : undefined,
        saveImmediately,
        selectComment,
        setContent,
    };
}

interface CommentComposerProps {
    itemId: string;
}

export function CommentComposer({ itemId }: CommentComposerProps) {
    return (
        <CommentComposerRoot itemId={itemId} key={itemId}>
            <CommentComposerList>
                {(comment) => (
                    <CommentComposerListItem comment={comment} key={comment.id}>
                        <CommentComposerListItemValue />
                        <CommentComposerListItemControls />
                    </CommentComposerListItem>
                )}
            </CommentComposerList>
            <CommentComposerInput />
            <CommentComposerActions />
            <CommentComposerStatus />
        </CommentComposerRoot>
    );
}

interface CommentComposerRootProps {
    children: React.ReactNode;
    itemId: string;
}

function CommentComposerRoot({ children, itemId }: CommentComposerRootProps) {
    const state: CommentComposerContext = useCommentComposerState(itemId);

    if (state.isUnavailable) {
        return (
            <p className="text-muted-foreground px-2 py-2 text-xs">
                <T>Comments unavailable</T>
            </p>
        );
    }

    return (
        <CommentComposerContext value={state}>
            <div
                aria-busy={state.isLoading || state.isSaving}
                className="mt-1 mb-1.5 space-y-2 px-0.5"
            >
                {children}
            </div>
        </CommentComposerContext>
    );
}

interface CommentComposerListProps {
    children: (comment: ArtifactComment, index: number) => React.ReactNode;
}

function CommentComposerList({ children }: CommentComposerListProps) {
    const { comments } = useCommentComposerContext();

    if (!comments?.length) {
        return null;
    }

    return (
        <ul className="max-h-48 space-y-2 overflow-y-auto">
            {comments.map(children)}
        </ul>
    );
}

const CommentComposerListItemContext =
    React.createContext<ArtifactComment | null>(null);

function useCommentComposerListItemContext() {
    const comment = React.use(CommentComposerListItemContext);

    if (!comment) {
        throw new Error(
            "Comment composer list item parts require a CommentComposerListItem."
        );
    }

    return comment;
}

interface CommentComposerListItemProps {
    children: React.ReactNode;
    comment: ArtifactComment;
}

function CommentComposerListItem({
    children,
    comment,
}: CommentComposerListItemProps) {
    return (
        <CommentComposerListItemContext value={comment}>
            <li className="bg-muted rounded-md px-2 py-1">{children}</li>
        </CommentComposerListItemContext>
    );
}

function CommentComposerListItemValue() {
    const comment = useCommentComposerListItemContext();

    return (
        <p className="text-xs wrap-anywhere whitespace-pre-wrap">
            {comment.contentText}
        </p>
    );
}

function CommentComposerListItemControls() {
    const comment = useCommentComposerListItemContext();
    const { isSelectionLocked, selectComment } = useCommentComposerContext();

    const edit = useStableCallback(() => selectComment(comment));

    return (
        <Button
            disabled={isSelectionLocked}
            onClick={edit}
            size="xs"
            variant="ghost"
        >
            <T>Edit</T>
        </Button>
    );
}

function CommentComposerInput() {
    const gt = useGT();
    const { content, isEditing, isLoading, setContent } =
        useCommentComposerContext();

    const changeContent = useStableCallback(
        (event: React.ChangeEvent<HTMLTextAreaElement>) => {
            setContent(event.currentTarget.value);
        }
    );

    return (
        <Textarea
            aria-label={isEditing ? gt("Edit comment") : gt("Add a comment")}
            disabled={isLoading}
            maxLength={COMMENT_TEXT_MAX_LENGTH}
            onChange={changeContent}
            onKeyDown={stopPropagationForMenuTextInputKeys}
            placeholder={gt("Add a comment…")}
            rows={4}
            size="sm"
            value={content}
        />
    );
}

function CommentComposerActions() {
    const { isEditing, isSelectionLocked, selectComment, setContent } =
        useCommentComposerContext();

    const start = useStableCallback(() => selectComment(null));
    const remove = useStableCallback(() => setContent(""));

    if (!isEditing) {
        return null;
    }

    return (
        <div className="flex gap-1">
            <Button
                disabled={isSelectionLocked}
                onClick={start}
                size="xs"
                variant="ghost"
            >
                <T>Add another comment</T>
            </Button>
            <Button
                disabled={isSelectionLocked}
                onClick={remove}
                size="xs"
                variant="ghost"
            >
                <T>Delete comment</T>
            </Button>
        </div>
    );
}

function CommentComposerStatus() {
    const { saveError, saveImmediately } = useCommentComposerContext();

    if (!saveError) {
        return null;
    }

    return (
        <p aria-live="polite" className="text-destructive text-xs">
            {saveError}
            <Button onClick={saveImmediately} size="xs" variant="ghost">
                <T>Retry</T>
            </Button>
        </p>
    );
}
