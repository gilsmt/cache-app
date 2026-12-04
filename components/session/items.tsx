"use client";

import * as React from "react";
import type { ToggleArtifactFavoriteResult } from "@/lib/artifacts/actions";
import type { ArtifactWithCollections } from "@/lib/artifacts/record";
import type { ArtifactCollectionsUpdateResult } from "@/lib/collections/actions";

export interface ItemsInternalsContext {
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
    ) => Promise<ToggleArtifactFavoriteResult>;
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

export const ItemsInternalsContext =
    React.createContext<ItemsInternalsContext | null>(null);

export const ItemsActionsContext =
    React.createContext<ItemsActionsContext | null>(null);

export const ItemsStateContext = React.createContext<ItemsStateContext | null>(
    null
);

export function useItemsContext(): ItemsInternalsContext {
    const context = React.use(ItemsInternalsContext);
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

interface ItemsStateProviderProps extends React.PropsWithChildren {
    initialItems: ArtifactWithCollections[];
}

export function ItemsStateProvider({
    children,
    initialItems,
}: ItemsStateProviderProps) {
    const [items, setItems] = React.useState(initialItems);

    const contextValue: ItemsStateContext = { items, setItems };

    return (
        <ItemsStateContext value={contextValue}>{children}</ItemsStateContext>
    );
}
