"use client";

import { useIsHydrated } from "@base-ui/utils/hydration";
import type * as React from "react";

export function useClientOnly<T>(value: T, fallback?: T): T | null {
    return useIsHydrated() ? value : (fallback ?? null);
}

export function ClientOnly({ children }: React.PropsWithChildren) {
    return useIsHydrated() ? children : null;
}
