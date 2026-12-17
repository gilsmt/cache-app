import { ARTIFACT_RECORD_SELECT, toArtifact } from "@/lib/artifacts/record";
import { mapMembershipRelations } from "@/lib/collections/utils";
import { createLogger } from "@/lib/common/logs/console/logger";
import { getMarkdownTextMetrics } from "@/lib/common/markdown";
import { IntegrationUserError } from "@/lib/integrations/error";
import { createNotionMarkdownPage } from "@/lib/integrations/notion/api";
import {
    buildNotionCollectionMarkdown,
    buildNotionNoteMarkdown,
} from "@/lib/integrations/notion/markdown";
import { prisma } from "@/prisma";

const log = createLogger("integrations:notion");

export interface NotionSendResult {
    pageUrl: string;
    truncated?: boolean;
}

export async function sendNoteToNotion(args: {
    accessToken: string;
    contentMarkdown: string;
    title: string;
    userId: string;
}): Promise<NotionSendResult> {
    const { plainText } = getMarkdownTextMetrics(args.contentMarkdown);
    if (plainText.length === 0) {
        throw new IntegrationUserError({
            integrationId: "notion",
            message: "Write something before sending this note to Notion.",
            operation: "sendNoteToNotion",
            resource: "note",
        });
    }

    const document = buildNotionNoteMarkdown({
        contentMarkdown: args.contentMarkdown,
        title: args.title,
    });
    const span = log.time("send-note", { userId: args.userId });

    try {
        return await createNotionMarkdownPage({
            accessToken: args.accessToken,
            markdown: document.markdown,
            title: document.title,
        });
    } finally {
        span.stop();
    }
}

export async function sendCollectionToNotion(args: {
    accessToken: string;
    collectionId: string;
    userId: string;
}): Promise<NotionSendResult> {
    const collection = await prisma.collection.findFirst({
        select: {
            description: true,
            memberships: {
                orderBy: { artifact: { createdAt: "desc" } },
                select: { artifact: { select: ARTIFACT_RECORD_SELECT } },
                where: { artifact: { deletedAt: null } },
            },
            name: true,
        },
        where: {
            id: args.collectionId,
            userId: args.userId,
        },
    });

    if (!collection) {
        throw new IntegrationUserError({
            integrationId: "notion",
            message: "This collection no longer exists.",
            operation: "sendCollectionToNotion",
            resource: "collection",
        });
    }

    const document = buildNotionCollectionMarkdown({
        description: collection.description,
        items: mapMembershipRelations(
            collection.memberships,
            "artifact",
            toArtifact
        ),
        name: collection.name,
    });

    if (!document) {
        throw new IntegrationUserError({
            integrationId: "notion",
            message: "There are no sendable items in this collection yet.",
            operation: "sendCollectionToNotion",
            resource: "collection_items",
        });
    }

    const span = log.time("send-collection", {
        collectionId: args.collectionId,
        userId: args.userId,
    });

    try {
        const result = await createNotionMarkdownPage({
            accessToken: args.accessToken,
            markdown: document.markdown,
            title: document.title,
        });
        return { ...result, truncated: document.truncated };
    } finally {
        span.stop();
    }
}
