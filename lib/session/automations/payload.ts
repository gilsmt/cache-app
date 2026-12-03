import "server-only";

import { getArtifactNoteExcerpt } from "@/lib/artifacts/display";
import { searchArtifactIds } from "@/lib/artifacts/search";
import { mapMembershipRelations } from "@/lib/collections/utils";
import { getMarkdownPlainText } from "@/lib/common/markdown";
import { splitWords } from "@/lib/common/string";
import { getArtifactHost } from "@/lib/integrations/registry";
import { prisma } from "@/prisma";
import { AutomationPayloadScope } from "@/prisma/client/enums";
import {
    AUTOMATION_ITEM_PAGE_LIMIT_DEFAULT,
    AUTOMATION_ITEM_PAGE_LIMIT_MAX,
    AUTOMATION_TEXT_PREVIEW_LENGTH_MAX,
} from "./constants";

interface AutomationRunPayloadScope {
    collectionIdSnapshot: string | null;
    payloadScopeSnapshot: AutomationPayloadScope;
    userId: string;
}

export async function getAutomationPayloadSummary(args: { runId: string }) {
    "use step";

    const run = await getAutomationRunPayloadScope(args.runId);
    if (!run) {
        return {
            itemCount: 0,
            scope: "missing",
        };
    }

    const itemCount = await prisma.artifact.count({
        where: getPayloadWhere(run),
    });

    return {
        itemCount,
        scope:
            run.payloadScopeSnapshot === AutomationPayloadScope.collection
                ? "collection"
                : "all_library_items",
        truncated: false,
    };
}

export async function listAutomationPayloadItems(args: {
    cursor?: string;
    limit?: number;
    runId: string;
    search?: string;
}) {
    "use step";

    const run = await getAutomationRunPayloadScope(args.runId);
    if (!run) {
        return {
            items: [],
            nextCursor: null,
            truncated: false,
        };
    }

    const limit = Math.min(
        args.limit ?? AUTOMATION_ITEM_PAGE_LIMIT_DEFAULT,
        AUTOMATION_ITEM_PAGE_LIMIT_MAX
    );
    const where = getPayloadWhere(run);
    const terms = splitWords(args.search ?? "");
    const search =
        terms.length > 0
            ? await searchArtifactIds({
                  cursor: args.cursor,
                  take: limit + 1,
                  terms,
                  where,
              })
            : null;
    const items = await prisma.artifact.findMany({
        cursor: !search && args.cursor ? { id: args.cursor } : undefined,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
            caption: true,
            memberships: {
                orderBy: { collection: { name: "asc" } },
                select: { collection: { select: { name: true } } },
            },
            createdAt: true,
            contentMarkdown: true,
            id: true,
            kind: true,
            postedAt: true,
            updatedAt: true,
            url: true,
        },
        skip: !search && args.cursor ? 1 : 0,
        take: limit + 1,
        where: search ? { ...where, id: { in: search.itemIds } } : where,
    });

    const visibleItems = items.slice(0, limit);
    const nextCursor =
        items.length > limit ? (visibleItems.at(-1)?.id ?? null) : null;

    return {
        items: visibleItems.map((item) => {
            const text = item.contentMarkdown
                ? getMarkdownPlainText(item.contentMarkdown)
                : "";
            return {
                caption: item.caption,
                collectionNames: mapMembershipRelations(
                    item.memberships,
                    "collection",
                    ({ name }) => name
                ),
                createdAt: item.createdAt.toISOString(),
                id: item.id,
                kind: item.kind,
                postedAt: item.postedAt?.toISOString() ?? null,
                host: getArtifactHost(item),
                textPreview: text
                    ? getArtifactNoteExcerpt(
                          text,
                          terms,
                          AUTOMATION_TEXT_PREVIEW_LENGTH_MAX
                      )
                    : null,
                updatedAt: item.updatedAt.toISOString(),
                url: item.url,
            };
        }),
        nextCursor,
        truncated: !!nextCursor,
    };
}

function getPayloadWhere(run: AutomationRunPayloadScope) {
    return {
        ...(run.payloadScopeSnapshot === AutomationPayloadScope.collection
            ? {
                  memberships: {
                      some: {
                          collectionId: run.collectionIdSnapshot ?? "",
                      },
                  },
              }
            : {}),
        deletedAt: null,
        userId: run.userId,
    };
}

function getAutomationRunPayloadScope(
    runId: string
): Promise<AutomationRunPayloadScope | null> {
    return prisma.automationRun.findUnique({
        select: {
            collectionIdSnapshot: true,
            payloadScopeSnapshot: true,
            userId: true,
        },
        where: {
            id: runId,
        },
    });
}
