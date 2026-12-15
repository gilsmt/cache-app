"use client";

import type { BaseUIEvent } from "@base-ui/react";
import { Combobox as BaseUICombobox } from "@base-ui/react/combobox";
import { useRefWithInit } from "@base-ui/utils/useRefWithInit";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { useTimeout } from "@base-ui/utils/useTimeout";
import { useValueAsRef } from "@base-ui/utils/useValueAsRef";
import { cn } from "cn";
import { T, useGT, useLocale, Var } from "gt-next";
import {
    Archive,
    ArchiveX,
    ChevronRight,
    Clock,
    ClockFading,
    Component,
    Copy,
    CopyCheck,
    CopyPlus,
    Download,
    Ellipsis,
    ExternalLink,
    FileSpreadsheet,
    FileText,
    Globe,
    GlobeCheck,
    LayoutList,
    LibraryBig,
    Lightbulb,
    Link,
    ListFilter,
    LockKeyhole,
    PencilSparkles,
    PenLine,
    Plus,
    SignalHigh,
    SignalMedium,
    Sparkle,
    Squircle,
    SquircleDashed,
    Star,
    Trash2,
    UserRoundPlus,
    X,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Image from "next/image";
import { parseAsArrayOf, parseAsString, useQueryState } from "nuqs";
import * as React from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { createStore } from "stan-js";
import { storage } from "stan-js/storage";
import { TextMorph } from "torph/react";
import { useSubscriptionAccess } from "@/components/billing/subscription";
import { BrandBadge } from "@/components/brand/badge";
import { useCollectionsSuggestions } from "@/components/hooks/queries/use-collections-suggestions";
import { useSmartCollectionsPreference } from "@/components/hooks/queries/use-smart-collections-preference";
import { useCopyToClipboard } from "@/components/hooks/use-copy-to-clipboard";
import { usePreviousValue } from "@/components/hooks/use-previous-value";
import {
    useItemsActionsContext,
    useItemsContext,
    useItemsStateContext,
} from "@/components/session/items";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Collapsible,
    CollapsiblePanel,
    CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { CollapsibleListVertical } from "@/components/ui/collapsible-list";
import {
    Combobox,
    ComboboxCollection,
    ComboboxEmpty,
    ComboboxGroup,
    ComboboxGroupLabel,
    ComboboxInput,
    ComboboxItem,
    ComboboxList,
    ComboboxPopup,
    ComboboxSeparator,
    ComboboxStatus,
    ComboboxTrigger,
} from "@/components/ui/combobox";
import {
    DataList,
    DataListGroup,
    DataListItem,
    DataListLabel,
    DataListValue,
} from "@/components/ui/data-list";
import {
    Dialog,
    DialogClose,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogPanel,
    DialogPopup,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { ErrorMessage } from "@/components/ui/error-message";
import { GradientWaveText } from "@/components/ui/gradient-wave-text";
import { HighlightMark } from "@/components/ui/highlight-mark";
import {
    HOVER_HOTKEY_REGIONS,
    useHoverHotkeyRegionClaim,
    useHoverHotkeySurface,
} from "@/components/ui/hover-hotkey-surface";
import {
    ChevronDownFilledIcon,
    NotionIcon,
    PriorityNoneIcon,
    ShareArrowSolidIcon,
} from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import {
    AltKbd,
    CmdKbd,
    Kbd,
    ShiftKbd,
    useSystemControlKey,
} from "@/components/ui/kbd";
import {
    Menu,
    MenuGroup,
    MenuGroupLabel,
    MenuItem,
    MenuPopup,
    MenuSeparator,
    MenuShortcut,
    MenuSub,
    MenuSubPopup,
    MenuSubTrigger,
    MenuTrigger,
} from "@/components/ui/menu";
import { Placeholder } from "@/components/ui/placeholder";
import {
    Popover,
    PopoverDescription,
    PopoverPopup,
    PopoverTitle,
    PopoverTrigger,
} from "@/components/ui/popover";
import {
    PreviewCard,
    PreviewCardDescription,
    PreviewCardPopup,
    PreviewCardTitle,
    PreviewCardTrigger,
} from "@/components/ui/preview-card";
import { Separator } from "@/components/ui/separator";
import { SidebarItem } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { getArtifactLabel } from "@/lib/artifacts/display";
import { buildArtifactCsvExport } from "@/lib/artifacts/export";
import { getHostLabel } from "@/lib/artifacts/host";
import type { ArtifactWithCollections } from "@/lib/artifacts/record";
import { useSession } from "@/lib/auth/client";
import type {
    ArtifactCollectionsUpdateResult,
    ArtifactsCollectionsUpdateResult,
    CollectionCreateResult,
} from "@/lib/collections/actions";
import {
    createCollection,
    deleteCollection,
    duplicateCollection,
    exportCollectionMarkdown,
    renameCollection,
    setSmartCollectionsPreference,
    updateCollectionPriority,
} from "@/lib/collections/actions";
import type { RelativeDateGroupId } from "@/lib/collections/groups";
import { groupCollectionsBySortField } from "@/lib/collections/groups";
import {
    disableCollectionShare,
    shareCollectionPublicly,
} from "@/lib/collections/share/actions";
import { buildPublicCollectionShareUrl } from "@/lib/collections/share/url";
import type { CollectionTemplateOption } from "@/lib/collections/templates";
import { TEMPLATES } from "@/lib/collections/templates";
import type {
    CollectionSortField,
    LibraryCollectionItemStats,
    LibraryCollectionSummary,
    LibraryCollectionTag,
} from "@/lib/collections/utils";
import { toLibraryCollectionTag } from "@/lib/collections/utils";
import { tryAction } from "@/lib/common/action";
import {
    countBy,
    keyBy,
    mergeById,
    removeValue,
    toggleValue,
} from "@/lib/common/array";
import { getHexColorFromName } from "@/lib/common/color";
import {
    ACTION_STATUS,
    DESCRIPTION_MAX_LENGTH,
    ITEM_KIND_DOCUMENT,
    MIME_TYPES,
    NAME_MAX_LENGTH,
} from "@/lib/common/constants";
import { dayjs } from "@/lib/common/dayjs";
import { getOwnerDocument, getOwnerWindow } from "@/lib/common/dom";
import { saveFile } from "@/lib/common/file";
import { createLogger } from "@/lib/common/logs/console/logger";
import {
    getTextMatchScore,
    NAME_COLLATOR,
    normalizeAndTruncateText,
    normalizeWhitespace,
} from "@/lib/common/string";
import { isHttpUrl, normalizeURL, openExternalUrl } from "@/lib/common/url";
import { sendCollectionToNotion } from "@/lib/integrations/notion/actions";
import { preloadImageAspect } from "@/lib/preview/dimensions";
import { getImagePreviewUrl, getVideoPreviewUrl } from "@/lib/preview/url";
import { getCollectionDescription } from "@/lib/session/summaries/actions";
import type { CollectionPriority } from "@/prisma/client/enums";
import EmptyCollectionStateDarkImage from "@/public/empty-collection-state-dark.webp";
import EmptyCollectionStateLightImage from "@/public/empty-collection-state-light.webp";
import SmartCollectionsBackgroundImg from "@/public/smart-collections-background-wide.webp";

const NAME_REQUIRED_MESSAGE = "Enter a collection name.";
const CREATE_ERROR_MESSAGE = "We couldn't create this collection right now.";
const DESCRIPTION_GENERATION_ERROR_MESSAGE =
    "We couldn't generate a collection description right now.";
const DELETE_ERROR_MESSAGE = "We couldn't delete this collection right now.";
const DUPLICATE_ERROR_MESSAGE =
    "We couldn't make a copy of this collection right now.";
const EMPTY_LINKS_ERROR_MESSAGE = "There are no links in this collection yet.";
const EMPTY_ITEMS_ERROR_MESSAGE = "There are no items in this collection yet.";
const RENAME_ERROR_MESSAGE = "We couldn't rename this collection right now.";
const DISABLE_COLLECTION_SHARE_ERROR_MESSAGE =
    "We couldn't stop sharing this collection right now.";
const UPDATE_PRIORITY_ERROR_MESSAGE =
    "We couldn't update this collection's priority right now.";
const COPY_LINKS_ERROR_MESSAGE = "We couldn't copy these links right now.";
const COPY_TITLE_ERROR_MESSAGE =
    "We couldn't copy this collection's title right now.";
const COPY_SHARE_LINK_ERROR_MESSAGE =
    "We couldn't copy this public link right now.";
const COPY_SHARE_LINK_MISSING_MESSAGE =
    "Create a public link before trying to copy it.";
const EXPORT_CSV_ERROR_MESSAGE =
    "We couldn't export this collection right now.";
const DISABLE_SMART_COLLECTIONS_ERROR_MESSAGE =
    "We couldn't turn off smart collections right now.";
const ENABLE_SMART_COLLECTIONS_ERROR_MESSAGE =
    "We couldn't turn on smart collections right now.";
const SHARE_COLLECTION_ERROR_MESSAGE =
    "We couldn't create a public link right now.";
const UPDATE_ITEM_COLLECTIONS_ERROR_MESSAGE =
    "We couldn't update collections for this item right now.";
const UPDATE_ITEMS_COLLECTIONS_ERROR_MESSAGE =
    "We couldn't update collections for those items right now.";

const PREVIEW_SLIDE_INTERVAL_MS = 1400;
const PREVIEW_CROSSFADE_MS = 200;
const MAX_MATCHING_COLLECTIONS = 8;

const COLLECTIONS_LIST_SORT_FIELD_STORAGE_KEY = "cache:collections:sort-field";
const COLLECTIONS_LIST_TEXT_MATCH_QUERY_STORAGE_KEY =
    "cache:collections:text-match-query";
const COLLECTIONS_LIST_VIEW_STORAGE_KEY = "cache:collections:view";
const COLLECTIONS_LIST_FAVORITE_IDS_STORAGE_KEY =
    "cache:collections:favorite-ids";
const COLLECTIONS_LIST_OPEN_STORAGE_KEY = "cache:collections:list-open";
const COLLECTIONS_FAVORITES_LIST_OPEN_STORAGE_KEY =
    "cache:collections:favorites-open";

const COMPACT_NUMBER_FORMATTER = new Intl.NumberFormat("en-US", {
    compactDisplay: "short",
    notation: "compact",
});

const INITIAL_CREATE_FORM_STATE: CreateFormState = {
    descriptionDraft: "",
    descriptionErrorMessage: null,
    errorMessage: null,
    nameDraft: "",
    pendingDescription: null,
};

const PRIORITY_RANK: Record<CollectionPriority, number> = {
    archive: 4,
    none: 3,
    peripheral: 2,
    relevant: 1,
    very_relevant: 0,
};

const COLLECTIONS_LIST_GROUP_LABELS = {
    "last-3-days": <T>Last 3 days</T>,
    "last-7-days": <T>Last 7 days</T>,
    "last-30-days": <T>Last 30 days</T>,
    older: <T>Older</T>,
    today: <T>Today</T>,
} satisfies Record<RelativeDateGroupId, React.ReactNode>;

const DEFAULT_PRIORITY: PriorityOption = {
    icon: PriorityNoneIcon,
    label: "No priority",
    value: "none",
};

const PRIORITIES: PriorityOption[] = [
    DEFAULT_PRIORITY,
    {
        icon: Sparkle,
        label: "Very relevant",
        value: "very_relevant",
    },
    {
        icon: SignalHigh,
        label: "Relevant",
        value: "relevant",
    },
    {
        icon: SignalMedium,
        label: "Background",
        value: "peripheral",
    },
    {
        icon: Archive,
        label: "Archive",
        value: "archive",
    },
];

const PRIORITY_COMBOBOX_ITEMS = BaseUICombobox.createItems(PRIORITIES, {
    getLabel: (option) => option.label,
    getValue: (option) => option.value,
});

const PRIORITY_BY_VALUE = new Map(
    PRIORITIES.map((option) => [option.value, option])
);

const SORT_OPTIONS: SortingOption[] = [
    {
        icon: SignalHigh,
        label: "Priority",
        value: "priority",
    },
    {
        icon: Clock,
        label: "Updated",
        value: "updated",
    },
    {
        icon: ClockFading,
        label: "Created",
        value: "created",
    },
    {
        icon: Component,
        label: "Count",
        value: "count",
    },
];

const SORT_OPTION_BY_VALUE = new Map(
    SORT_OPTIONS.map((option) => [option.value, option])
);

const TEMPLATE_COMBOBOX_ITEMS = BaseUICombobox.createItems(TEMPLATES, {
    getLabel: (template) => template.name,
    getValue: (template) => template.value,
});

const VIEW_OPTIONS = [
    { icon: LayoutList, label: "Show all", value: "show-all" },
    { icon: ArchiveX, label: "Exclude archives", value: "exclude-archives" },
    { icon: GlobeCheck, label: "Shared only", value: "show-shared-only" },
] as const;

const LIST_FORMATTER = new Intl.ListFormat(undefined, {
    style: "long",
    type: "conjunction",
});

const SUMMARY_SORTERS = {
    count: compareItemCount,
    created: compareCreatedAt,
    priority: comparePriorities,
    updated: compareUpdatedAt,
} satisfies SummarySorter;

type CollectionView = "show-all" | "exclude-archives" | "show-shared-only";

type SortableCollectionSummary = Pick<
    LibraryCollectionSummary,
    "createdAt" | "itemCount" | "name" | "priority" | "updatedAt"
>;

type CollectionShareState = Pick<
    LibraryCollectionTag,
    "id" | "shareId" | "sharedAt" | "updatedAt"
>;

type CollectionAction = "export-markdown" | "notion" | "priority" | "share";

type CollectionsListStatusTone = "error" | "success";

interface CollectionStatus {
    message: string;
    tone: CollectionsListStatusTone;
}

interface CollectionItemStyle extends React.CSSProperties {
    "--accent-color": string;
    "--collection-background": string;
    "--text-muted-color": string;
}

type CollectionsListSource = "favorites" | "collections";

interface HoveredCollectionTarget {
    collectionId: string;
    source: CollectionsListSource;
}

interface PriorityComboboxOpenTarget {
    collectionId: string;
    source: CollectionsListSource;
}

interface SyncCreatedCollectionInput {
    assignedItemIds: string[];
    collection: LibraryCollectionSummary;
}

interface CreateCollectionAndSyncInput {
    assignToItemId?: string;
    description?: string;
    name: string;
    syncCollectionCreated: (input: SyncCreatedCollectionInput) => void;
}

interface PriorityOption {
    icon: React.ElementType;
    label: string;
    value: CollectionPriority;
}

interface SortingOption {
    icon: React.ElementType;
    label: string;
    value: Exclude<CollectionSortField, "text-match">;
}

interface CollectionsListComboboxValue {
    icon: React.ElementType;
    label: string;
    sortField: CollectionSortField;
    sortQuery: string;
    view: CollectionView;
}

interface CollectionsListComboboxGroupData {
    group: "sort" | "text-match" | "view" | "collections";
    items: CollectionsListComboboxValue[];
    label?: string;
}

interface ReadyPreviewSlide {
    aspectRatio: number;
    src: string;
}

type CollectionAccessAction =
    "copy" | "export" | "open" | "send to Notion" | "share";

const COLLECTION_ACCESS_UPGRADE_MESSAGE: Record<
    CollectionAccessAction,
    (collectionName: string) => string
> = {
    copy: (collectionName) =>
        `Upgrade to copy every item in ${collectionName}.`,
    export: (collectionName) =>
        `Upgrade to export every item in ${collectionName}.`,
    open: (collectionName) =>
        `Upgrade to open every item in ${collectionName}.`,
    "send to Notion": (collectionName) =>
        `Upgrade to send every item in ${collectionName} to Notion.`,
    share: (collectionName) =>
        `Upgrade to share every item in ${collectionName}.`,
};

type PrioritySummaryItem = PriorityOption & { count: number };

type SummarySorter = Record<
    Exclude<CollectionSortField, "text-match">,
    (a: SortableCollectionSummary, b: SortableCollectionSummary) => number
>;

interface CollectionsContext {
    collectionSummaries: LibraryCollectionSummary[];
    collections: LibraryCollectionSummary[];
    mergeCollectionSummaries: (collections: LibraryCollectionSummary[]) => void;
    onClearCollectionFilters: () => void;
    onCloseCreate: () => void;
    onSelectCollection: (collectionId: string) => void;
    replaceCollections: (collections: LibraryCollectionSummary[]) => void;
    requestCreate: (itemId?: string) => void;
    selectedCollectionIdSet: ReadonlySet<string>;
    selectedCollectionIds: string[];
    syncCollectionCreated: (input: SyncCreatedCollectionInput) => void;
    syncCollectionDeleted: (collectionId: string) => void;
    syncCollectionItemStats: (itemStats: LibraryCollectionItemStats[]) => void;
    syncCollectionName: (id: string, name: string) => void;
    syncCollectionPriority: (id: string, priority: CollectionPriority) => void;
    syncCollectionShare: (next: CollectionShareState) => void;
}

interface CollectionsPendingActionsContext {
    claimCollectionAction: (
        action: CollectionAction,
        collectionId: string
    ) => (() => void) | null;
    isCollectionActionPending: (
        action: CollectionAction,
        collectionId: string
    ) => boolean;
}

interface CollectionsListHoverContext {
    hoveredCollectionTargetRef: React.RefObject<HoveredCollectionTarget | null>;
}

interface CollectionsListItemContext {
    collection: LibraryCollectionSummary;
    isSelected: boolean;
    source: CollectionsListSource;
}

interface CollectionsListSuggestionsItemContext {
    handleClick: () => void;
    template: CollectionTemplateOption;
}

interface CollectionsListStateContext {
    pendingDelete: LibraryCollectionSummary | null;
    pendingPriorityComboboxOpen: PriorityComboboxOpenTarget | null;
    pendingRename: LibraryCollectionSummary | null;
    pendingSuggestion: CollectionTemplateOption | null;
}

interface CollectionsListActionsContext {
    closePendingDelete: () => void;
    closePendingRename: () => void;
    closePendingSuggestion: () => void;
    createSubmissionPendingRef: React.RefObject<boolean>;
    onCloseCreate: () => void;
    onCopyLinks: (collection: LibraryCollectionSummary) => Promise<void>;
    onCopyTitle: (collection: LibraryCollectionSummary) => Promise<void>;
    onDuplicate: (collection: LibraryCollectionSummary) => void;
    onExportCsv: (collection: LibraryCollectionSummary) => void;
    onOpenLinks: (collection: LibraryCollectionSummary) => void;
    onUpdatePriority: (
        collectionId: string,
        priority: CollectionPriority
    ) => Promise<void>;
    openCreateDialog: (itemId?: string) => void;
    requestCreateFromSuggestion: (suggestion: CollectionTemplateOption) => void;
    requestDelete: (collection: LibraryCollectionSummary) => void;
    requestRename: (collection: LibraryCollectionSummary) => void;
    setPendingPriorityComboboxOpen: React.Dispatch<
        React.SetStateAction<PriorityComboboxOpenTarget | null>
    >;
    syncCollectionCreated: (input: SyncCreatedCollectionInput) => void;
    syncCollectionDeleted: (collectionId: string) => void;
    syncCollectionName: (id: string, name: string) => void;
}

interface CreateFormState {
    descriptionDraft: string;
    descriptionErrorMessage: string | null;
    errorMessage: string | null;
    nameDraft: string;
    pendingDescription: { readonly title: string } | null;
}

const log = createLogger("library:collections");

const createCollectionSafely = tryAction(
    createCollection,
    CREATE_ERROR_MESSAGE
);
const getCollectionDescriptionSafely = tryAction(
    getCollectionDescription,
    DESCRIPTION_GENERATION_ERROR_MESSAGE
);
const deleteCollectionSafely = tryAction(
    deleteCollection,
    DELETE_ERROR_MESSAGE
);
const duplicateCollectionSafely = tryAction(
    duplicateCollection,
    DUPLICATE_ERROR_MESSAGE
);
const renameCollectionSafely = tryAction(
    renameCollection,
    RENAME_ERROR_MESSAGE
);
const updateCollectionPrioritySafely = tryAction(
    updateCollectionPriority,
    UPDATE_PRIORITY_ERROR_MESSAGE
);
const disableCollectionShareSafely = tryAction(
    disableCollectionShare,
    DISABLE_COLLECTION_SHARE_ERROR_MESSAGE
);
const shareCollectionPubliclySafely = tryAction(
    shareCollectionPublicly,
    SHARE_COLLECTION_ERROR_MESSAGE,
    (input) => ({ collectionId: input.collectionId })
);

const { useStore: useCollectionsListStore, getState: getCollectionsListState } =
    createStore({
        createItemId: null as string | null,
        favoriteCollectionIds: storage<string[]>([], {
            storageKey: COLLECTIONS_LIST_FAVORITE_IDS_STORAGE_KEY,
        }),
        isCollectionsListOpen: storage(false, {
            storageKey: COLLECTIONS_LIST_OPEN_STORAGE_KEY,
        }),
        isCreateOpen: false,
        isFavoritesListOpen: storage(true, {
            storageKey: COLLECTIONS_FAVORITES_LIST_OPEN_STORAGE_KEY,
        }),
        sortField: storage<CollectionSortField>("priority", {
            storageKey: COLLECTIONS_LIST_SORT_FIELD_STORAGE_KEY,
        }),
        status: null as CollectionStatus | null,
        textMatchQuery: storage("", {
            storageKey: COLLECTIONS_LIST_TEXT_MATCH_QUERY_STORAGE_KEY,
        }),
        view: storage<CollectionView>("show-all", {
            storageKey: COLLECTIONS_LIST_VIEW_STORAGE_KEY,
        }),
    });

const CollectionsContext = React.createContext<CollectionsContext | null>(null);

export function useCollectionsContext(): CollectionsContext {
    const context = React.use(CollectionsContext);
    if (!context) {
        throw new Error(
            "Collections compound components must be used within CollectionsProvider."
        );
    }
    return context;
}

const CollectionsListStateContext =
    React.createContext<CollectionsListStateContext | null>(null);

function useCollectionsListStateContext(): CollectionsListStateContext {
    const context = React.use(CollectionsListStateContext);
    if (!context) {
        throw new Error(
            "CollectionsListState compound components must be used within CollectionsListProvider."
        );
    }
    return context;
}

const CollectionsListActionsContext =
    React.createContext<CollectionsListActionsContext | null>(null);

function useCollectionsListActionsContext(): CollectionsListActionsContext {
    const context = React.use(CollectionsListActionsContext);
    if (!context) {
        throw new Error(
            "CollectionsListActions compound components must be used within CollectionsListProvider."
        );
    }
    return context;
}

const CollectionsListHoverContext =
    React.createContext<CollectionsListHoverContext | null>(null);

function useCollectionsListHoverContext(): CollectionsListHoverContext {
    const context = React.use(CollectionsListHoverContext);
    if (!context) {
        throw new Error(
            "CollectionsListHover compound components must be used within CollectionsListProvider."
        );
    }
    return context;
}

const CollectionsListItemContext =
    React.createContext<CollectionsListItemContext | null>(null);

function useCollectionsListItemContext(): CollectionsListItemContext {
    const context = React.use(CollectionsListItemContext);
    if (!context) {
        throw new Error(
            "CollectionsListItem compound components must be used within CollectionsListItem."
        );
    }
    return context;
}

const CollectionsListSuggestionsItemContext =
    React.createContext<CollectionsListSuggestionsItemContext | null>(null);

function useCollectionsListSuggestionsItemContext(): CollectionsListSuggestionsItemContext {
    const context = React.use(CollectionsListSuggestionsItemContext);
    if (!context) {
        throw new Error(
            "CollectionsListSuggestionsItem compound components must be used within CollectionsListSuggestionsItem."
        );
    }
    return context;
}

const CollectionsPendingActionsContext =
    React.createContext<CollectionsPendingActionsContext | null>(null);

function useCollectionsPendingActionsContext(): CollectionsPendingActionsContext {
    const context = React.use(CollectionsPendingActionsContext);
    if (!context) {
        throw new Error(
            "CollectionsPendingActions compound components must be used within CollectionsProvider."
        );
    }
    return context;
}

interface CollectionActionRunInput {
    accessAction?: CollectionAccessAction;
    action: CollectionAction;
    collection: LibraryCollectionSummary;
    run: () => Promise<void>;
}

function useCollectionActionRunner() {
    const { claimCollectionAction } = useCollectionsPendingActionsContext();
    const { dismissStatus } = useCollectionStatus();
    const ensureAccess = useCollectionAccessGate();
    const [, startTransition] = React.useTransition();

    const runCollectionAction = useStableCallback(
        ({
            accessAction,
            action,
            collection,
            run,
        }: CollectionActionRunInput) => {
            if (accessAction && !ensureAccess(collection, accessAction)) {
                return;
            }
            const releaseAction = claimCollectionAction(action, collection.id);
            if (!releaseAction) {
                return;
            }
            dismissStatus();
            startTransition(async () => {
                try {
                    await run();
                } finally {
                    releaseAction();
                }
            });
        }
    );

    return { runCollectionAction };
}

function useCollectionStatus() {
    const { setStatus, status } = useCollectionsListStore();

    const showError = useStableCallback((message: string) => {
        setStatus({ message, tone: "error" });
    });

    const showSuccess = useStableCallback((message: string) => {
        setStatus({ message, tone: "success" });
    });

    const dismissStatus = useStableCallback(() => {
        setStatus(null);
    });

    return { dismissStatus, showError, showSuccess, status };
}

interface UseSubmissionDialogProps {
    onClose: () => void;
    // Only passed when pending state must be read outside this hook, e.g.
    // the create dialog shares it with the mod+n shortcut handler.
    submissionPendingRef?: React.RefObject<boolean>;
}

function useSubmissionDialog({
    onClose,
    submissionPendingRef,
}: UseSubmissionDialogProps) {
    const [isSubmitting, startTransition] = React.useTransition();
    const internalPendingRef = React.useRef(false);
    const pendingRef = submissionPendingRef ?? internalPendingRef;

    const handleOpenChange = useStableCallback((nextOpen: boolean) => {
        if (!(nextOpen || pendingRef.current)) {
            onClose();
        }
    });

    const runSubmission = useStableCallback((run: () => Promise<void>) => {
        if (pendingRef.current) {
            return;
        }
        pendingRef.current = true;
        startTransition(async () => {
            try {
                await run();
            } finally {
                pendingRef.current = false;
            }
        });
    });

    return { handleOpenChange, isSubmitting, runSubmission };
}

export function useSmartCollectionsToggle() {
    const { showError } = useCollectionStatus();
    const { disabled, isLoading, mutate } = useSmartCollectionsPreference();
    const isEnabled = typeof disabled === "undefined" ? undefined : !disabled;

    const setEnabled = useStableCallback(async (enabled: boolean) => {
        try {
            await mutate(
                async () => {
                    const result = await setSmartCollectionsPreference({
                        enabled,
                    });
                    if (result.status !== ACTION_STATUS.UPDATED) {
                        throw new Error(result.message);
                    }
                    return { disabled: !enabled };
                },
                {
                    optimisticData: { disabled: !enabled },
                    rollbackOnError: true,
                }
            );
        } catch (error) {
            log.error(
                `Failed to ${enabled ? "enable" : "disable"} smart collections`,
                { error }
            );
            showError(
                enabled
                    ? ENABLE_SMART_COLLECTIONS_ERROR_MESSAGE
                    : DISABLE_SMART_COLLECTIONS_ERROR_MESSAGE
            );
        }
    });

    const enable = useStableCallback(async () => {
        if (isLoading || isEnabled) {
            return;
        }
        await setEnabled(true);
    });

    return { enable, isEnabled, isLoading, setEnabled };
}

export function useCollectionAccessGate() {
    const { itemsByCollectionId } = useItemsContext();
    const { hasAccess } = useSubscriptionAccess();
    const { showError } = useCollectionStatus();

    return useStableCallback(
        (
            collection: LibraryCollectionSummary,
            action: CollectionAccessAction
        ): boolean => {
            const visibleItemCount =
                itemsByCollectionId.get(collection.id)?.length ?? 0;
            const isHidden =
                !hasAccess && visibleItemCount < collection.itemCount;

            if (isHidden) {
                showError(
                    COLLECTION_ACCESS_UPGRADE_MESSAGE[action](collection.name)
                );
                return false;
            }
            return true;
        }
    );
}

function useCopyWithFeedback() {
    const { copyToClipboard } = useCopyToClipboard();
    const { showError, showSuccess } = useCollectionStatus();

    return useStableCallback(
        async (text: string, successMessage: string, errorMessage: string) => {
            if (await copyToClipboard(text)) {
                showSuccess(successMessage);
            } else {
                showError(errorMessage);
            }
        }
    );
}

function useToggleCollectionFavorite() {
    const { favoriteCollectionIds, setFavoriteCollectionIds } =
        useCollectionsListStore();
    const { showSuccess } = useCollectionStatus();

    const favoriteCollectionIdSet = new Set(favoriteCollectionIds);

    const toggleFavorite = useStableCallback(
        (collection: LibraryCollectionSummary) => {
            const isNowFavorite = !favoriteCollectionIdSet.has(collection.id);
            setFavoriteCollectionIds((current) =>
                toggleValue(current, collection.id)
            );
            showSuccess(
                isNowFavorite
                    ? `${collection.name} added to Favorites.`
                    : `${collection.name} removed from Favorites.`
            );
        }
    );

    return { favoriteCollectionIdSet, toggleFavorite };
}

function useFavoriteCollections() {
    const { collectionSummaries } = useCollectionsContext();
    const { favoriteCollectionIds } = useCollectionsListStore();

    return getFavoriteCollections(collectionSummaries, favoriteCollectionIds);
}

function useCollectionDialogRequests() {
    const { dismissStatus } = useCollectionStatus();
    const { onCloseCreate, requestCreate } = useCollectionsContext();
    const createSubmissionPendingRef = React.useRef(false);

    const [pendingRename, setPendingRename] =
        React.useState<LibraryCollectionSummary | null>(null);
    const [pendingDelete, setPendingDelete] =
        React.useState<LibraryCollectionSummary | null>(null);
    const [pendingSuggestion, setPendingSuggestion] =
        React.useState<CollectionTemplateOption | null>(null);

    const openCreateDialog = useStableCallback((itemId?: string) => {
        dismissStatus();
        requestCreate(itemId);
    });

    const requestDelete = useStableCallback(
        (collection: LibraryCollectionSummary) => {
            dismissStatus();
            setPendingDelete(collection);
        }
    );

    const requestRename = useStableCallback(
        (collection: LibraryCollectionSummary) => {
            dismissStatus();
            setPendingRename(collection);
        }
    );

    const requestCreateFromSuggestion = useStableCallback(
        (suggestion: CollectionTemplateOption) => {
            dismissStatus();
            setPendingSuggestion(suggestion);
        }
    );

    const closePendingDelete = useStableCallback(() => {
        setPendingDelete(null);
    });

    const closePendingRename = useStableCallback(() => {
        setPendingRename(null);
    });

    const closePendingSuggestion = useStableCallback(() => {
        setPendingSuggestion(null);
    });

    const handleCreateShortcutPress = useStableCallback(() => {
        if (getCollectionsListState().isCreateOpen) {
            if (createSubmissionPendingRef.current) {
                return;
            }
            onCloseCreate();
            return;
        }
        openCreateDialog();
    });

    useHotkeys("mod+n", handleCreateShortcutPress, {
        description: "Create a new collection",
        preventDefault: true,
    });

    return {
        closePendingDelete,
        closePendingRename,
        closePendingSuggestion,
        createSubmissionPendingRef,
        onCloseCreate,
        openCreateDialog,
        pendingDelete,
        pendingRename,
        pendingSuggestion,
        requestCreateFromSuggestion,
        requestDelete,
        requestRename,
    };
}

function useCollectionRowActions() {
    const { collections, syncCollectionCreated, syncCollectionPriority } =
        useCollectionsContext();
    const { claimCollectionAction } = useCollectionsPendingActionsContext();
    const { itemsByCollectionId } = useItemsContext();
    const { dismissStatus, showError, showSuccess } = useCollectionStatus();
    const ensureAccess = useCollectionAccessGate();
    const copyWithFeedback = useCopyWithFeedback();
    const [, startTransition] = React.useTransition();

    const [pendingPriorityComboboxOpen, setPendingPriorityComboboxOpen] =
        React.useState<PriorityComboboxOpenTarget | null>(null);

    const getCollectionItems = (collectionId: string) =>
        itemsByCollectionId.get(collectionId) ?? [];

    const getAccessibleItemUrls = (
        collection: LibraryCollectionSummary,
        action: CollectionAccessAction
    ): string[] | null => {
        if (!ensureAccess(collection, action)) {
            return null;
        }
        const urls = getItemUrls(getCollectionItems(collection.id));
        if (urls.length === 0) {
            showError(EMPTY_LINKS_ERROR_MESSAGE);
            return null;
        }
        return urls;
    };

    const onCopyLinks = useStableCallback(
        async (collection: LibraryCollectionSummary) => {
            const urls = getAccessibleItemUrls(collection, "copy");
            if (!urls) {
                return;
            }

            await copyWithFeedback(
                urls.join("\n"),
                `Links from ${collection.name} copied to the clipboard.`,
                COPY_LINKS_ERROR_MESSAGE
            );
        }
    );

    const onCopyTitle = useStableCallback(
        async (collection: LibraryCollectionSummary) => {
            await copyWithFeedback(
                collection.name,
                `${collection.name} title copied to the clipboard.`,
                COPY_TITLE_ERROR_MESSAGE
            );
        }
    );

    const onOpenLinks = useStableCallback(
        (collection: LibraryCollectionSummary) => {
            const urls = getAccessibleItemUrls(collection, "open");
            if (!urls) {
                return;
            }

            showSuccess(
                `Opening ${urls.length} link${urls.length === 1 ? "" : "s"} from ${collection.name}.`
            );

            for (const url of urls) {
                openExternalUrl(url);
            }
        }
    );

    const onExportCsv = useStableCallback(
        (collection: LibraryCollectionSummary) => {
            if (!ensureAccess(collection, "export")) {
                return;
            }

            const items = getCollectionItems(collection.id);
            if (items.length === 0) {
                showError(EMPTY_ITEMS_ERROR_MESSAGE);
                return;
            }

            startTransition(async () => {
                try {
                    const { blob, name } = buildArtifactCsvExport(
                        "Collection",
                        collection.name,
                        items
                    );
                    await saveFile(blob, {
                        description: "CSV file",
                        extension: "csv",
                        name,
                    });
                    showSuccess(`${collection.name} exported as CSV.`);
                } catch (error) {
                    if (
                        error instanceof DOMException &&
                        error.name === "AbortError"
                    ) {
                        return;
                    }
                    log.error("Failed to export collection as CSV", {
                        collectionId: collection.id,
                        error,
                    });
                    showError(EXPORT_CSV_ERROR_MESSAGE);
                }
            });
        }
    );

    const onUpdatePriority = useStableCallback(
        async (collectionId: string, priority: CollectionPriority) => {
            const previous = collections.find(
                (c) => c.id === collectionId
            )?.priority;

            if (!previous || previous === priority) {
                return;
            }

            const releaseAction = claimCollectionAction(
                "priority",
                collectionId
            );
            if (!releaseAction) {
                return;
            }

            syncCollectionPriority(collectionId, priority);

            try {
                const result = await updateCollectionPrioritySafely({
                    collectionId,
                    priority,
                });

                if (result.status === ACTION_STATUS.UPDATED) {
                    syncCollectionPriority(
                        result.collection.id,
                        result.collection.priority
                    );
                } else {
                    syncCollectionPriority(collectionId, previous);
                    showError(result.message);
                }
            } finally {
                releaseAction();
            }
        }
    );

    const onDuplicate = useStableCallback(
        (collection: LibraryCollectionSummary) => {
            dismissStatus();

            startTransition(async () => {
                const result = await duplicateCollectionSafely({
                    collectionId: collection.id,
                });

                if (result.status !== ACTION_STATUS.CREATED) {
                    showError(result.message);
                    return;
                }

                syncCollectionCreated({
                    assignedItemIds: result.assignedItemIds,
                    collection: result.collection,
                });
                showSuccess(
                    `${collection.name} copied as ${result.collection.name}.`
                );
            });
        }
    );

    return {
        onCopyLinks,
        onCopyTitle,
        onDuplicate,
        onExportCsv,
        onOpenLinks,
        onUpdatePriority,
        pendingPriorityComboboxOpen,
        setPendingPriorityComboboxOpen,
    };
}

function getItemUrls(items: ArtifactWithCollections[]): string[] {
    return items.flatMap((item) => {
        const url = normalizeURL(item.url);
        return isHttpUrl(url) ? [url] : [];
    });
}

function useCollectionPanelHotkeys() {
    const { setIsCollectionsListOpen, setIsFavoritesListOpen } =
        useCollectionsListStore();

    const handleCollectionsListShortcutPress = useStableCallback(() => {
        setIsCollectionsListOpen((current) => !current);
    });

    const handleFavoritesListShortcutPress = useStableCallback(() => {
        setIsFavoritesListOpen((current) => !current);
    });

    useHotkeys("shift+mod+c", handleCollectionsListShortcutPress, {
        description: "Toggle collections panel",
        preventDefault: true,
    });

    useHotkeys("shift+mod+f", handleFavoritesListShortcutPress, {
        description: "Toggle favorites panel",
        preventDefault: true,
    });
}

interface UseCollectionHoverHotkeysProps {
    hoveredCollectionTargetRef: React.RefObject<HoveredCollectionTarget | null>;
    onCopyLinks: (collection: LibraryCollectionSummary) => Promise<void>;
    onSetPriorityComboboxOpen: React.Dispatch<
        React.SetStateAction<PriorityComboboxOpenTarget | null>
    >;
    onUpdatePriority: (
        collectionId: string,
        priority: CollectionPriority
    ) => Promise<void>;
    requestDelete: (collection: LibraryCollectionSummary) => void;
    requestRename: (collection: LibraryCollectionSummary) => void;
}

function useCollectionHoverHotkeys({
    hoveredCollectionTargetRef,
    onCopyLinks,
    onSetPriorityComboboxOpen,
    onUpdatePriority,
    requestDelete,
    requestRename,
}: UseCollectionHoverHotkeysProps) {
    const { toggleFavorite } = useToggleCollectionFavorite();
    const { collections } = useCollectionsContext();
    const hoverHotkeySurface = useHoverHotkeySurface();

    const resolveHoveredCollection = useStableCallback(() => {
        if (!hoverHotkeySurface.isOwnedBy(HOVER_HOTKEY_REGIONS.collections)) {
            return null;
        }
        const hoveredCollectionId =
            hoveredCollectionTargetRef.current?.collectionId;
        if (!hoveredCollectionId) {
            return null;
        }
        return (
            collections.find(
                (collection) => collection.id === hoveredCollectionId
            ) ?? null
        );
    });

    const handleRename = useStableCallback((event: KeyboardEvent) => {
        const target = resolveHoveredCollection();
        if (target) {
            event.preventDefault();
            requestRename(target);
        }
    });

    const handleDelete = useStableCallback((event: KeyboardEvent) => {
        const target = resolveHoveredCollection();
        if (target) {
            event.preventDefault();
            requestDelete(target);
        }
    });

    const handleCopyLinks = useStableCallback((event: KeyboardEvent) => {
        const target = resolveHoveredCollection();
        if (target && target.itemCount > 0) {
            event.preventDefault();
            onCopyLinks(target);
        }
    });

    const handleFavorite = useStableCallback((event: KeyboardEvent) => {
        const target = resolveHoveredCollection();
        if (target) {
            event.preventDefault();
            toggleFavorite(target);
        }
    });

    const handleArchiveToggle = useStableCallback((event: KeyboardEvent) => {
        const target = resolveHoveredCollection();
        if (target) {
            event.preventDefault();
            onUpdatePriority(
                target.id,
                getToggledArchivePriority(target.priority)
            );
        }
    });

    const handleSetPriority = useStableCallback((event: KeyboardEvent) => {
        const hoveredTarget = hoveredCollectionTargetRef.current;
        if (!hoveredTarget) {
            return;
        }
        const target = resolveHoveredCollection();
        if (!target || target.id !== hoveredTarget.collectionId) {
            return;
        }
        event.preventDefault();
        onSetPriorityComboboxOpen({
            collectionId: target.id,
            source: hoveredTarget.source,
        });
    });

    useHotkeys("alt+e", handleRename, {
        description: "Rename hovered collection",
    });

    useHotkeys(["delete", "backspace"], handleDelete, {
        description: "Delete hovered collection",
    });

    useHotkeys("c", handleCopyLinks, {
        description: "Copy links from hovered collection",
    });

    useHotkeys("alt+f", handleFavorite, {
        description: "Favorite hovered collection",
    });

    useHotkeys("shift+mod+a", handleArchiveToggle, {
        description: "Archive or unarchive hovered collection",
    });

    useHotkeys("p", handleSetPriority, {
        description: "Set priority for hovered collection",
    });
}

interface UseCollectionPreviewPlaybackProps {
    isCycling: boolean;
    shouldLoad: boolean;
    thumbnails: string[];
}

function useCollectionPreviewPlayback({
    isCycling,
    shouldLoad,
    thumbnails,
}: UseCollectionPreviewPlaybackProps) {
    const prefersReducedMotion = useReducedMotion();
    const thumbnailsKey = shouldLoad ? thumbnails.join("\0") : "";
    const timeout = useTimeout();

    const [aspectsBySrc, setAspectsBySrc] = React.useState<
        Record<string, number>
    >({});
    const [activeSrc, setActiveSrc] = React.useState<string | null>(null);

    const readySlides = thumbnails.flatMap((url) => {
        const aspectRatio = aspectsBySrc[url];
        return aspectRatio === undefined ? [] : [{ aspectRatio, src: url }];
    });
    const readySlidesRef = useValueAsRef(readySlides);

    const prevShouldLoad = usePreviousValue(shouldLoad);

    if (shouldLoad !== prevShouldLoad && !shouldLoad) {
        setActiveSrc(null);
    }

    React.useEffect(() => {
        if (thumbnailsKey.length === 0) {
            return;
        }

        let cancelled = false;
        const urls = thumbnailsKey.split("\0");

        async function preloadAspect(url: string) {
            const aspectRatio = await preloadImageAspect(url);
            if (cancelled || aspectRatio === null) {
                return;
            }
            setAspectsBySrc((previous) =>
                previous[url] === undefined
                    ? { ...previous, [url]: aspectRatio }
                    : previous
            );
        }

        for (const url of urls) {
            preloadAspect(url);
        }

        return () => {
            cancelled = true;
        };
    }, [thumbnailsKey]);

    const activeSlide = resolveActivePreviewSlide(readySlides, activeSrc);
    if (activeSlide !== null && !Object.is(activeSlide.src, activeSrc)) {
        setActiveSrc(activeSlide.src);
    }

    const shouldCycle =
        isCycling && readySlides.length > 1 && prefersReducedMotion !== true;

    React.useEffect(() => {
        if (!shouldCycle) {
            timeout.clear();
            return;
        }

        const scheduleNext = () => {
            timeout.start(PREVIEW_SLIDE_INTERVAL_MS, () => {
                setActiveSrc((currentSrc) =>
                    nextPreviewSlideSrc(readySlidesRef.current, currentSrc)
                );
                scheduleNext();
            });
        };
        scheduleNext();

        return () => {
            timeout.clear();
        };
    }, [shouldCycle, timeout, readySlidesRef]);

    const reportSlideError = useStableCallback((src: string) => {
        setAspectsBySrc((previous) => {
            if (previous[src] === undefined) {
                return previous;
            }
            const next = { ...previous };
            delete next[src];
            return next;
        });
        setActiveSrc((currentSrc) => (currentSrc === src ? null : currentSrc));
    });

    return { activeSlide, reportSlideError };
}

function resolveActivePreviewSlide(
    readySlides: ReadyPreviewSlide[],
    activeSrc: string | null
): ReadyPreviewSlide | null {
    if (activeSrc !== null) {
        const match = readySlides.find((slide) => slide.src === activeSrc);
        if (match) {
            return match;
        }
    }
    return readySlides[0] ?? null;
}

function nextPreviewSlideSrc(
    readySlides: ReadyPreviewSlide[],
    activeSrc: string | null
): string | null {
    const [first] = readySlides;
    if (!first) {
        return null;
    }
    if (readySlides.length === 1) {
        return first.src;
    }
    const currentIndex = readySlides.findIndex(
        (slide) => slide.src === activeSrc
    );
    const nextIndex =
        currentIndex < 0 ? 0 : (currentIndex + 1) % readySlides.length;
    return readySlides[nextIndex]?.src ?? first.src;
}

function useFailedImageSrc(src: string | undefined) {
    const [failedSrc, setFailedSrc] = React.useState<string | null>(null);

    const handleError = useStableCallback(() => {
        if (src) {
            setFailedSrc(src);
        }
    });

    return { handleError, hasFailed: failedSrc === src };
}

interface UseInternalCollectionsStateProps {
    initialCollections: LibraryCollectionSummary[];
}

function useInternalCollectionsState({
    initialCollections,
}: UseInternalCollectionsStateProps) {
    const { sortField, textMatchQuery, view } = useCollectionsListStore();

    const [collections, setCollections] = React.useState<
        LibraryCollectionSummary[]
    >(() => initialCollections);

    const [selectedCollectionIds, setSelectedCollectionIds] = useQueryState(
        "collection",
        parseAsArrayOf(parseAsString).withDefault([])
    );

    const collectionSummaries = sortCollectionSummaries(
        getVisibleCollections(collections, view),
        sortField,
        sortField === "text-match" ? textMatchQuery : ""
    );

    const validCollectionIds = new Set(
        collections.map((collection) => collection.id)
    );
    const validSelectedCollectionIds = selectedCollectionIds.filter((id) =>
        validCollectionIds.has(id)
    );
    const selectedCollectionIdSet = new Set(validSelectedCollectionIds);

    const onClearCollectionFilters = useStableCallback(() => {
        setSelectedCollectionIds([]);
    });

    const onSelectCollection = useStableCallback((id: string) => {
        setSelectedCollectionIds((current) =>
            toggleValue(
                current.filter((activeId) => validCollectionIds.has(activeId)),
                id
            )
        );
    });

    const mergeCollectionSummariesState = useStableCallback(
        (nextCollections: LibraryCollectionSummary[]) => {
            setCollections((current) =>
                mergeCollectionSummaries(current, nextCollections)
            );
        }
    );

    const syncCollectionItemStats = useStableCallback(
        (itemStats: LibraryCollectionItemStats[]) => {
            if (itemStats.length === 0) {
                return;
            }

            const statsById = keyBy(itemStats, (stats) => stats.id);
            setCollections((current) =>
                current.map((collection) => {
                    const stats = statsById.get(collection.id);
                    if (!stats) {
                        return collection;
                    }
                    return {
                        ...collection,
                        hosts: stats.hosts,
                        itemCount: stats.itemCount,
                        updatedAt: new Date(
                            Math.max(
                                stats.updatedAt.getTime(),
                                collection.updatedAt.getTime()
                            )
                        ),
                    };
                })
            );
        }
    );

    const replaceCollections = useStableCallback(
        (nextCollections: LibraryCollectionSummary[]) => {
            setCollections(sortCollections(nextCollections));
            const nextCollectionIdSet = new Set(
                nextCollections.map((collection) => collection.id)
            );
            setSelectedCollectionIds((current) =>
                current.filter((id) => nextCollectionIdSet.has(id))
            );
        }
    );

    const syncCollectionName = useStableCallback((id: string, name: string) => {
        setCollections((current) => replaceCollectionName(current, id, name));
    });

    const syncCollectionPriority = useStableCallback(
        (id: string, priority: CollectionPriority) => {
            setCollections((current) =>
                replaceCollectionPriority(current, id, priority)
            );
        }
    );

    const syncCollectionShare = useStableCallback(
        (next: CollectionShareState) => {
            setCollections((current) =>
                replaceCollectionShareState(current, next)
            );
        }
    );

    const syncCollectionDeleted = useStableCallback((collectionId: string) => {
        setCollections((current) =>
            current.filter((collection) => collection.id !== collectionId)
        );
        setSelectedCollectionIds((current) =>
            removeValue(current, collectionId)
        );
    });

    return {
        collectionSummaries,
        collections,
        mergeCollectionSummaries: mergeCollectionSummariesState,
        onClearCollectionFilters,
        onSelectCollection,
        replaceCollections,
        selectedCollectionIdSet,
        selectedCollectionIds: validSelectedCollectionIds,
        syncCollectionDeleted,
        syncCollectionItemStats,
        syncCollectionName,
        syncCollectionPriority,
        syncCollectionShare,
    };
}

function sortCollectionSummaries<T extends SortableCollectionSummary>(
    collections: readonly T[],
    sortField: CollectionSortField,
    query = ""
): T[] {
    if (sortField !== "text-match") {
        return collections.toSorted(SUMMARY_SORTERS[sortField]);
    }
    const normalizedQuery = query.trim().toLowerCase();
    if (normalizedQuery.length === 0) {
        return collections.toSorted(compareNames);
    }

    const ranked = rankCollectionsByText(collections, normalizedQuery, "all");
    return ranked.map(({ collection }) => collection);
}

function rankCollectionsByText<T extends SortableCollectionSummary>(
    collections: readonly T[],
    normalizedQuery: string,
    scope: "all" | "matches"
) {
    const ranked: { collection: T; score: number }[] = [];

    for (const collection of collections) {
        const score = getTextMatchScore(
            collection.name.trim().toLowerCase(),
            normalizedQuery
        );
        if (scope === "all" || score > 0) {
            ranked.push({ collection, score });
        }
    }

    return ranked.sort(
        (a, b) => b.score - a.score || compareNames(a.collection, b.collection)
    );
}

function getVisibleCollections(
    collections: LibraryCollectionSummary[],
    view: CollectionView
): LibraryCollectionSummary[] {
    if (view === "exclude-archives") {
        return collections.filter(
            (collection) => collection.priority !== "archive"
        );
    }
    if (view === "show-shared-only") {
        return collections.filter(isCollectionPubliclyShared);
    }
    return collections;
}

function mergeCollectionSummaries(
    collections: LibraryCollectionSummary[],
    nextCollections: LibraryCollectionSummary[]
): LibraryCollectionSummary[] {
    if (nextCollections.length === 0) {
        return collections;
    }
    return sortCollections(mergeById(collections, nextCollections));
}

function useCreateDialogState() {
    const { setCreateItemId, setIsCreateOpen } = useCollectionsListStore();

    const requestCreate = useStableCallback((itemId?: string) => {
        setCreateItemId(itemId ?? null);
        setIsCreateOpen(true);
    });

    const onCloseCreate = useStableCallback(() => {
        setIsCreateOpen(false);
        setCreateItemId(null);
    });

    return { onCloseCreate, requestCreate };
}

function compareCreatedAt<
    T extends Pick<SortableCollectionSummary, "createdAt" | "name">,
>(a: T, b: T) {
    const diff = b.createdAt.getTime() - a.createdAt.getTime();
    return diff === 0 ? compareNames(a, b) : diff;
}

function compareUpdatedAt<
    T extends Pick<SortableCollectionSummary, "name" | "updatedAt">,
>(a: T, b: T) {
    const diff = b.updatedAt.getTime() - a.updatedAt.getTime();
    return diff === 0 ? compareNames(a, b) : diff;
}

function compareItemCount<
    T extends Pick<SortableCollectionSummary, "itemCount" | "name">,
>(a: T, b: T) {
    const diff = b.itemCount - a.itemCount;
    return diff === 0 ? compareNames(a, b) : diff;
}

export function reconcileCollectionTags(
    collections: readonly LibraryCollectionSummary[],
    tags: readonly LibraryCollectionTag[]
): LibraryCollectionTag[] {
    const collectionById = keyBy(collections, (collection) => collection.id);

    return tags.flatMap((tag) => {
        const collection = collectionById.get(tag.id);
        return collection ? [toLibraryCollectionTag(collection)] : [];
    });
}

export function replaceMultipleItemCollections(
    items: ArtifactWithCollections[],
    itemCollections: Array<{
        collections: LibraryCollectionTag[];
        itemId: string;
    }>
): ArtifactWithCollections[] {
    if (itemCollections.length === 0) {
        return items;
    }

    const collectionsByItemId = keyBy(itemCollections, (entry) => entry.itemId);

    return items.map((item) => {
        const nextCollections = collectionsByItemId.get(item.id)?.collections;
        return nextCollections === undefined
            ? item
            : { ...item, collections: nextCollections };
    });
}

function getToggledArchivePriority(
    priority: CollectionPriority
): CollectionPriority {
    return priority === "archive" ? "none" : "archive";
}

function compareNames<T extends Pick<SortableCollectionSummary, "name">>(
    a: T,
    b: T
) {
    return NAME_COLLATOR.compare(a.name, b.name);
}

function comparePriorities<
    T extends Pick<SortableCollectionSummary, "name" | "priority">,
>(a: T, b: T) {
    const diff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    return diff === 0 ? compareNames(a, b) : diff;
}

export function sortCollections<
    T extends Pick<LibraryCollectionSummary, "name" | "priority">,
>(collections: readonly T[]): T[] {
    return collections.toSorted(comparePriorities);
}

function patchCollection<T extends LibraryCollectionTag>(
    collections: T[],
    id: string,
    patch: Partial<Pick<T, keyof LibraryCollectionTag>>
): T[] {
    const index = collections.findIndex((collection) => collection.id === id);
    const current = collections[index];
    if (current === undefined) {
        return collections;
    }

    const next = { ...current, ...patch };
    const hasChanges = (
        Object.keys(patch) as Array<keyof LibraryCollectionTag>
    ).some((key) => current[key] !== next[key]);

    if (!hasChanges) {
        return collections;
    }

    return collections.map((collection, collectionIndex) =>
        collectionIndex === index ? next : collection
    );
}

function replaceCollectionShareState<T extends LibraryCollectionTag>(
    collections: T[],
    next: CollectionShareState
): T[] {
    return patchCollection(collections, next.id, {
        sharedAt: next.sharedAt,
        shareId: next.shareId,
        updatedAt: next.updatedAt,
    });
}

function replaceCollectionName<T extends LibraryCollectionTag>(
    collections: T[],
    id: string,
    name: string
): T[] {
    const nextCollections = patchCollection(collections, id, { name });
    return nextCollections === collections
        ? collections
        : sortCollections(nextCollections);
}

function replaceCollectionPriority<T extends LibraryCollectionTag>(
    collections: T[],
    id: string,
    priority: CollectionPriority
): T[] {
    const nextCollections = patchCollection(collections, id, { priority });
    return nextCollections === collections
        ? collections
        : sortCollections(nextCollections);
}

function getFavoriteCollections(
    collectionSummaries: LibraryCollectionSummary[],
    favoriteCollectionIds: readonly string[]
): LibraryCollectionSummary[] {
    if (favoriteCollectionIds.length === 0) {
        return [];
    }
    const favoriteCollectionIdSet = new Set(favoriteCollectionIds);
    return collectionSummaries.filter((collection) =>
        favoriteCollectionIdSet.has(collection.id)
    );
}

async function createCollectionAndSync({
    assignToItemId,
    description,
    name,
    syncCollectionCreated,
}: CreateCollectionAndSyncInput): Promise<CollectionCreateResult> {
    const result = await createCollectionSafely({
        assignToItemId,
        description,
        name,
    });

    if (result.status !== ACTION_STATUS.CREATED) {
        return result;
    }

    syncCollectionCreated({
        assignedItemIds: result.assignedItemId ? [result.assignedItemId] : [],
        collection: result.collection,
    });
    return result;
}

async function refreshCollectionSuggestions(
    mutateSuggestions: () => Promise<unknown>,
    errorMessage: string
): Promise<void> {
    try {
        await mutateSuggestions();
    } catch (error) {
        log.error(errorMessage, { error });
    }
}

function getPriorityOption(priority: CollectionPriority): PriorityOption {
    return PRIORITY_BY_VALUE.get(priority) ?? DEFAULT_PRIORITY;
}

function getCollectionItemStyle(
    name: string,
    isSelected: boolean
): CollectionItemStyle {
    const hexColor = getHexColorFromName(name);
    const baseMix = `color-mix(in srgb, ${hexColor} ${isSelected ? 20 : 10}%, transparent)`;

    return {
        "--accent-color": `color-mix(in srgb, ${hexColor}, light-dark(black, white) 20%)`,
        "--collection-background": isSelected
            ? `color-mix(in srgb, ${baseMix}, light-dark(white, black) 2%)`
            : `color-mix(in srgb, ${baseMix}, light-dark(black, white) 2%)`,
        "--text-muted-color": `color-mix(in srgb, ${hexColor} 28%, light-dark(black, white) 22%)`,
    };
}

function toCollectionsListComboboxValue(
    option: { icon: React.ElementType; label: string },
    current: CollectionsListComboboxValue,
    overrides: Partial<
        Pick<CollectionsListComboboxValue, "sortField" | "sortQuery" | "view">
    > = {}
): CollectionsListComboboxValue {
    return {
        icon: option.icon,
        label: option.label,
        sortField: overrides.sortField ?? current.sortField,
        sortQuery: overrides.sortQuery ?? current.sortQuery,
        view: overrides.view ?? current.view,
    };
}

function getComboboxCollectionsSortingGroups(
    inputValue: string,
    currentValue: CollectionsListComboboxValue,
    collections: LibraryCollectionSummary[]
): CollectionsListComboboxGroupData[] {
    const query = inputValue.trim();
    const normalizedQuery = query.toLowerCase();

    const matchingSortOptions = SORT_OPTIONS.filter((option) =>
        option.label.toLowerCase().includes(normalizedQuery)
    );

    let textMatchItem: CollectionsListComboboxValue | null = null;

    if (
        currentValue.sortField === "text-match" &&
        currentValue.sortQuery.length > 0 &&
        currentValue.sortQuery.toLowerCase().includes(normalizedQuery)
    ) {
        textMatchItem = toCollectionsListComboboxValue(
            {
                icon: ListFilter,
                label: `\u201c${currentValue.sortQuery}\u201d`,
            },
            currentValue,
            { sortField: "text-match" }
        );
    } else if (normalizedQuery.length > 0) {
        textMatchItem = toCollectionsListComboboxValue(
            { icon: ListFilter, label: `\u201c${query}\u201d` },
            currentValue,
            { sortField: "text-match", sortQuery: query }
        );
    }

    const groups: CollectionsListComboboxGroupData[] = [];

    if (matchingSortOptions.length > 0) {
        groups.push({
            group: "sort",
            items: matchingSortOptions.map((option) =>
                toCollectionsListComboboxValue(option, currentValue, {
                    sortField: option.value,
                })
            ),
            label: "Sort",
        });
    }

    if (textMatchItem) {
        groups.push({
            group: "text-match",
            items: [textMatchItem],
            label: "Search",
        });
    }

    const matchingViewOptions = VIEW_OPTIONS.filter((option) =>
        option.label.toLowerCase().includes(normalizedQuery)
    );

    if (matchingViewOptions.length > 0) {
        groups.push({
            group: "view",
            items: matchingViewOptions.map((option) =>
                toCollectionsListComboboxValue(option, currentValue, {
                    view: option.value,
                })
            ),
        });
    }

    if (normalizedQuery.length === 0) {
        return groups;
    }

    const ranked = rankCollectionsByText(
        collections,
        normalizedQuery,
        "matches"
    );
    const matchingCollections = ranked.slice(0, MAX_MATCHING_COLLECTIONS);

    if (matchingCollections.length > 0) {
        groups.push({
            group: "collections",
            items: matchingCollections.map(({ collection }) =>
                toCollectionsListComboboxValue(
                    { icon: LibraryBig, label: collection.name },
                    currentValue,
                    {
                        sortField: "text-match",
                        sortQuery: collection.name,
                    }
                )
            ),
            label: "Matching collections",
        });
    }

    return groups;
}

function getCollectionsListComboboxOptionValue(
    value: CollectionsListComboboxValue
): string {
    return `${value.sortField}:${value.view}:${value.sortQuery}`;
}

function isCollectionsListComboboxValueEqual(
    item: CollectionsListComboboxValue,
    value: CollectionsListComboboxValue
): boolean {
    return (
        item.sortField === value.sortField &&
        item.view === value.view &&
        (item.sortField !== "text-match" || item.sortQuery === value.sortQuery)
    );
}

function formatFavoritesGroupSummary(
    collectionLabels: string[],
    individualItemCount: number
): string {
    if (collectionLabels.length === 0 && individualItemCount === 0) {
        return "";
    }
    if (collectionLabels.length === 0) {
        return individualItemCount === 1
            ? "1 item"
            : `${individualItemCount} items`;
    }
    if (individualItemCount === 0) {
        return LIST_FORMATTER.format(collectionLabels);
    }
    const moreLabel =
        individualItemCount === 1 ? "1 more" : `${individualItemCount} more`;
    return LIST_FORMATTER.format([...collectionLabels, moreLabel]);
}

function buildPrioritySummary(
    priorityCounts: Partial<Record<CollectionPriority, number>> | undefined
): PrioritySummaryItem[] {
    return PRIORITIES.flatMap((option) => {
        const optionCount = priorityCounts?.[option.value] ?? 0;
        return optionCount > 0 ? [{ ...option, count: optionCount }] : [];
    }).sort(
        (left, right) => PRIORITY_RANK[left.value] - PRIORITY_RANK[right.value]
    );
}

function appendCollection(
    items: ArtifactWithCollections[],
    itemIds: string[],
    collection: LibraryCollectionTag
): ArtifactWithCollections[] {
    const itemIdSet = new Set(itemIds);
    if (itemIdSet.size === 0) {
        return items;
    }

    return items.map((item) => {
        if (!itemIdSet.has(item.id)) {
            return item;
        }
        if (item.collections.some((entry) => entry.id === collection.id)) {
            return item;
        }
        return {
            ...item,
            collections: sortCollections([...item.collections, collection]),
        };
    });
}

function areCollectionTagListsEqual(
    current: readonly LibraryCollectionTag[],
    next: readonly LibraryCollectionTag[]
): boolean {
    return (
        current === next ||
        (current.length === next.length &&
            current.every((collection, index) => collection === next[index]))
    );
}

function replaceItemCollectionTags(
    items: ArtifactWithCollections[],
    updater: (tags: LibraryCollectionTag[]) => LibraryCollectionTag[]
): ArtifactWithCollections[] {
    let hasChanges = false;
    const nextItems = items.map((item) => {
        const nextCollections = updater(item.collections);
        if (areCollectionTagListsEqual(item.collections, nextCollections)) {
            return item;
        }
        hasChanges = true;
        return { ...item, collections: nextCollections };
    });

    return hasChanges ? nextItems : items;
}

function getCollectionActionKey(
    action: CollectionAction,
    collectionId: string
): string {
    return `${action}:${collectionId}`;
}

function getSharedCollections(
    items: ArtifactWithCollections[]
): LibraryCollectionTag[] {
    const remainingItems = items.values();
    const firstItem = remainingItems.next().value;
    if (!firstItem) {
        return [];
    }

    const sharedCollections = keyBy(
        firstItem.collections,
        (collection) => collection.id
    );
    for (const item of remainingItems) {
        if (sharedCollections.size === 0) {
            return [];
        }

        const itemCollectionIds = new Set(
            item.collections.map((collection) => collection.id)
        );
        for (const collectionId of sharedCollections.keys()) {
            if (!itemCollectionIds.has(collectionId)) {
                sharedCollections.delete(collectionId);
            }
        }
    }
    return [...sharedCollections.values()];
}

function isCollectionPubliclyShared(
    collection: Pick<LibraryCollectionTag, "shareId" | "sharedAt">
): boolean {
    return collection.shareId !== null && collection.sharedAt !== null;
}

function getArchivedCollectionsStatus(count: number): string {
    return count === 1
        ? "1 assigned collection is archived"
        : `${count} assigned collections are archived`;
}

function isRelativeDateGroupId(value: string): value is RelativeDateGroupId {
    return Object.hasOwn(COLLECTIONS_LIST_GROUP_LABELS, value);
}

interface CollectionsProviderProps extends React.PropsWithChildren {
    initialCollections: LibraryCollectionSummary[];
}

export function CollectionsProvider({
    children,
    initialCollections,
}: CollectionsProviderProps) {
    const { setItems } = useItemsStateContext();
    const {
        mergeCollectionSummaries: mergeInternalCollectionSummaries,
        syncCollectionDeleted: syncInternalCollectionDeleted,
        syncCollectionName: syncInternalCollectionName,
        syncCollectionPriority: syncInternalCollectionPriority,
        syncCollectionShare: syncInternalCollectionShare,
        ...collectionsState
    } = useInternalCollectionsState({ initialCollections });
    const { onCloseCreate, requestCreate } = useCreateDialogState();
    const collectionActionKeys = useRefWithInit(
        () => new Set<string>()
    ).current;
    const [pendingCollectionActionKeys, setPendingCollectionActionKeys] =
        React.useState<ReadonlySet<string>>(() => new Set());

    const claimCollectionAction = useStableCallback(
        (action: CollectionAction, collectionId: string) => {
            const key = getCollectionActionKey(action, collectionId);
            if (collectionActionKeys.has(key)) {
                return null;
            }

            collectionActionKeys.add(key);
            setPendingCollectionActionKeys(new Set(collectionActionKeys));

            return () => {
                if (!collectionActionKeys.delete(key)) {
                    return;
                }
                setPendingCollectionActionKeys(new Set(collectionActionKeys));
            };
        }
    );

    const isCollectionActionPending = (
        action: CollectionAction,
        collectionId: string
    ) =>
        pendingCollectionActionKeys.has(
            getCollectionActionKey(action, collectionId)
        );

    const syncCollectionCreated = useStableCallback(
        (input: SyncCreatedCollectionInput) => {
            mergeInternalCollectionSummaries([input.collection]);
            setItems((current) =>
                appendCollection(
                    current,
                    input.assignedItemIds,
                    input.collection
                )
            );
        }
    );

    const syncCollectionDeleted = useStableCallback((collectionId: string) => {
        syncInternalCollectionDeleted(collectionId);
        setItems((current) =>
            replaceItemCollectionTags(current, (tags) =>
                tags.filter((tag) => tag.id !== collectionId)
            )
        );
    });

    const syncCollectionName = useStableCallback((id: string, name: string) => {
        syncInternalCollectionName(id, name);
        setItems((current) =>
            replaceItemCollectionTags(current, (tags) =>
                replaceCollectionName(tags, id, name)
            )
        );
    });

    const syncCollectionPriority = useStableCallback(
        (id: string, priority: CollectionPriority) => {
            syncInternalCollectionPriority(id, priority);
            setItems((current) =>
                replaceItemCollectionTags(current, (tags) =>
                    replaceCollectionPriority(tags, id, priority)
                )
            );
        }
    );

    const syncCollectionShare = useStableCallback(
        (next: CollectionShareState) => {
            syncInternalCollectionShare(next);
            setItems((current) =>
                replaceItemCollectionTags(current, (tags) =>
                    replaceCollectionShareState(tags, next)
                )
            );
        }
    );

    const contextValue: CollectionsContext = {
        ...collectionsState,
        mergeCollectionSummaries: mergeInternalCollectionSummaries,
        onCloseCreate,
        requestCreate,
        syncCollectionCreated,
        syncCollectionDeleted,
        syncCollectionName,
        syncCollectionPriority,
        syncCollectionShare,
    };

    const pendingActionsContextValue: CollectionsPendingActionsContext = {
        claimCollectionAction,
        isCollectionActionPending,
    };

    return (
        <CollectionsContext value={contextValue}>
            <CollectionsPendingActionsContext
                value={pendingActionsContextValue}
            >
                {children}
            </CollectionsPendingActionsContext>
        </CollectionsContext>
    );
}

export function Collections() {
    return (
        <CollectionsListProvider>
            <CollectionsListFavorites
                className="group/collapsible"
                data-sidebar-collapsible=""
            >
                <div className="group relative flex w-full items-center justify-between gap-2">
                    <CollectionsListFavoritesTrigger>
                        <T>Favorites</T>
                    </CollectionsListFavoritesTrigger>
                    <div className="pointer-events-none absolute right-1 flex items-center justify-end gap-1 text-nowrap">
                        <Kbd className="invisible bg-transparent opacity-80 group-hover:visible group-focus-visible:visible group-data-open/collapsible:hidden">
                            <ShiftKbd />
                            <CmdKbd />F
                        </Kbd>
                    </div>
                </div>
                <CollectionsListFavoritesPanel>
                    <CollectionsListFavoritesItemsContent>
                        {(item) => (
                            <CollectionsListFavoritesItem
                                item={item}
                                key={item.id}
                            />
                        )}
                    </CollectionsListFavoritesItemsContent>
                    <CollectionsListFavoritesContent>
                        {(collection) => (
                            <CollectionsListItem
                                collection={collection}
                                key={collection.id}
                                source="favorites"
                            >
                                <CollectionsListItemPriorityCombobox />
                                <CollectionsListItemTrigger>
                                    <CollectionsListItemValue>
                                        {collection.name}
                                    </CollectionsListItemValue>
                                </CollectionsListItemTrigger>
                                <CollectionsListItemControls>
                                    <CollectionsListItemMeta>
                                        {dayjs(collection.updatedAt).fromNow(
                                            true
                                        )}
                                    </CollectionsListItemMeta>
                                    <CollectionsListItemMenu />
                                </CollectionsListItemControls>
                            </CollectionsListItem>
                        )}
                    </CollectionsListFavoritesContent>
                </CollectionsListFavoritesPanel>
            </CollectionsListFavorites>
            <CollectionsList
                className="group/collapsible"
                data-sidebar-collapsible=""
            >
                <div className="group relative flex w-full items-center justify-between gap-2">
                    <CollectionsListTrigger>
                        <T>Collections</T>
                    </CollectionsListTrigger>
                    <div className="pointer-events-none absolute right-1 flex items-center justify-end gap-1 text-nowrap">
                        <CollectionsListClear className="pointer-events-auto" />
                        <CollectionsListCombobox className="pointer-events-auto" />
                        <CollectionsListCreateButton className="pointer-events-auto" />
                    </div>
                </div>
                <CollectionsListPanel>
                    <div className="flex p-1.5 pt-0.5 pl-2.5">
                        <CollectionsListSmartCollectionsPopover />
                    </div>
                    <CollectionsListEmpty />
                    <CollectionsListContent>
                        {(collection) => (
                            <CollectionsListItem
                                collection={collection}
                                key={collection.id}
                                source="collections"
                            >
                                <CollectionsListItemPriorityCombobox />
                                <CollectionsListItemTrigger>
                                    <CollectionsListItemValue>
                                        {collection.name}
                                    </CollectionsListItemValue>
                                </CollectionsListItemTrigger>
                                <CollectionsListItemControls>
                                    <CollectionsListItemMeta>
                                        {COMPACT_NUMBER_FORMATTER.format(
                                            collection.itemCount
                                        )}
                                    </CollectionsListItemMeta>
                                    <CollectionsListItemMenu />
                                </CollectionsListItemControls>
                            </CollectionsListItem>
                        )}
                    </CollectionsListContent>
                    <CollectionsListSuggestions>
                        {(template) => (
                            <CollectionsListSuggestionsItem
                                key={template.value}
                                template={template}
                            >
                                <CollectionsListSuggestionsItemTrigger>
                                    <CollectionsListSuggestionsItemValue />
                                </CollectionsListSuggestionsItemTrigger>
                            </CollectionsListSuggestionsItem>
                        )}
                    </CollectionsListSuggestions>
                </CollectionsListPanel>
            </CollectionsList>
            <CollectionsListStatus />
            <CollectionsRenameDialog />
            <CollectionsCreateDialog />
            <CollectionsCreateFromSuggestionDialog />
            <CollectionsDeleteDialog />
        </CollectionsListProvider>
    );
}

function CollectionsListProvider({ children }: React.PropsWithChildren) {
    const { syncCollectionCreated, syncCollectionDeleted, syncCollectionName } =
        useCollectionsContext();
    const { setFavoriteCollectionIds } = useCollectionsListStore();
    const {
        closePendingDelete,
        closePendingRename,
        closePendingSuggestion,
        createSubmissionPendingRef,
        onCloseCreate,
        openCreateDialog,
        pendingDelete,
        pendingRename,
        pendingSuggestion,
        requestCreateFromSuggestion,
        requestDelete,
        requestRename,
    } = useCollectionDialogRequests();
    const {
        onCopyLinks,
        onCopyTitle,
        onDuplicate,
        onExportCsv,
        onOpenLinks,
        onUpdatePriority,
        pendingPriorityComboboxOpen,
        setPendingPriorityComboboxOpen,
    } = useCollectionRowActions();

    const hoveredCollectionTargetRef =
        React.useRef<HoveredCollectionTarget | null>(null);
    const { clear: clearHoverHotkeySurface } = useHoverHotkeySurface();

    useCollectionHoverHotkeys({
        hoveredCollectionTargetRef,
        onCopyLinks,
        onSetPriorityComboboxOpen: setPendingPriorityComboboxOpen,
        onUpdatePriority,
        requestDelete,
        requestRename,
    });

    useCollectionPanelHotkeys();

    const syncDeletedCollection = useStableCallback((collectionId: string) => {
        syncCollectionDeleted(collectionId);
        if (hoveredCollectionTargetRef.current?.collectionId === collectionId) {
            hoveredCollectionTargetRef.current = null;
            clearHoverHotkeySurface();
        }
        setFavoriteCollectionIds((current) =>
            removeValue(current, collectionId)
        );
    });

    React.useEffect(() => {
        const win = getOwnerWindow();
        const doc = getOwnerDocument();
        const clearStaleCollectionHover = () => {
            hoveredCollectionTargetRef.current = null;
            clearHoverHotkeySurface();
        };
        const handleVisibilityChange = () => {
            if (doc.visibilityState === "hidden") {
                clearStaleCollectionHover();
            }
        };
        win.addEventListener("blur", clearStaleCollectionHover);
        doc.addEventListener("visibilitychange", handleVisibilityChange);
        return () => {
            win.removeEventListener("blur", clearStaleCollectionHover);
            doc.removeEventListener("visibilitychange", handleVisibilityChange);
        };
    }, [clearHoverHotkeySurface]);

    const hoverContextValue: CollectionsListHoverContext = {
        hoveredCollectionTargetRef,
    };

    const stateContextValue: CollectionsListStateContext = {
        pendingDelete,
        pendingPriorityComboboxOpen,
        pendingRename,
        pendingSuggestion,
    };

    const actionsContextValue: CollectionsListActionsContext = {
        closePendingDelete,
        closePendingRename,
        closePendingSuggestion,
        createSubmissionPendingRef,
        onCloseCreate,
        onCopyLinks,
        onCopyTitle,
        onDuplicate,
        onExportCsv,
        onOpenLinks,
        onUpdatePriority,
        openCreateDialog,
        requestCreateFromSuggestion,
        requestDelete,
        requestRename,
        setPendingPriorityComboboxOpen,
        syncCollectionCreated,
        syncCollectionDeleted: syncDeletedCollection,
        syncCollectionName,
    };

    return (
        <CollectionsListHoverContext value={hoverContextValue}>
            <CollectionsListStateContext value={stateContextValue}>
                <CollectionsListActionsContext value={actionsContextValue}>
                    {children}
                </CollectionsListActionsContext>
            </CollectionsListStateContext>
        </CollectionsListHoverContext>
    );
}

function CollectionsList(props: React.ComponentProps<typeof Collapsible>) {
    const { isCollectionsListOpen, setIsCollectionsListOpen } =
        useCollectionsListStore();

    return (
        <Collapsible
            {...props}
            onOpenChange={setIsCollectionsListOpen}
            open={isCollectionsListOpen}
        />
    );
}

function CollectionsListFavoritesPanel(
    props: React.ComponentProps<typeof CollapsiblePanel>
) {
    return <CollapsiblePanel {...props} />;
}

function CollectionsListPanel(
    props: React.ComponentProps<typeof CollapsiblePanel>
) {
    return <CollapsiblePanel {...props} />;
}

interface CollectionsListChildrenProps<T> {
    children: (item: T, index: number) => React.ReactNode;
}

function CollectionsListContent({
    children,
}: CollectionsListChildrenProps<LibraryCollectionSummary>) {
    const { collectionSummaries } = useCollectionsContext();
    const { sortField } = useCollectionsListStore();
    const groupLabelId = React.useId();

    const groups = groupCollectionsBySortField(collectionSummaries, sortField);

    if (!groups) {
        return (
            <CollapsibleListVertical className="ms-1.25" maxVisible={10}>
                {collectionSummaries.map(children)}
            </CollapsibleListVertical>
        );
    }

    return groups.map((group) => {
        const labelId = `${groupLabelId}-${group.groupId}`;

        return (
            <CollectionsListGroup aria-labelledby={labelId} key={group.groupId}>
                <CollectionsListGroupLabel
                    count={group.collections.length}
                    labelId={labelId}
                >
                    {isRelativeDateGroupId(group.groupId)
                        ? COLLECTIONS_LIST_GROUP_LABELS[group.groupId]
                        : group.groupId}
                </CollectionsListGroupLabel>
                <CollapsibleListVertical className="ms-1.25" maxVisible={10}>
                    {group.collections.map(children)}
                </CollapsibleListVertical>
            </CollectionsListGroup>
        );
    });
}

function CollectionsListFavoritesContent({
    children,
}: CollectionsListChildrenProps<LibraryCollectionSummary>) {
    const collections = useFavoriteCollections();

    return (
        <CollapsibleListVertical className="ms-1.25" maxVisible={10}>
            {collections.map(children)}
        </CollapsibleListVertical>
    );
}

function CollectionsListGroup({
    className,
    ...props
}: React.ComponentProps<"section">) {
    return (
        <section
            {...props}
            className={cn("group/group-header flex flex-col", className)}
        />
    );
}

interface CollectionsListGroupLabelProps extends React.ComponentProps<"div"> {
    count: number;
    labelId: string;
}

function CollectionsListGroupLabel({
    children,
    className,
    count,
    labelId,
    ...props
}: CollectionsListGroupLabelProps) {
    const locale = useLocale();

    return (
        <div
            {...props}
            className={cn(
                "bg-background sticky -top-9 flex items-center justify-between gap-2 p-2.5 pr-1",
                className
            )}
        >
            <span
                className="text-muted-foreground min-w-0 truncate text-xs"
                id={labelId}
            >
                {children}
            </span>
            <Separator
                aria-hidden
                className="flex-1 opacity-0 group-focus-within/group-header:opacity-100 group-hover/group-header:opacity-100 pointer-coarse:opacity-100"
                role="none"
            />
            <span className="text-muted-foreground shrink-0 text-xs tabular-nums opacity-0 group-focus-within/group-header:opacity-100 group-hover/group-header:opacity-100 pointer-coarse:opacity-100">
                {count.toLocaleString(locale)}
            </span>
        </div>
    );
}

interface CollectionsListTriggerImplProps
    extends React.ComponentProps<typeof CollapsibleTrigger> {
    count: number;
}

function CollectionsListTriggerImpl({
    children,
    count,
    render,
    ...props
}: CollectionsListTriggerImplProps) {
    return (
        <CollapsibleTrigger
            {...props}
            render={render ?? <SidebarItem render={<button type="button" />} />}
        >
            <span className="min-w-0 text-xs">
                {children}&nbsp;
                <TextMorph className="mx-0.5 opacity-80">{count}</TextMorph>
            </span>
            <ChevronDownFilledIcon
                aria-hidden
                className="-ml-0.5"
                focusable="false"
            />
        </CollapsibleTrigger>
    );
}

interface CollectionsListSummaryTriggerProps
    extends Omit<
        React.ComponentProps<typeof PreviewCardTrigger>,
        "children" | "render"
    > {
    children: React.ReactElement;
    description?: string;
    isCollectionsListOpen: boolean;
    labels: string[];
    placeholder: string;
    priorityCounts?: Partial<Record<CollectionPriority, number>>;
    sectionTitle: React.ReactNode;
}

function CollectionsListSummaryTrigger({
    children,
    description,
    isCollectionsListOpen,
    labels,
    placeholder,
    priorityCounts,
    sectionTitle,
    ...props
}: CollectionsListSummaryTriggerProps) {
    const { data: session } = useSession();

    const items = buildPrioritySummary(priorityCounts);

    return (
        <PreviewCard>
            <PreviewCardTrigger {...props} render={children} />
            <PreviewCardPopup
                align="start"
                className="flex-col gap-2 p-3"
                positionMethod="fixed"
                side="right"
            >
                <PreviewCardTitle className="flex items-center gap-1">
                    <LibraryBig
                        aria-hidden
                        className="text-muted-foreground inline-block size-3.5 shrink-0"
                        focusable="false"
                    />
                    <span className="min-w-0 truncate text-xs">
                        {session?.user.name ?? <T>Account</T>}
                    </span>
                    <ChevronRight
                        aria-hidden
                        className="text-muted-foreground inline-block size-3.5 shrink-0"
                        focusable="false"
                    />
                    <span className="min-w-0 truncate text-xs">
                        {sectionTitle}
                    </span>
                </PreviewCardTitle>
                <Separator className="flex-1" />
                {isCollectionsListOpen && items.length > 0 ? (
                    <DataList>
                        <DataListGroup className="pb-0">
                            {items.map(
                                ({ count, icon: Icon, label, value }) => (
                                    <DataListItem key={value}>
                                        <DataListLabel>{label}</DataListLabel>
                                        <DataListValue>
                                            <Icon
                                                aria-hidden
                                                className="text-muted-foreground size-4 sm:size-3.5"
                                                focusable="false"
                                            />
                                            {count}
                                        </DataListValue>
                                    </DataListItem>
                                )
                            )}
                        </DataListGroup>
                    </DataList>
                ) : (
                    <PreviewCardDescription>
                        {description ??
                            (labels.length > 0
                                ? LIST_FORMATTER.format(labels)
                                : placeholder)}
                    </PreviewCardDescription>
                )}
            </PreviewCardPopup>
        </PreviewCard>
    );
}

function CollectionsListTrigger(
    props: React.ComponentProps<typeof CollapsibleTrigger>
) {
    const gt = useGT();
    const { collectionSummaries } = useCollectionsContext();
    const { isCollectionsListOpen } = useCollectionsListStore();

    const collectionLabels = collectionSummaries.map(
        (collection) => collection.name
    );
    const priorityCounts = countBy(
        collectionSummaries,
        (collection) => collection.priority
    );

    return (
        <CollectionsListSummaryTrigger
            isCollectionsListOpen={isCollectionsListOpen}
            labels={collectionLabels}
            placeholder={gt("No collections yet")}
            priorityCounts={priorityCounts}
            sectionTitle={<T>Collections</T>}
        >
            <CollectionsListTriggerImpl
                {...props}
                count={collectionSummaries.length}
            />
        </CollectionsListSummaryTrigger>
    );
}

function CollectionsListFavorites(
    props: React.ComponentProps<typeof Collapsible>
) {
    const { isFavoritesListOpen, setIsFavoritesListOpen } =
        useCollectionsListStore();
    const { favoriteItems } = useItemsContext();
    const favoriteCollections = useFavoriteCollections();

    const hasFavoriteItems = favoriteItems.length > 0;
    const hasFavoriteCollections = favoriteCollections.length > 0;

    if (!(hasFavoriteCollections || hasFavoriteItems)) {
        return null;
    }

    return (
        <Collapsible
            {...props}
            onOpenChange={setIsFavoritesListOpen}
            open={isFavoritesListOpen}
        />
    );
}

function CollectionsListFavoritesTrigger(
    props: React.ComponentProps<typeof CollapsibleTrigger>
) {
    const gt = useGT();
    const { favoriteItems } = useItemsContext();
    const { isFavoritesListOpen } = useCollectionsListStore();
    const favoriteCollections = useFavoriteCollections();

    const collectionLabels = favoriteCollections.map(
        (collection) => collection.name
    );
    const priorityCounts = countBy(
        favoriteCollections,
        (collection) => collection.priority
    );

    return (
        <CollectionsListSummaryTrigger
            description={formatFavoritesGroupSummary(
                collectionLabels,
                favoriteItems.length
            )}
            isCollectionsListOpen={isFavoritesListOpen}
            labels={collectionLabels}
            placeholder={gt("No favorites yet")}
            priorityCounts={priorityCounts}
            sectionTitle={<T>Favorites</T>}
        >
            <CollectionsListTriggerImpl
                {...props}
                count={favoriteCollections.length + favoriteItems.length}
            />
        </CollectionsListSummaryTrigger>
    );
}

function CollectionsListFavoritesItemsContent({
    children,
}: CollectionsListChildrenProps<ArtifactWithCollections>) {
    const { favoriteItems } = useItemsContext();

    return (
        <CollapsibleListVertical className="ms-1.25" maxVisible={10}>
            {favoriteItems.map(children)}
        </CollapsibleListVertical>
    );
}

interface CollectionsListFavoritesItemProps {
    item: ArtifactWithCollections;
}

function CollectionsListFavoritesItem({
    item,
}: CollectionsListFavoritesItemProps) {
    const gt = useGT();
    const { onItemFavoriteToggle, onOpenFavoriteItem } =
        useItemsActionsContext();
    const { showError } = useCollectionStatus();

    const isNote = item.kind === ITEM_KIND_DOCUMENT;
    const previewImageUrl = getImagePreviewUrl(item.url);
    const previewVideoUrl = getVideoPreviewUrl(item.url);
    const noteExcerpt = normalizeAndTruncateText(item.contentText);
    const label = getArtifactLabel(item) || gt("Saved item");
    const removeFavoriteLabel = gt("Remove from favorites");

    const [isPointerOver, setIsPointerOver] = React.useState(false);

    const handlePointerEnter = useStableCallback(() => {
        setIsPointerOver(true);
    });

    const handlePointerLeave = useStableCallback(() => {
        setIsPointerOver(false);
    });

    const handleClick = useStableCallback((event: React.SyntheticEvent) => {
        event.preventDefault();
        onOpenFavoriteItem(item);
    });

    const handleRemoveFavorite = useStableCallback(async () => {
        const result = await onItemFavoriteToggle(item);
        if (result.status === ACTION_STATUS.UPDATED) {
            return;
        }
        log.error("Failed to remove item from favorites", {
            itemId: item.id,
            message: result.message,
        });
        showError(result.message);
    });

    return (
        <div
            className="group relative flex items-center select-none"
            onPointerEnter={handlePointerEnter}
            onPointerLeave={handlePointerLeave}
        >
            <div className="pointer-events-none absolute top-1/2 left-1.25 z-10 size-6 -translate-y-1/2 overflow-hidden rounded-md">
                {isNote ? null : (
                    <CollectionsListFavoritesItemPreview
                        className="size-full object-cover"
                        src={previewImageUrl ?? undefined}
                    />
                )}
            </div>
            <PreviewCard>
                <PreviewCardTrigger
                    onClick={handleClick}
                    render={
                        <SidebarItem
                            className="justify-start pl-8.5 text-left group-focus-within:pr-8 focus-visible:pr-8 pointer-fine:group-hover:pr-8"
                            render={<Button variant="ghost" />}
                        />
                    }
                >
                    <span className="min-w-0 flex-1 truncate text-sm font-medium tracking-tight">
                        {label}
                    </span>
                </PreviewCardTrigger>
                <PreviewCardPopup
                    className={isNote ? "p-3" : "p-0"}
                    positionMethod="fixed"
                    side="right"
                >
                    {isNote ? (
                        <p className="text-foreground line-clamp-6 text-left text-xs leading-snug whitespace-pre-wrap">
                            {noteExcerpt || <T>Empty note</T>}
                        </p>
                    ) : (
                        <CollectionsListFavoritesItemPreviewContent
                            imageSrc={previewImageUrl ?? undefined}
                            videoSrc={isPointerOver ? previewVideoUrl : null}
                        />
                    )}
                </PreviewCardPopup>
            </PreviewCard>
            <Button
                aria-label={removeFavoriteLabel}
                className="text-muted-foreground absolute top-1/2 right-1 z-10 size-6 -translate-y-1/2 opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
                onClick={handleRemoveFavorite}
                size="icon-xs"
                title={removeFavoriteLabel}
                variant="ghost"
            >
                <Trash2
                    aria-hidden
                    className="size-3.5 shrink-0"
                    focusable="false"
                />
            </Button>
        </div>
    );
}

function CollectionsListFavoritesItemPreview({
    alt = "",
    className,
    src,
    ...props
}: Omit<React.ComponentProps<"img">, "src"> & { src?: string }) {
    const { handleError, hasFailed } = useFailedImageSrc(src);

    if (!src || hasFailed) {
        return (
            <Placeholder
                {...props}
                className={cn("min-h-32 w-full", className)}
            />
        );
    }

    return (
        // biome-ignore lint/a11y/noNoninteractiveElementInteractions lint/correctness/useImageSize: resource error lifecycle is not user interaction (upstream exempts img onError); dynamic aspect ratio parent handles layout
        <img
            {...props}
            alt={alt}
            className={cn("drag-none", className)}
            decoding="async"
            loading="lazy"
            onError={handleError}
            src={src}
        />
    );
}

interface CollectionsListFavoritesItemPreviewContentProps {
    imageSrc: string | undefined;
    videoSrc: string | null;
}

function CollectionsListFavoritesItemPreviewContent({
    imageSrc,
    videoSrc,
}: CollectionsListFavoritesItemPreviewContentProps) {
    return (
        <div className="bg-background relative min-h-32 w-full">
            <CollectionsListFavoritesItemPreview
                alt=""
                className="aspect-auto h-auto w-full"
                src={imageSrc}
            />
            <CollectionsListFavoritesItemPreviewVideo src={videoSrc} />
        </div>
    );
}

interface CollectionsListFavoritesItemPreviewVideoProps {
    src: string | null;
}

function CollectionsListFavoritesItemPreviewVideo({
    src,
}: CollectionsListFavoritesItemPreviewVideoProps) {
    const shouldReduceMotion = useReducedMotion();
    const [hasFailed, setHasFailed] = React.useState(false);
    const prevSrc = usePreviousValue(src);

    if (src !== prevSrc) {
        setHasFailed(false);
    }

    const handleError = useStableCallback(() => {
        log.debug("Favorites preview video failed to load", {
            videoSrc: src,
        });
        setHasFailed(true);
    });

    const playbackSrc = hasFailed || shouldReduceMotion ? null : src || null;

    if (playbackSrc === null) {
        return null;
    }

    return (
        <video
            aria-hidden
            autoPlay
            className="pointer-events-none absolute inset-0 size-full object-contain"
            draggable="false"
            key={playbackSrc}
            loop
            muted
            onError={handleError}
            playsInline
            preload="auto"
            src={playbackSrc}
        />
    );
}

function CollectionsListEmpty({
    className,
    ...props
}: React.ComponentProps<"div">) {
    const { collections, collectionSummaries } = useCollectionsContext();
    const { openCreateDialog } = useCollectionsListActionsContext();
    const {
        setSortField,
        setTextMatchQuery,
        setView,
        sortField,
        textMatchQuery,
        view,
    } = useCollectionsListStore();

    const hasActiveFilters = view !== "show-all" || textMatchQuery.length > 0;

    const handleRequestCreate = useStableCallback(() => openCreateDialog());

    const handleClearFilters = useStableCallback(() => {
        if (sortField === "text-match") {
            setSortField("priority");
        }

        setView("show-all");
        setTextMatchQuery("");
    });

    if (collectionSummaries.length > 0) {
        return null;
    }

    return (
        <div
            {...props}
            className={cn(
                "border-border/30 text-muted-foreground flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed px-4 py-7 text-center text-xs leading-tight font-medium italic",
                className
            )}
        >
            <div className="flex flex-col items-center gap-3">
                {collections.length > 0 ? (
                    <>
                        <span>
                            <T>No collections match this view.</T>
                        </span>
                        {hasActiveFilters ? (
                            <Button
                                onClick={handleClearFilters}
                                size="sm"
                                variant="secondary"
                            >
                                <T>Clear filters</T>
                            </Button>
                        ) : null}
                    </>
                ) : (
                    <>
                        <Image
                            alt=""
                            className="squircle mx-auto size-10 rounded-lg outline-1 -outline-offset-1 outline-black/5 dark:hidden dark:outline-white/5"
                            height={40}
                            src={EmptyCollectionStateLightImage}
                            width={40}
                        />
                        <Image
                            alt=""
                            className="squircle mx-auto hidden size-10 rounded-lg outline-1 -outline-offset-1 outline-black/5 dark:block dark:outline-white/5"
                            height={40}
                            src={EmptyCollectionStateDarkImage}
                            width={40}
                        />
                        <span className="inline-flex items-center">
                            <T>
                                No collections found.&nbsp;{" "}
                                <button
                                    className="inline cursor-pointer underline hover:no-underline"
                                    onClick={handleRequestCreate}
                                    type="button"
                                >
                                    Create your first collection
                                </button>
                            </T>
                        </span>
                    </>
                )}
            </div>
        </div>
    );
}

function CollectionsListStatus({
    className,
    ...props
}: React.ComponentProps<"div">) {
    const { dismissStatus, status } = useCollectionStatus();

    if (!status?.message) {
        return null;
    }

    return (
        <div
            {...props}
            className={cn(
                "flex items-center justify-between gap-2 px-2.5 pr-1",
                className
            )}
            data-sidebar-collapsible=""
        >
            <p
                aria-atomic="true"
                aria-live={status.tone === "error" ? "assertive" : "polite"}
                className={cn(
                    "truncate text-xs leading-tight italic",
                    status.tone === "error"
                        ? "text-destructive"
                        : "text-muted-foreground"
                )}
                role={status.tone === "error" ? "alert" : "status"}
            >
                {status.message}
            </p>
            <Button onClick={dismissStatus} size="xs" variant="ghost">
                <T>Dismiss</T>
            </Button>
        </div>
    );
}

function CollectionsListClear({
    onClick: onClickProp,
    ...props
}: React.ComponentProps<typeof Button>) {
    const gt = useGT();
    const { onClearCollectionFilters, selectedCollectionIds } =
        useCollectionsContext();

    const hasAnySelected = selectedCollectionIds.length > 0;
    const clearLabel = gt("Clear selected collections");

    const onClick = useStableCallback(onClickProp);
    const handleClick = useStableCallback(
        (event: BaseUIEvent<React.MouseEvent<HTMLButtonElement>>) => {
            onClick?.(event);
            if (event.defaultPrevented || event.baseUIHandlerPrevented) {
                return;
            }
            onClearCollectionFilters();
        }
    );

    if (!hasAnySelected) {
        return null;
    }

    return (
        <Button
            {...props}
            aria-label={clearLabel}
            onClick={handleClick}
            size="icon-xs"
            title={clearLabel}
            variant="ghost"
        >
            <X
                aria-hidden
                className="inline-block size-3.5 shrink-0"
                focusable="false"
            />
        </Button>
    );
}

function CollectionsListCombobox({
    render,
    ...props
}: React.ComponentProps<typeof ComboboxTrigger>) {
    const gt = useGT();
    const controlKey = useSystemControlKey();
    const { collections } = useCollectionsContext();
    const {
        setIsCollectionsListOpen,
        setSortField,
        setTextMatchQuery,
        setView,
        sortField,
        textMatchQuery,
        view,
    } = useCollectionsListStore();

    const [inputValue, setInputValue] = React.useState("");
    const [isSortOpen, setIsSortOpen] = React.useState(false);

    const currentSortOption =
        sortField === "text-match"
            ? {
                  icon: ListFilter,
                  label: `\u201c${textMatchQuery}\u201d`,
              }
            : (SORT_OPTION_BY_VALUE.get(sortField) ?? null);

    const value: CollectionsListComboboxValue = {
        icon: currentSortOption?.icon ?? ListFilter,
        label: currentSortOption?.label ?? "Priority",
        sortField,
        sortQuery: textMatchQuery,
        view,
    };

    const handleValueChange = useStableCallback(
        (nextValue: CollectionsListComboboxValue | null) => {
            if (!nextValue) {
                return;
            }

            if (
                nextValue.sortField !== sortField ||
                nextValue.sortQuery !== textMatchQuery
            ) {
                setSortField(nextValue.sortField);
                if (nextValue.sortField === "text-match") {
                    setTextMatchQuery(nextValue.sortQuery);
                } else {
                    setTextMatchQuery("");
                }
            }

            if (nextValue.view !== view) {
                setView(nextValue.view);
            }

            setInputValue("");
            setIsSortOpen(false);
        }
    );

    const handleOpenChange = useStableCallback((nextOpen: boolean) => {
        setIsSortOpen(nextOpen);
        if (nextOpen) {
            setIsCollectionsListOpen(true);
        }
    });

    const handleSortShortcutPress = useStableCallback(
        (event: KeyboardEvent) => {
            event.preventDefault();
            setIsCollectionsListOpen(true);
            setIsSortOpen(true);
        }
    );

    useHotkeys("mod+f", handleSortShortcutPress, {
        description: "Sort and organize collections",
        enabled: !isSortOpen,
        preventDefault: true,
    });

    return (
        <Combobox
            autoHighlight
            filter={null}
            inputValue={inputValue}
            isItemEqualToValue={isCollectionsListComboboxValueEqual}
            items={getComboboxCollectionsSortingGroups(
                inputValue,
                value,
                collections
            )}
            itemToStringValue={getCollectionsListComboboxOptionValue}
            onInputValueChange={setInputValue}
            onOpenChange={handleOpenChange}
            onValueChange={handleValueChange}
            open={isSortOpen}
            value={value}
        >
            <ComboboxTrigger
                {...props}
                render={
                    render ?? (
                        <Button
                            aria-label={gt("Sort and organize collections")}
                            size="icon-xs"
                            title={
                                controlKey
                                    ? gt(
                                          "Sort and organize collections ({key}F)",
                                          { key: controlKey }
                                      )
                                    : gt("Sort and organize collections")
                            }
                            variant="ghost"
                        />
                    )
                }
            >
                <ListFilter
                    aria-hidden
                    className="inline-block size-3.5 shrink-0"
                    focusable="false"
                />
            </ComboboxTrigger>
            <ComboboxPopup
                align="start"
                aria-label={gt("Sort and organize collections")}
                positionMethod="fixed"
                side="right"
            >
                <ComboboxInput
                    aria-label={gt("Search or filter collections")}
                    placeholder={gt("Search or filter…")}
                    trailing={
                        <Kbd>
                            <CmdKbd />F
                        </Kbd>
                    }
                />
                <ComboboxEmpty>
                    <T>No matching options</T>
                </ComboboxEmpty>
                <ComboboxList>
                    {(group: CollectionsListComboboxGroupData) => (
                        <React.Fragment key={group.group}>
                            <ComboboxGroup items={group.items}>
                                {group.label ? (
                                    <ComboboxGroupLabel>
                                        {group.label}
                                    </ComboboxGroupLabel>
                                ) : null}
                                <ComboboxCollection>
                                    {(option: CollectionsListComboboxValue) => (
                                        <ComboboxItem
                                            key={getCollectionsListComboboxOptionValue(
                                                option
                                            )}
                                            shouldShowIndicatorLast
                                            value={option}
                                        >
                                            <CollectionsComboboxItem
                                                icon={option.icon}
                                            >
                                                {option.label}
                                            </CollectionsComboboxItem>
                                        </ComboboxItem>
                                    )}
                                </ComboboxCollection>
                            </ComboboxGroup>
                            {group.group === "sort" && <ComboboxSeparator />}
                        </React.Fragment>
                    )}
                </ComboboxList>
            </ComboboxPopup>
        </Combobox>
    );
}

interface CollectionsComboboxItemProps {
    children: React.ReactNode;
    icon: React.ElementType;
}

function CollectionsComboboxItem({
    children,
    icon: Icon,
}: CollectionsComboboxItemProps) {
    return (
        <span className="text-foreground flex min-w-0 items-center gap-2 text-sm">
            <Icon
                aria-hidden
                className="text-muted-foreground size-4"
                focusable="false"
            />
            <span className="min-w-0 truncate">{children}</span>
        </span>
    );
}

function CollectionsListCreateButton({
    onClick: onClickProp,
    ...props
}: React.ComponentProps<typeof Button>) {
    const gt = useGT();
    const controlKey = useSystemControlKey();
    const { openCreateDialog } = useCollectionsListActionsContext();

    const onClick = useStableCallback(onClickProp);
    const handleClick = useStableCallback(
        (event: BaseUIEvent<React.MouseEvent<HTMLButtonElement>>) => {
            onClick?.(event);
            if (event.defaultPrevented || event.baseUIHandlerPrevented) {
                return;
            }
            openCreateDialog();
        }
    );

    return (
        <Button
            {...props}
            aria-label={gt("Create collection")}
            onClick={handleClick}
            size="icon-xs"
            title={
                controlKey
                    ? gt("Create a new collection ({key}N)", {
                          key: controlKey,
                      })
                    : gt("Create a new collection")
            }
            variant="ghost"
        >
            <Plus
                aria-hidden
                className="inline-block size-4 shrink-0"
                focusable="false"
            />
        </Button>
    );
}

function CollectionsListSmartCollectionsPopover() {
    const gt = useGT();
    const { isEnabled, isLoading, setEnabled } = useSmartCollectionsToggle();

    const isActive = isEnabled ?? false;

    const handleToggle = useStableCallback(async () => {
        if (isLoading) {
            return;
        }
        await setEnabled(!isActive);
    });

    if (isLoading) {
        return (
            <div className="flex items-center gap-0.5 text-[11px] font-medium text-nowrap opacity-40">
                {gt("Smart Collections is")}
                <Skeleton className="h-3.5 w-14" />
            </div>
        );
    }

    return (
        <Popover>
            <span
                aria-atomic="true"
                aria-live="polite"
                className="sr-only"
                role="status"
            >
                Smart Collections is {isActive ? "active" : "off"}
            </span>
            <PopoverTrigger
                className={cn(
                    "group not-sr-only flex items-center text-[11px] font-medium text-nowrap",
                    isActive
                        ? "opacity-70 data-popup-open:opacity-100"
                        : "opacity-50"
                )}
                openOnHover
            >
                <GradientWaveText
                    ariaLabel="Smart Collections"
                    className="decoration-muted-foreground/20 w-fit underline decoration-dotted underline-offset-2"
                >
                    Smart Collections
                </GradientWaveText>
                &nbsp;is {isActive ? "active" : "off"}
            </PopoverTrigger>
            <PopoverPopup align="start" positionMethod="fixed">
                <Image
                    alt=""
                    aria-hidden
                    className="-mx-(--viewport-inline-padding) -mt-4 aspect-32/9 h-auto max-h-24 w-[var(--positioner-width,calc(100%+2*var(--viewport-inline-padding)))] max-w-none min-w-0 rounded-t-lg"
                    placeholder="blur"
                    sizes="auto,288px"
                    src={SmartCollectionsBackgroundImg}
                />
                <div className="mt-4 flex max-w-64 flex-col gap-2">
                    <PopoverTitle>
                        <T>Let Cache do the organizing</T>
                    </PopoverTitle>
                    <PopoverDescription>
                        <T>
                            Smart Collections will use AI to automatically group
                            your saves into contextual collections as you add
                            new entries.
                        </T>
                    </PopoverDescription>
                    <Button
                        className="text-muted-foreground w-fit px-0 text-xs"
                        onClick={handleToggle}
                        size="xs"
                        variant="link"
                    >
                        {isActive ? (
                            <T>Turn off Smart Collections</T>
                        ) : (
                            <T>Turn on Smart Collections</T>
                        )}
                    </Button>
                </div>
            </PopoverPopup>
        </Popover>
    );
}

function CollectionsListSuggestions({
    children,
}: CollectionsListChildrenProps<CollectionTemplateOption>) {
    const { collectionSummaries } = useCollectionsContext();
    const { isLoading, items } = useCollectionsSuggestions();

    if (!(collectionSummaries.length && items.length) || isLoading) {
        return null;
    }

    return (
        <div className="ms-1.25 flex flex-col gap-1">{items.map(children)}</div>
    );
}

interface CollectionsListSuggestionsItemProps {
    children: React.ReactNode;
    template: CollectionTemplateOption;
}

function CollectionsListSuggestionsItem({
    children,
    template,
}: CollectionsListSuggestionsItemProps) {
    const { requestCreateFromSuggestion } = useCollectionsListActionsContext();

    const handleClick = useStableCallback(() => {
        requestCreateFromSuggestion(template);
    });

    const contextValue: CollectionsListSuggestionsItemContext = {
        handleClick,
        template,
    };

    return (
        <CollectionsListSuggestionsItemContext value={contextValue}>
            <div className="group relative flex items-center select-none">
                {children}
            </div>
        </CollectionsListSuggestionsItemContext>
    );
}

function CollectionsListSuggestionsItemTrigger({
    children,
}: React.PropsWithChildren) {
    const { handleClick, template } =
        useCollectionsListSuggestionsItemContext();
    const [isPreviewOpen, setIsPreviewOpen] = React.useState(false);

    const handleOpenChange = useStableCallback((nextOpen: boolean) => {
        setIsPreviewOpen(nextOpen);
    });

    const handleAddClick = useStableCallback(() => {
        setIsPreviewOpen(false);
        handleClick();
    });

    return (
        <PreviewCard onOpenChange={handleOpenChange} open={isPreviewOpen}>
            <PreviewCardTrigger
                render={
                    <SidebarItem
                        className="w-full min-w-0 flex-1 justify-start rounded-lg pr-8 pl-9.5 text-left hover:bg-transparent"
                        render={
                            <button onClick={handleAddClick} type="button" />
                        }
                    />
                }
            >
                {children}
                <span className="text-muted-foreground absolute right-3 text-xs opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
                    <T>Add</T>
                </span>
            </PreviewCardTrigger>
            <PreviewCardPopup
                align="start"
                className="p-3"
                positionMethod="fixed"
                side="right"
            >
                <div className="flex max-w-64 flex-col gap-1">
                    <PreviewCardTitle>{template.name}</PreviewCardTitle>
                    <PreviewCardDescription>
                        {template.description}
                    </PreviewCardDescription>
                </div>
            </PreviewCardPopup>
        </PreviewCard>
    );
}

function CollectionsListSuggestionsItemValue() {
    const { template } = useCollectionsListSuggestionsItemContext();

    return (
        <>
            <span className="border-input text-muted-foreground absolute top-1/2 left-1.25 flex size-6 -translate-y-1/2 items-center justify-center rounded-md border border-dashed">
                <Plus aria-hidden className="size-4" focusable="false" />
            </span>
            <div className="flex min-w-0 flex-1 items-center gap-3">
                <span
                    className="max-w-full shrink-0 truncate text-sm font-medium tracking-tight"
                    title={template.name}
                >
                    {template.name}
                </span>
            </div>
        </>
    );
}

interface CollectionsListItemProps extends React.ComponentProps<"div"> {
    collection: LibraryCollectionSummary;
    source: CollectionsListSource;
}

function CollectionsListItem({
    className,
    collection,
    onPointerEnter: onPointerEnterProp,
    onPointerLeave: onPointerLeaveProp,
    source,
    style: styleProp,
    ...props
}: CollectionsListItemProps) {
    const { selectedCollectionIdSet } = useCollectionsContext();
    const { hoveredCollectionTargetRef } = useCollectionsListHoverContext();
    const { claim, release } = useHoverHotkeyRegionClaim(
        HOVER_HOTKEY_REGIONS.collections
    );

    const isSelected = selectedCollectionIdSet.has(collection.id);
    const style = getCollectionItemStyle(collection.name, isSelected);

    const onPointerEnter = useStableCallback(onPointerEnterProp);
    const onPointerLeave = useStableCallback(onPointerLeaveProp);

    const releaseHoverClaim = useStableCallback(() => {
        release();
        const hoveredTarget = hoveredCollectionTargetRef.current;
        if (
            hoveredTarget?.collectionId === collection.id &&
            hoveredTarget.source === source
        ) {
            hoveredCollectionTargetRef.current = null;
        }
    });

    const handlePointerEnter = useStableCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            hoveredCollectionTargetRef.current = {
                collectionId: collection.id,
                source,
            };
            claim();
            onPointerEnter?.(event);
        }
    );

    const handlePointerLeave = useStableCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            releaseHoverClaim();
            onPointerLeave?.(event);
        }
    );

    React.useEffect(() => releaseHoverClaim, [releaseHoverClaim]);

    const contextValue: CollectionsListItemContext = {
        collection,
        isSelected,
        source,
    };

    return (
        <CollectionsListItemContext value={contextValue}>
            <div
                {...props}
                className={cn(
                    "group relative flex items-center select-none",
                    className
                )}
                onPointerEnter={handlePointerEnter}
                onPointerLeave={handlePointerLeave}
                style={{ ...style, ...styleProp }}
            />
        </CollectionsListItemContext>
    );
}

