import {
    buildDomainCondition,
    buildHostCondition,
} from "@/lib/artifacts/search";
import { SORT_DESC } from "@/lib/common/constants";
import { createLogger } from "@/lib/common/logs/console/logger";
import { splitWords } from "@/lib/common/string";
import type { Prisma } from "@/prisma/client/client";
import type { AgentViewQuery } from "./composer";
import { AGENT_VIEW_OFFSET_MAX, AGENT_VIEW_PAGE_ITEM_LIMIT } from "./composer";

const log = createLogger("intelligence:composer");

interface AgentViewPageResult {
    itemIds: string[];
    nextOffset: number | null;
    truncated: boolean;
}

interface ResolveAgentViewPageInput {
    offset?: number;
    query: AgentViewQuery;
    userId: string;
}

/**
 * Resolves one page in stable recency order with an id tiebreak so offset
 * cursors do not skip or repeat rows. Free preview shares the same cap; cards
 * render only from page-loaded items, so locked ids resolve to nothing client-side.
 * Billing and database modules load only when a page is requested.
 */
export async function resolveAgentViewPage(
    input: ResolveAgentViewPageInput
): Promise<AgentViewPageResult & { previewLimited: boolean }> {
    const { userHasProAccess } = await import("@/lib/billing/service");
    const offset = Math.min(
        Math.max(input.offset ?? 0, 0),
        AGENT_VIEW_OFFSET_MAX
    );
    const [hasAccess, ids] = await Promise.all([
        userHasProAccess(input.userId),
        findAgentViewItemIds(input.userId, input.query, offset),
    ]);

    const truncated = ids.length > AGENT_VIEW_PAGE_ITEM_LIMIT;
    const itemIds = ids.slice(0, AGENT_VIEW_PAGE_ITEM_LIMIT);

    log.debug("Resolved agent view page", {
        itemCount: itemIds.length,
        offset,
        truncated,
        userId: input.userId,
    });

    const nextOffset = offset + itemIds.length;

    return {
        itemIds,
        nextOffset:
            truncated && nextOffset <= AGENT_VIEW_OFFSET_MAX
                ? nextOffset
                : null,
        previewLimited: !hasAccess,
        truncated,
    };
}

async function findAgentViewItemIds(
    userId: string,
    query: AgentViewQuery,
    offset: number
) {
    const where = compileAgentViewQueryToWhere(userId, query);
    const take = AGENT_VIEW_PAGE_ITEM_LIMIT + 1;
    const terms = splitWords(query.text ?? "");
    if (terms.length > 0) {
        const { searchArtifactIds } = await import("@/lib/artifacts/service");
        const result = await searchArtifactIds({ offset, take, terms, where });
        return result.itemIds;
    }

    const { prisma } = await import("@/prisma");
    const rows = await prisma.artifact.findMany({
        orderBy: [{ createdAt: SORT_DESC }, { id: SORT_DESC }],
        select: { id: true },
        skip: offset,
        take,
        where,
    });
    return rows.map((row) => row.id);
}

function compileAgentViewQueryToWhere(
    userId: string,
    query: AgentViewQuery
): Prisma.ArtifactWhereInput & { userId: string } {
    const where: Prisma.ArtifactWhereInput & { userId: string } = {
        deletedAt: null,
        kind: query.kind === undefined ? undefined : { equals: query.kind },
        userId,
    };

    const conditions: Prisma.ArtifactWhereInput[] = [];

    if (query.favoritedOnly) {
        conditions.push({ favoritedAt: { not: null } });
    }

    if (query.collectionIds !== undefined) {
        conditions.push({
            memberships: {
                some: { collectionId: { in: query.collectionIds } },
            },
        });
    }

    if (query.membership === "in-collections") {
        conditions.push({ memberships: { some: {} } });
    }

    if (query.membership === "not-in-collections") {
        conditions.push({ memberships: { none: {} } });
    }

    const hostCondition = buildHostCondition(query.hostFilters ?? []);
    if (hostCondition) {
        conditions.push(hostCondition);
    }

    const domainCondition = buildDomainCondition(query.domainFilters ?? []);
    if (domainCondition) {
        conditions.push(domainCondition);
    }

    if (conditions.length > 0) {
        where.AND = conditions;
    }

    return where;
}
