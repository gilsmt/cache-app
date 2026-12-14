"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import type { inferParserType, UrlKeys } from "nuqs";
import {
    parseAsArrayOf,
    parseAsBoolean,
    parseAsString,
    parseAsStringLiteral,
    useQueryStates,
} from "nuqs";
import type { SetStateAction } from "react";
import type { ArtifactHost } from "@/lib/artifacts/host";
import { ARTIFACT_HOSTS } from "@/lib/artifacts/host";
import {
    COLLECTION_MEMBERSHIP_FILTER_VALUES,
    COLUMN_COUNT_MODE_VALUES,
    DEFAULT_COLLECTION_MEMBERSHIP_FILTER,
    DEFAULT_COLUMN_COUNT_MODE,
    DEFAULT_GROUP_BY_MODE,
    DEFAULT_SORT_MODE,
    GROUP_BY_MODE_VALUES,
    SORT_MODE_VALUES,
} from "@/lib/session/composer/defaults";

const COMPOSER_FILTER_PARSERS = {
    collectionMembershipFilter: parseAsStringLiteral(
        COLLECTION_MEMBERSHIP_FILTER_VALUES
    ).withDefault(DEFAULT_COLLECTION_MEMBERSHIP_FILTER),
    columnCountMode: parseAsStringLiteral(COLUMN_COUNT_MODE_VALUES).withDefault(
        DEFAULT_COLUMN_COUNT_MODE
    ),
    domainFilters: parseAsArrayOf(parseAsString).withDefault([]),
    duplicatesFilterEnabled: parseAsBoolean.withDefault(false),
    groupBy: parseAsStringLiteral(GROUP_BY_MODE_VALUES).withDefault(
        DEFAULT_GROUP_BY_MODE
    ),
    lastVisitedFilterEnabled: parseAsBoolean.withDefault(false),
    searchTerms: parseAsArrayOf(parseAsString).withDefault([]),
    sortMode:
        parseAsStringLiteral(SORT_MODE_VALUES).withDefault(DEFAULT_SORT_MODE),
    hostFilters: parseAsArrayOf(
        parseAsStringLiteral(ARTIFACT_HOSTS)
    ).withDefault([]),
    unreachableFilterEnabled: parseAsBoolean.withDefault(false),
};

const COMPOSER_FILTER_URL_KEYS: UrlKeys<typeof COMPOSER_FILTER_PARSERS> = {
    collectionMembershipFilter: "collectionMembership",
    columnCountMode: "columns",
    domainFilters: "domain",
    duplicatesFilterEnabled: "duplicates",
    groupBy: "group",
    lastVisitedFilterEnabled: "lastVisited",
    searchTerms: "search",
    sortMode: "sort",
    hostFilters: "host",
    unreachableFilterEnabled: "unreachable",
};

type ComposerFilters = inferParserType<typeof COMPOSER_FILTER_PARSERS>;
export type GroupByMode = ComposerFilters["groupBy"];
export type SortMode = ComposerFilters["sortMode"];
export type ColumnCountMode = ComposerFilters["columnCountMode"];
export type CollectionMembershipFilter =
    ComposerFilters["collectionMembershipFilter"];

export function useComposerFilters() {
    const [filters, setFilters] = useQueryStates(COMPOSER_FILTER_PARSERS, {
        urlKeys: COMPOSER_FILTER_URL_KEYS,
    });

    const setComposerFilters = useStableCallback(
        (changes: Partial<ComposerFilters>) => {
            setFilters(changes);
        }
    );

    const setSearchTerms = useStableCallback(
        (value: SetStateAction<string[]>) => {
            setFilters(({ searchTerms }) => ({
                searchTerms:
                    typeof value === "function" ? value(searchTerms) : value,
            }));
        }
    );

    const setHostFilters = useStableCallback(
        (value: SetStateAction<ArtifactHost[]>) => {
            setFilters(({ hostFilters }) => ({
                hostFilters:
                    typeof value === "function" ? value(hostFilters) : value,
            }));
        }
    );

    const setDomainFilters = useStableCallback(
        (value: SetStateAction<string[]>) => {
            setFilters(({ domainFilters }) => ({
                domainFilters:
                    typeof value === "function" ? value(domainFilters) : value,
            }));
        }
    );

    const setCollectionMembershipFilter = useStableCallback(
        (collectionMembershipFilter: CollectionMembershipFilter) => {
            setFilters({ collectionMembershipFilter });
        }
    );

    const setGroupBy = useStableCallback((groupBy: GroupByMode) => {
        setFilters({ groupBy });
    });

    const setSortMode = useStableCallback((sortMode: SortMode) => {
        setFilters({ sortMode });
    });

    const setColumnCountMode = useStableCallback(
        (columnCountMode: ColumnCountMode) => {
            setFilters({ columnCountMode });
        }
    );

    const setLastVisitedFilterEnabled = useStableCallback(
        (lastVisitedFilterEnabled: boolean) => {
            setFilters({ lastVisitedFilterEnabled });
        }
    );

    const setDuplicatesFilterEnabled = useStableCallback(
        (duplicatesFilterEnabled: boolean) => {
            setFilters({ duplicatesFilterEnabled });
        }
    );

    const setUnreachableFilterEnabled = useStableCallback(
        (unreachableFilterEnabled: boolean) => {
            setFilters({ unreachableFilterEnabled });
        }
    );

    const clearComposerFilters = useStableCallback(() => {
        setFilters(null);
    });

    return {
        ...filters,
        clearComposerFilters,
        setCollectionMembershipFilter,
        setColumnCountMode,
        setComposerFilters,
        setDomainFilters,
        setDuplicatesFilterEnabled,
        setGroupBy,
        setHostFilters,
        setLastVisitedFilterEnabled,
        setSearchTerms,
        setSortMode,
        setUnreachableFilterEnabled,
    };
}
