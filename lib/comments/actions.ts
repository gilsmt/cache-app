"use server";

import * as z from "zod";
import { isUnauthenticated, requireActionUserId } from "@/lib/auth/session";
import {
    getValidationErrorMessage,
    handleActionError,
} from "@/lib/common/action";
import { ACTION_STATUS } from "@/lib/common/constants";
import { createLogger } from "@/lib/common/logs/console/logger";
import { CommentError } from "./error";
import * as service from "./service";
import { COMMENT_TEXT_MAX_LENGTH } from "./utils";

const log = createLogger("comments:actions");

const ArtifactCommentIdSchema = z.object({
    artifactId: z.string().trim().min(1).max(64),
});

const ArtifactCommentUpdateSchema = z
    .object({
        commentId: z.string().trim().min(1).max(64).optional(),
        contentText: z
            .string()
            .trim()
            .min(1)
            .max(COMMENT_TEXT_MAX_LENGTH)
            .nullable(),
        itemId: z.string().trim().min(1).max(64),
    })
    .refine(
        ({ commentId, contentText }) =>
            contentText !== null || commentId !== undefined
    );

interface Comment {
    contentText: string;
    id: string;
}

type CommentActionResult<T> =
    | {
          data: T;
          status: typeof ACTION_STATUS.SUCCESS;
      }
    | {
          message: string;
          status:
              | typeof ACTION_STATUS.ERROR
              | typeof ACTION_STATUS.INVALID
              | typeof ACTION_STATUS.NOT_FOUND
              | typeof ACTION_STATUS.UNAUTHORIZED;
      };

export async function getArtifactComments(
    artifactId: string
): Promise<CommentActionResult<Comment[]>> {
    const parsed = ArtifactCommentIdSchema.safeParse({ artifactId });
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                "Select a saved item to load its comments."
            ),
            status: ACTION_STATUS.INVALID,
        };
    }

    const actor = await requireActionUserId("Sign in again to load comments.");
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        const comments = await service.listArtifactComments({
            itemId: parsed.data.artifactId,
            userId: actor.userId,
        });

        return {
            data: comments,
            status: ACTION_STATUS.SUCCESS,
        };
    } catch (error) {
        return handleActionError({
            codeToStatus: {
                not_found: ACTION_STATUS.NOT_FOUND,
            },
            error,
            errorFactory: CommentError,
            fallbackMessage: "We couldn't load these comments right now.",
            log,
        });
    }
}

export async function saveArtifactComment(input: {
    commentId?: string;
    contentText: string | null;
    itemId: string;
}): Promise<CommentActionResult<Comment | null>> {
    const parsed = ArtifactCommentUpdateSchema.safeParse(input);
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                "Enter a valid comment to save."
            ),
            status: ACTION_STATUS.INVALID,
        };
    }

    const actor = await requireActionUserId("Sign in again to save comments.");
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        const comment = await service.saveArtifactComment({
            commentId: parsed.data.commentId,
            contentText: parsed.data.contentText,
            itemId: parsed.data.itemId,
            userId: actor.userId,
        });

        return {
            data: comment,
            status: ACTION_STATUS.SUCCESS,
        };
    } catch (error) {
        return handleActionError({
            codeToStatus: {
                not_found: ACTION_STATUS.NOT_FOUND,
                too_long: ACTION_STATUS.INVALID,
            },
            error,
            errorFactory: CommentError,
            fallbackMessage: "We couldn't save this comment right now.",
            log,
        });
    }
}
