"use client";

import { Checkbox } from "@base-ui/react/checkbox";
import { useIsoLayoutEffect } from "@base-ui/utils/useIsoLayoutEffect";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { T, useGT } from "gt-next";
import { Check } from "lucide-react";
import * as React from "react";
import { createStore } from "stan-js";
import { storage } from "stan-js/storage";
import {
    CollectionShareDialog,
    useCollectionAccessGate,
    useCollectionsContext,
    useSmartCollectionsToggle,
} from "@/components/collections/collections";
import { useCopyToClipboard } from "@/components/hooks/use-copy-to-clipboard";
import { openIntegrationsList } from "@/components/integrations/list";
import { useItemsStateContext } from "@/components/session/items";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogClose,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogPanel,
    DialogPopup,
    DialogTitle,
} from "@/components/ui/dialog";
import {
    Menu,
    MenuGroup,
    MenuGroupLabel,
    MenuItem,
    MenuPopup,
    MenuTrigger,
} from "@/components/ui/menu";
import { ProgressCircle } from "@/components/ui/progress-circle";
import { useSidebarContext } from "@/components/ui/sidebar";
import { buildPublicCollectionShareUrl } from "@/lib/collections/share/url";
import type { LibraryCollectionSummary } from "@/lib/collections/utils";
import { addUnique } from "@/lib/common/array";
import { ITEM_KIND_DOCUMENT } from "@/lib/common/constants";

const OPTIONS = [
    {
        description: "I lose track of articles, videos, and links I've saved.",
        id: "losing-saved",
        label: "Finding things I've saved",
        solution:
            "You saved it for a reason. That reason is still there — even when all you remember is a detail. Search finds it, so nothing stays buried.",
    },
    {
        description:
            "Twitter here, YouTube there, browser bookmarks somewhere else.",
        id: "too-many-places",
        label: "Too many places to search",
        solution:
            "Everything you save lands in one place. No more hunting across apps to find what you're looking for.",
    },
    {
        description: "Saved stuff piles up without any structure or themes.",
        id: "organizing",
        label: "Hard to organize into topics",
        solution:
            "Your saves organize themselves around the topics and projects that matter to you. No folders to maintain, no taxonomy to design.",
    },
    {
        description: "I save things and never come back to read or watch them.",
        id: "reading-later",
        label: "Never getting back to them",
        solution:
            "What you set aside stays close enough to return to. On your time, not buried in a backlog of good intentions.",
    },
    {
        description: "I'd love a clean link to send friends or coworkers.",
        id: "sharing",
        label: "Sharing with others",
        solution:
            "One link. Exactly what you meant to show them. No export dumps, no “which app do you use?”, no screenshots.",
    },
    {
        description: "I want to jot ideas next to the things I save.",
        id: "quick-thoughts",
        label: "Adding my own notes",
        solution:
            "The thought that sparked when you saved something belongs next to it. Not in a separate notes app while the source lives somewhere else.",
    },
] as const;

type PainPointId = (typeof OPTIONS)[number]["id"];

type OnboardingTaskId =
    | "pain-point-survey"
    | "integration"
    | "collection"
    | "smart-collections"
    | "note"
    | "composer"
    | "share";

type StoredOnboardingTaskId = Extract<
    OnboardingTaskId,
    "composer" | "pain-point-survey"
>;

interface OnboardingTask {
    id: OnboardingTaskId;
    isCompleted: boolean;
    label: string;
    onSelect: () => void | Promise<void>;
}

interface OnboardingMenuContext {
    completedTaskIds: readonly OnboardingTaskId[];
    orderingCompletedTaskIds: readonly OnboardingTaskId[];
    tasks: OnboardingTask[];
}

const { useStore: useLibraryOnboardingStore } = createStore({
    completedOnboardingTaskIds: storage<StoredOnboardingTaskId[]>([]),
});

const OnboardingMenuContext = React.createContext<OnboardingMenuContext | null>(
    null
);

function useOnboardingMenuContext() {
    const context = React.use(OnboardingMenuContext);
    if (!context) {
        throw new Error(
            "Onboarding menu parts must be used within OnboardingMenu."
        );
    }
    return context;
}

function isSharedCollection(
    collection: LibraryCollectionSummary
): collection is LibraryCollectionSummary & { shareId: string } {
    return !!(collection.shareId && collection.sharedAt);
}

interface OnboardingMenuProps {
    children: React.ReactNode;
    hasUsedIntegration: boolean;
    onCreateCollection: () => void;
    onCreateNote: () => void;
    onOpenComposer: () => void;
}