function CollectionsListItemTrigger({
    onClick: onClickProp,
    ...props
}: React.ComponentProps<typeof PreviewCardTrigger>) {
    const { onSelectCollection } = useCollectionsContext();
    const { collectionPreviewThumbnailUrlsById } = useItemsContext();
    const { collection, isSelected } = useCollectionsListItemContext();
    const [isOpen, setIsOpen] = React.useState(false);
    const [preloadFromHover, setPreloadFromHover] = React.useState(false);

    const thumbnails =
        collectionPreviewThumbnailUrlsById.get(collection.id) ?? [];
    const shouldLoad = preloadFromHover || isOpen;

    const { activeSlide, reportSlideError } = useCollectionPreviewPlayback({
        isCycling: isOpen,
        shouldLoad,
        thumbnails,
    });

    const onClick = useStableCallback(onClickProp);
    const handleClick = useStableCallback(
        (
            event: BaseUIEvent<React.MouseEvent<HTMLAnchorElement, MouseEvent>>
        ) => {
            onClick?.(event);
            if (event.defaultPrevented || event.baseUIHandlerPrevented) {
                return;
            }
            onSelectCollection(collection.id);
            setIsOpen(false);
            setPreloadFromHover(false);
        }
    );

    const handleOpenChange = useStableCallback((nextOpen: boolean) => {
        setIsOpen(nextOpen);
    });

    const handlePointerEnter = useStableCallback(() => {
        setPreloadFromHover(true);
    });

    const handlePointerLeave = useStableCallback(() => {
        setPreloadFromHover(false);
    });

    return (
        <PreviewCard onOpenChange={handleOpenChange} open={isOpen}>
            <PreviewCardTrigger
                {...props}
                data-active={isSelected || undefined}
                onClick={handleClick}
                onPointerEnter={handlePointerEnter}
                onPointerLeave={handlePointerLeave}
                render={
                    <SidebarItem
                        className="w-full min-w-0 flex-1 justify-start pr-15 pl-8.5 text-left before:bg-(--collection-background) hover:bg-transparent focus-visible:ring-(--accent-color) pointer-fine:pr-8"
                        render={
                            <Button aria-pressed={isSelected} variant="ghost" />
                        }
                    />
                }
            />
            <PreviewCardPopup
                className={activeSlide === null ? "p-3" : "p-0"}
                positionMethod="fixed"
                side="right"
            >
                <CollectionsListItemPreview
                    activeSlide={activeSlide}
                    collection={collection}
                    onSlideError={reportSlideError}
                />
            </PreviewCardPopup>
        </PreviewCard>
    );
}

