import { getMarkdownPlainText } from "@/lib/common/markdown";
import { escapeLikePattern } from "@/lib/common/string";
import { tryParseUrl } from "@/lib/common/url";
import type { ArtifactHost } from "@/lib/integrations/registry";
import {
    DEFAULT_HOST_PORT,
    HOST_DEFINITIONS,
} from "@/lib/integrations/registry";
import type { Prisma } from "@/prisma/client/client";

const WWW_DOMAIN_PREFIX_PATTERN = /^www\./u;

export function buildArtifactTextSearch(terms: readonly string[]) {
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

export function buildDomainCondition(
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

export function buildHostCondition(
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