export function OnboardingMenu({
    children,
    hasUsedIntegration,
    onCreateCollection,
    onCreateNote,
    onOpenComposer,
}: OnboardingMenuProps) {
    const { collections } = useCollectionsContext();
    const { items } = useItemsStateContext();
    const { setIsOpen: setIsSidebarOpen } = useSidebarContext();
    const { copyToClipboard } = useCopyToClipboard();
    const ensureAccess = useCollectionAccessGate();
    const { completedOnboardingTaskIds, setCompletedOnboardingTaskIds } =
        useLibraryOnboardingStore();
    const {
        enable: enableSmartCollections,
        isEnabled: isSmartCollectionsEnabled,
    } = useSmartCollectionsToggle();

    const [collectionToShare, setCollectionToShare] =
        React.useState<LibraryCollectionSummary | null>(null);
    const [isShareDialogOpen, setIsShareDialogOpen] = React.useState(false);
    const [isSurveyDialogOpen, setIsSurveyDialogOpen] = React.useState(false);
    const [completedTaskIdsAtOpen, setCompletedTaskIdsAtOpen] = React.useState<
        readonly OnboardingTaskId[] | null
    >(null);

    const sharedCollection = collections.find(isSharedCollection);

    const markTaskAsCompleted = useStableCallback(
        (taskId: StoredOnboardingTaskId) => {
            setCompletedOnboardingTaskIds((current) =>
                addUnique(current, taskId)
            );
        }
    );

    const handleOpenComposer = useStableCallback(() => {
        markTaskAsCompleted("composer");
        onOpenComposer();
    });

    const handleOpenIntegrationsList = useStableCallback(() => {
        setIsSidebarOpen(true);
        openIntegrationsList();
    });

    const handleRequestShare = useStableCallback(async () => {
        if (sharedCollection) {
            await copyToClipboard(
                buildPublicCollectionShareUrl(sharedCollection.shareId)
            );
            return;
        }

        const [shareCandidate] = collections;
        if (!shareCandidate) {
            onCreateCollection();
            return;
        }

        if (!ensureAccess(shareCandidate, "share")) {
            return;
        }

        setCollectionToShare(shareCandidate);
        setIsShareDialogOpen(true);
    });

    const handleOpenSurveyDialog = useStableCallback(() => {
        setIsSurveyDialogOpen(true);
    });

    const handleSurveyCompleted = useStableCallback(() => {
        markTaskAsCompleted("pain-point-survey");
    });

    const tasks: OnboardingTask[] = [
        {
            id: "pain-point-survey",
            isCompleted:
                completedOnboardingTaskIds.includes("pain-point-survey"),
            label: "Answer this…",
            onSelect: handleOpenSurveyDialog,
        },
        {
            id: "integration",
            isCompleted: hasUsedIntegration,
            label: "Connect your first integration",
            onSelect: handleOpenIntegrationsList,
        },
        {
            id: "collection",
            isCompleted: collections.length > 0,
            label: "Create your first collection",
            onSelect: onCreateCollection,
        },
        {
            id: "smart-collections",
            isCompleted: isSmartCollectionsEnabled ?? false,
            label: "Enable Smart Collections",
            onSelect: enableSmartCollections,
        },
        {
            id: "note",
            isCompleted: items.some((item) => item.kind === ITEM_KIND_DOCUMENT),
            label: "Add a note",
            onSelect: onCreateNote,
        },
        {
            id: "composer",
            isCompleted: completedOnboardingTaskIds.includes("composer"),
            label: "Try the Composer",
            onSelect: handleOpenComposer,
        },
        {
            id: "share",
            isCompleted: !!sharedCollection,
            label: "Share a collection",
            onSelect: handleRequestShare,
        },
    ];

    const completedTaskIds = tasks.flatMap(({ id, isCompleted }) =>
        isCompleted ? [id] : []
    );
    const isOnboardingCompleted = completedTaskIds.length === tasks.length;

    const handleMenuOpenChange = useStableCallback((nextOpen: boolean) => {
        if (nextOpen) {
            setCompletedTaskIdsAtOpen(completedTaskIds);
        }
    });

    // Freeze completion-based ordering while the menu is open so items cannot move under the pointer.
    const orderingCompletedTaskIds = completedTaskIdsAtOpen ?? completedTaskIds;

    const contextValue: OnboardingMenuContext = {
        completedTaskIds,
        orderingCompletedTaskIds,
        tasks,
    };

    return (
        <OnboardingMenuContext value={contextValue}>
            {isOnboardingCompleted ? null : (
                <Menu onOpenChange={handleMenuOpenChange}>{children}</Menu>
            )}
            {collectionToShare &&
            (isShareDialogOpen || !isOnboardingCompleted) ? (
                <CollectionShareDialog
                    collection={collectionToShare}
                    collections={collections}
                    onOpenChange={setIsShareDialogOpen}
                    onSelectShareCollection={setCollectionToShare}
                    open={isShareDialogOpen}
                />
            ) : null}
            {isSurveyDialogOpen || !isOnboardingCompleted ? (
                <PainPointSurveyDialog
                    onCompleted={handleSurveyCompleted}
                    onOpenChange={setIsSurveyDialogOpen}
                    open={isSurveyDialogOpen}
                />
            ) : null}
        </OnboardingMenuContext>
    );
}

