"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { useTimeout } from "@base-ui/utils/useTimeout";
import { cn } from "cn";
import { T } from "gt-next";
import {
    ArrowUpRight,
    Check,
    ChevronDown,
    DownloadIcon,
    ExternalLinkIcon,
    EyeIcon,
    FilePenLineIcon,
    History,
    LinkIcon,
    SearchIcon,
    Star,
    Volume2Icon,
    VolumeXIcon,
    ZoomIn,
} from "lucide-react";
import type { Transition } from "motion/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import * as React from "react";
import { Controlled as ControlledZoom } from "react-medium-image-zoom";
import useSWR from "swr";
import { openSidePanel } from "@/components/artifacts/panel";
import type { ItemPreviewVideo } from "@/components/artifacts/preview";
import { ItemNotePreview, ItemPreview } from "@/components/artifacts/preview";
import { ItemCollectionsCombobox } from "@/components/collections/collections";
import { CommentComposer } from "@/components/comments/composer";
import { useCopyToClipboard } from "@/components/hooks/use-copy-to-clipboard";
import { useIsLastVisited } from "@/components/hooks/use-last-visited";
import { useItemsActionsContext } from "@/components/session/items";
import { AvatarGroup } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
    Collapsible,
    CollapsiblePanel,
    CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
    ContextMenu,
    ContextMenuGroup,
    ContextMenuGroupLabel,
    ContextMenuItem,
    ContextMenuPopup,
    ContextMenuSeparator,
    ContextMenuSub,
    ContextMenuSubPopup,
    ContextMenuSubTrigger,
    ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { AltKbd, CmdKbd, Kbd } from "@/components/ui/kbd";
import {
    Menu,
    MenuGroup,
    MenuGroupLabel,
    MenuItem,
    MenuPopup,
    MenuSeparator,
    MenuSub,
    MenuSubPopup,
    MenuSubTrigger,
    MenuTrigger,
} from "@/components/ui/menu";
import { Spinner } from "@/components/ui/spinner";
import { Ticker } from "@/components/ui/ticker";
import { Toolbar, ToolbarButton } from "@/components/ui/toolbar";
import { getArtifactLabel } from "@/lib/artifacts/display";
import type { ArtifactWithCollections } from "@/lib/artifacts/record";
import {
    ACTION_STATUS,
    FALLBACK_URL,
    ITEM_KIND_DOCUMENT,
    MIME_TYPES,
} from "@/lib/common/constants";
import { parseDate } from "@/lib/common/date";
import { dayjs } from "@/lib/common/dayjs";
import { getOwnerDocument, getOwnerWindow } from "@/lib/common/dom";
import type { FILE_EXTENSION } from "@/lib/common/file";
import { saveFile } from "@/lib/common/file";
import { getImageColors } from "@/lib/common/image-color";
import { isComposingEvent } from "@/lib/common/keyboard";
import { createLogger } from "@/lib/common/logs/console/logger";
import { slugify } from "@/lib/common/string";
import { fetchWithTimeout } from "@/lib/common/timeout";
import {
    normalizeURL,
    openExternalUrl,
    toValidUrl,
    tryParseUrl,
} from "@/lib/common/url";
import { downloadMedia } from "@/lib/integrations/cobalt/actions";
import { isCobaltHost } from "@/lib/integrations/cobalt/utils";
import { getHostIcon } from "@/lib/integrations/resolver";
import { getImagePreviewUrl, getVideoPreviewUrl } from "@/lib/preview/url";

/**
 * How long a card stays eligible for the Smart Collections “just organized”
 * affordance (aria-label). Separate from the CSS animation duration (2.2s).
 */
const SMART_COLLECTED_RECENT_WINDOW_MS = 3 * 60 * 1000;

const log = createLogger("session:item");

const FAVORITE_REVEAL_TIMEOUT_MS = 2000;

const TOOLBAR_SLOT_DURATION_SECONDS = 0.22;

const ITEM_DOWNLOAD_TIMEOUT_MS = 60_000;

const ITEM_DOWNLOAD_FILE_EXTENSION_BY_MIME_TYPE: Partial<
    Record<string, FILE_EXTENSION>
> = {
    [MIME_TYPES.avif]: "avif",
    [MIME_TYPES.bmp]: "bmp",
    [MIME_TYPES.gif]: "gif",
    [MIME_TYPES.ico]: "ico",
    [MIME_TYPES.jfif]: "jfif",
    [MIME_TYPES.jpg]: "jpg",
    [MIME_TYPES.mov]: "mov",
    [MIME_TYPES.mp4]: "mp4",
    [MIME_TYPES.png]: "png",
    [MIME_TYPES.svg]: "svg",
    [MIME_TYPES.webp]: "webp",
    [MIME_TYPES.webm]: "webm",
};

interface ItemCardActionProps {
    surface: "menu" | "contextMenu";
}

const ITEM_CARD_ACTIONS: {
    Component: (props: ItemCardActionProps) => React.ReactElement;
    id: string;
    isAvailable?: (data: ItemCardDataContext) => boolean;
    separatorBefore?: boolean;
}[] = [
    { Component: ItemCardFavoriteAction, id: "favorite" },
    {
        Component: ItemCardNoteAction,
        id: "edit-note",
        isAvailable: ({ isNote }) => isNote,
    },
    {
        Component: ItemCardQuickLookAction,
        id: "side",
        isAvailable: ({ item }) =>
            item.kind !== ITEM_KIND_DOCUMENT &&
            toValidUrl(normalizeURL(item.url)) !== FALLBACK_URL,
    },
    {
        Component: ItemCardZoomAction,
        id: "zoom",
        isAvailable: ({ previewImageUrl }) => previewImageUrl !== null,
    },
    {
        Component: ItemCardOpenLinkAction,
        id: "open-link",
        isAvailable: ({ isNote }) => !isNote,
    },
    {
        Component: ItemCardCopyLinkAction,
        id: "copy-link",
        isAvailable: ({ isNote }) => !isNote,
    },
    {
        Component: ItemCardDownloadAction,
        id: "download",
        isAvailable: ({ isNote, item }) =>
            !isNote && item.kind === "link" && isCobaltHost(item.url),
        separatorBefore: true,
    },
    { Component: ItemCardFindSimilarAction, id: "find-similar" },
    {
        Component: ItemCardWaybackAction,
        id: "wayback",
        isAvailable: ({ isNote }) => !isNote,
    },
    {
        Component: ItemCardDeleteAction,
        id: "delete",
        separatorBefore: true,
    },
];

