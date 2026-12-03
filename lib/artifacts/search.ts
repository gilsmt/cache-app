import { getMarkdownPlainText } from "@/lib/common/markdown";
import { escapeLikePattern } from "@/lib/common/string";
import { tryParseUrl } from "@/lib/common/url";
import type { ArtifactHost } from "@/lib/integrations/registry";
import {
    DEFAULT_HOST_PORT,
    HOST_DEFINITIONS,
} from "@/lib/integrations/registry";
import type { Prisma } from "@/prisma/client/client";
import { ARTIFACT_LIST_ORDER } from "./record";

const WWW_DOMAIN_PREFIX_PATTERN = /^www\./u;

const ARTIFACT_SEARCH_BATCH_SIZE = 50;

// Filter rendered note text before applying the caller's page bounds.
export async function searchArtifactIds(args: {
    cursor?: string;
    includeTotal?: boolean;
    offset?: number;
    take: number;
    terms: readonly string[];
    where: Prisma.ArtifactWhereInput & { userId: string };
}) {
    const { prisma } = await import("@/prisma");
    const search = buildArtifactTextSearch(args.terms);
    const where = { AND: [args.where, search.candidates] };
    const offset = args.offset ?? 0;
    const itemIds: string[] = [];
    let matchedCount = 0;
    let boundary = args.cursor
        ? await prisma.artifact.findUnique({
              select: { createdAt: true, id: true },
              where: { id: args.cursor, userId: args.where.userId },
          })
        : null;
    if (args.cursor && !boundary) {
        return { itemIds, matchedCount };
    }

    while (true) {
        const rows = await prisma.artifact.findMany({
            orderBy: ARTIFACT_LIST_ORDER,
            select: { contentMarkdown: true, createdAt: true, id: true },
            take: ARTIFACT_SEARCH_BATCH_SIZE,
            where: boundary
                ? {
                      ...where,
                      OR: [
                          { createdAt: { lt: boundary.createdAt } },
                          {
                              createdAt: boundary.createdAt,
                              id: { lt: boundary.id },
                          },
                      ],
                  }
                : where,
        });
        for (const row of rows) {
            if (
                row.contentMarkdown !== null &&
                !search.matchesNote(row.contentMarkdown)
            ) {
                continue;
            }
            if (matchedCount >= offset && itemIds.length < args.take) {
                itemIds.push(row.id);
            }
            matchedCount += 1;
            if (!args.includeTotal && itemIds.length === args.take) {
                return { itemIds, matchedCount };
            }
        }
        const last = rows.at(-1);
        if (!last || rows.length < ARTIFACT_SEARCH_BATCH_SIZE) {
            return { itemIds, matchedCount };
        }
        boundary = { createdAt: last.createdAt, id: last.id };
    }
}

function buildArtifactTextSearch(terms: readonly string[]) {
    const noteTerms = terms.map((term) => term.toLowerCase());
    const linkConditions = terms.map((term): Prisma.ArtifactWhereInput => {
        const literal = escapeLikePattern(term);
        return {
            OR: [
                { caption: { contains: literal, mode: "insensitive" } },
                { url: { contains: literal, mode: "insensitive" } },
            ],
        };
    });

    return {
        candidates: {
            OR: [{ kind: "document" }, { kind: "link", AND: linkConditions }],
        } satisfies Prisma.ArtifactWhereInput,
        matchesNote(markdown: string) {
            const text = getMarkdownPlainText(markdown).toLowerCase();
            return noteTerms.every((term) => text.includes(term));
        },
    };
}

export function buildArtifactDomainFilter(
    domainFilters: string[]
): Prisma.ArtifactWhereInput | null {
    if (domainFilters.length === 0) {
        return null;
    }

    const uniqueDomains = new Set<string>();
    for (const domainFilter of domainFilters) {
        const domain = normalizeDomainFilter(domainFilter);
        if (domain.length > 0) {
            uniqueDomains.add(domain);
        }
    }

    if (uniqueDomains.size === 0) {
        return { id: { in: [] } };
    }

    const orConditions: Prisma.ArtifactWhereInput[] = [];
    for (const domain of uniqueDomains) {
        orConditions.push(...buildDomainMatchPredicates(domain));
    }

    return { OR: orConditions };
}

function normalizeDomainFilter(rawDomain: string): string {
    const trimmed = rawDomain.trim().toLowerCase();
    if (trimmed.length === 0) {
        return "";
    }

    const parsed = tryParseUrl(trimmed);
    if (parsed && parsed.hostname.length > 0) {
        return parsed.hostname.replace(WWW_DOMAIN_PREFIX_PATTERN, "");
    }

    const withScheme = tryParseUrl(`https://${trimmed}`);
    if (withScheme && withScheme.hostname.length > 0) {
        return withScheme.hostname.replace(WWW_DOMAIN_PREFIX_PATTERN, "");
    }

    return "";
}

function buildDomainMatchPredicates(
    host: string,
    includePorts = true
): Prisma.ArtifactWhereInput[] {
    const predicates: Prisma.ArtifactWhereInput[] = [];
    for (const candidate of [host, `www.${host}`]) {
        predicates.push({ url: { equals: candidate, mode: "insensitive" } });
        for (const scheme of ["http", "https"] as const) {
            const base = `${scheme}://${candidate}`;
            const authorities = includePorts
                ? [base]
                : [base, `${base}:${DEFAULT_HOST_PORT[scheme]}`];
            const delimiters = includePorts
                ? ["/", "?", "#", ":"]
                : ["/", "?", "#"];
            for (const authority of authorities) {
                predicates.push({
                    url: { equals: authority, mode: "insensitive" },
                });
                for (const delimiter of delimiters) {
                    predicates.push({
                        url: {
                            mode: "insensitive",
                            startsWith: authority + delimiter,
                        },
                    });
                }
            }
        }
    }
    return predicates;
}

export function buildArtifactHostFilter(
    hosts: readonly ArtifactHost[]
): Prisma.ArtifactWhereInput | null {
    if (hosts.length === 0) {
        return null;
    }

    const conditions: Prisma.ArtifactWhereInput[] = [];
    for (const hostKey of new Set(hosts)) {
        if (hostKey === "note") {
            conditions.push({ kind: "document" });
            continue;
        }
        const predicates: Prisma.ArtifactWhereInput[] = [];
        for (const definition of HOST_DEFINITIONS) {
            if (hostKey !== "other" && definition.key !== hostKey) {
                continue;
            }
            for (const host of definition.hosts) {
                predicates.push(...buildDomainMatchPredicates(host, false));
            }
        }
        conditions.push(
            hostKey === "other"
                ? { kind: "link", NOT: { OR: predicates } }
                : { kind: "link", OR: predicates }
        );
    }
    return { OR: conditions };
}