interface CollectionsListItemPreviewProps {
    activeSlide: ReadyPreviewSlide | null;
    collection: Pick<
        LibraryCollectionSummary,
        "createdAt" | "description" | "name" | "updatedAt"
    >;
    onSlideError: (src: string) => void;
}

function CollectionsListItemPreview({
    activeSlide,
    collection,
    onSlideError,
}: CollectionsListItemPreviewProps) {
    const handleError = useStableCallback(() => {
        if (activeSlide === null) {
            return;
        }
        onSlideError(activeSlide.src);
    });

    if (activeSlide === null) {
        const createdAt = dayjs(collection.createdAt);
        const updatedAt = dayjs(collection.updatedAt);

        return (
            <div className="flex max-w-64 flex-col gap-1">
                <PreviewCardTitle>{collection.name}</PreviewCardTitle>
                {collection.description ? (
                    <PreviewCardDescription>
                        {collection.description}
                    </PreviewCardDescription>
                ) : null}
                <PreviewCardDescription className="text-muted-foreground truncate">
                    <T>Created</T>{" "}
                    <time dateTime={createdAt.toISOString()}>
                        {createdAt.fromNow()}
                    </time>
                    , <T>updated</T>{" "}
                    <time dateTime={updatedAt.toISOString()}>
                        {updatedAt.fromNow()}
                    </time>
                </PreviewCardDescription>
            </div>
        );
    }

    return (
        <div
            className="relative w-full"
            style={{ aspectRatio: String(activeSlide.aspectRatio) }}
        >
            <AnimatePresence initial={false}>
                {/* biome-ignore lint/correctness/useImageSize: parent aspect-ratio drives layout */}
                <motion.img
                    alt={`${collection.name} preview`}
                    animate={{ opacity: 1 }}
                    className="drag-none absolute inset-0 size-full object-cover"
                    decoding="async"
                    draggable={false}
                    exit={{ opacity: 0 }}
                    initial={{ opacity: 0 }}
                    key={activeSlide.src}
                    onError={handleError}
                    src={activeSlide.src}
                    transition={{
                        duration: PREVIEW_CROSSFADE_MS / 1000,
                        ease: "easeOut",
                    }}
                />
            </AnimatePresence>
        </div>
    );
}