interface ItemHoverVideo extends ItemPreviewVideo {
    handlePointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
    handlePointerEnter: () => void;
    handlePointerLeave: () => void;
    handleSoundToggle: (event: React.MouseEvent) => void;
    isVideoLoading: boolean;
}

// Grouping by collection can mount the same artifact in more than one section.
export interface ItemCardTarget {
    groupKey: string;
    itemId: string;
}

export interface ItemCardSubscribableValue<T> {
    get: () => T;
    set: (next: T) => void;
    subscribe: (listener: () => void) => () => void;
}

export interface ItemCardEnvironmentContext {
    hoveredCardRef: React.RefObject<ItemCardTarget | null>;
    markVisited: (itemId: string) => void;
    openPickerTargetStore: ItemCardSubscribableValue<ItemCardTarget | null>;
    pendingDeleteItemIdStore: ItemCardSubscribableValue<string | null>;
    pinnedCardRef: React.RefObject<ItemCardTarget | null>;
}

interface ItemCardDataContext {
    displayTitle: string;
    groupKey: string;
    isFavorite: boolean;
    isNote: boolean;
    item: ArtifactWithCollections;
    previewImageUrl: string | null;
}

interface ItemCardDownloadContext {
    isDownloading: boolean;
    onDownload: () => void;
}

interface ItemCardZoomContext {
    isZoomed: boolean;
    onZoomChange: (nextZoomed: boolean) => void;
    onZoomIn: () => void;
}

interface ItemCardSurfaceContext {
    isMenuOpen: boolean;
    isOverlayOpen: boolean;
    onMenuOpenChange: (open: boolean) => void;
}

export const ItemCardEnvironmentContext =
    React.createContext<ItemCardEnvironmentContext | null>(null);

function useItemCardEnvironmentContext(): ItemCardEnvironmentContext {
    const context = React.use(ItemCardEnvironmentContext);
    if (!context) {
        throw new Error(
            "ItemCard components must be used inside <ItemCardEnvironmentContext>."
        );
    }
    return context;
}

function useIsItemPickerOpen(groupKey: string, itemId: string): boolean {
    const { openPickerTargetStore } = useItemCardEnvironmentContext();

    return React.useSyncExternalStore(
        openPickerTargetStore.subscribe,
        () =>
            matchesItemCardTarget(
                openPickerTargetStore.get(),
                groupKey,
                itemId
            ),
        () => false
    );
}

function useIsItemDeletePending(itemId: string): boolean {
    const { pendingDeleteItemIdStore } = useItemCardEnvironmentContext();

    return React.useSyncExternalStore(
        pendingDeleteItemIdStore.subscribe,
        () => pendingDeleteItemIdStore.get() === itemId,
        () => false
    );
}

const ItemCardDataContext = React.createContext<ItemCardDataContext | null>(
    null
);

function useItemCardDataContext(): ItemCardDataContext {
    const context = React.use(ItemCardDataContext);
    if (!context) {
        throw new Error("ItemCard components must be used inside <ItemCard>.");
    }
    return context;
}

const ItemCardDownloadContext =
    React.createContext<ItemCardDownloadContext | null>(null);

function useItemCardDownloadContext(): ItemCardDownloadContext {
    const context = React.use(ItemCardDownloadContext);
    if (!context) {
        throw new Error("ItemCard components must be used inside <ItemCard>.");
    }
    return context;
}

const ItemCardZoomContext = React.createContext<ItemCardZoomContext | null>(
    null
);

function useItemCardZoomContext(): ItemCardZoomContext {
    const context = React.use(ItemCardZoomContext);
    if (!context) {
        throw new Error("ItemCard components must be used inside <ItemCard>.");
    }
    return context;
}

const ItemCardSurfaceContext =
    React.createContext<ItemCardSurfaceContext | null>(null);

function useItemCardSurfaceContext(): ItemCardSurfaceContext {
    const context = React.use(ItemCardSurfaceContext);
    if (!context) {
        throw new Error(
            "ItemCard surfaces must be used inside <ItemCardSurface>."
        );
    }
    return context;
}

