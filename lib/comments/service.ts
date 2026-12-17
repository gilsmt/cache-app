import type { ArtifactWithCollections } from "@/lib/artifacts/record";
import {
    ARTIFACT_WITH_COLLECTIONS_SELECT,
    toArtifactWithCollections,
} from "@/lib/artifacts/record";

import { SORT_DESC } from "@/lib/common/constants";
import { prisma } from "@/prisma";
import { CommentError } from "./error";
import { COMMENT_TEXT_MAX_LENGTH } from "./utils";

export interface ItemCommentWithItem {
    contentText: string;
    createdAt: Date;
    id: string;
    item: ArtifactWithCollections;
    updatedAt: Date;
}

export function listArtifactComments({
    itemId,
    userId,
}: {
    itemId: string;
    userId: string;
}) {
    return prisma.comment.findMany({
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { contentText: true, id: true },
        where: { ...getActiveCommentsWhere(userId), artifactId: itemId },
    });
}

export async function listCommentsForUser({
    userId,
}: {
    userId: string;
}): Promise<ItemCommentWithItem[]> {
    const rows = await prisma.comment.findMany({
        orderBy: [{ updatedAt: SORT_DESC }, { id: SORT_DESC }],
        select: {
            artifact: {
                select: ARTIFACT_WITH_COLLECTIONS_SELECT,
            },
            contentText: true,
            createdAt: true,
            id: true,
            updatedAt: true,
        },
        where: getActiveCommentsWhere(userId),
    });

    return rows.map((row) => ({
        contentText: row.contentText,
        createdAt: row.createdAt,
        id: row.id,
        item: toArtifactWithCollections(row.artifact),
        updatedAt: row.updatedAt,
    }));
}

export function countCommentsForUser({
    userId,
}: {
    userId: string;
}): Promise<number> {
    return prisma.comment.count({ where: getActiveCommentsWhere(userId) });
}

export function saveArtifactComment({
    commentId,
    contentText,
    itemId,
    userId,
}: {
    commentId?: string;
    contentText: string | null;
    itemId: string;
    userId: string;
}) {
    const normalized = contentText?.trim() ?? null;

    if (normalized !== null && normalized.length > COMMENT_TEXT_MAX_LENGTH) {
        throw new CommentError({
            code: "too_long",
            message: `Comments must be ${COMMENT_TEXT_MAX_LENGTH} characters or fewer.`,
            operation: "saveArtifactComment",
        });
    }

    return prisma.$transaction(async (tx) => {
        const item = await tx.artifact.findFirst({
            select: { id: true },
            where: { deletedAt: null, id: itemId, userId },
        });

        if (!item) {
            throw new CommentError({
                code: "not_found",
                message: "We couldn't find that saved item.",
                operation: "saveArtifactComment",
            });
        }

        if (commentId === undefined && normalized !== null) {
            return tx.comment.create({
                data: { artifactId: itemId, contentText: normalized, userId },
                select: { contentText: true, id: true },
            });
        }

        if (commentId === undefined) {
            return null;
        }

        const where = {
            ...getActiveCommentsWhere(userId),
            artifactId: itemId,
            id: commentId,
        };
        const result =
            normalized === null
                ? await tx.comment.deleteMany({ where })
                : await tx.comment.updateMany({
                      data: { contentText: normalized },
                      where,
                  });
        if (result.count === 0) {
            throw new CommentError({
                code: "not_found",
                message: "We couldn't find that comment.",
                operation: "saveArtifactComment",
            });
        }
        return normalized === null
            ? null
            : { contentText: normalized, id: commentId };
    });
}

function getActiveCommentsWhere(userId: string) {
    return {
        artifact: { deletedAt: null, userId },
        userId,
    };
}