interface CollectionsListItemValueProps {
    children: string;
}

function CollectionsListItemValue({ children }: CollectionsListItemValueProps) {
    const { textMatchQuery } = useCollectionsListStore();

    return (
        <div className="flex min-w-0 flex-1 items-center gap-3">
            <span
                className="max-w-full shrink-0 truncate text-sm font-medium tracking-tight"
                title={children}
            >
                <HighlightMark query={textMatchQuery}>{children}</HighlightMark>
            </span>
            <CollectionsListItemHosts />
        </div>
    );
}

function CollectionsListItemHosts() {
    const { collection, isSelected } = useCollectionsListItemContext();

    if (isSelected || collection.hosts.length === 0) {
        return null;
    }

    return (
        <span className="text-muted-foreground invisible max-w-full flex-1 truncate py-px text-[11px] opacity-80 group-hover:visible group-focus-visible:visible">
            {collection.hosts.map(getHostLabel).join(", ")}
        </span>
    );
}

function CollectionsListItemPriorityCombobox() {
    const gt = useGT();
    const { pendingPriorityComboboxOpen } = useCollectionsListStateContext();
    const { onUpdatePriority, setPendingPriorityComboboxOpen } =
        useCollectionsListActionsContext();
    const { collection, source } = useCollectionsListItemContext();
    const { isCollectionActionPending } = useCollectionsPendingActionsContext();

    const isOpen =
        pendingPriorityComboboxOpen?.collectionId === collection.id &&
        pendingPriorityComboboxOpen.source === source;
    const isPriorityPending = isCollectionActionPending(
        "priority",
        collection.id
    );
    const selectedPriority = getPriorityOption(collection.priority);
    const SelectedPriorityIcon = selectedPriority.icon;

    const handleOpenChange = useStableCallback((nextOpen: boolean) => {
        if (isPriorityPending) {
            return;
        }
        if (nextOpen) {
            setPendingPriorityComboboxOpen({
                collectionId: collection.id,
                source,
            });
        } else if (isOpen) {
            setPendingPriorityComboboxOpen(null);
        }
    });

    const handleValueChange = useStableCallback((nextPriority) => {
        if (nextPriority && nextPriority !== collection.priority) {
            onUpdatePriority(collection.id, nextPriority);
        }
        setPendingPriorityComboboxOpen(null);
    });

    return (
        <Combobox
            autoHighlight
            disabled={isPriorityPending}
            items={PRIORITY_COMBOBOX_ITEMS}
            onOpenChange={handleOpenChange}
            onValueChange={handleValueChange}
            open={isOpen}
            value={collection.priority}
        >
            <ComboboxTrigger
                render={
                    <Button
                        aria-label={gt(
                            "Change priority for {name}, currently {priority}",
                            {
                                name: collection.name,
                                priority: selectedPriority.label,
                            }
                        )}
                        className="absolute top-1/2 left-1.25 z-10 size-6 -translate-y-1/2 border-none bg-(--collection-background) text-(--accent-color)"
                        disabled={isPriorityPending}
                        size="icon-xs"
                        title={gt("Organize collections by relevance level")}
                        variant="ghost"
                    />
                }
            >
                <SelectedPriorityIcon
                    aria-hidden
                    className="size-4"
                    focusable="false"
                />
            </ComboboxTrigger>
            <ComboboxPopup
                aria-label={gt("Change collection priority")}
                className="max-w-64"
                positionMethod="fixed"
            >
                <ComboboxInput
                    aria-label={gt("Search priorities")}
                    placeholder={
                        collection.priority === "none"
                            ? gt("Set priority to…")
                            : gt("Change priority to…")
                    }
                    trailing={<Kbd>P</Kbd>}
                />
                <ComboboxEmpty>
                    <T>No matching priorities</T>
                </ComboboxEmpty>
                <ComboboxList>
                    <ComboboxCollection>
                        {(option: PriorityOption) => (
                            <ComboboxItem
                                key={option.value}
                                shouldShowIndicatorLast
                                value={option.value}
                            >
                                <CollectionsComboboxItem icon={option.icon}>
                                    {option.label}
                                </CollectionsComboboxItem>
                            </ComboboxItem>
                        )}
                    </ComboboxCollection>
                </ComboboxList>
            </ComboboxPopup>
        </Combobox>
    );
}

