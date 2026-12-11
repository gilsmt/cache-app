"use client";

import { msg, T } from "gt-next";
import { SquarePen } from "lucide-react";
import * as React from "react";
import { SidebarNavigationItem } from "@/components/ui/sidebar";

interface NewThreadDraftContext {
    generation: number;
    isCurrent: (generation: number) => boolean;
    start: () => void;
}

const NewThreadDraftContext = React.createContext<NewThreadDraftContext | null>(
    null
);

export function useNewThreadDraft() {
    return React.use(NewThreadDraftContext);
}

export function NewThreadDraftProvider({ children }: React.PropsWithChildren) {
    const generationRef = React.useRef(0);
    const [generation, setGeneration] = React.useState(0);

    const contextValue: NewThreadDraftContext = {
        generation,
        isCurrent: (candidate) => candidate === generationRef.current,
        start: () => {
            const nextGeneration = generationRef.current + 1;
            generationRef.current = nextGeneration;
            setGeneration(nextGeneration);
        },
    };

    return (
        <NewThreadDraftContext value={contextValue}>
            {children}
        </NewThreadDraftContext>
    );
}

export function NewThreadNavigationItem() {
    const draft = useNewThreadDraft();

    return (
        <SidebarNavigationItem
            href="/c/new"
            icon={<SquarePen />}
            label={msg("New chat")}
            onNavigate={draft?.start}
        >
            <T>New chat</T>
        </SidebarNavigationItem>
    );
}