function useItemHoverVideo(videoSrc: string | null): ItemHoverVideo {
    const videoRef = React.useRef<HTMLVideoElement | null>(null);
    const [isHovered, setIsHovered] = React.useState(false);
    const [isSoundEnabled, setIsSoundEnabled] = React.useState(true);
    const [hasVideoFailed, setHasVideoFailed] = React.useState(false);
    const [hasVideoStarted, setHasVideoStarted] = React.useState(false);
    const [prevVideoSrc, setPrevVideoSrc] = React.useState(videoSrc);

    if (videoSrc !== prevVideoSrc) {
        setPrevVideoSrc(videoSrc);
        setHasVideoStarted(false);
        setHasVideoFailed(false);
    }

    const canRenderVideo = videoSrc !== null && videoSrc.length > 0;
    const shouldLoadVideo = isHovered && canRenderVideo && !hasVideoFailed;
    const isVideoLoading = !hasVideoStarted && shouldLoadVideo;

    const stopHoverPlayback = useStableCallback(() => {
        setIsHovered(false);
        const video = videoRef.current;
        if (!video) {
            return;
        }
        video.pause();
        video.currentTime = 0;
    });

    const handlePointerEnter = useStableCallback(() => {
        setIsHovered(true);
        setHasVideoFailed(false);
    });

    const handlePointerDown = useStableCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            const ownerWindow = getOwnerWindow(event.currentTarget);
            const target = event.target;
            if (
                target instanceof ownerWindow.Element &&
                target.closest("button") !== null
            ) {
                return;
            }
            stopHoverPlayback();
        }
    );

    const handleCanPlay = useStableCallback(
        (event: React.SyntheticEvent<HTMLVideoElement>) => {
            const video = event.currentTarget;
            if (video !== videoRef.current) {
                return;
            }
            setHasVideoStarted(true);
            if (!isHovered || hasVideoFailed) {
                return;
            }
            video.play().catch((error: unknown) => {
                log.debug("Failed to play hover preview", { error });
            });
        }
    );

    const handleVideoError = useStableCallback(
        (event: React.SyntheticEvent<HTMLVideoElement>) => {
            const video = event.currentTarget;
            if (video !== videoRef.current) {
                return;
            }
            log.debug("Video source failed to load", {
                mediaError: video.error,
                networkState: video.networkState,
                readyState: video.readyState,
                videoSrc,
            });
            setHasVideoFailed(true);
        }
    );

    const handleSoundToggle = useStableCallback((event: React.MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        setIsSoundEnabled((prev) => !prev);
    });

    const playbackSrc = shouldLoadVideo ? videoSrc : null;
    React.useEffect(() => {
        const video = videoRef.current;
        if (
            !video ||
            playbackSrc === null ||
            video.getAttribute("src") !== playbackSrc
        ) {
            return;
        }

        video.play().catch((error: unknown) => {
            log.debug("Failed to resume hover preview", { error });
        });
    }, [playbackSrc]);

    React.useEffect(() => {
        if (!shouldLoadVideo) {
            return;
        }

        const ownerDocument = getOwnerDocument(videoRef.current);
        const handleVisibilityChange = () => {
            if (ownerDocument.hidden) {
                stopHoverPlayback();
                return;
            }
            const previewRoot = videoRef.current?.parentElement;
            if (previewRoot?.matches(":hover")) {
                setIsHovered(true);
            }
        };

        ownerDocument.addEventListener(
            "visibilitychange",
            handleVisibilityChange
        );
        return () => {
            ownerDocument.removeEventListener(
                "visibilitychange",
                handleVisibilityChange
            );
            const video = videoRef.current;
            if (!video) {
                return;
            }
            video.pause();
            video.currentTime = 0;
        };
    }, [shouldLoadVideo, stopHoverPlayback]);

    return {
        handleCanPlay,
        handlePointerDown,
        handlePointerEnter,
        handlePointerLeave: stopHoverPlayback,
        handleSoundToggle,
        handleVideoError,
        isSoundEnabled,
        isVideoLoading,
        shouldLoadVideo,
        videoRef,
    };
}

function useItemHoverReveal(allowReveal: boolean) {
    const [isRevealed, setIsRevealed] = React.useState(false);
    const timeout = useTimeout();

    const handleRevealStart = useStableCallback(() => {
        if (!allowReveal) {
            return;
        }
        timeout.start(FAVORITE_REVEAL_TIMEOUT_MS, () => {
            setIsRevealed(true);
        });
    });

    const handleRevealEnd = useStableCallback(() => {
        timeout.clear();
        setIsRevealed(false);
    });

    return { handleRevealEnd, handleRevealStart, isRevealed };
}

function formatWaybackTimestamp(daysOffset: number): string {
    return dayjs().add(daysOffset, "day").format("YYYYMMDDHHmmss");
}

function getItemDownloadFileExtension(
    url: string,
    contentType: string | null
): FILE_EXTENSION | null {
    const normalizedContentType = contentType
        ?.split(";", 1)[0]
        ?.trim()
        .toLowerCase();

    const contentTypeExtension =
        normalizedContentType &&
        ITEM_DOWNLOAD_FILE_EXTENSION_BY_MIME_TYPE[normalizedContentType];

    if (contentTypeExtension) {
        return contentTypeExtension;
    }

    const pathname = tryParseUrl(url)?.pathname;
    if (!pathname) {
        return null;
    }

    let urlExtension = pathname
        .slice(pathname.lastIndexOf(".") + 1)
        .toLowerCase();
    if (urlExtension === "jpeg") {
        urlExtension = "jpg";
    }
    return (
        Object.values(ITEM_DOWNLOAD_FILE_EXTENSION_BY_MIME_TYPE).find(
            (extension) => extension === urlExtension
        ) ?? null
    );
}

function formatItemDate(dateValue: Date | string | null | undefined): string {
    const date = parseDate(dateValue);
    if (!date) {
        return "";
    }
    return date.toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
    });
}

async function saveItemMedia(item: ArtifactWithCollections): Promise<void> {
    if (item.kind !== "link" || !isCobaltHost(item.url)) {
        throw new Error("Media downloads are not available for this host.");
    }

    const result = await downloadMedia(item.url);
    if (result.status !== ACTION_STATUS.SUCCESS) {
        throw new Error(result.message);
    }

    const response = await fetchWithTimeout(
        result.downloadUrl,
        {},
        ITEM_DOWNLOAD_TIMEOUT_MS
    );
    if (!response.ok) {
        throw new Error(`Failed to fetch media download (${response.status})`);
    }

    const blob = await response.blob();
    const extension = getItemDownloadFileExtension(
        response.url || result.downloadUrl,
        response.headers.get("content-type") || blob.type
    );
    if (!extension) {
        throw new Error("Could not determine the downloaded media type.");
    }

    await saveFile(blob, {
        description: "Media file",
        extension,
        name: slugify(getArtifactLabel(item, "full")) || "cache-media",
    });
}

/**
 * True when Smart Collections assigned memberships recently enough that the
 * library card may surface a temporary intelligence affordance.
 */
function isRecentlySmartCollected(
    smartCollectedAt: Date | string | null | undefined,
    nowMs = Date.now()
): boolean {
    const collectedAt = parseDate(smartCollectedAt);
    if (!collectedAt) {
        return false;
    }
    const ageMs = nowMs - collectedAt.getTime();
    return ageMs >= 0 && ageMs < SMART_COLLECTED_RECENT_WINDOW_MS;
}

function matchesItemCardTarget(
    target: ItemCardTarget | null,
    groupKey: string,
    itemId: string
) {
    return target?.groupKey === groupKey && target.itemId === itemId;
}

interface ItemCardProps extends React.PropsWithChildren {
    groupKey: string;
    value: ArtifactWithCollections;
}

