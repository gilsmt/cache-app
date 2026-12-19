"use client";

import { Checkbox } from "@base-ui/react/checkbox";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { cn } from "cn";
import { T, useGT } from "gt-next";
import { Check } from "lucide-react";
import * as React from "react";
import { createStore } from "stan-js";
import { storage } from "stan-js/storage";
import { useCopyToClipboard } from "@/components/hooks/use-copy-to-clipboard";
import { openIntegrationsList } from "@/components/integrations/list";
import {
    CollectionShareDialog,
    useCollectionAccessGate,
    useCollectionsContext,
    useSmartCollectionsToggle,
} from "@/components/session/collections";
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
import { Kbd } from "@/components/ui/kbd";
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
        description:
            "Articles, videos, and links get buried and are hard to track down later.",
        id: "losing-saved",
        label: "I can't find things I've saved",
        solution:
            "You saved it for a reason. That reason is still there — even when all you remember is a detail. Search finds it, so nothing stays buried.",
    },
    {
        description:
            "Posts on X, YouTube videos, and browser bookmarks all live in different places.",
        id: "too-many-places",
        label: "I have saves scattered across too many apps",
        solution:
            "Everything you save lands in one place. No more hunting across apps to find what you're looking for.",
    },
    {
        description: "Saved items pile up without any structure or themes.",
        id: "organizing",
        label: "I struggle to organize saves into topics",
        solution:
            "Your saves organize themselves around the topics and projects that matter to you. No folders to maintain, no taxonomy to design.",
    },
    {
        description:
            "Articles and videos sit in a backlog I never get around to.",
        id: "reading-later",
        label: "I save things and never come back to them",
        solution:
            "What you set aside stays close enough to return to. On your time, not buried in a backlog of good intentions.",
    },
    {
        description: "I'd like a clean link to send to friends or coworkers.",
        id: "sharing",
        label: "I want an easier way to share saves",
        solution:
            "One link. Exactly what you meant to show them. No export dumps, no “which app do you use?”, no screenshots.",
    },
    {
        description:
            "My thoughts end up in a separate notes app instead of beside the source.",
        id: "quick-thoughts",
        label: "I want to keep notes next to my saves",
        solution:
            "The thought that sparked when you saved something belongs next to it. Not in a separate notes app while the source lives somewhere else.",
    },
] as const;

type PainPointOption = (typeof OPTIONS)[number];
type PainPointId = PainPointOption["id"];

const SURVEY_STEPS = ["select", "response"] as const;
const OPTION_SHORTCUT_KEYS: readonly string[] = ["a", "b", "c", "d", "e", "f"];

function shuffleOptions<T>(items: readonly T[]): T[] {
    const shuffled = [...items];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
        const swapIndex = Math.floor(Math.random() * (index + 1));
        const current = shuffled[index];
        const target = shuffled[swapIndex];
        if (current !== undefined && target !== undefined) {
            shuffled[index] = target;
            shuffled[swapIndex] = current;
        }
    }
    return shuffled;
}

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
    dismiss: () => void;
    orderingCompletedTaskIds: readonly OnboardingTaskId[];
    tasks: OnboardingTask[];
}

