export const GROUP_BY_MODE_VALUES = [
    "none",
    "host",
    "domain",
    "collection",
    "month-added",
    "year-added",
    "month-created",
    "year-created",
] as const;

export const SORT_MODE_VALUES = [
    "added-newest",
    "added-oldest",
    "created-newest",
    "created-oldest",
    "count-desc",
    "host",
    "title",
    "domain",
] as const;

export const COLUMN_COUNT_MODE_VALUES = [
    "auto",
    "2",
    "3",
    "4",
    "5",
    "6",
] as const;

export const COLLECTION_MEMBERSHIP_FILTER_VALUES = [
    "all",
    "in-collections",
    "not-in-collections",
] as const;

export const DEFAULT_COLLECTION_MEMBERSHIP_FILTER = "all" as const;
export const DEFAULT_COLUMN_COUNT_MODE = "auto" as const;
export const DEFAULT_GROUP_BY_MODE = "none" as const;
export const DEFAULT_SORT_MODE = "added-newest" as const;