export function ItemCard({ children, groupKey, value }: ItemCardProps) {
    const contextValue: ItemCardDataContext = {
        displayTitle: getArtifactLabel(value, "full"),
        groupKey,
        isFavorite: value.favoritedAt !== null,
        isNote: value.kind === ITEM_KIND_DOCUMENT,
        item: value,
        previewImageUrl: getImagePreviewUrl(value.url),
    };

    return (
        <ItemCardDataContext value={contextValue}>
            <ItemCardZoomProvider>
                <ItemCardDownloadProvider>{children}</ItemCardDownloadProvider>
            </ItemCardZoomProvider>
        </ItemCardDataContext>
    );
}

export function ItemCardSurface({ children }: React.PropsWithChildren) {
    const { groupKey, item } = useItemCardDataContext();
    const { hoveredCardRef, pinnedCardRef } = useItemCardEnvironmentContext();
    const itemId = item.id;
    const isPickerOpen = useIsItemPickerOpen(groupKey, itemId);
    const [isMenuOpen, setIsMenuOpen] = React.useState(false);
    const [isContextMenuOpen, setIsContextMenuOpen] = React.useState(false);
    const isPointerOverCardRef = React.useRef(false);
    const isHoverPinned = isMenuOpen || isContextMenuOpen || isPickerOpen;

    React.useEffect(
        () => () => {
            if (
                matchesItemCardTarget(hoveredCardRef.current, groupKey, itemId)
            ) {
                hoveredCardRef.current = null;
            }
            if (
                matchesItemCardTarget(pinnedCardRef.current, groupKey, itemId)
            ) {
                pinnedCardRef.current = null;
            }
        },
        [groupKey, hoveredCardRef, itemId, pinnedCardRef]
    );

    React.useEffect(() => {
        if (isHoverPinned) {
            const target = { groupKey, itemId };
            pinnedCardRef.current = target;
            hoveredCardRef.current = target;
            return;
        }
        if (!matchesItemCardTarget(pinnedCardRef.current, groupKey, itemId)) {
            return;
        }
        pinnedCardRef.current = null;
        if (
            !isPointerOverCardRef.current &&
            matchesItemCardTarget(hoveredCardRef.current, groupKey, itemId)
        ) {
            hoveredCardRef.current = null;
        }
    }, [groupKey, hoveredCardRef, isHoverPinned, itemId, pinnedCardRef]);

    const handleMouseEnter = useStableCallback(() => {
        isPointerOverCardRef.current = true;
        const pinned = pinnedCardRef.current;
        if (pinned && !matchesItemCardTarget(pinned, groupKey, itemId)) {
            return;
        }
        hoveredCardRef.current = { groupKey, itemId };
    });

    const handleMouseLeave = useStableCallback(() => {
        isPointerOverCardRef.current = false;
        if (
            !isHoverPinned &&
            matchesItemCardTarget(hoveredCardRef.current, groupKey, itemId)
        ) {
            hoveredCardRef.current = null;
        }
    });

    const contextValue: ItemCardSurfaceContext = {
        isMenuOpen,
        isOverlayOpen: isMenuOpen || isContextMenuOpen,
        onMenuOpenChange: setIsMenuOpen,
    };

    return (
        <ItemCardSurfaceContext value={contextValue}>
            <ContextMenu onOpenChange={setIsContextMenuOpen}>
                <ContextMenuTrigger
                    className="group before:bg-muted/50 relative flex shrink-0 flex-col ease-out before:absolute before:-inset-x-2 before:-top-2 before:bottom-0 before:-z-10 before:rounded-xl before:opacity-0 before:transition-transform before:ease-out hover:before:opacity-100 focus-visible:outline-none active:before:opacity-80!"
                    onMouseEnter={handleMouseEnter}
                    onMouseLeave={handleMouseLeave}
                    role="group"
                >
                    {children}
                </ContextMenuTrigger>
                <ContextMenuPopup>
                    <ItemCardPopupContent surface="contextMenu" />
                </ContextMenuPopup>
            </ContextMenu>
        </ItemCardSurfaceContext>
    );
}

export function ItemCardTrigger() {
    const { displayTitle, isFavorite, isNote, item, previewImageUrl } =
        useItemCardDataContext();
    const { markVisited } = useItemCardEnvironmentContext();
    const { onItemFavoriteToggle, onOpenInNewTab, onOpenNote } =
        useItemsActionsContext();
    const { isZoomed, onZoomChange } = useItemCardZoomContext();

    const hasNoteContent = (item.contentText ?? "").trim().length > 0;
    const previewVideoUrl = getVideoPreviewUrl(item.url);

    const hover = useItemHoverVideo(isNote ? null : previewVideoUrl);
    const {
        handlePointerDown,
        handlePointerEnter: handleHoverPointerEnter,
        handlePointerLeave: handleHoverPointerLeave,
        handleSoundToggle,
        isSoundEnabled,
        isVideoLoading,
        shouldLoadVideo,
    } = hover;

    const { handleRevealEnd, handleRevealStart, isRevealed } =
        useItemHoverReveal(!isNote);

    const handleOpen = useStableCallback(() => {
        if (isNote) {
            onOpenNote(item);
            return;
        }
        onOpenInNewTab(item);
        markVisited(item.id);
    });

    const handleToggleFavorite = useStableCallback(() => {
        onItemFavoriteToggle(item);
    });

    const handleOpenKeyDown = useStableCallback(
        (event: React.KeyboardEvent<HTMLElement>) => {
            if (
                event.target !== event.currentTarget ||
                isComposingEvent(event)
            ) {
                return;
            }

            const isActivationKey =
                event.key === "Enter" || (isNote && event.key === " ");
            if (!isActivationKey) {
                return;
            }

            if (event.key === " ") {
                event.preventDefault();
            }
            handleOpen();
        }
    );

    const handlePointerEnter = useStableCallback(() => {
        handleHoverPointerEnter();
        handleRevealStart();
    });

    const handlePointerLeave = useStableCallback(() => {
        handleHoverPointerLeave();
        handleRevealEnd();
    });

    return (
        // biome-ignore lint/a11y/noNoninteractiveElementInteractions: handlers
        // biome-ignore lint/a11y/noStaticElementInteractions: handlers
        // biome-ignore lint/a11y/useAriaPropsSupportedByRole: role is always link or button
        <div
            aria-label={displayTitle}
            className={cn(
                "squircle group/preview focus-visible:border-ring focus-visible:ring-ring relative flex flex-col overflow-clip rounded-xl focus-visible:ring-2 focus-visible:outline-none",
                { "bg-muted/90": isNote }
            )}
            onClick={handleOpen}
            onKeyDown={handleOpenKeyDown}
            onPointerDown={handlePointerDown}
            onPointerEnter={handlePointerEnter}
            onPointerLeave={handlePointerLeave}
            role={isNote ? "button" : "link"}
            tabIndex={0}
        >
            {isNote ? (
                <ItemNotePreview
                    contentMarkdown={
                        hasNoteContent && item.contentMarkdown
                            ? item.contentMarkdown
                            : null
                    }
                    contentText={item.contentText}
                />
            ) : (
                <>
                    <ControlledZoom
                        isZoomed={isZoomed}
                        onZoomChange={onZoomChange}
                    >
                        <ItemPreview
                            hover={hover}
                            src={previewImageUrl}
                            videoSrc={previewVideoUrl}
                        />
                    </ControlledZoom>
                    <ItemCardToolbar
                        isFavorite={isFavorite}
                        isRevealed={isRevealed}
                        isSoundEnabled={isSoundEnabled}
                        isVideoLoading={isVideoLoading}
                        itemId={item.id}
                        onOpen={handleOpen}
                        onToggleFavorite={handleToggleFavorite}
                        onToggleSound={handleSoundToggle}
                        shouldLoadVideo={shouldLoadVideo}
                    />
                </>
            )}
            <div
                aria-hidden
                className="squircle ring-foreground/5 pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset"
            />
        </div>
    );
}