const { useStore: useLibraryOnboardingStore } = createStore({
    completedOnboardingTaskIds: storage<StoredOnboardingTaskId[]>([]),
    isOnboardingDismissed: storage<boolean>(false),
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
    const {
        completedOnboardingTaskIds,
        isOnboardingDismissed,
        setCompletedOnboardingTaskIds,
        setIsOnboardingDismissed,
    } = useLibraryOnboardingStore();
    const {
        enable: enableSmartCollections,
        isEnabled: isSmartCollectionsEnabled,
    } = useSmartCollectionsToggle();

    const [collectionToShare, setCollectionToShare] =
        React.useState<LibraryCollectionSummary | null>(null);
    const [isShareDialogOpen, setIsShareDialogOpen] = React.useState(false);
    const [isSurveyDialogOpen, setIsSurveyDialogOpen] = React.useState(false);
    const [surveyOptions, setSurveyOptions] =
        React.useState<readonly PainPointOption[]>(OPTIONS);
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
        setSurveyOptions(shuffleOptions(OPTIONS));
        setIsSurveyDialogOpen(true);
    });

    const handleSurveyCompleted = useStableCallback(() => {
        markTaskAsCompleted("pain-point-survey");
    });

    const handleDismiss = useStableCallback(() => {
        setIsOnboardingDismissed(true);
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
    const completedTaskIds: OnboardingTaskId[] = tasks.flatMap(
        ({ id, isCompleted }) => (isCompleted ? [id] : [])
    );

    const isOnboardingCompleted = completedTaskIds.length === tasks.length;
    const isOnboardingHidden = isOnboardingCompleted || isOnboardingDismissed;

    const handleMenuOpenChange = useStableCallback((nextOpen: boolean) => {
        if (nextOpen) {
            setCompletedTaskIdsAtOpen(completedTaskIds);
        }
    });

    // Freeze completion-based ordering while the menu is open so items cannot move under the pointer.
    const orderingCompletedTaskIds = completedTaskIdsAtOpen ?? completedTaskIds;

    const contextValue: OnboardingMenuContext = {
        completedTaskIds,
        dismiss: handleDismiss,
        orderingCompletedTaskIds,
        tasks,
    };

    return (
        <OnboardingMenuContext value={contextValue}>
            {isOnboardingHidden ? null : (
                <div className="group/onboarding inline-flex items-center gap-1">
                    <Menu onOpenChange={handleMenuOpenChange}>{children}</Menu>
                </div>
            )}
            {collectionToShare && (isShareDialogOpen || !isOnboardingHidden) ? (
                <CollectionShareDialog
                    collection={collectionToShare}
                    collections={collections}
                    onOpenChange={setIsShareDialogOpen}
                    onSelectShareCollection={setCollectionToShare}
                    open={isShareDialogOpen}
                />
            ) : null}
            {isSurveyDialogOpen || !isOnboardingHidden ? (
                <PainPointSurveyDialog
                    onCompleted={handleSurveyCompleted}
                    onOpenChange={setIsSurveyDialogOpen}
                    open={isSurveyDialogOpen}
                    options={surveyOptions}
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
            title={
                props.title ??
                gt`Get to know Cache, ${{ completedTaskCount: completedTaskIds.length }} of ${{ totalTasks: tasks.length }} checklist items complete`
            }
        />
    );
}

export function OnboardingMenuTriggerValue() {
    const gt = useGT();
    const { completedTaskIds, tasks } = useOnboardingMenuContext();

    return (
        <>
            <span>
                <T>Get to know Cache</T>
            </span>
            <span className="text-muted-foreground tabular-nums">
                {gt`${{ completed: completedTaskIds.length }} of ${{ total: tasks.length }}`}
            </span>
        </>
    );
}

export function OnboardingMenuIndicator() {
    const { completedTaskIds, tasks } = useOnboardingMenuContext();

    const progressValue = (completedTaskIds.length / tasks.length) * 100;

    return <ProgressCircle className="size-4" value={progressValue} />;
}

export function OnboardingMenuDismiss({
    className,
    onClick,
    size = "xs",
    title,
    type = "button",
    variant = "ghost",
    ...props
}: React.ComponentProps<typeof Button>) {
    const gt = useGT();
    const { dismiss } = useOnboardingMenuContext();

    const handleClick = useStableCallback<
        NonNullable<React.ComponentProps<typeof Button>["onClick"]>
    >((event) => {
        onClick?.(event);
        if (event.defaultPrevented) {
            return;
        }
        dismiss();
    });

    return (
        <Button
            {...props}
            className={cn(
                "text-muted-foreground opacity-0 transition-opacity group-focus-within/onboarding:opacity-100 group-hover/onboarding:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 pointer-fine:pointer-events-none pointer-fine:group-focus-within/onboarding:pointer-events-auto pointer-fine:group-hover/onboarding:pointer-events-auto pointer-fine:focus-visible:pointer-events-auto",
                className
            )}
            onClick={handleClick}
            size={size}
            title={title ?? gt`Dismiss onboarding checklist`}
            type={type}
            variant={variant}
        />
    );
}

interface OnboardingMenuListProps {
    children: (task: OnboardingTask) => React.ReactNode;
}

export function OnboardingMenuList({ children }: OnboardingMenuListProps) {
    const { orderingCompletedTaskIds, tasks } = useOnboardingMenuContext();

    const sortedTasks = tasks.toSorted(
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
                {sortedTasks.map(children)}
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
                <ProgressCircle className="size-4" value={0} />
            )}
            <span className="min-w-0 flex-1 truncate">{children}</span>
        </MenuItem>
    );
}

interface PainPointSurveyDialogProps {
    onCompleted: () => void;
    onOpenChange: (open: boolean) => void;
    open: boolean;
    options: readonly PainPointOption[];
}

function PainPointSurveyDialog({
    onCompleted,
    onOpenChange,
    open,
    options,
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

    const handleToggleOption = useStableCallback((painPointId: PainPointId) => {
        setSelections((current) => {
            const next = new Set(current);
            if (next.has(painPointId)) {
                next.delete(painPointId);
            } else {
                next.add(painPointId);
            }
            return next;
        });
    });

    const handleSubmit = useStableCallback(() => {
        onCompleted();
        setIsResponseStep(true);
    });

    const handleOpenChange = useStableCallback((nextOpen: boolean) => {
        if (!nextOpen) {
            setSelections(new Set());
            setIsResponseStep(false);
        }
        onOpenChange(nextOpen);
    });

    React.useEffect(() => {
        if (!open || isResponseStep) {
            return;
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey) {
                return;
            }
            const keyIndex = OPTION_SHORTCUT_KEYS.indexOf(
                event.key.toLowerCase()
            );
            if (keyIndex === -1) {
                return;
            }
            const option = options[keyIndex];
            if (!option) {
                return;
            }
            event.preventDefault();
            handleToggleOption(option.id);
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [handleToggleOption, isResponseStep, open, options]);

    return (
        <Dialog onOpenChange={handleOpenChange} open={open}>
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
                            {options.map((option) => {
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
                            <SurveyStepIndicator activeStep={1} />
                            <DialogClose render={<Button size="sm" />}>
                                Done
                            </DialogClose>
                        </DialogFooter>
                    </>
                ) : (
                    <>
                        <DialogHeader>
                            <DialogTitle>
                                What gets in your way right now?
                            </DialogTitle>
                            <DialogDescription>
                                Pick anything that sounds like you. We'll use
                                this to tailor the next steps.
                            </DialogDescription>
                        </DialogHeader>
                        <DialogPanel className="grid gap-1.5">
                            {options.map((option, index) => (
                                <PainPointOptionItem
                                    description={option.description}
                                    id={option.id}
                                    isChecked={selections.has(option.id)}
                                    key={option.id}
                                    label={option.label}
                                    onCheckedChange={handleCheckedChange}
                                    shortcutKey={OPTION_SHORTCUT_KEYS[index]}
                                />
                            ))}
                        </DialogPanel>
                        <DialogFooter>
                            <SurveyStepIndicator activeStep={0} />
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

interface SurveyStepIndicatorProps {
    activeStep: number;
}

function SurveyStepIndicator({ activeStep }: SurveyStepIndicatorProps) {
    return (
        <div className="flex items-center justify-center gap-1.5 sm:mr-auto">
            <span className="sr-only">
                Step {activeStep + 1} of {SURVEY_STEPS.length}
            </span>
            {SURVEY_STEPS.map((step, stepIndex) => (
                <span
                    aria-hidden
                    className={
                        stepIndex === activeStep
                            ? "bg-foreground size-1.5 rounded-full transition-colors"
                            : "bg-muted-foreground/30 size-1.5 rounded-full transition-colors"
                    }
                    key={step}
                />
            ))}
        </div>
    );
}

interface PainPointOptionItemProps {
    description: string;
    id: PainPointId;
    isChecked: boolean;
    label: string;
    onCheckedChange: (painPointId: PainPointId, checked: boolean) => void;
    shortcutKey?: string;
}

function PainPointOptionItem({
    description,
    id,
    isChecked,
    label,
    onCheckedChange,
    shortcutKey,
}: PainPointOptionItemProps) {
    const handleCheckedChange = useStableCallback((checked: boolean) =>
        onCheckedChange(id, checked)
    );

    return (
        <label
            className="hover:border-border has-focus-visible:border-ring data-checked:border-border flex items-start gap-3 rounded-md border border-transparent p-2 transition-colors outline-none hover:transition-none"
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
                    <Check aria-hidden className="size-3.5 sm:size-3" />
                </Checkbox.Indicator>
            </Checkbox.Root>
            <span className="grid min-w-0 flex-1 gap-0.5 text-sm leading-tight">
                <span className="text-foreground font-medium">{label}</span>
                <span className="text-muted-foreground">{description}</span>
            </span>
            {shortcutKey ? (
                <Kbd aria-hidden className="mt-0.5">
                    {shortcutKey}
                </Kbd>
            ) : null}
        </label>
    );
}
