"use client";

import { useRefWithInit } from "@base-ui/utils/useRefWithInit";
import * as React from "react";
import type { DimensionsCache } from "@/lib/preview/dimensions";
import { createDimensionsCache } from "@/lib/preview/dimensions";

const DimensionsCacheContext = React.createContext<DimensionsCache | null>(
    null
);

export function useDimensionCacheContext(): DimensionsCache {
    const context = React.use(DimensionsCacheContext);
    if (!context) {
        throw new Error(
            "useDimensionCacheContext must be used within a <DimensionCacheProvider>."
        );
    }
    return context;
}

export function DimensionCacheProvider({ children }: React.PropsWithChildren) {
    const contextValue: DimensionsCache = useRefWithInit(
        createDimensionsCache
    ).current;

    return (
        <DimensionsCacheContext value={contextValue}>
            {children}
        </DimensionsCacheContext>
    );
}
