"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import {
    parseAsArrayOf,
    parseAsBoolean,
    parseAsString,
    parseAsStringEnum,
    useQueryStates,
} from "nuqs";
import type { ArtifactHost } from "@/lib/integrations/registry";
import { ARTIFACT_HOSTS } from "@/lib/integrations/registry";
import {
    DEFAULT_COLLECTION_MEMBERSHIP_FILTER,
    DEFAULT_COLUMN_COUNT_MODE,
    DEFAULT_GROUP_BY_MODE,
    DEFAULT_SORT_MODE,
} from "@/lib/session/composer/defaults";

export type GroupByMode =
    | "none"
    | "host"
    | "domain"
    | "collection"
    | "year-added"
    | "year-created"
    | "month-added"
    | "month-created";

export type SortMode =
    | "added-newest"
    | "added-oldest"
    | "created-newest"
    | "created-oldest"
    | "count-desc"
    | "host"
    | "domain"
    | "title";

export type ColumnCountMode = "auto" | "2" | "3" | "4" | "5" | "6";

export type CollectionMembershipFilter =
    | "all"
    | "in-collections"
    | "not-in-collections";

const GROUP_BY_MODE_VALUES = [
    "none",
    "host",
    "domain",
    "collection",
    "year-added",
    "year-created",
    "month-added",
    "month-created",
] as const satisfies readonly GroupByMode[];

const SORT_MODE_VALUES = [
    "added-newest",
    "added-oldest",
    "created-newest",
    "created-oldest",
    "count-desc",
    "host",
    "domain",
    "title",
] as const satisfies readonly SortMode[];

const COLUMN_COUNT_MODE_VALUES = [
    "auto",
    "2",
    "3",
    "4",
    "5",
    "6",
] as const satisfies readonly ColumnCountMode[];

const COLLECTION_MEMBERSHIP_FILTER_VALUES: CollectionMembershipFilter[] = [
    "all",
    "in-collections",
    "not-in-collections",
];

const COMPOSER_FILTER_PARSERS = {
    collectionMembership: parseAsStringEnum<CollectionMembershipFilter>(
        COLLECTION_MEMBERSHIP_FILTER_VALUES
    ).withDefault(DEFAULT_COLLECTION_MEMBERSHIP_FILTER),
    columns: parseAsStringEnum<ColumnCountMode>([
        ...COLUMN_COUNT_MODE_VALUES,
    ]).withDefault(DEFAULT_COLUMN_COUNT_MODE),
    domain: parseAsArrayOf(parseAsString).withDefault([]),
    duplicates: parseAsBoolean.withDefault(false),
    group: parseAsStringEnum<GroupByMode>([
        ...GROUP_BY_MODE_VALUES,
    ]).withDefault(DEFAULT_GROUP_BY_MODE),
    lastVisited: parseAsBoolean.withDefault(false),
    search: parseAsArrayOf(parseAsString).withDefault([]),
    sort: parseAsStringEnum<SortMode>([...SORT_MODE_VALUES]).withDefault(
        DEFAULT_SORT_MODE
    ),
    host: parseAsArrayOf(
        parseAsStringEnum<ArtifactHost>([...ARTIFACT_HOSTS])
    ).withDefault([]),
    unreachable: parseAsBoolean.withDefault(false),
};

interface ComposerFiltersState {
    clearComposerFilters: () => void;
    collectionMembershipFilter: CollectionMembershipFilter;
    columnCountMode: ColumnCountMode;
    domainFilters: string[];
    duplicatesFilterEnabled: boolean;
    groupBy: GroupByMode;
    hostFilters: ArtifactHost[];
    lastVisitedFilterEnabled: boolean;
    searchTerms: string[];
    setCollectionMembershipFilter: (value: CollectionMembershipFilter) => void;
    setColumnCountMode: (value: ColumnCountMode) => void;
    setDomainFilters: (
        value: string[] | ((current: string[]) => string[])
    ) => void;
    setDuplicatesFilterEnabled: (value: boolean) => void;
    setGroupBy: (value: GroupByMode) => void;
    setHostFilters: (
        value: ArtifactHost[] | ((current: ArtifactHost[]) => ArtifactHost[])
    ) => void;
    setLastVisitedFilterEnabled: (value: boolean) => void;
    setSearchTerms: (
        value: string[] | ((current: string[]) => string[])
    ) => void;
    setSortMode: (value: SortMode) => void;
    setUnreachableFilterEnabled: (value: boolean) => void;
    sortMode: SortMode;
    unreachableFilterEnabled: boolean;
}

export function useComposerFilters(): ComposerFiltersState {
    const [filters, setFilters] = useQueryStates(COMPOSER_FILTER_PARSERS);

    const setSearchTerms = useStableCallback(
        (value: string[] | ((current: string[]) => string[])) => {
            setFilters((current) => ({
                search:
                    typeof value === "function" ? value(current.search) : value,
            }));
        }
    );

    const setHostFilters = useStableCallback(
        (
            value:
                | ArtifactHost[]
                | ((current: ArtifactHost[]) => ArtifactHost[])
        ) => {
            setFilters((current) => ({
                host: typeof value === "function" ? value(current.host) : value,
            }));
        }
    );

    const setDomainFilters = useStableCallback(
        (value: string[] | ((current: string[]) => string[])) => {
            setFilters((current) => ({
                domain:
                    typeof value === "function" ? value(current.domain) : value,
            }));
        }
    );

    const setCollectionMembershipFilter = useStableCallback(
        (value: CollectionMembershipFilter) => {
            setFilters({ collectionMembership: value });
        }
    );

    const setGroupBy = useStableCallback((value: GroupByMode) => {
        setFilters({ group: value });
    });

    const setSortMode = useStableCallback((value: SortMode) => {
        setFilters({ sort: value });
    });

    const setColumnCountMode = useStableCallback((value: ColumnCountMode) => {
        setFilters({ columns: value });
    });

    const setLastVisitedFilterEnabled = useStableCallback((value: boolean) => {
        setFilters({ lastVisited: value });
    });

    const setDuplicatesFilterEnabled = useStableCallback((value: boolean) => {
        setFilters({ duplicates: value });
    });

    const setUnreachableFilterEnabled = useStableCallback((value: boolean) => {
        setFilters({ unreachable: value });
    });

    const clearComposerFilters = useStableCallback(() => {
        setFilters(null);
    });

    return {
        clearComposerFilters,
        collectionMembershipFilter: filters.collectionMembership,
        columnCountMode: filters.columns,
        domainFilters: filters.domain,
        duplicatesFilterEnabled: filters.duplicates,
        groupBy: filters.group,
        lastVisitedFilterEnabled: filters.lastVisited,
        searchTerms: filters.search,
        setCollectionMembershipFilter,
        setColumnCountMode,
        setDomainFilters,
        setDuplicatesFilterEnabled,
        setGroupBy,
        setLastVisitedFilterEnabled,
        setSearchTerms,
        setSortMode,
        setHostFilters,
        setUnreachableFilterEnabled,
        sortMode: filters.sort,
        hostFilters: filters.host,
        unreachableFilterEnabled: filters.unreachable,
    };
}