export function ItemCardControls() {
    const { groupKey, item } = useItemCardDataContext();
    const { openPickerTargetStore } = useItemCardEnvironmentContext();
    const itemId = item.id;
    const isPickerOpen = useIsItemPickerOpen(groupKey, itemId);

    const showSmartCollectionsIndicator =
        item.collections.length > 0 &&
        isRecentlySmartCollected(item.smartCollectedAt);

    const handlePickerOpenChange = useStableCallback((nextOpen: boolean) => {
        if (nextOpen) {
            openPickerTargetStore.set({ groupKey, itemId });
        } else if (
            matchesItemCardTarget(openPickerTargetStore.get(), groupKey, itemId)
        ) {
            openPickerTargetStore.set(null);
        }
    });

    // A virtualized or collapsed card can disappear without closing its popup,
    // including between a shortcut targeting it and the open state committing.
    React.useEffect(
        () => () => {
            if (
                matchesItemCardTarget(
                    openPickerTargetStore.get(),
                    groupKey,
                    itemId
                )
            ) {
                openPickerTargetStore.set(null);
            }
        },
        [groupKey, itemId, openPickerTargetStore]
    );

    return (
        <div className="flex items-center py-1.5">
            <ItemCollectionsCombobox
                items={[item]}
                onOpenChange={handlePickerOpenChange}
                open={isPickerOpen}
                triggerAriaLabel={
                    showSmartCollectionsIndicator
                        ? "Smart Collections just organized this"
                        : undefined
                }
            >
                {showSmartCollectionsIndicator ? (
                    <ItemCardSmartCollectionsIndicator />
                ) : null}
            </ItemCollectionsCombobox>
            <ItemCardTitleMenu />
        </div>
    );
}

interface ItemCardToolbarProps {
    isFavorite: boolean;
    isRevealed: boolean;
    isSoundEnabled: boolean;
    isVideoLoading: boolean;
    itemId: string;
    onOpen: () => void;
    onToggleFavorite: () => void;
    onToggleSound: (event: React.MouseEvent) => void;
    shouldLoadVideo: boolean;
}

function ItemCardToolbar({
    isFavorite,
    isRevealed,
    isSoundEnabled,
    isVideoLoading,
    itemId,
    onOpen,
    onToggleFavorite,
    onToggleSound,
    shouldLoadVideo,
}: ItemCardToolbarProps): React.ReactElement {
    const isLastVisited = useIsLastVisited(itemId);
    const shouldReduceMotion = useReducedMotion();

    const shouldShowFavoriteControl = isFavorite || isRevealed;
    const isPinned = isFavorite || isLastVisited;

    const slotTransition: Transition = {
        duration: shouldReduceMotion ? 0 : TOOLBAR_SLOT_DURATION_SECONDS,
        ease: "easeOut",
    };

    const handleCardKeyDown = useStableCallback(
        (event: React.KeyboardEvent) => {
            if (event.key === "Enter") {
                event.stopPropagation();
            }
        }
    );

    const handleFavoriteClick = useStableCallback((event: React.MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        onToggleFavorite();
    });

    const handleOpenClick = useStableCallback((event: React.MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        onOpen();
    });

    const SoundIcon = isSoundEnabled ? Volume2Icon : VolumeXIcon;

    return (
        <Toolbar
            aria-label="Preview actions"
            className={cn(
                "squircle absolute right-2 bottom-2 z-10 w-auto justify-end gap-px overflow-hidden rounded-lg bg-black/55 p-0.5 text-white shadow-lg transition-opacity group-hover/preview:transition-none",
                !isPinned &&
                    "opacity-0 group-hover/preview:opacity-100 focus-within:opacity-100"
            )}
        >
            <AnimatePresence initial={false}>
                {isLastVisited ? (
                    <ItemCardToolbarSlot
                        key="visited"
                        transition={slotTransition}
                    >
                        <span className="truncate px-1 text-[11px] font-medium">
                            <T>Last visited</T>
                        </span>
                    </ItemCardToolbarSlot>
                ) : null}
                {isVideoLoading ? (
                    <ItemCardToolbarSlot
                        key="loading"
                        transition={slotTransition}
                    >
                        <Spinner
                            aria-hidden
                            className="mx-1 size-3.5"
                            focusable="false"
                        />
                    </ItemCardToolbarSlot>
                ) : null}
                {!isVideoLoading && shouldLoadVideo ? (
                    <ItemCardToolbarSlot
                        key="sound"
                        transition={slotTransition}
                    >
                        <ToolbarButton
                            aria-label={
                                isSoundEnabled
                                    ? "Mute video preview"
                                    : "Enable video preview sound"
                            }
                            aria-pressed={isSoundEnabled}
                            className="size-5 text-white transition-none hover:bg-white/15 focus-visible:ring-white/70"
                            onClick={onToggleSound}
                            onKeyDown={handleCardKeyDown}
                        >
                            <SoundIcon
                                aria-hidden
                                className="size-3.5"
                                focusable="false"
                            />
                        </ToolbarButton>
                    </ItemCardToolbarSlot>
                ) : null}
                {shouldShowFavoriteControl ? (
                    <ItemCardToolbarSlot
                        key="favorite"
                        transition={slotTransition}
                    >
                        <ToolbarButton
                            aria-label={
                                isFavorite
                                    ? "Remove from Favorites"
                                    : "Add to Favorites"
                            }
                            aria-pressed={isFavorite}
                            className="size-5 text-white transition-none hover:bg-white/15 focus-visible:ring-white/70"
                            onClick={handleFavoriteClick}
                            onKeyDown={handleCardKeyDown}
                        >
                            <Star
                                aria-hidden
                                className={cn(
                                    "size-3.5",
                                    isFavorite && "fill-current"
                                )}
                                focusable="false"
                            />
                        </ToolbarButton>
                    </ItemCardToolbarSlot>
                ) : null}
            </AnimatePresence>
            <ToolbarButton
                aria-label="Open"
                className="size-5 text-white transition-none hover:bg-white/15 focus-visible:ring-white/70"
                onClick={handleOpenClick}
                onKeyDown={handleCardKeyDown}
            >
                <ArrowUpRight
                    aria-hidden
                    className="size-3.5"
                    focusable="false"
                />
            </ToolbarButton>
        </Toolbar>
    );
}

