import { tool } from "ai";
import * as z from "zod";
import { getArtifactNotePreview } from "@/lib/artifacts/display";
import { ARTIFACT_HOSTS, getArtifactHost } from "@/lib/artifacts/host";
import {
    buildArtifactDomainFilter,
    buildArtifactHostFilter,
    resolveArtifactPageQuery,
} from "@/lib/artifacts/search";
import { mapMembershipRelations } from "@/lib/collections/utils";
import { SORT_ASC } from "@/lib/common/constants";
import { getMarkdownPlainText } from "@/lib/common/markdown";
import { splitWords } from "@/lib/common/string";
import { parseDisplayUrl } from "@/lib/common/url";
import type { Prisma } from "@/prisma/client/client";
import {
    ASSISTANT_DOMAIN_FILTER_MAX_LENGTH,
    ASSISTANT_LIBRARY_SEARCH_DOMAIN_FILTER_COUNT_MAX,
} from "./composer";

const ASSISTANT_LIBRARY_SEARCH_LIMIT_MAX = 50;
const ASSISTANT_LIBRARY_SEARCH_OFFSET_MAX = 10_000;
const ASSISTANT_LIBRARY_TEXT_PREVIEW_LENGTH_MAX = 1000;

const SEARCH_LIBRARY_DESCRIPTION =
    "Search the user's saved Cache library. Every query word must match the caption, note text, or URL of the same item. Prefer concrete names, brands, domains, domainFilters, hostFilters, or collectionIds over broad category labels. Results include saved URLs for inline Markdown citations. Keep internal library item IDs out of replies. When truncated is true, continue with nextOffset if it has a value. If truncated is true and nextOffset is null, explain that the offset limit was reached and the results are partial.";

const InputSchema = z.object({
    collectionIds: z
        .array(z.string().trim().min(1).max(128))
        .max(10)
        .optional(),
    domainFilters: z
        .array(z.string().trim().min(1).max(ASSISTANT_DOMAIN_FILTER_MAX_LENGTH))
        .max(ASSISTANT_LIBRARY_SEARCH_DOMAIN_FILTER_COUNT_MAX)
        .describe(
            "Optional domains to match. Each entry is a bare hostname such as example.com — no scheme, path, or www. prefix. Values with extra parts are reduced to the hostname."
        )
        .optional(),
    limit: z.int().min(1).max(ASSISTANT_LIBRARY_SEARCH_LIMIT_MAX).optional(),
    offset: z
        .int()
        .min(0)
        .max(ASSISTANT_LIBRARY_SEARCH_OFFSET_MAX)
        .describe(
            `Skip this many matches before returning results. Continue with the previous result's nextOffset when it is not null. If truncated is true and nextOffset is null, the ${ASSISTANT_LIBRARY_SEARCH_OFFSET_MAX} offset limit prevents another page.`
        )
        .optional(),
    query: z
        .string()
        .trim()
        .max(200)
        .describe(
            "Search captions, note text, and URLs. Every word must match the same item. Use concrete names, brands, or domains for broad requests."
        )
        .optional(),
    hostFilters: z
        .array(z.enum(ARTIFACT_HOSTS))
        .max(ARTIFACT_HOSTS.length)
        .optional(),
});

/**
 * The library search tool shared by every agent surface that can inspect the
 * user's saved items. The database client loads lazily so workflow
 * definitions can import this module without loading the database client.
 */
export function buildLibrarySearchTool(args: { userId: string }) {
    return tool({
        description: SEARCH_LIBRARY_DESCRIPTION,
        execute: (toolInput) =>
            searchAssistantLibrary({
                input: toolInput,
                userId: args.userId,
            }),
        inputSchema: InputSchema,
    });
}

async function searchAssistantLibrary(args: {
    input: z.infer<typeof InputSchema>;
    userId: string;
}) {
    const limit = Math.min(
        args.input.limit ?? 20,
        ASSISTANT_LIBRARY_SEARCH_LIMIT_MAX
    );
    const offset = Math.min(
        args.input.offset ?? 0,
        ASSISTANT_LIBRARY_SEARCH_OFFSET_MAX
    );
    const terms = splitWords(args.input.query ?? "");
    const collectionIds = args.input.collectionIds ?? [];
    const searchConditions: Prisma.ArtifactWhereInput[] = [];
    const domainCondition = buildArtifactDomainFilter(
        args.input.domainFilters ?? []
    );
    if (domainCondition) {
        searchConditions.push(domainCondition);
    }

    const hostCondition = buildArtifactHostFilter(args.input.hostFilters ?? []);
    if (hostCondition) {
        searchConditions.push(hostCondition);
    }

    const where = {
        deletedAt: null,
        userId: args.userId,
        ...(collectionIds.length > 0
            ? {
                  memberships: {
                      some: { collectionId: { in: collectionIds } },
                  },
              }
            : {}),
        ...(searchConditions.length > 0 ? { AND: searchConditions } : {}),
    } satisfies Prisma.ArtifactWhereInput;

    const { prisma } = await import("@/prisma");
    const { query } = await resolveArtifactPageQuery({
        offset,
        take: limit + 1,
        terms,
        where,
    });
    const items = await prisma.artifact.findMany({
        ...query,
        select: {
            caption: true,
            contentMarkdown: true,
            createdAt: true,
            id: true,
            kind: true,
            memberships: {
                orderBy: { collection: { name: SORT_ASC } },
                select: { collection: { select: { name: true } } },
            },
            postedAt: true,
            updatedAt: true,
            url: true,
        },
    });

    const truncated = items.length > limit;
    const nextOffset = offset + limit;

    return {
        items: items.slice(0, limit).map((item) => {
            const text = item.contentMarkdown
                ? getMarkdownPlainText(item.contentMarkdown)
                : "";
            return {
                id: item.id,
                updatedAt: item.updatedAt.toISOString(),
                caption: item.caption,
                collectionNames: mapMembershipRelations(
                    item.memberships,
                    "collection",
                    ({ name }) => name
                ),
                createdAt: item.createdAt.toISOString(),
                domain: item.url ? parseDisplayUrl(item.url) : null,
                kind: item.kind,
                postedAt: item.postedAt?.toISOString() ?? null,
                host: getArtifactHost(item),
                textPreview: text
                    ? getArtifactNotePreview(
                          text,
                          terms,
                          ASSISTANT_LIBRARY_TEXT_PREVIEW_LENGTH_MAX
                      )
                    : null,
                url: item.url,
            };
        }),
        limit,
        nextOffset:
            truncated && nextOffset <= ASSISTANT_LIBRARY_SEARCH_OFFSET_MAX
                ? nextOffset
                : null,
        offset,
        truncated,
    };
}
