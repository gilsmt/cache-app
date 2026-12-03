"use client";

import * as React from "react";
import type { ArtifactFavoriteToggleResult } from "@/lib/artifacts/actions";
import type { ArtifactWithCollections } from "@/lib/artifacts/service";

import type { ArtifactCollectionsUpdateResult } from "@/lib/collections/actions";
import { keyBy, mergeById } from "@/lib/common/array";

export interface ItemsContext {
    collectionPreviewThumbnailUrlsById: Map<string, string[]>;
    favoriteItems: ArtifactWithCollections[];
    itemsByCollectionId: Map<string, ArtifactWithCollections[]>;
}

export interface ItemsActionsContext {
    mergeImportedItems: (items: ArtifactWithCollections[]) => void;
    onCopyLink: (item: ArtifactWithCollections) => void;
    onDelete: (item: ArtifactWithCollections) => void;
    onFindSimilar: (item: ArtifactWithCollections) => void;
    onItemFavoriteToggle: (
        item: ArtifactWithCollections
    ) => Promise<ArtifactFavoriteToggleResult>;
    onOpenFavoriteItem: (item: ArtifactWithCollections) => void;
    onOpenInNewTab: (item: ArtifactWithCollections) => void;
    onOpenNote: (item: ArtifactWithCollections) => void;
    onUpdateItemCollections: (
        itemId: string,
        collectionIds: string[]
    ) => Promise<ArtifactCollectionsUpdateResult>;
}

interface ItemsStateContext {
    items: ArtifactWithCollections[];
    setItems: React.Dispatch<React.SetStateAction<ArtifactWithCollections[]>>;
}

export const ItemsContext = React.createContext<ItemsContext | null>(null);

export const ItemsActionsContext =
    React.createContext<ItemsActionsContext | null>(null);

export const ItemsStateContext = React.createContext<ItemsStateContext | null>(
    null
);

export function useItemsContext(): ItemsContext {
    const context = React.use(ItemsContext);
    if (!context) {
        throw new Error(
            "Library items context is required for library item controls."
        );
    }
    return context;
}

export function useItemsActionsContext(): ItemsActionsContext {
    const context = React.use(ItemsActionsContext);
    if (!context) {
        throw new Error(
            "Library items actions are required for library item controls."
        );
    }
    return context;
}

export function useItemsStateContext(): ItemsStateContext {
    const context = React.use(ItemsStateContext);
    if (!context) {
        throw new Error(
            "Library items state is required for library item mutations."
        );
    }
    return context;
}

export function reconcileArtifactRead(
    current: ArtifactWithCollections[],
    incoming: ArtifactWithCollections[],
    itemsBeforeRead: ReadonlyMap<string, ArtifactWithCollections>,
    deletedIds: ReadonlySet<string>
): ArtifactWithCollections[] {
    const currentById = keyBy(current, (item) => item.id);
    const updates: ArtifactWithCollections[] = [];
    for (const item of incoming) {
        if (deletedIds.has(item.id)) {
            continue;
        }

        const previous = itemsBeforeRead.get(item.id);
        const existing = currentById.get(item.id);
        if (!existing) {
            if (!previous) {
                updates.push(item);
            }
            continue;
        }
        if (!previous || existing.updatedAt > item.updatedAt) {
            continue;
        }

        updates.push({
            ...item,
            collections:
                existing.collections === previous.collections
                    ? item.collections
                    : existing.collections,
            favoritedAt:
                existing.favoritedAt === previous.favoritedAt
                    ? item.favoritedAt
                    : existing.favoritedAt,
        });
    }
    return updates.length > 0 ? mergeById(current, updates) : current;
}

interface ItemsStateProviderProps extends React.PropsWithChildren {
    initialItems: ArtifactWithCollections[];
}

export function ItemsStateProvider({
    children,
    initialItems,
}: ItemsStateProviderProps) {
    const [items, setItems] = React.useState(initialItems);

    const contextValue = { items, setItems };

    return (
        <ItemsStateContext value={contextValue}>{children}</ItemsStateContext>
    );
}