interface ItemCardToolbarSlotProps extends React.PropsWithChildren {
    transition: Transition;
}

function ItemCardToolbarSlot({
    children,
    transition,
}: ItemCardToolbarSlotProps): React.ReactElement {
    return (
        <motion.span
            animate={{ opacity: 1, width: "auto" }}
            className="flex items-center overflow-hidden [&_button:focus-visible]:ring-inset"
            exit={{ opacity: 0, width: 0 }}
            initial={{ opacity: 0, width: 0 }}
            transition={transition}
        >
            {children}
        </motion.span>
    );
}

function ItemCardSmartCollectionsIndicator() {
    return (
        <svg
            aria-hidden="true"
            className="size-4"
            fill="none"
            focusable="false"
            role="img"
            viewBox="0 0 24 24"
        >
            <path
                d="M12 3c7.2 0 9 1.8 9 9s-1.8 9-9 9-9-1.8-9-9 1.8-9 9-9"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
            />
            <path
                className="animate-smart-collections-indicator"
                d="M12 3c7.2 0 9 1.8 9 9s-1.8 9-9 9-9-1.8-9-9 1.8-9 9-9"
                fill="none"
                pathLength={1}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2.25}
            />
        </svg>
    );
}

interface ItemCardColorSwatchProps {
    name: string;
    value: string;
}

function ItemCardColorSwatch({ name, value }: ItemCardColorSwatchProps) {
    const { copyToClipboard, isCopied } = useCopyToClipboard();

    const handleCopy = useStableCallback(() => copyToClipboard(value));

    return (
        <button
            aria-label={`Copy ${name}`}
            className="relative flex size-4.5 items-center justify-center rounded-full"
            onClick={handleCopy}
            style={{ backgroundColor: value }}
            title={name}
            type="button"
        >
            {isCopied ? (
                <>
                    <Check className="text-foreground size-3" />
                    <span className="bg-background text-success-foreground absolute -bottom-4 rounded-xl text-[11px] text-nowrap">
                        Copied!
                    </span>
                </>
            ) : null}
        </button>
    );
}

function ItemCardColorPalette({ src }: { src: string }) {
    // src must serve same-origin image bytes (proxy delivery): a redirect
    // URL taints the canvas on cross-origin upstreams and yields no colors.
    const { data } = useSWR(src, getImageColors, {
        keepPreviousData: true,
    });

    if (!data?.length) {
        return null;
    }

    return (
        <AvatarGroup className="justify-end -space-x-1">
            {data.map(({ hex, name }) => (
                <ItemCardColorSwatch key={name} name={name} value={hex} />
            ))}
        </AvatarGroup>
    );
}

function ItemCardDetails() {
    const { displayTitle, isNote, item } = useItemCardDataContext();

    const addedLabel = formatItemDate(item.createdAt);
    const createdLabel = formatItemDate(item.createdAt);
    const shouldShowFullTitle = !isNote && displayTitle !== item.url;
    const imagePreviewSrc = getImagePreviewUrl(item.url, "proxy");

    return (
        <Collapsible className="group/collapsible">
            <CollapsibleTrigger
                render={
                    <Button
                        className="squircle max-w-60 justify-between rounded-lg"
                        variant="ghost"
                    />
                }
            >
                <span className="block min-w-0 truncate text-xs">
                    {displayTitle}
                </span>
                <ChevronDown className="ml-auto inline-block size-4 -rotate-90 transition-transform group-data-open/collapsible:rotate-0" />
            </CollapsibleTrigger>
            <CollapsiblePanel className="text-muted-foreground px-2.5 text-[11px]">
                {shouldShowFullTitle ? (
                    <p className="wrap-break-words text-foreground max-w-52 py-0.5 whitespace-normal">
                        {displayTitle}
                    </p>
                ) : null}
                {isNote ? null : (
                    <span className="text-muted-foreground inline-block max-w-52 min-w-0 truncate py-0.5 underline">
                        {item.url}
                    </span>
                )}
                <div className="flex items-center justify-between gap-3 py-0.5">
                    <span>Created</span>
                    <span className="text-foreground tabular-nums">
                        {createdLabel}
                    </span>
                </div>
                <div className="flex items-center justify-between gap-3 py-0.5">
                    <span>Added</span>
                    <span className="text-foreground tabular-nums">
                        {addedLabel}
                    </span>
                </div>
                {imagePreviewSrc ? (
                    <div className="flex items-center justify-between gap-3 py-0.5 pb-3">
                        <span>Palette</span>
                        <ItemCardColorPalette src={imagePreviewSrc} />
                    </div>
                ) : null}
            </CollapsiblePanel>
        </Collapsible>
    );
}