export function OnboardingMenuTrigger({
    openOnHover = true,
    ...props
}: React.ComponentProps<typeof MenuTrigger>) {
    const gt = useGT();
    const { completedTaskIds, tasks } = useOnboardingMenuContext();

    return (
        <MenuTrigger
            {...props}
            openOnHover={openOnHover}
            title={gt(
                "Get to know Cache, {completedTaskCount} of {totalTasks} checklist items complete",
                {
                    completedTaskCount: completedTaskIds.length,
                    totalTasks: tasks.length,
                }
            )}
        >
            <OnboardingMenuIndicator />
            <span>
                <T>Get to know Cache</T>
            </span>
            <span className="text-muted-foreground tabular-nums">
                {gt("{completed} of {total}", {
                    completed: completedTaskIds.length,
                    total: tasks.length,
                })}
            </span>
        </MenuTrigger>
    );
}

interface OnboardingMenuListProps {
    children: (task: OnboardingTask) => React.ReactNode;
}

export function OnboardingMenuList({ children }: OnboardingMenuListProps) {
    const { orderingCompletedTaskIds, tasks } = useOnboardingMenuContext();

    const tasksOrdered = tasks.toSorted(
        (first, second) =>
            Number(orderingCompletedTaskIds.includes(first.id)) -
            Number(orderingCompletedTaskIds.includes(second.id))
    );

    return (
        <MenuPopup align="start" className="min-w-72">
            <MenuGroup>
                <MenuGroupLabel>
                    <T>Complete this checklist</T>
                </MenuGroupLabel>
                {tasksOrdered.map(children)}
            </MenuGroup>
        </MenuPopup>
    );
}

interface OnboardingMenuItemProps
    extends React.ComponentProps<typeof MenuItem> {
    isCompleted: boolean;
}

export function OnboardingMenuItem({
    isCompleted,
    children,
    ...props
}: OnboardingMenuItemProps) {
    return (
        <MenuItem {...props}>
            {isCompleted ? (
                <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600">
                    <Check className="size-3" />
                </span>
            ) : (
                <ProgressCircle
                    aria-hidden
                    className="inline-block size-4 shrink-0"
                    value={0}
                />
            )}
            <span className="min-w-0 flex-1 truncate">{children}</span>
        </MenuItem>
    );
}

function OnboardingMenuIndicator() {
    const { completedTaskIds, tasks } = useOnboardingMenuContext();

    const progressValue = (completedTaskIds.length / tasks.length) * 100;

    return (
        <ProgressCircle
            aria-hidden
            className="inline-block size-4 shrink-0"
            size={10}
            value={progressValue}
        />
    );
}

interface PainPointSurveyDialogProps {
    onCompleted: () => void;
    onOpenChange: (open: boolean) => void;
    open: boolean;
}