function CollectionsListItemControls({ children }: React.PropsWithChildren) {
    return (
        <div className="absolute top-1/2 right-1 flex h-9 -translate-y-1/2 items-center justify-end gap-1 pointer-fine:pointer-events-none pointer-fine:right-0 pointer-fine:max-w-[calc(100%-2.125rem)] pointer-fine:min-w-9 pointer-fine:gap-0 pointer-fine:pr-1.5">
            {children}
        </div>
    );
}

function CollectionsListItemMeta({
    children,
    className,
    ...props
}: React.ComponentProps<"span">) {
    return (
        <span
            {...props}
            className={cn(
                "pointer-events-none shrink-0 text-xs text-nowrap text-(--text-muted-color) pointer-fine:shrink pointer-fine:truncate pointer-fine:group-focus-within:opacity-0 pointer-fine:group-hover:opacity-0 pointer-fine:focus-visible:opacity-0",
                className
            )}
        >
            {children}&nbsp;
        </span>
    );
}

function CollectionsListItemMenu() {
    const gt = useGT();
    const { favoriteCollectionIdSet, toggleFavorite } =
        useToggleCollectionFavorite();
    const { onDuplicate, onUpdatePriority, requestDelete, requestRename } =
        useCollectionsListActionsContext();
    const { collection } = useCollectionsListItemContext();
    const { isCollectionActionPending } = useCollectionsPendingActionsContext();

    const isFavorite = favoriteCollectionIdSet.has(collection.id);
    const isArchived = collection.priority === "archive";
    const isArchivePending = isCollectionActionPending(
        "priority",
        collection.id
    );
    const updatedAt = dayjs(collection.updatedAt);
    const actionsLabel = gt("Collection actions for {name}", {
        name: collection.name,
    });

    const handleRename = useStableCallback(() => requestRename(collection));
    const handleDelete = useStableCallback(() => requestDelete(collection));
    const handleFavoriteToggle = useStableCallback(() => {
        toggleFavorite(collection);
    });
    const handleDuplicate = useStableCallback(() => onDuplicate(collection));
    const handleArchiveToggle = useStableCallback(() =>
        onUpdatePriority(
            collection.id,
            getToggledArchivePriority(collection.priority)
        )
    );

    return (
        <Menu>
            <MenuTrigger
                render={
                    <Button
                        aria-label={actionsLabel}
                        className="data-popup-open:bg-muted relative size-6 shrink-0 text-(--accent-color) group-focus-within:opacity-100 group-focus:opacity-100 focus-visible:opacity-100 pointer-fine:pointer-events-auto pointer-fine:absolute pointer-fine:right-1.5 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
                        size="icon-xs"
                        title={actionsLabel}
                        variant="ghost"
                    />
                }
            >
                <Ellipsis
                    aria-hidden
                    className="inline-block size-4"
                    focusable="false"
                />
            </MenuTrigger>
            <MenuPopup align="start" side="right">
                <MenuGroup>
                    <MenuGroupLabel className="flex items-center gap-1.5">
                        <T>Collection</T>
                        <Badge size="sm" variant="secondary">
                            {isCollectionPubliclyShared(collection) ? (
                                <>
                                    <Globe
                                        aria-hidden
                                        className="size-3"
                                        focusable="false"
                                    />
                                    <T>Public</T>
                                </>
                            ) : (
                                <>
                                    <LockKeyhole
                                        aria-hidden
                                        className="size-3"
                                        focusable="false"
                                    />
                                    <T>Private</T>
                                </>
                            )}
                        </Badge>
                    </MenuGroupLabel>
                    <MenuItem onClick={handleFavoriteToggle}>
                        <Star
                            aria-hidden
                            className={cn(
                                "text-muted-foreground size-4",
                                isFavorite && "fill-current"
                            )}
                            focusable="false"
                        />
                        {isFavorite ? <T>Unfavorite</T> : <T>Favorite</T>}
                        <MenuShortcut>
                            <AltKbd />F
                        </MenuShortcut>
                    </MenuItem>
                    <MenuItem onClick={handleRename}>
                        <PenLine
                            aria-hidden
                            className="text-muted-foreground size-4"
                            focusable="false"
                        />
                        <T>Rename</T>
                        <MenuShortcut>
                            <AltKbd />E
                        </MenuShortcut>
                    </MenuItem>
                    <MenuItem onClick={handleDuplicate}>
                        <CopyPlus
                            aria-hidden
                            className="text-muted-foreground size-4"
                            focusable="false"
                        />
                        <T>Make a copy</T>
                    </MenuItem>
                    <MenuItem
                        disabled={isArchivePending}
                        onClick={handleArchiveToggle}
                    >
                        {isArchived ? (
                            <ArchiveX
                                aria-hidden
                                className="text-muted-foreground size-4"
                                focusable="false"
                            />
                        ) : (
                            <Archive
                                aria-hidden
                                className="text-muted-foreground size-4"
                                focusable="false"
                            />
                        )}
                        {isArchived ? <T>Unarchive</T> : <T>Archive</T>}
                        <MenuShortcut>
                            <ShiftKbd />
                            <CmdKbd />A
                        </MenuShortcut>
                    </MenuItem>
                </MenuGroup>
                <MenuSeparator />
                <MenuGroup>
                    <CollectionsListItemShareSubmenu />
                    <CollectionsListItemExportSubmenu />
                </MenuGroup>
                <MenuSeparator />
                <MenuGroup>
                    <MenuItem onClick={handleDelete}>
                        <T>Delete</T>
                        <MenuShortcut>⌫</MenuShortcut>
                    </MenuItem>
                </MenuGroup>
                <MenuItem disabled>
                    <div className="text-muted-foreground -mt-0.5 space-y-1 text-[10px] leading-none *:text-nowrap">
                        <div>
                            {gt("Last updated {when}", {
                                when: updatedAt.fromNow(),
                            })}
                        </div>
                        <div>{updatedAt.format("MMM DD, YYYY, h:mm A")}</div>
                    </div>
                </MenuItem>
            </MenuPopup>
        </Menu>
    );
}