function ItemCardActions({ surface }: ItemCardActionProps) {
    const data = useItemCardDataContext();

    const Separator = surface === "menu" ? MenuSeparator : ContextMenuSeparator;

    return ITEM_CARD_ACTIONS.map((action) => {
        if (action.isAvailable && !action.isAvailable(data)) {
            return null;
        }

        return (
            <React.Fragment key={action.id}>
                {action.separatorBefore ? (
                    <Separator className="flex-1" />
                ) : null}
                <action.Component surface={surface} />
            </React.Fragment>
        );
    });
}

function ItemCardCommentComposer() {
    const { item } = useItemCardDataContext();
    const { isOverlayOpen } = useItemCardSurfaceContext();

    return isOverlayOpen ? <CommentComposer itemId={item.id} /> : null;
}

function ItemCardPopupContent({ surface }: ItemCardActionProps) {
    const Separator = surface === "menu" ? MenuSeparator : ContextMenuSeparator;

    return (
        <>
            <ItemCardDetails />
            <ItemCardCommentComposer />
            <Separator className="flex-1" />
            <ItemCardActions surface={surface} />
        </>
    );
}

function ItemCardActionItem({
    surface,
    ...props
}: React.ComponentProps<typeof MenuItem> & ItemCardActionProps) {
    return surface === "menu" ? (
        <MenuItem {...props} />
    ) : (
        <ContextMenuItem {...props} />
    );
}

function ItemCardTitleMenu() {
    const { displayTitle } = useItemCardDataContext();
    const { isMenuOpen, onMenuOpenChange } = useItemCardSurfaceContext();

    return (
        <Menu modal={false} onOpenChange={onMenuOpenChange} open={isMenuOpen}>
            <MenuTrigger
                render={
                    <Button
                        className="min-w-0 flex-1 justify-start px-0 text-xs! *:w-full *:flex-1 *:mask-r-from-80% *:mask-r-to-95%"
                        size="xs"
                        title={displayTitle}
                        type="button"
                        variant="ghost"
                    />
                }
            >
                <Ticker>{displayTitle}</Ticker>
            </MenuTrigger>
            <MenuPopup>
                <ItemCardPopupContent surface="menu" />
            </MenuPopup>
        </Menu>
    );
}

function ItemCardFavoriteAction({ surface }: ItemCardActionProps) {
    const { isFavorite, item } = useItemCardDataContext();
    const { onItemFavoriteToggle } = useItemsActionsContext();

    const handleToggle = useStableCallback(() => onItemFavoriteToggle(item));

    return (
        <ItemCardActionItem onClick={handleToggle} surface={surface}>
            <Star
                className={cn(
                    "text-muted-foreground size-4.5",
                    isFavorite && "fill-current"
                )}
            />
            {isFavorite ? "Remove from Favorites" : "Add to Favorites"}
            <Kbd className="ml-auto">
                <AltKbd />F
            </Kbd>
        </ItemCardActionItem>
    );
}

function ItemCardNoteAction({ surface }: ItemCardActionProps) {
    const { item } = useItemCardDataContext();
    const { onOpenNote } = useItemsActionsContext();

    const handleOpenNote = useStableCallback(() => onOpenNote(item));

    return (
        <ItemCardActionItem onClick={handleOpenNote} surface={surface}>
            <FilePenLineIcon className="text-muted-foreground size-4.5" />
            Edit note
        </ItemCardActionItem>
    );
}

function ItemCardQuickLookAction({ surface }: ItemCardActionProps) {
    const { displayTitle, item } = useItemCardDataContext();

    const handleOpen = useStableCallback(() => {
        if (item.kind === ITEM_KIND_DOCUMENT) {
            return;
        }
        openSidePanel({
            title: displayTitle,
            url: item.url,
        });
    });

    return (
        <ItemCardActionItem onClick={handleOpen} surface={surface}>
            <EyeIcon className="text-muted-foreground size-4.5" />
            Quick look
            <Kbd className="ml-auto">
                <AltKbd />E
            </Kbd>
        </ItemCardActionItem>
    );
}

function ItemCardZoomAction({ surface }: ItemCardActionProps) {
    const { onZoomIn } = useItemCardZoomContext();

    return (
        <ItemCardActionItem onClick={onZoomIn} surface={surface}>
            <ZoomIn className="text-muted-foreground size-4.5" />
            Zoom in
        </ItemCardActionItem>
    );
}

function ItemCardOpenLinkAction({ surface }: ItemCardActionProps) {
    const { item } = useItemCardDataContext();
    const { onOpenInNewTab } = useItemsActionsContext();

    const HostIcon = getHostIcon(item.host);
    const handleOpenInNewTab = useStableCallback(() => onOpenInNewTab(item));

    return (
        <ItemCardActionItem
            className="cursor-alias"
            onClick={handleOpenInNewTab}
            surface={surface}
        >
            {HostIcon ? (
                <HostIcon className="text-muted-foreground size-4" />
            ) : (
                <ExternalLinkIcon className="text-muted-foreground size-4.5" />
            )}
            Open in New Tab
            <ArrowUpRight className="text-muted-foreground ml-auto size-4" />
        </ItemCardActionItem>
    );
}

function ItemCardCopyLinkAction({ surface }: ItemCardActionProps) {
    const { item } = useItemCardDataContext();
    const { onCopyLink } = useItemsActionsContext();

    const handleCopyLink = useStableCallback(() => onCopyLink(item));

    return (
        <ItemCardActionItem onClick={handleCopyLink} surface={surface}>
            <LinkIcon className="text-muted-foreground size-4.5" />
            Copy link URL
        </ItemCardActionItem>
    );
}