function PainPointSurveyDialog({
    onCompleted,
    onOpenChange,
    open,
}: PainPointSurveyDialogProps) {
    const [selections, setSelections] = React.useState<Set<PainPointId>>(
        () => new Set()
    );
    const [isResponseStep, setIsResponseStep] = React.useState(false);

    const handleCheckedChange = useStableCallback(
        (painPointId: PainPointId, checked: boolean) => {
            setSelections((current) => {
                if (current.has(painPointId) === checked) {
                    return current;
                }

                const next = new Set(current);
                if (checked) {
                    return next.add(painPointId);
                }
                next.delete(painPointId);
                return next;
            });
        }
    );

    const handleSubmit = useStableCallback(() => {
        onCompleted();
        setIsResponseStep(true);
    });

    // Reset before paint so reopening never shows the previous answers.
    useIsoLayoutEffect(() => {
        if (!open) {
            return;
        }
        setSelections((current) => (current.size === 0 ? current : new Set()));
        setIsResponseStep(false);
    }, [open]);

    return (
        <Dialog onOpenChange={onOpenChange} open={open}>
            <DialogPopup>
                {isResponseStep ? (
                    <>
                        <DialogHeader>
                            <DialogTitle>Good news —</DialogTitle>
                            <DialogDescription>
                                None of that has to follow you here.
                            </DialogDescription>
                        </DialogHeader>
                        <DialogPanel className="grid gap-3">
                            {OPTIONS.map((option) => {
                                if (!selections.has(option.id)) {
                                    return null;
                                }

                                return (
                                    <div
                                        className="border-border grid gap-1 rounded-md border p-3"
                                        key={option.id}
                                    >
                                        <p className="text-foreground text-sm leading-tight font-medium">
                                            {option.label}
                                        </p>
                                        <p className="text-muted-foreground text-sm leading-snug">
                                            {option.solution}
                                        </p>
                                    </div>
                                );
                            })}
                        </DialogPanel>
                        <DialogFooter>
                            <DialogClose render={<Button size="sm" />}>
                                Continue
                            </DialogClose>
                        </DialogFooter>
                    </>
                ) : (
                    <>
                        <DialogHeader>
                            <DialogTitle>
                                What's your biggest pain point right now?
                            </DialogTitle>
                            <DialogDescription>
                                Pick anything that sounds like you. We'll use
                                this to tailor the next steps.
                            </DialogDescription>
                        </DialogHeader>
                        <DialogPanel className="grid gap-1.5">
                            {OPTIONS.map((option) => (
                                <PainPointOptionItem
                                    description={option.description}
                                    id={option.id}
                                    isChecked={selections.has(option.id)}
                                    key={option.id}
                                    label={option.label}
                                    onCheckedChange={handleCheckedChange}
                                />
                            ))}
                        </DialogPanel>
                        <DialogFooter>
                            <DialogClose
                                render={<Button size="sm" variant="ghost" />}
                            >
                                Skip
                            </DialogClose>
                            <Button
                                disabled={selections.size === 0}
                                onClick={handleSubmit}
                                size="sm"
                            >
                                Continue
                            </Button>
                        </DialogFooter>
                    </>
                )}
            </DialogPopup>
        </Dialog>
    );
}

interface PainPointOptionItemProps {
    description: string;
    id: PainPointId;
    isChecked: boolean;
    label: string;
    onCheckedChange: (painPointId: PainPointId, checked: boolean) => void;
}

function PainPointOptionItem({
    description,
    id,
    isChecked,
    label,
    onCheckedChange,
}: PainPointOptionItemProps) {
    const handleCheckedChange = useStableCallback((checked: boolean) =>
        onCheckedChange(id, checked)
    );

    return (
        <label
            className="hover:border-border has-focus-visible:border-ring data-checked:border-border flex cursor-pointer items-start gap-3 rounded-md border border-transparent p-2 transition-colors outline-none hover:transition-none"
            data-checked={isChecked || undefined}
            htmlFor={`pain-point-${id}`}
        >
            <Checkbox.Root
                aria-label={label}
                checked={isChecked}
                className="border-input bg-background ring-ring focus-visible:ring-offset-background aria-invalid:border-destructive/36 focus-visible:aria-invalid:border-destructive/64 focus-visible:aria-invalid:ring-destructive/48 dark:not-data-checked:bg-input/32 dark:aria-invalid:ring-destructive/24 relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-lg border shadow-xs/5 transition-shadow outline-none not-dark:bg-clip-padding before:pointer-events-none before:absolute before:inset-0 before:rounded-[3px] not-data-disabled:not-data-checked:not-aria-invalid:before:shadow-[0_1px_--theme(--color-black/4%)] focus-visible:ring-2 focus-visible:ring-offset-1 data-disabled:cursor-not-allowed data-disabled:opacity-64 sm:size-4 dark:not-data-disabled:not-data-checked:not-aria-invalid:before:shadow-[0_-1px_--theme(--color-white/6%)] [[data-disabled],[data-checked],[aria-invalid]]:shadow-none"
                id={`pain-point-${id}`}
                onCheckedChange={handleCheckedChange}
            >
                <Checkbox.Indicator className="text-primary-foreground data-checked:bg-primary data-indeterminate:text-foreground absolute -inset-px flex items-center justify-center rounded-lg data-unchecked:hidden">
                    <Check
                        aria-hidden
                        className="size-3.5 sm:size-3"
                        focusable="false"
                    />
                </Checkbox.Indicator>
            </Checkbox.Root>
            <span className="grid min-w-0 flex-1 gap-0.5 text-sm leading-tight">
                <span className="text-foreground font-medium">{label}</span>
                <span className="text-muted-foreground">{description}</span>
            </span>
        </label>
    );
}