function CollectionsListItemShareSubmenu() {
    const { collection } = useCollectionsListItemContext();
    const { isCollectionActionPending } = useCollectionsPendingActionsContext();
    const { syncCollectionShare } = useCollectionsContext();
    const { showError, showSuccess } = useCollectionStatus();
    const copyWithFeedback = useCopyWithFeedback();
    const { copyToClipboard } = useCopyToClipboard();
    const { runCollectionAction } = useCollectionActionRunner();

    const isShared = isCollectionPubliclyShared(collection);
    const isShareActionPending = isCollectionActionPending(
        "share",
        collection.id
    );

    const handleCopyShareLink = useStableCallback(async () => {
        if (!collection.shareId) {
            showError(COPY_SHARE_LINK_MISSING_MESSAGE);
            return;
        }

        await copyWithFeedback(
            buildPublicCollectionShareUrl(collection.shareId),
            `Public link for ${collection.name} copied to the clipboard.`,
            COPY_SHARE_LINK_ERROR_MESSAGE
        );
    });

    const handleDisableShare = useStableCallback(() => {
        runCollectionAction({
            action: "share",
            collection,
            run: async () => {
                const result = await disableCollectionShareSafely({
                    collectionId: collection.id,
                });

                if (result.status === ACTION_STATUS.DISABLED) {
                    syncCollectionShare(result.collection);
                    showSuccess(
                        `${collection.name} is no longer publicly shared.`
                    );
                } else {
                    showError(result.message);
                }
            },
        });
    });

    const handleEnableShare = useStableCallback(() => {
        runCollectionAction({
            accessAction: "share",
            action: "share",
            collection,
            run: async () => {
                const result = await shareCollectionPubliclySafely({
                    collectionId: collection.id,
                });

                if (result.status === ACTION_STATUS.SHARED) {
                    syncCollectionShare(result.collection);
                    const linkCopied = await copyToClipboard(result.shareUrl);
                    showSuccess(
                        linkCopied
                            ? `${collection.name} is now publicly shared. Link copied to the clipboard.`
                            : `${collection.name} is now publicly shared.`
                    );
                } else {
                    showError(result.message);
                }
            },
        });
    });

    return (
        <MenuSub>
            <MenuSubTrigger>
                <ShareArrowSolidIcon
                    aria-hidden
                    className="text-muted-foreground inline-block size-4"
                    focusable="false"
                />
                <T>Share</T>
            </MenuSubTrigger>
            <MenuSubPopup>
                {isShared ? (
                    <MenuItem
                        disabled={isShareActionPending}
                        onClick={handleCopyShareLink}
                    >
                        <Link
                            aria-hidden
                            className="text-muted-foreground size-4"
                            focusable="false"
                        />
                        <T>Copy public link</T>
                    </MenuItem>
                ) : (
                    <MenuItem
                        closeOnClick={false}
                        disabled={isShareActionPending}
                        onClick={handleEnableShare}
                    >
                        <UserRoundPlus
                            aria-hidden
                            className="text-muted-foreground size-4"
                            focusable="false"
                        />
                        <T>Create public link</T>
                    </MenuItem>
                )}
                <MenuItem closeOnClick={false} disabled>
                    <LockKeyhole
                        aria-hidden
                        className="text-muted-foreground size-4"
                        focusable="false"
                    />
                    {isShared ? <T>Anyone with the link</T> : <T>Just me</T>}
                </MenuItem>
                {isShared ? (
                    <MenuItem
                        closeOnClick={false}
                        disabled={isShareActionPending}
                        onClick={handleDisableShare}
                        variant="destructive"
                    >
                        <Trash2
                            aria-hidden
                            className="size-4"
                            focusable="false"
                        />
                        <T>Stop sharing</T>
                    </MenuItem>
                ) : null}
            </MenuSubPopup>
        </MenuSub>
    );
}