function ItemCardDownloadAction({ surface }: ItemCardActionProps) {
    const { isDownloading, onDownload } = useItemCardDownloadContext();

    return (
        <ItemCardActionItem
            disabled={isDownloading}
            onClick={onDownload}
            surface={surface}
        >
            <DownloadIcon className="text-muted-foreground size-4.5" />
            {isDownloading ? "Downloading…" : "Download"}
        </ItemCardActionItem>
    );
}

function ItemCardFindSimilarAction({ surface }: ItemCardActionProps) {
    const { item } = useItemCardDataContext();
    const { onFindSimilar } = useItemsActionsContext();

    const handleFindSimilar = useStableCallback(() => onFindSimilar(item));

    return (
        <ItemCardActionItem onClick={handleFindSimilar} surface={surface}>
            <SearchIcon className="text-muted-foreground size-4.5" />
            Find similar
        </ItemCardActionItem>
    );
}

const WAYBACK_BASE_URL = "https://web.archive.org/web";

interface ItemCardWaybackSnapshot {
    daysOffset: number | null;
    label: string;
}

const ITEM_WAYBACK_SNAPSHOT_OFFSETS: ItemCardWaybackSnapshot[] = [
    { daysOffset: -30, label: "1 month ago" },
    { daysOffset: -90, label: "3 months ago" },
    { daysOffset: -180, label: "6 months ago" },
    { daysOffset: -365, label: "1 year ago" },
    { daysOffset: null, label: "View all snapshots" },
];

function ItemCardWaybackAction({ surface }: ItemCardActionProps) {
    const triggerContent = (
        <>
            <History className="text-muted-foreground size-4.5" />
            Previous versions
        </>
    );
    const items = ITEM_WAYBACK_SNAPSHOT_OFFSETS.map((snapshot) => (
        <ItemCardWaybackSnapshotItem
            daysOffset={snapshot.daysOffset}
            key={snapshot.label}
            label={snapshot.label}
            surface={surface}
        />
    ));

    if (surface === "menu") {
        return (
            <MenuSub>
                <MenuSubTrigger>{triggerContent}</MenuSubTrigger>
                <MenuSubPopup>
                    <MenuGroup>
                        <MenuGroupLabel>Wayback Machine</MenuGroupLabel>
                        {items}
                    </MenuGroup>
                </MenuSubPopup>
            </MenuSub>
        );
    }
    return (
        <ContextMenuSub>
            <ContextMenuSubTrigger>{triggerContent}</ContextMenuSubTrigger>
            <ContextMenuSubPopup>
                <ContextMenuGroup>
                    <ContextMenuGroupLabel>
                        Wayback Machine
                    </ContextMenuGroupLabel>
                    {items}
                </ContextMenuGroup>
            </ContextMenuSubPopup>
        </ContextMenuSub>
    );
}

function ItemCardWaybackSnapshotItem({
    daysOffset,
    label,
    surface,
}: ItemCardWaybackSnapshot & ItemCardActionProps) {
    const { item } = useItemCardDataContext();

    const handleSnapshot = useStableCallback(() => {
        if (daysOffset === null) {
            openExternalUrl(`${WAYBACK_BASE_URL}/*/${item.url}`);
            return;
        }
        openExternalUrl(
            `${WAYBACK_BASE_URL}/${formatWaybackTimestamp(daysOffset)}/${item.url}`
        );
    });

    return (
        <ItemCardActionItem onClick={handleSnapshot} surface={surface}>
            <History className="text-muted-foreground size-4" />
            {label}
        </ItemCardActionItem>
    );
}

function ItemCardDeleteAction({ surface }: ItemCardActionProps) {
    const { item } = useItemCardDataContext();
    const isDeletePending = useIsItemDeletePending(item.id);
    const { onDelete } = useItemsActionsContext();

    const handleDelete = useStableCallback(() => onDelete(item));

    return (
        <ItemCardActionItem
            disabled={isDeletePending}
            onClick={handleDelete}
            surface={surface}
        >
            {isDeletePending ? <T>Deleting…</T> : <T>Delete</T>}
            <Kbd className="ml-auto">
                <CmdKbd />⌫
            </Kbd>
        </ItemCardActionItem>
    );
}

function ItemCardZoomProvider({ children }: React.PropsWithChildren) {
    const [isZoomed, setIsZoomed] = React.useState(false);

    // Ignore zoom-in requests so clicks keep opening the item; zooming in is
    // the card menu's job.
    const handleZoomChange = useStableCallback((nextZoomed: boolean) => {
        if (!nextZoomed) {
            setIsZoomed(false);
        }
    });

    const handleZoomIn = useStableCallback(() => {
        setIsZoomed(true);
    });

    const contextValue: ItemCardZoomContext = {
        isZoomed,
        onZoomChange: handleZoomChange,
        onZoomIn: handleZoomIn,
    };

    return (
        <ItemCardZoomContext value={contextValue}>
            {children}
        </ItemCardZoomContext>
    );
}

function ItemCardDownloadProvider({ children }: React.PropsWithChildren) {
    const { item } = useItemCardDataContext();
    const [isDownloading, startDownloadTransition] = React.useTransition();
    const [hasDownloadError, setHasDownloadError] = React.useState(false);

    const handleDownload = useStableCallback(() => {
        setHasDownloadError(false);
        startDownloadTransition(async () => {
            try {
                await saveItemMedia(item);
            } catch (error) {
                setHasDownloadError(true);
                log.error("Failed to prepare media download", error, {
                    itemId: item.id,
                    url: item.url,
                });
            }
        });
    });

    const contextValue: ItemCardDownloadContext = {
        isDownloading,
        onDownload: handleDownload,
    };

    return (
        <>
            <ItemCardDownloadContext value={contextValue}>
                {children}
            </ItemCardDownloadContext>
            {hasDownloadError ? (
                <p
                    aria-atomic="true"
                    aria-live="assertive"
                    className="text-destructive mt-1 px-1 text-xs leading-tight"
                    role="alert"
                >
                    <T>Couldn't download this media. Please try again.</T>
                </p>
            ) : null}
        </>
    );
}
