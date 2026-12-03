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

async function fetchArtifactComments([_key, artifactId]: readonly [
    string,
    string,
]) {
    const result = await getArtifactComments(artifactId);
    if (result.status !== ACTION_STATUS.SUCCESS) {
        throw new Error(result.message);
    }
    return result.data;
}

interface CommentComposerProps {
    isOpen: boolean;
    itemId: string;
}

export function CommentComposer(props: CommentComposerProps) {
    return props.isOpen ? (
        <CommentComposerImpl key={props.itemId} {...props} />
    ) : null;
}

function CommentComposerImpl({ itemId }: CommentComposerProps) {
    const gt = useGT();
    const { data, error, isLoading, mutate } = useSWR(
        ["artifact-comments", itemId] as const,
        fetchArtifactComments
    );
    const [content, setContent] = React.useState("");
    const [commentId, setCommentId] = React.useState<string>();
    const [savedContent, setSavedContent] = React.useState("");
    const [saveError, setSaveError] = React.useState<string>();
    const commentIdRef = React.useRef<string>(undefined);

    async function save(contentToSave: string) {
        const id = commentIdRef.current;
        if (!(id || contentToSave)) {
            return "";
        }
        setSaveError(undefined);
        try {
            const result = await saveArtifactComment({
                commentId: id,
                contentText: contentToSave || null,
                itemId,
            });
            if (result.status !== ACTION_STATUS.SUCCESS) {
                setSaveError(result.message);
                return false;
            }
            const saved = result.data;
            commentIdRef.current = saved?.id;
            setCommentId(saved?.id);
            setSavedContent(contentToSave);
            await mutate(
                (current = []) => {
                    if (!saved) {
                        return current.filter((comment) => comment.id !== id);
                    }
                    if (current.some((comment) => comment.id === saved.id)) {
                        return updateById(current, saved.id, () => saved);
                    }
                    return [...current, saved];
                },
                { revalidate: false }
            );
            return contentToSave;
        } catch {
            setSaveError(gt("Could not save your changes. Try again."));
            return false;
        }
    }

    const { isDirty, status, saveImmediately } = useAutosave({
        content: content.trim(),
        onSave: save,
        savedContent,
    });
    const isSaving = status === "saving";

    const deleteComment = useStableCallback(() => setContent(""));

    const startComment = useStableCallback(() => {
        commentIdRef.current = undefined;
        setCommentId(undefined);
        setContent("");
        setSavedContent("");
        setSaveError(undefined);
    });

    const editComment = useStableCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            const comment = data?.find(
                (entry) => entry.id === event.currentTarget.dataset.commentId
            );
            if (comment) {
                commentIdRef.current = comment.id;
                setSavedContent(comment.contentText);
                setCommentId(comment.id);
                setContent(comment.contentText);
                setSaveError(undefined);
            }
        }
    );

    const changeContent = useStableCallback(
        (event: React.ChangeEvent<HTMLTextAreaElement>) => {
            setContent(event.currentTarget.value);
        }
    );

    if (error && data === undefined) {
        return (
            <p className="text-muted-foreground px-2 py-2 text-xs">
                <T>Comments unavailable</T>
            </p>
        );
    }

    return (
        <div
            aria-busy={isLoading || isSaving}
            className="mt-1 mb-1.5 space-y-2 px-0.5"
        >
            {!!data && data.length > 0 && (
                <ul className="max-h-48 space-y-2 overflow-y-auto">
                    {data.map((comment) => (
                        <li
                            className="bg-muted rounded-md px-2 py-1"
                            key={comment.id}
                        >
                            <p className="text-xs wrap-anywhere whitespace-pre-wrap">
                                {comment.contentText}
                            </p>
                            <Button
                                data-comment-id={comment.id}
                                disabled={isDirty || isSaving}
                                onClick={editComment}
                                size="xs"
                                variant="ghost"
                            >
                                <T>Edit</T>
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
            <Textarea
                aria-label={
                    commentId ? gt("Edit comment") : gt("Add a comment")
                }
                disabled={isLoading}
                maxLength={COMMENT_TEXT_MAX_LENGTH}
                onChange={changeContent}
                onKeyDown={stopPropagationForMenuTextInputKeys}
                placeholder={gt("Add a comment…")}
                rows={4}
                size="sm"
                value={content}
            />
            {!!commentId && (
                <div className="flex gap-1">
                    <Button
                        disabled={isDirty || isSaving}
                        onClick={startComment}
                        size="xs"
                        variant="ghost"
                    >
                        <T>Add another comment</T>
                    </Button>
                    <Button
                        disabled={isDirty || isSaving}
                        onClick={deleteComment}
                        size="xs"
                        variant="ghost"
                    >
                        <T>Delete comment</T>
                    </Button>
                </div>
            )}
            {isDirty && !!saveError && (
                <p aria-live="polite" className="text-destructive text-xs">
                    {saveError}
                    <Button onClick={saveImmediately} size="xs" variant="ghost">
                        <T>Retry</T>
                    </Button>
                </p>
            )}
        </div>
    );
}