function CollectionsListItemExportSubmenu() {
    const gt = useGT();
    const { onCopyLinks, onCopyTitle, onExportCsv, onOpenLinks } =
        useCollectionsListActionsContext();
    const { collection } = useCollectionsListItemContext();
    const { isCollectionActionPending } = useCollectionsPendingActionsContext();
    const { showError, showSuccess } = useCollectionStatus();
    const { runCollectionAction } = useCollectionActionRunner();

    const cancelOpenLinksRef = React.useRef<HTMLButtonElement>(null);

    const hasItems = collection.itemCount > 0;
    const isMarkdownPending = isCollectionActionPending(
        "export-markdown",
        collection.id
    );
    const isNotionPending = isCollectionActionPending("notion", collection.id);

    const handleCopyLinks = useStableCallback(() => onCopyLinks(collection));
    const handleCopyTitle = useStableCallback(() => onCopyTitle(collection));
    const handleExportCsv = useStableCallback(() => onExportCsv(collection));
    const handleOpenLinks = useStableCallback(() => onOpenLinks(collection));
    const handleExportMarkdown = useStableCallback(() => {
        runCollectionAction({
            accessAction: "export",
            action: "export-markdown",
            collection,
            run: async () => {
                const exportMarkdownErrorMessage = gt(
                    "We couldn't export this collection as Markdown. Try again."
                );

                try {
                    const result = await exportCollectionMarkdown({
                        collectionId: collection.id,
                    });

                    if (result.status === "ready") {
                        const blob = new Blob([result.markdown], {
                            type: MIME_TYPES.markdown,
                        });
                        await saveFile(blob, {
                            description: "Markdown file",
                            extension: "md",
                            name: result.name,
                        });

                        showSuccess(
                            gt("Markdown download started for {name}.", {
                                name: collection.name,
                            })
                        );
                        return;
                    }

                    switch (result.status) {
                        case "empty":
                            showError(
                                gt("There are no items in this collection yet.")
                            );
                            return;
                        case "limited":
                            showError(
                                gt("Upgrade to export every item in {name}.", {
                                    name: collection.name,
                                })
                            );
                            return;
                        case "missing":
                            showError(gt("This collection no longer exists."));
                            return;
                        case "too_large":
                            showError(
                                gt(
                                    "This collection is too large to export as one Markdown file. Try exporting a smaller collection or download its notes individually."
                                )
                            );
                            return;
                        case "unauthorized":
                            showError(
                                gt("Sign in again to export collections.")
                            );
                            return;
                        default:
                            showError(exportMarkdownErrorMessage);
                    }
                } catch (error) {
                    if (
                        error instanceof DOMException &&
                        error.name === "AbortError"
                    ) {
                        return;
                    }
                    log.error("Failed to download collection Markdown", {
                        collectionId: collection.id,
                        error,
                    });
                    showError(exportMarkdownErrorMessage);
                }
            },
        });
    });

    const handleSendToNotion = useStableCallback(() => {
        runCollectionAction({
            accessAction: "send to Notion",
            action: "notion",
            collection,
            run: async () => {
                const result = await sendCollectionToNotion({
                    collectionId: collection.id,
                }).catch(() => null);
                if (result === null || result.status === "UNCONFIRMED") {
                    showError(
                        gt(
                            "We couldn't confirm the send. Check Notion before trying again."
                        )
                    );
                    return;
                }

                if (result.status === ACTION_STATUS.SUCCESS) {
                    showSuccess(
                        result.truncated
                            ? gt(
                                  "{name} sent to Notion. Some items were not included.",
                                  {
                                      name: collection.name,
                                  }
                              )
                            : gt("{name} sent to Notion.", {
                                  name: collection.name,
                              })
                    );
                    openExternalUrl(result.pageUrl);
                } else {
                    showError(result.message);
                }
            },
        });
    });

    return (
        <MenuSub>
            <MenuSubTrigger>
                <Download
                    aria-hidden
                    className="text-muted-foreground inline-block size-4"
                    focusable="false"
                />
                <T>Export</T>
            </MenuSubTrigger>
            <MenuSubPopup>
                <MenuItem onClick={handleCopyTitle}>
                    <Copy
                        aria-hidden
                        className="text-muted-foreground size-4"
                        focusable="false"
                    />
                    <T>Copy title</T>
                </MenuItem>
                <MenuItem disabled={!hasItems} onClick={handleCopyLinks}>
                    <CopyCheck
                        aria-hidden
                        className="text-muted-foreground size-4"
                        focusable="false"
                    />
                    <T>Copy all links</T>
                </MenuItem>
                <Dialog>
                    <MenuItem
                        closeOnClick={false}
                        disabled={!hasItems}
                        nativeButton
                        render={<DialogTrigger disabled={!hasItems} />}
                    >
                        <ExternalLink
                            aria-hidden
                            className="text-muted-foreground size-4"
                            focusable="false"
                        />
                        <T>Open all links</T>
                    </MenuItem>
                    <DialogPopup initialFocus={cancelOpenLinksRef}>
                        <DialogHeader>
                            <DialogTitle>
                                <T>Open all links?</T>
                            </DialogTitle>
                            <DialogDescription>
                                <T>
                                    This opens each link from this collection in
                                    a new browser tab. Your browser may block
                                    some tabs.
                                </T>
                            </DialogDescription>
                        </DialogHeader>
                        <DialogFooter>
                            <DialogClose
                                ref={cancelOpenLinksRef}
                                render={<Button variant="ghost" />}
                            >
                                <T>Cancel</T>
                            </DialogClose>
                            <DialogClose
                                onClick={handleOpenLinks}
                                render={<Button />}
                            >
                                <T>Open links</T>
                            </DialogClose>
                        </DialogFooter>
                    </DialogPopup>
                </Dialog>
                <MenuSeparator />
                <MenuItem disabled={!hasItems} onClick={handleExportCsv}>
                    <FileSpreadsheet
                        aria-hidden
                        className="text-muted-foreground size-4"
                        focusable="false"
                    />
                    <T>Export to CSV</T>
                </MenuItem>
                <MenuItem
                    disabled={!hasItems || isMarkdownPending}
                    onClick={handleExportMarkdown}
                >
                    <FileText
                        aria-hidden
                        className="text-muted-foreground size-4"
                        focusable="false"
                    />
                    {isMarkdownPending ? (
                        <T>Exporting Markdown…</T>
                    ) : (
                        <T>Export to Markdown</T>
                    )}
                </MenuItem>
                <MenuItem
                    disabled={!hasItems || isNotionPending}
                    onClick={handleSendToNotion}
                >
                    <NotionIcon
                        aria-hidden
                        className="text-muted-foreground size-4"
                        focusable="false"
                    />
                    {isNotionPending ? (
                        <T>Sending to Notion…</T>
                    ) : (
                        <T>Send to Notion</T>
                    )}
                </MenuItem>
            </MenuSubPopup>
        </MenuSub>
    );
}

interface CollectionShareDialogProps {
    collection: LibraryCollectionSummary;
    collections: LibraryCollectionSummary[];
    onOpenChange: (open: boolean) => void;
    onSelectShareCollection: (collection: LibraryCollectionSummary) => void;
    open: boolean;
}

export function CollectionShareDialog({
    collection,
    collections,
    onOpenChange,
    onSelectShareCollection,
    open,
}: CollectionShareDialogProps) {
    const { isCollectionActionPending } = useCollectionsPendingActionsContext();
    const { syncCollectionShare } = useCollectionsContext();
    const { copyToClipboard } = useCopyToClipboard();
    const { runCollectionAction } = useCollectionActionRunner();
    const [shareErrorMessage, setShareErrorMessage] = React.useState<
        string | null
    >(null);

    const isShareActionPending = isCollectionActionPending(
        "share",
        collection.id
    );

    const handleOpenChange = useStableCallback((nextOpen: boolean) => {
        if (nextOpen || isShareActionPending) {
            return;
        }
        setShareErrorMessage(null);
        onOpenChange(false);
    });

    const handleConfirmShare = useStableCallback(() => {
        runCollectionAction({
            action: "share",
            collection,
            run: async () => {
                setShareErrorMessage(null);

                const result = await shareCollectionPubliclySafely({
                    collectionId: collection.id,
                });

                if (result.status !== ACTION_STATUS.SHARED) {
                    setShareErrorMessage(result.message);
                    return;
                }

                syncCollectionShare(result.collection);
                onOpenChange(false);

                await copyToClipboard(result.shareUrl);
            },
        });
    });

    const handleSelectShareCollection = useStableCallback(
        (entry: LibraryCollectionSummary) => {
            setShareErrorMessage(null);
            onSelectShareCollection(entry);
        }
    );

    return (
        <Dialog onOpenChange={handleOpenChange} open={open}>
            <DialogPopup>
                <DialogHeader>
                    <div className="flex items-center gap-1.5">
                        <LibraryBig
                            aria-hidden
                            className="text-muted-foreground size-4"
                            focusable="false"
                        />
                        <DialogTitle>
                            <T>Share collection?</T>
                        </DialogTitle>
                    </div>
                    <DialogDescription>
                        <T>
                            Create a public, read-only link for{" "}
                            <Var>{collection.name}</Var>.
                        </T>
                    </DialogDescription>
                </DialogHeader>
                {collections.length > 1 ? (
                    <DialogPanel className="grid gap-1">
                        {collections.map((entry) => (
                            <CollectionShareDialogItem
                                collection={entry}
                                isSelected={entry.id === collection.id}
                                key={entry.id}
                                onSelect={handleSelectShareCollection}
                            />
                        ))}
                    </DialogPanel>
                ) : null}
                <ErrorMessage className="px-1 leading-tight italic">
                    {shareErrorMessage}
                </ErrorMessage>
                <DialogFooter>
                    <DialogClose
                        disabled={isShareActionPending}
                        render={<Button size="sm" variant="ghost" />}
                    >
                        <T>Cancel</T>
                    </DialogClose>
                    <Button
                        isLoading={isShareActionPending}
                        onClick={handleConfirmShare}
                        size="sm"
                    >
                        <T>Share and copy link</T>
                    </Button>
                </DialogFooter>
            </DialogPopup>
        </Dialog>
    );
}

interface ItemCollectionsComboboxProps
    extends React.ComponentProps<typeof ComboboxTrigger> {
    items: ArtifactWithCollections[];
    onOpenChange?: (open: boolean) => void;
    onUpdateItemsCollections?: (input: {
        itemIds: string[];
        nextSharedCollectionIds: string[];
        previousSharedCollectionIds: string[];
    }) => Promise<ArtifactsCollectionsUpdateResult>;
    open?: boolean;
    triggerAriaLabel?: string;
}

export function ItemCollectionsCombobox({
    children,
    items,
    onOpenChange,
    onUpdateItemsCollections,
    open,
    render,
    triggerAriaLabel,
    ...props
}: ItemCollectionsComboboxProps) {
    const gt = useGT();
    const { collections } = useCollectionsContext();
    const { onUpdateItemCollections } = useItemsActionsContext();
    const { showError } = useCollectionStatus();
    const [, startTransition] = React.useTransition();

    const sortedItems = BaseUICombobox.createItems(
        sortCollections(collections),
        {
            getLabel: (collection) => collection.name,
            getValue: (collection) => collection.id,
        }
    );
    const sharedCollections = getSharedCollections(items);
    const selectedCollectionIds = sharedCollections.map(
        (collection) => collection.id
    );
    const selectedCount = selectedCollectionIds.length;
    const archivedAssignedCollectionCount = sharedCollections.filter(
        (collection) => collection.priority === "archive"
    ).length;

    const updateSingleItemCollections = useStableCallback(
        async (itemId: string, nextIds: string[]) => {
            let result: ArtifactCollectionsUpdateResult;
            try {
                result = await onUpdateItemCollections(itemId, nextIds);
            } catch (error) {
                log.error("Failed to update item collections", {
                    error,
                    itemId,
                });
                showError(UPDATE_ITEM_COLLECTIONS_ERROR_MESSAGE);
                return;
            }
            if (result.status !== ACTION_STATUS.UPDATED) {
                showError(result.message);
            }
        }
    );

    const updateSharedItemCollections = useStableCallback(
        async (nextIds: string[]) => {
            if (!onUpdateItemsCollections) {
                log.error(
                    "Bulk collection updates require onUpdateItemsCollections.",
                    { itemCount: items.length }
                );
                showError(UPDATE_ITEMS_COLLECTIONS_ERROR_MESSAGE);
                return;
            }
            const itemIds = items.map((item) => item.id);
            let result: ArtifactsCollectionsUpdateResult;
            try {
                result = await onUpdateItemsCollections({
                    itemIds,
                    nextSharedCollectionIds: nextIds,
                    previousSharedCollectionIds: selectedCollectionIds,
                });
            } catch (error) {
                log.error("Failed to update collections for multiple items", {
                    error,
                    itemIds,
                });
                showError(UPDATE_ITEMS_COLLECTIONS_ERROR_MESSAGE);
                return;
            }
            if (result.status !== ACTION_STATUS.UPDATED) {
                showError(result.message);
            }
        }
    );

    const handleValueChange = useStableCallback((nextIds: string[]) => {
        startTransition(async () => {
            const [onlyItem] = items;
            if (items.length === 1 && onlyItem) {
                await updateSingleItemCollections(onlyItem.id, nextIds);
                return;
            }
            await updateSharedItemCollections(nextIds);
        });
    });

    const defaultTriggerAriaLabel =
        selectedCount === 0
            ? gt("Assign collections")
            : gt("Change or add collections ({count} selected)", {
                  count: selectedCount,
              });
    const triggerLabel = triggerAriaLabel ?? defaultTriggerAriaLabel;

    return (
        <Combobox
            autoHighlight
            items={sortedItems}
            multiple
            onOpenChange={onOpenChange}
            onValueChange={handleValueChange}
            open={open}
            value={selectedCollectionIds}
        >
            <ComboboxTrigger
                {...props}
                render={
                    render ?? (
                        <Button
                            aria-label={triggerLabel}
                            size="icon-xs"
                            variant="ghost"
                        />
                    )
                }
            >
                {children ??
                    (selectedCount === 0 ? (
                        <SquircleDashed
                            aria-hidden
                            className="size-4"
                            focusable="false"
                        />
                    ) : (
                        <Squircle
                            aria-hidden
                            className="size-4"
                            focusable="false"
                        />
                    ))}
            </ComboboxTrigger>
            <ComboboxPopup aria-label={gt("Assign collections")}>
                <ComboboxInput
                    aria-label={gt("Search collections")}
                    placeholder={gt("Assign collections…")}
                    trailing={<Kbd>S</Kbd>}
                />
                <ComboboxStatus>
                    {archivedAssignedCollectionCount > 0
                        ? getArchivedCollectionsStatus(
                              archivedAssignedCollectionCount
                          )
                        : null}
                </ComboboxStatus>
                <ComboboxEmpty>
                    <T>No matching collections</T>
                </ComboboxEmpty>
                <ComboboxList>
                    <ComboboxCollection>
                        {(collection: LibraryCollectionSummary) => (
                            <ItemCollectionsComboboxItem
                                collection={collection}
                                key={collection.id}
                            />
                        )}
                    </ComboboxCollection>
                </ComboboxList>
            </ComboboxPopup>
        </Combobox>
    );
}

interface CollectionShareDialogItemProps {
    collection: LibraryCollectionSummary;
    isSelected: boolean;
    onSelect: (collection: LibraryCollectionSummary) => void;
}

function CollectionShareDialogItem({
    collection,
    isSelected,
    onSelect,
}: CollectionShareDialogItemProps) {
    const handleClick = useStableCallback(() => onSelect(collection));

    return (
        <Button
            className={cn("w-full justify-start", isSelected && "bg-accent")}
            onClick={handleClick}
            size="sm"
            variant="ghost"
        >
            <LibraryBig aria-hidden className="size-4" focusable="false" />
            <span className="min-w-0 truncate">{collection.name}</span>
        </Button>
    );
}

interface ItemCollectionsComboboxItemProps {
    collection: LibraryCollectionSummary;
}

function ItemCollectionsComboboxItem({
    collection,
}: ItemCollectionsComboboxItemProps) {
    const isSharedPublicly = isCollectionPubliclyShared(collection);
    const collectionItemStyle = getCollectionItemStyle(collection.name, false);

    return (
        <PreviewCard>
            <PreviewCardTrigger
                render={
                    <ComboboxItem
                        className="group/item"
                        value={collection.id}
                    />
                }
            >
                <div className="flex max-w-56 min-w-0 items-center gap-3">
                    <span
                        aria-hidden
                        className="size-2 shrink-0 rounded-full bg-(--accent-color)"
                        style={collectionItemStyle}
                    />
                    <span className="text-foreground max-w-full min-w-0 flex-1 truncate text-sm">
                        {collection.name}
                    </span>
                    <div className="relative flex w-fit items-center justify-end pl-4">
                        <span className="text-muted-foreground shrink-0 text-xs text-nowrap tabular-nums group-data-highlighted/item:opacity-0">
                            {collection.itemCount}
                        </span>
                        <span
                            aria-hidden
                            className="text-muted-foreground absolute right-0 shrink-0 text-xs text-nowrap opacity-0 group-data-highlighted/item:opacity-100"
                        >
                            <T>Save</T>
                        </span>
                    </div>
                </div>
            </PreviewCardTrigger>
            <PreviewCardPopup
                align="start"
                className="p-3"
                positionMethod="fixed"
                side="right"
            >
                <div className="flex min-w-0 flex-col gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                        <span
                            aria-hidden
                            className="size-2 shrink-0 rounded-full bg-(--accent-color)"
                            style={collectionItemStyle}
                        />
                        <PreviewCardTitle>{collection.name}</PreviewCardTitle>
                    </div>
                    {collection.description ? (
                        <PreviewCardDescription className="line-clamp-4">
                            {collection.description}
                        </PreviewCardDescription>
                    ) : null}
                    <div className="text-muted-foreground flex items-center justify-between gap-3 border-t pt-2 text-xs">
                        <span className="flex min-w-0 items-center gap-1.5">
                            <LibraryBig
                                aria-hidden
                                className="size-3.5 shrink-0"
                                focusable="false"
                            />
                            <span className="tabular-nums">
                                {COMPACT_NUMBER_FORMATTER.format(
                                    collection.itemCount
                                )}{" "}
                                {collection.itemCount === 1 ? (
                                    <T>item</T>
                                ) : (
                                    <T>items</T>
                                )}
                            </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                            {isSharedPublicly ? (
                                <Globe
                                    aria-hidden
                                    className="size-3.5"
                                    focusable="false"
                                />
                            ) : (
                                <LockKeyhole
                                    aria-hidden
                                    className="size-3.5"
                                    focusable="false"
                                />
                            )}
                            {isSharedPublicly ? <T>Public</T> : <T>Private</T>}
                        </span>
                    </div>
                </div>
            </PreviewCardPopup>
        </PreviewCard>
    );
}

function CollectionsCreateDialog() {
    const gt = useGT();
    const { createItemId, isCreateOpen } = useCollectionsListStore();
    const { showSuccess } = useCollectionStatus();
    const { createSubmissionPendingRef, onCloseCreate, syncCollectionCreated } =
        useCollectionsListActionsContext();
    const { enable: enableSmartCollections, isEnabled } =
        useSmartCollectionsToggle();
    const { mutate: mutateSuggestions } = useCollectionsSuggestions();

    const {
        handleOpenChange: handleSubmissionOpenChange,
        isSubmitting,
        runSubmission,
    } = useSubmissionDialog({
        onClose: onCloseCreate,
        submissionPendingRef: createSubmissionPendingRef,
    });

    const nameInputId = React.useId();
    const errorId = React.useId();
    const descriptionInputId = React.useId();
    const descriptionErrorId = React.useId();

    const [formState, setFormState] = React.useState(INITIAL_CREATE_FORM_STATE);

    const {
        descriptionDraft,
        descriptionErrorMessage,
        errorMessage,
        nameDraft,
    } = formState;
    const isDescriptionPending = formState.pendingDescription !== null;
    const isNameValid = normalizeWhitespace(nameDraft).length > 0;

    const handleNameDraftChange = useStableCallback((draft: string) => {
        // Editing the name invalidates any in-flight description request.
        setFormState((current) => ({
            ...current,
            descriptionErrorMessage: null,
            errorMessage: null,
            nameDraft: draft,
            pendingDescription: null,
        }));
    });

    const handleOpenChange = useStableCallback((nextOpen: boolean) => {
        if (nextOpen) {
            return;
        }
        if (createSubmissionPendingRef.current) {
            return;
        }
        setFormState((current) =>
            current.pendingDescription === null
                ? current
                : { ...current, pendingDescription: null }
        );
        handleSubmissionOpenChange(nextOpen);
    });

    const runCreate = useStableCallback(
        (input: {
            description: string | undefined;
            name: string;
            onStart?: () => void;
            shouldRefreshSuggestions: boolean;
            successMessage: (collectionName: string) => string;
        }) => {
            if (formState.pendingDescription !== null) {
                return;
            }
            input.onStart?.();

            runSubmission(async () => {
                const result = await createCollectionAndSync({
                    assignToItemId: createItemId ?? undefined,
                    description: input.description,
                    name: input.name,
                    syncCollectionCreated,
                });
                if (result.status !== ACTION_STATUS.CREATED) {
                    setFormState((current) => ({
                        ...current,
                        errorMessage: result.message,
                    }));
                    return;
                }
                if (input.shouldRefreshSuggestions) {
                    await refreshCollectionSuggestions(
                        mutateSuggestions,
                        "Failed to refresh collection suggestions after creation"
                    );
                }
                showSuccess(input.successMessage(result.collection.name));
                onCloseCreate();
            });
        }
    );

    const handleSubmit = useStableCallback(() => {
        const name = normalizeWhitespace(nameDraft);
        if (name.length === 0) {
            setFormState((current) => ({
                ...current,
                errorMessage: NAME_REQUIRED_MESSAGE,
            }));
            return;
        }

        runCreate({
            description: normalizeWhitespace(descriptionDraft) || undefined,
            name,
            shouldRefreshSuggestions: false,
            successMessage: (collectionName) => `${collectionName} created.`,
        });
    });

    const handleFormSubmit = useStableCallback(
        (event: React.SubmitEvent<HTMLFormElement>) => {
            event.preventDefault();
            handleSubmit();
        }
    );

    const handleNameChange = useStableCallback(
        (event: React.ChangeEvent<HTMLInputElement>) =>
            handleNameDraftChange(event.currentTarget.value)
    );

    const handleDescriptionChange = useStableCallback(
        (event: React.ChangeEvent<HTMLTextAreaElement>) => {
            const nextDescriptionDraft = event.currentTarget.value;
            // Editing the description invalidates any in-flight request.
            setFormState((current) => ({
                ...current,
                descriptionDraft: nextDescriptionDraft,
                descriptionErrorMessage: null,
                pendingDescription: null,
            }));
        }
    );

    const handleGenerateDescription = useStableCallback(async () => {
        const title = normalizeWhitespace(nameDraft);
        if (
            title.length === 0 ||
            formState.pendingDescription !== null ||
            createSubmissionPendingRef.current
        ) {
            return;
        }

        const request = { title };

        setFormState((current) => ({
            ...current,
            descriptionErrorMessage: null,
            pendingDescription: request,
        }));

        try {
            const result = await getCollectionDescriptionSafely({ title });
            // Apply only if this exact request is still current; an edit or a
            // regenerated request invalidates this one.
            setFormState((current) => {
                if (current.pendingDescription !== request) {
                    return current;
                }
                return result.status === ACTION_STATUS.SUCCESS
                    ? {
                          ...current,
                          descriptionDraft: result.description,
                          descriptionErrorMessage: null,
                          pendingDescription: null,
                      }
                    : {
                          ...current,
                          descriptionErrorMessage: result.message,
                          pendingDescription: null,
                      };
            });
        } finally {
            setFormState((current) =>
                current.pendingDescription === request
                    ? { ...current, pendingDescription: null }
                    : current
            );
        }
    });

    const handleCreateFromTemplate = useStableCallback(
        (value: string | null) => {
            if (!value) {
                return;
            }
            const template = TEMPLATES.find(
                (candidate) => candidate.value === value
            );
            if (!template) {
                return;
            }
            runCreate({
                description: template.description,
                name: template.name,
                onStart: () =>
                    setFormState((current) =>
                        current.errorMessage
                            ? { ...current, errorMessage: null }
                            : current
                    ),
                shouldRefreshSuggestions: true,
                successMessage: () => `${template.name} created from template.`,
            });
        }
    );

    const prevIsCreateOpen = usePreviousValue(isCreateOpen);

    if (isCreateOpen !== prevIsCreateOpen && isCreateOpen) {
        setFormState(INITIAL_CREATE_FORM_STATE);
    }

    return (
        <Dialog onOpenChange={handleOpenChange} open={isCreateOpen}>
            <DialogPopup>
                <form className="contents" onSubmit={handleFormSubmit}>
                    <DialogHeader>
                        <div className="flex items-center gap-1">
                            <BrandBadge />
                            <ChevronRight
                                aria-hidden
                                className="inline-block size-3.5 shrink-0"
                                focusable="false"
                            />
                            <DialogTitle className="text-sm font-medium">
                                <T>New collection</T>
                            </DialogTitle>
                        </div>
                    </DialogHeader>
                    <DialogPanel className="space-y-2">
                        <div>
                            <label
                                className="sr-only text-sm font-medium"
                                htmlFor={nameInputId}
                            >
                                <T>Name</T>
                            </label>
                            <Input
                                aria-describedby={
                                    errorMessage ? errorId : undefined
                                }
                                aria-invalid={errorMessage ? true : undefined}
                                autoFocus
                                className="-mx-[calc(--spacing(3)-1px)] text-xl font-semibold tracking-tight"
                                id={nameInputId}
                                isUnstyled
                                maxLength={NAME_MAX_LENGTH}
                                onChange={handleNameChange}
                                placeholder={gt("Collection name")}
                                required
                                size="lg"
                                type="text"
                                value={nameDraft}
                            />
                        </div>
                        <div>
                            <label
                                className="sr-only text-sm font-medium"
                                htmlFor={descriptionInputId}
                            >
                                <T>Description (optional)</T>
                            </label>
                            <div className="relative">
                                <Textarea
                                    aria-describedby={
                                        descriptionErrorMessage
                                            ? descriptionErrorId
                                            : undefined
                                    }
                                    aria-invalid={
                                        descriptionErrorMessage
                                            ? true
                                            : undefined
                                    }
                                    className="-mx-[calc(--spacing(3)-1px)] *:pr-10"
                                    id={descriptionInputId}
                                    isUnstyled
                                    maxLength={DESCRIPTION_MAX_LENGTH}
                                    onChange={handleDescriptionChange}
                                    placeholder={gt(
                                        "Describe what belongs here…"
                                    )}
                                    size="lg"
                                    value={descriptionDraft}
                                />
                                {isNameValid ? (
                                    <Button
                                        aria-label={gt("Suggest a description")}
                                        className="absolute top-0.5 right-0"
                                        disabled={isSubmitting}
                                        isLoading={isDescriptionPending}
                                        onClick={handleGenerateDescription}
                                        size="icon-xs"
                                        title={gt("Suggest a description")}
                                        type="button"
                                        variant="ghost"
                                    >
                                        <PencilSparkles
                                            aria-hidden
                                            focusable="false"
                                        />
                                    </Button>
                                ) : null}
                            </div>
                            {descriptionErrorMessage ? (
                                <ErrorMessage
                                    className="pt-2"
                                    id={descriptionErrorId}
                                >
                                    {descriptionErrorMessage}
                                </ErrorMessage>
                            ) : null}
                        </div>
                        {errorMessage ? (
                            <ErrorMessage className="pt-2" id={errorId}>
                                {errorMessage}
                            </ErrorMessage>
                        ) : null}
                        <Alert>
                            <Lightbulb aria-hidden focusable="false" />
                            <AlertDescription>
                                <p>
                                    Collections keep your best saves and content
                                    in one place. Use them for ongoing goals, or
                                    just to keep things tidy. Smart Collections
                                    can auto-assign matching entries to it – no
                                    extra work for you.{" "}
                                    {isEnabled === false ? (
                                        <Button
                                            className="inline-flex h-fit! w-fit px-0 leading-tight text-inherit!"
                                            onClick={enableSmartCollections}
                                            size="xs"
                                            type="button"
                                            variant="link"
                                        >
                                            Enable Smart Collections
                                        </Button>
                                    ) : null}
                                </p>
                            </AlertDescription>
                        </Alert>
                    </DialogPanel>
                    <DialogFooter>
                        <Combobox
                            autoHighlight
                            items={TEMPLATE_COMBOBOX_ITEMS}
                            onValueChange={handleCreateFromTemplate}
                        >
                            <ComboboxTrigger
                                disabled={isDescriptionPending || isSubmitting}
                                render={
                                    <Button
                                        className="mr-auto -ml-2"
                                        size="xs"
                                        variant="link"
                                    />
                                }
                            >
                                <LibraryBig
                                    aria-hidden
                                    className="mr-0.5! size-4"
                                    focusable="false"
                                />
                                <T>Explore Templates</T>
                            </ComboboxTrigger>
                            <ComboboxPopup
                                align="start"
                                aria-label={gt("Explore Templates")}
                                className="max-w-80"
                            >
                                <ComboboxInput
                                    aria-label={gt(
                                        "Search collection templates"
                                    )}
                                    placeholder={gt(
                                        "Create collection from template…"
                                    )}
                                />
                                <ComboboxEmpty>
                                    <T>No matching templates</T>
                                </ComboboxEmpty>
                                <ComboboxList>
                                    <ComboboxCollection>
                                        {(option) => (
                                            <ComboboxItem
                                                key={option.value}
                                                value={option.value}
                                            >
                                                <div className="flex max-w-80 min-w-0 flex-col gap-0.5">
                                                    <span className="text-foreground min-w-0 truncate text-sm">
                                                        {option.name}
                                                    </span>
                                                    <span className="text-muted-foreground line-clamp-2 text-xs">
                                                        {option.description}
                                                    </span>
                                                </div>
                                            </ComboboxItem>
                                        )}
                                    </ComboboxCollection>
                                </ComboboxList>
                            </ComboboxPopup>
                        </Combobox>
                        <Button
                            disabled={!isNameValid || isDescriptionPending}
                            isLoading={isSubmitting}
                            size="sm"
                            type="submit"
                        >
                            <T>Create collection</T>
                        </Button>
                    </DialogFooter>
                </form>
            </DialogPopup>
        </Dialog>
    );
}

function CollectionsCreateFromSuggestionDialog() {
    const gt = useGT();
    const { pendingSuggestion } = useCollectionsListStateContext();
    const { showSuccess } = useCollectionStatus();
    const { closePendingSuggestion, syncCollectionCreated } =
        useCollectionsListActionsContext();
    const { mutate: mutateSuggestions } = useCollectionsSuggestions();
    const { handleOpenChange, isSubmitting, runSubmission } =
        useSubmissionDialog({ onClose: closePendingSuggestion });

    const isOpen = pendingSuggestion !== null;

    const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

    const prevIsOpen = usePreviousValue(isOpen);

    if (isOpen !== prevIsOpen && isOpen) {
        setErrorMessage(null);
    }

    const handleSubmit = useStableCallback(() => {
        if (!pendingSuggestion) {
            return;
        }

        runSubmission(async () => {
            const result = await createCollectionAndSync({
                description: pendingSuggestion.description,
                name: pendingSuggestion.name,
                syncCollectionCreated,
            });

            if (result.status !== ACTION_STATUS.CREATED) {
                setErrorMessage(result.message);
                return;
            }

            await refreshCollectionSuggestions(
                mutateSuggestions,
                "Failed to refresh collection suggestions after creating from suggestion"
            );
            closePendingSuggestion();
            showSuccess(`${result.collection.name} created from suggestion.`);
        });
    });

    const handleFormSubmit = useStableCallback(
        (event: React.SubmitEvent<HTMLFormElement>) => {
            event.preventDefault();
            handleSubmit();
        }
    );

    return (
        <Dialog onOpenChange={handleOpenChange} open={isOpen}>
            <DialogPopup>
                <form className="contents" onSubmit={handleFormSubmit}>
                    <DialogHeader>
                        <DialogTitle>
                            <T>Create collection from suggestion?</T>
                        </DialogTitle>
                        <DialogDescription>
                            <T>
                                This will create{" "}
                                <Var>
                                    <strong>
                                        {pendingSuggestion?.name ||
                                            gt("a new collection")}
                                    </strong>
                                </Var>{" "}
                                with the suggested description.
                            </T>
                        </DialogDescription>
                    </DialogHeader>
                    <DialogPanel>
                        {pendingSuggestion ? (
                            <p className="text-sm">
                                {pendingSuggestion.description}
                            </p>
                        ) : null}
                        {errorMessage ? (
                            <ErrorMessage className="pt-2">
                                {errorMessage}
                            </ErrorMessage>
                        ) : null}
                    </DialogPanel>
                    <DialogFooter>
                        <DialogClose
                            disabled={isSubmitting}
                            render={<Button size="sm" variant="ghost" />}
                        >
                            <T>Cancel</T>
                        </DialogClose>
                        <Button
                            isLoading={isSubmitting}
                            size="sm"
                            type="submit"
                        >
                            <T>Create collection</T>
                        </Button>
                    </DialogFooter>
                </form>
            </DialogPopup>
        </Dialog>
    );
}

function CollectionsRenameDialog() {
    const gt = useGT();
    const { pendingRename } = useCollectionsListStateContext();
    const { showSuccess } = useCollectionStatus();
    const { closePendingRename, syncCollectionName } =
        useCollectionsListActionsContext();

    const isOpen = pendingRename !== null;
    const pendingRenameId = pendingRename?.id ?? null;
    const pendingRenameName = pendingRename?.name ?? null;

    const [nameDraft, setNameDraft] = React.useState(pendingRenameName ?? "");
    const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
    const { handleOpenChange, isSubmitting, runSubmission } =
        useSubmissionDialog({ onClose: closePendingRename });

    const inputId = React.useId();
    const errorId = React.useId();

    const handleNameDraftChange = useStableCallback((draft: string) => {
        setNameDraft(draft);
        if (errorMessage) {
            setErrorMessage(null);
        }
    });

    const handleNameChange = useStableCallback(
        (event: React.ChangeEvent<HTMLInputElement>) =>
            handleNameDraftChange(event.currentTarget.value)
    );

    const handleSubmit = useStableCallback(() => {
        if (!pendingRename) {
            return;
        }

        const previousName = pendingRename.name;
        const nextName = normalizeWhitespace(nameDraft);

        if (nextName.length === 0) {
            setErrorMessage(NAME_REQUIRED_MESSAGE);
            return;
        }

        if (nextName === previousName) {
            closePendingRename();
            return;
        }

        syncCollectionName(pendingRename.id, nextName);
        runSubmission(async () => {
            const result = await renameCollectionSafely({
                collectionId: pendingRename.id,
                name: nextName,
            });

            if (result.status === ACTION_STATUS.UPDATED) {
                syncCollectionName(
                    result.collection.id,
                    result.collection.name
                );
                closePendingRename();
                showSuccess(`${result.collection.name} renamed.`);
                return;
            }

            syncCollectionName(pendingRename.id, previousName);
            setErrorMessage(result.message);
        });
    });

    const prevPendingRenameId = usePreviousValue(pendingRenameId);
    const prevPendingRenameName = usePreviousValue(pendingRenameName);

    if (
        (pendingRenameId !== prevPendingRenameId ||
            pendingRenameName !== prevPendingRenameName) &&
        pendingRenameId !== null &&
        pendingRenameName !== null
    ) {
        setNameDraft(pendingRenameName);
        setErrorMessage(null);
    }

    const handleFormSubmit = useStableCallback(
        (event: React.SubmitEvent<HTMLFormElement>) => {
            event.preventDefault();
            handleSubmit();
        }
    );

    return (
        <Dialog onOpenChange={handleOpenChange} open={isOpen}>
            <DialogPopup>
                <form className="contents" onSubmit={handleFormSubmit}>
                    <DialogHeader>
                        <DialogTitle>
                            <T>Rename collection</T>
                        </DialogTitle>
                        <DialogDescription>
                            <T>
                                Update how this collection appears across your
                                library.
                            </T>
                        </DialogDescription>
                    </DialogHeader>
                    <DialogPanel>
                        <div>
                            <label
                                className="sr-only text-sm font-medium"
                                htmlFor={inputId}
                            >
                                <T>Name</T>
                            </label>
                            <Input
                                aria-describedby={
                                    errorMessage ? errorId : undefined
                                }
                                aria-invalid={errorMessage ? true : undefined}
                                autoFocus
                                id={inputId}
                                maxLength={NAME_MAX_LENGTH}
                                onChange={handleNameChange}
                                placeholder={gt("Collection name")}
                                required
                                type="text"
                                value={nameDraft}
                            />
                            {errorMessage ? (
                                <ErrorMessage className="pt-2" id={errorId}>
                                    {errorMessage}
                                </ErrorMessage>
                            ) : null}
                        </div>
                    </DialogPanel>
                    <DialogFooter>
                        <DialogClose
                            disabled={isSubmitting}
                            render={<Button size="sm" variant="ghost" />}
                        >
                            <T>Cancel</T>
                        </DialogClose>
                        <Button
                            isLoading={isSubmitting}
                            size="sm"
                            type="submit"
                        >
                            <T>Rename collection</T>
                        </Button>
                    </DialogFooter>
                </form>
            </DialogPopup>
        </Dialog>
    );
}

function CollectionsDeleteDialog() {
    const gt = useGT();
    const { pendingDelete } = useCollectionsListStateContext();
    const { showSuccess } = useCollectionStatus();
    const { closePendingDelete, syncCollectionDeleted } =
        useCollectionsListActionsContext();
    const { handleOpenChange, isSubmitting, runSubmission } =
        useSubmissionDialog({ onClose: closePendingDelete });

    const isOpen = pendingDelete !== null;

    const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

    const prevIsOpen = usePreviousValue(isOpen);

    if (isOpen !== prevIsOpen && isOpen) {
        setErrorMessage(null);
    }

    const handleSubmit = useStableCallback(() => {
        if (!pendingDelete) {
            return;
        }

        runSubmission(async () => {
            const result = await deleteCollectionSafely({
                collectionId: pendingDelete.id,
            });

            if (result.status !== ACTION_STATUS.DELETED) {
                setErrorMessage(result.message);
                return;
            }

            syncCollectionDeleted(result.collection.id);
            closePendingDelete();
            showSuccess(`${result.collection.name} deleted.`);
        });
    });

    const handleFormSubmit = useStableCallback(
        (event: React.SubmitEvent<HTMLFormElement>) => {
            event.preventDefault();
            handleSubmit();
        }
    );

    return (
        <Dialog onOpenChange={handleOpenChange} open={isOpen}>
            <DialogPopup>
                <form className="contents" onSubmit={handleFormSubmit}>
                    <DialogHeader>
                        <DialogTitle>
                            <T>Delete collection?</T>
                        </DialogTitle>
                        <DialogDescription>
                            <T>
                                This will delete{" "}
                                <Var>
                                    <strong>
                                        {pendingDelete?.name ||
                                            gt("this collection")}
                                    </strong>
                                </Var>{" "}
                                from Cache. Saved items will remain in your
                                library, but they won't belong to this
                                collection anymore.
                            </T>
                        </DialogDescription>
                    </DialogHeader>
                    <DialogPanel>
                        {errorMessage ? (
                            <ErrorMessage className="pt-2">
                                {errorMessage}
                            </ErrorMessage>
                        ) : null}
                    </DialogPanel>
                    <DialogFooter>
                        <DialogClose
                            disabled={isSubmitting}
                            render={<Button size="sm" variant="ghost" />}
                        >
                            <T>Cancel</T>
                        </DialogClose>
                        <Button
                            isLoading={isSubmitting}
                            size="sm"
                            type="submit"
                            variant="destructive"
                        >
                            <T>Delete</T>
                        </Button>
                    </DialogFooter>
                </form>
            </DialogPopup>
        </Dialog>
    );
}
