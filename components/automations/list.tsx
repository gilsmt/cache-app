"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { cn } from "cn";
import { T, useGT, Var } from "gt-next";
import type { LucideIcon } from "lucide-react";
import {
    Activity,
    AlarmClock,
    CalendarClock,
    CalendarRange,
    Copy,
    Ellipsis,
    FileSearch,
    GraduationCap,
    History,
    Inbox,
    ListTodo,
    MessageCircleQuestion,
    Newspaper,
    NotebookText,
    Pause,
    Pencil,
    Play,
    Scale,
    Trash2,
    Waypoints,
    Zap,
} from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import type {
    AutomationCollectionOption,
    AutomationComposerAutomation,
} from "@/components/automations/composer";
import { AutomationComposerDialog } from "@/components/automations/composer";
import { PaywallDialog } from "@/components/billing/paywall";
import { useSubscriptionAccess } from "@/components/billing/subscription";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogClose,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogPopup,
    DialogTitle,
} from "@/components/ui/dialog";
import { ErrorMessage } from "@/components/ui/error-message";
import {
    Menu,
    MenuItem,
    MenuPopup,
    MenuSeparator,
    MenuTrigger,
} from "@/components/ui/menu";
import { getMonthDayLabel } from "@/lib/common/date";
import { dayjs } from "@/lib/common/dayjs";
import { createLogger } from "@/lib/common/logs/console/logger";
import {
    DEFAULT_TIME_OF_DAY_MINUTES,
    formatTimeOfDayMinutes,
} from "@/lib/common/time";
import type { AutomationActionResult } from "@/lib/session/automations/actions";
import {
    deleteAutomation,
    pauseAutomation,
    resumeAutomation,
    runAutomationNow,
} from "@/lib/session/automations/actions";
import type { AutomationTemplate } from "@/lib/session/automations/constants";
import {
    AUTOMATION_TEMPLATE_DEFINITIONS,
    getMatchingAutomationTemplate,
} from "@/lib/session/automations/constants";
import type { AutomationListItem } from "@/lib/session/automations/service";
import type {
    AutomationCadence,
    AutomationRunStatus,
    AutomationTemplateKey,
} from "@/prisma/client/enums";

const DEFAULT_WEEK_DAY = 1;
const WEEK_DAY_LABELS = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
] as const;

interface AutomationSchedule {
    cadence: AutomationCadence;
    timeOfDayMinutes: number;
    timezone: string;
}

type AutomationMutationResult =
    AutomationActionResult | Awaited<ReturnType<typeof deleteAutomation>>;

const TEMPLATE_ICON: Record<AutomationTemplateKey, LucideIcon> = {
    collection_brief: NotebookText,
    collection_health: Activity,
    daily_digest: CalendarClock,
    decision_memo: Scale,
    duplicate_radar: Copy,
    expiring_soon: AlarmClock,
    learning_path: GraduationCap,
    monthly_recap: CalendarRange,
    next_actions: ListTodo,
    open_questions: MessageCircleQuestion,
    research_digest: FileSearch,
    story_follow_up: Newspaper,
    theme_thread: Waypoints,
    unsorted_triage: Inbox,
    worth_revisiting: History,
};

const RUN_LABEL_BY_STATUS: Record<AutomationRunStatus, string | null> = {
    canceled: "Canceled",
    failed: "Failed",
    pending: null,
    running: null,
    skipped: "Skipped",
    starting: null,
    succeeded: "Last ran",
};

interface AutomationsListManagedItemContext {
    automation: AutomationListItem;
    canResume: boolean;
    error: string | null;
    isPending: boolean;
    isSubscriptionLoading: boolean;
    onDelete: () => void;
    onEdit: () => void;
    onEnableOrResume: () => void;
    onPause: () => void;
    onRunNow: () => void;
}

const log = createLogger("automations:list");

const AutomationsListManagedItemContext =
    React.createContext<AutomationsListManagedItemContext | null>(null);

function useAutomationsListManagedItemContext(): AutomationsListManagedItemContext {
    const context = React.use(AutomationsListManagedItemContext);
    if (!context) {
        throw new Error(
            "AutomationsListManagedItem compound components must be used within AutomationsListManagedItem."
        );
    }
    return context;
}

function getAutomationTemplateIcon(
    templateKey: AutomationListItem["templateKey"]
) {
    if (!templateKey) {
        return Zap;
    }
    return TEMPLATE_ICON[templateKey] ?? Zap;
}

function toComposerAutomation(
    automation: AutomationListItem
): AutomationComposerAutomation {
    const template = automation.templateKey
        ? AUTOMATION_TEMPLATE_DEFINITIONS[automation.templateKey]
        : undefined;
    return {
        cadence: automation.cadence ?? template?.defaultCadence ?? "weekly",
        collectionId: automation.collectionId ?? undefined,
        collectionName: automation.collectionName ?? undefined,
        id: automation.id,
        monthDay: automation.monthDay ?? undefined,
        payloadScope: automation.payloadScope,
        prompt: automation.prompt,
        status: automation.status,
        templateKey: automation.templateKey ?? undefined,
        timeOfDayMinutes:
            automation.timeOfDayMinutes ?? DEFAULT_TIME_OF_DAY_MINUTES,
        timezone:
            automation.timezone ??
            Intl.DateTimeFormat().resolvedOptions().timeZone,
        title: automation.title,
        weekDay: automation.weekDay ?? DEFAULT_WEEK_DAY,
    };
}

function toComposerTemplate(
    template: AutomationTemplate
): AutomationComposerAutomation {
    return {
        cadence: template.defaultCadence,
        payloadScope: "all_library_items",
        prompt: template.prompt,
        status: "paused",
        templateKey: template.templateKey,
        timeOfDayMinutes: DEFAULT_TIME_OF_DAY_MINUTES,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        title: template.title,
    };
}

function getAutomationDescription(automation: AutomationListItem) {
    const template = getMatchingAutomationTemplate(
        automation.templateKey,
        automation.prompt
    );
    return template?.summary ?? automation.prompt;
}

function formatSchedule(automation: AutomationListItem): string | null {
    if (!isCompleteSchedule(automation)) {
        return null;
    }
    const time = formatTimeOfDayMinutes(automation.timeOfDayMinutes);
    if (automation.cadence === "weekly") {
        if (automation.weekDay === null) {
            return null;
        }
        return `${WEEK_DAY_LABELS[automation.weekDay]}s at ${time}`;
    }
    if (automation.cadence === "monthly") {
        if (automation.monthDay === null) {
            return null;
        }
        return `Monthly on the ${getMonthDayLabel(automation.monthDay)} at ${time}`;
    }
    return `Daily at ${time}`;
}

function isCompleteSchedule(
    automation: AutomationListItem
): automation is AutomationListItem & AutomationSchedule {
    if (!automation.cadence) {
        return false;
    }
    if (!automation.timezone) {
        return false;
    }
    if (automation.timeOfDayMinutes === null) {
        return false;
    }
    if (automation.cadence === "weekly" && automation.weekDay === null) {
        return false;
    }
    if (automation.cadence === "monthly" && automation.monthDay === null) {
        return false;
    }
    return true;
}

function getLastRunLabel(
    run: AutomationListItem["recentRuns"][number] | undefined
): string | null {
    if (!run) {
        return null;
    }
    const label = RUN_LABEL_BY_STATUS[run.status];
    if (!label) {
        return null;
    }
    return `${label} ${dayjs(run.createdAt).fromNow()}`;
}

function isTerminalRun(run: AutomationListItem["recentRuns"][number]): boolean {
    return RUN_LABEL_BY_STATUS[run.status] !== null;
}

interface AutomationsListProps
    extends Omit<React.ComponentProps<"div">, "children"> {
    automations: AutomationListItem[];
    collections: AutomationCollectionOption[];
    suggestions: readonly AutomationTemplate[];
}

export function AutomationsList({
    automations,
    className,
    collections,
    suggestions,
    ...props
}: AutomationsListProps) {
    const gt = useGT();
    const cadenceLabels = {
        daily: gt("Daily"),
        monthly: gt("Monthly"),
        weekly: gt("Weekly"),
    };
    const groupLabelId = React.useId();
    const managedLabelId = `${groupLabelId}-managed`;
    const suggestedLabelId = `${groupLabelId}-suggested`;

    return (
        <div {...props} className={cn("flex flex-col gap-8", className)}>
            {automations.length > 0 ? (
                <AutomationsListGroup aria-labelledby={managedLabelId}>
                    <AutomationsListGroupLabel id={managedLabelId}>
                        <T>My automations</T>
                    </AutomationsListGroupLabel>
                    <AutomationsListContent items={automations}>
                        {(automation) => (
                            <AutomationsListManagedItem
                                automation={automation}
                                collections={collections}
                                key={automation.id}
                            >
                                <AutomationsListItemHeader>
                                    <AutomationsListItemIcon
                                        templateKey={automation.templateKey}
                                    />
                                    <AutomationsListItemMenu />
                                </AutomationsListItemHeader>
                                <AutomationsListItemValue>
                                    <div className="flex min-w-0 items-center gap-2">
                                        <AutomationsListItemTitle>
                                            {automation.title}
                                        </AutomationsListItemTitle>
                                        {automation.status === "paused" ? (
                                            <Badge variant="secondary">
                                                <T>Paused</T>
                                            </Badge>
                                        ) : null}
                                    </div>
                                    <AutomationsListItemDescription>
                                        {getAutomationDescription(automation)}
                                    </AutomationsListItemDescription>
                                    <AutomationsListItemRunDetails />
                                </AutomationsListItemValue>
                            </AutomationsListManagedItem>
                        )}
                    </AutomationsListContent>
                </AutomationsListGroup>
            ) : (
                <AutomationsListEmpty />
            )}
            {suggestions.length > 0 ? (
                <AutomationsListGroup aria-labelledby={suggestedLabelId}>
                    <AutomationsListGroupLabel id={suggestedLabelId}>
                        <T>Suggested</T>
                    </AutomationsListGroupLabel>
                    <AutomationsListContent items={suggestions}>
                        {(template) => (
                            <AutomationsListItem key={template.templateKey}>
                                <AutomationsListItemHeader>
                                    <AutomationsListItemIcon
                                        templateKey={template.templateKey}
                                    />
                                    <AutomationComposerDialog
                                        automation={toComposerTemplate(
                                            template
                                        )}
                                        collections={collections}
                                        trigger={
                                            <Button
                                                aria-label={gt("Add {title}", {
                                                    title: template.title,
                                                })}
                                                className="rounded-full"
                                                size="xs"
                                                variant="outline"
                                            />
                                        }
                                    >
                                        <T>Add</T>
                                    </AutomationComposerDialog>
                                </AutomationsListItemHeader>
                                <AutomationsListItemValue>
                                    <AutomationsListItemTitle>
                                        {template.title}
                                    </AutomationsListItemTitle>
                                    <AutomationsListItemDescription>
                                        {template.summary}
                                    </AutomationsListItemDescription>
                                    <p className="text-muted-foreground/80 mt-0.5 text-[11px]">
                                        {cadenceLabels[template.defaultCadence]}
                                        {template.requiresAllLibrary
                                            ? ` · ${gt("All library only")}`
                                            : null}
                                    </p>
                                </AutomationsListItemValue>
                            </AutomationsListItem>
                        )}
                    </AutomationsListContent>
                </AutomationsListGroup>
            ) : null}
        </div>
    );
}

function AutomationsListEmpty({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            {...props}
            className={cn(
                "bg-muted/50 flex min-h-64 flex-col items-center justify-center gap-2 rounded-2xl p-8 text-center",
                className
            )}
        >
            <Zap
                aria-hidden
                className="text-muted-foreground size-5"
                focusable="false"
            />
            <p className="text-foreground text-sm font-medium">
                <T>No automations yet</T>
            </p>
            <p className="text-muted-foreground text-xs">
                <T>
                    Create one to summarize or organize saved content on a
                    schedule.
                </T>
            </p>
        </div>
    );
}

function AutomationsListGroup({
    className,
    ...props
}: React.ComponentProps<"section">) {
    return (
        <section {...props} className={cn("flex flex-col gap-3", className)} />
    );
}

function AutomationsListGroupLabel({
    className,
    ...props
}: React.ComponentProps<"h2">) {
    return (
        <h2
            {...props}
            className={cn(
                "text-muted-foreground text-sm font-medium",
                className
            )}
        />
    );
}

interface AutomationsListContentProps<T>
    extends Omit<React.ComponentProps<"ul">, "children"> {
    children: (item: T, index: number) => React.ReactNode;
    items: readonly T[];
}

function AutomationsListContent<T>({
    children,
    className,
    items,
    ...props
}: AutomationsListContentProps<T>) {
    return (
        <ul
            {...props}
            className={cn(
                "grid list-none grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3",
                className
            )}
        >
            {items.map(children)}
        </ul>
    );
}

function AutomationsListItem({
    className,
    ...props
}: React.ComponentProps<"li">) {
    return (
        <li
            {...props}
            className={cn(
                "bg-muted/60 flex list-none flex-col gap-3 rounded-2xl p-4",
                className
            )}
        />
    );
}

function AutomationsListItemHeader({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            {...props}
            className={cn("flex items-start justify-between gap-3", className)}
        />
    );
}

interface AutomationsListItemIconProps extends React.ComponentProps<"span"> {
    templateKey: AutomationListItem["templateKey"];
}

function AutomationsListItemIcon({
    className,
    templateKey,
    ...props
}: AutomationsListItemIconProps) {
    const Icon = getAutomationTemplateIcon(templateKey);

    return (
        <span
            {...props}
            className={cn(
                "bg-background text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-xl shadow-xs/5",
                className
            )}
        >
            <Icon aria-hidden className="size-4" focusable="false" />
        </span>
    );
}

function AutomationsListItemValue({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            {...props}
            className={cn("flex min-w-0 flex-col gap-1", className)}
        />
    );
}

function AutomationsListItemTitle({
    className,
    ...props
}: React.ComponentProps<"p">) {
    return (
        <p
            {...props}
            className={cn(
                "text-foreground truncate text-sm font-medium",
                className
            )}
        />
    );
}

function AutomationsListItemDescription({
    className,
    ...props
}: React.ComponentProps<"p">) {
    return (
        <p
            {...props}
            className={cn(
                "text-muted-foreground line-clamp-2 text-xs leading-5 wrap-anywhere",
                className
            )}
        />
    );
}

interface AutomationsListManagedItemProps
    extends React.ComponentProps<typeof AutomationsListItem> {
    automation: AutomationListItem;
    collections: AutomationCollectionOption[];
}

function AutomationsListManagedItem({
    automation,
    children,
    collections,
    ...props
}: AutomationsListManagedItemProps) {
    const gt = useGT();
    const {
        hasAccess,
        isLoading: isSubscriptionLoading,
        isSelfHosted,
    } = useSubscriptionAccess();
    const router = useRouter();
    const [isPending, startTransition] = React.useTransition();
    const [isDeleteOpen, setIsDeleteOpen] = React.useState(false);
    const [isEditOpen, setIsEditOpen] = React.useState(false);
    const [isPaywallOpen, setIsPaywallOpen] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);

    const requestingRun = React.useRef(false);

    const isActive = automation.status === "active";
    const canResume = !isActive && isCompleteSchedule(automation);
    const shouldShowPaywall = !(
        isSubscriptionLoading ||
        isSelfHosted ||
        hasAccess
    );

    const handleAction = useStableCallback(
        (
            action: () => Promise<AutomationMutationResult>,
            onSuccess?: () => void
        ) => {
            setError(null);
            startTransition(async () => {
                try {
                    const result = await action();
                    if (result.status !== "SUCCESS") {
                        setError(result.message);
                        return;
                    }
                    onSuccess?.();
                    router.refresh();
                } catch (exception) {
                    log.error("Failed to update automation", {
                        automationId: automation.id,
                        error: exception,
                    });
                    setError(
                        gt("We couldn't update this automation right now.")
                    );
                }
            });
        }
    );

    const handleRunNow = useStableCallback(() => {
        if (!isActive || isSubscriptionLoading || requestingRun.current) {
            return;
        }
        if (shouldShowPaywall) {
            setIsPaywallOpen(true);
            return;
        }
        requestingRun.current = true;
        setError(null);
        startTransition(async () => {
            try {
                const result = await runAutomationNow({
                    automationId: automation.id,
                    observedRunId: automation.lastRun?.id ?? null,
                });
                if (result.status !== "SUCCESS") {
                    setError(result.message);
                }
                router.refresh();
            } catch (exception) {
                // Retry the same invocation if the response was lost after acceptance.
                log.error("Failed to run automation now", {
                    automationId: automation.id,
                    error: exception,
                });
                setError(
                    gt("Couldn't confirm the run. Try Run now again to check.")
                );
            } finally {
                requestingRun.current = false;
            }
        });
    });

    const handlePause = useStableCallback(() => {
        handleAction(() => pauseAutomation({ automationId: automation.id }));
    });

    const handleResume = useStableCallback(() => {
        if (!isCompleteSchedule(automation)) {
            return;
        }
        handleAction(() =>
            resumeAutomation({
                automationId: automation.id,
                schedule: {
                    cadence: automation.cadence,
                    monthDay:
                        automation.cadence === "monthly"
                            ? automation.monthDay
                            : null,
                    timeOfDayMinutes: automation.timeOfDayMinutes,
                    timezone: automation.timezone,
                    weekDay:
                        automation.cadence === "weekly"
                            ? automation.weekDay
                            : null,
                },
            })
        );
    });

    const handleEditOpen = useStableCallback(() => {
        setIsEditOpen(true);
    });

    const handleEnableOrResume = useStableCallback(() => {
        if (canResume) {
            if (isSubscriptionLoading) {
                return;
            }
            if (shouldShowPaywall) {
                setIsPaywallOpen(true);
                return;
            }
            handleResume();
            return;
        }
        handleEditOpen();
    });

    const handleDelete = useStableCallback(() => {
        setError(null);
        setIsDeleteOpen(true);
    });

    const handleDeleteOpenChange = useStableCallback((open: boolean) => {
        if (!open) {
            setError(null);
            if (isPending) {
                return;
            }
        }
        setIsDeleteOpen(open);
    });

    const handleConfirmDelete = useStableCallback(() => {
        handleAction(
            () => deleteAutomation({ automationId: automation.id }),
            () => setIsDeleteOpen(false)
        );
    });

    const contextValue: AutomationsListManagedItemContext = {
        automation,
        canResume,
        error,
        isPending,
        isSubscriptionLoading,
        onDelete: handleDelete,
        onEdit: handleEditOpen,
        onEnableOrResume: handleEnableOrResume,
        onPause: handlePause,
        onRunNow: handleRunNow,
    };

    return (
        <AutomationsListManagedItemContext value={contextValue}>
            <AutomationsListItem {...props}>
                {children}
                <AutomationComposerDialog
                    automation={toComposerAutomation(automation)}
                    collections={collections}
                    onOpenChange={setIsEditOpen}
                    open={isEditOpen}
                    trigger={null}
                />
                <AutomationsListItemDeleteDialog
                    onConfirm={handleConfirmDelete}
                    onOpenChange={handleDeleteOpenChange}
                    open={isDeleteOpen}
                />
                {shouldShowPaywall ? (
                    <PaywallDialog
                        onOpenChange={setIsPaywallOpen}
                        open={isPaywallOpen}
                    />
                ) : null}
            </AutomationsListItem>
        </AutomationsListManagedItemContext>
    );
}

function AutomationsListItemRunDetails() {
    const { automation, error } = useAutomationsListManagedItemContext();

    const scheduleLabel = formatSchedule(automation);
    const lastRunLabel = getLastRunLabel(
        automation.recentRuns.find(isTerminalRun)
    );

    return (
        <>
            {scheduleLabel || lastRunLabel ? (
                <div className="flex items-center gap-4">
                    {scheduleLabel ? (
                        <p className="text-muted-foreground/80 mt-0.5 text-[11px]">
                            {scheduleLabel}
                        </p>
                    ) : null}
                    {lastRunLabel ? (
                        <span className="text-muted-foreground/60 text-[11px]">
                            {lastRunLabel}
                        </span>
                    ) : null}
                </div>
            ) : null}
            <ErrorMessage className="mt-1 leading-5">{error}</ErrorMessage>
        </>
    );
}

function AutomationsListItemMenu() {
    const gt = useGT();
    const {
        automation,
        canResume,
        isPending,
        isSubscriptionLoading,
        onDelete,
        onEdit,
        onEnableOrResume,
        onPause,
        onRunNow,
    } = useAutomationsListManagedItemContext();

    const isActive = automation.status === "active";
    const actionsLabel = gt("Actions for {title}", {
        title: automation.title,
    });

    return (
        <Menu>
            <MenuTrigger
                render={
                    <Button
                        aria-label={actionsLabel}
                        className="text-muted-foreground rounded-full"
                        disabled={isPending}
                        size="icon-xs"
                        variant="ghost"
                    />
                }
            >
                <Ellipsis aria-hidden className="size-4" focusable="false" />
            </MenuTrigger>
            <MenuPopup align="end" className="min-w-40">
                <MenuItem
                    disabled={!isActive || isPending || isSubscriptionLoading}
                    onClick={onRunNow}
                >
                    <Play
                        aria-hidden
                        className="text-muted-foreground size-4"
                        focusable="false"
                    />
                    <T>Run now</T>
                </MenuItem>
                <MenuItem onClick={onEdit}>
                    <Pencil
                        aria-hidden
                        className="text-muted-foreground size-4"
                        focusable="false"
                    />
                    <T>Edit</T>
                </MenuItem>
                {isActive ? (
                    <MenuItem disabled={isPending} onClick={onPause}>
                        <Pause
                            aria-hidden
                            className="text-muted-foreground size-4"
                            focusable="false"
                        />
                        <T>Pause</T>
                    </MenuItem>
                ) : (
                    <MenuItem
                        disabled={
                            isPending || (canResume && isSubscriptionLoading)
                        }
                        onClick={onEnableOrResume}
                    >
                        <Play
                            aria-hidden
                            className="text-muted-foreground size-4"
                            focusable="false"
                        />
                        {canResume ? <T>Resume</T> : <T>Enable</T>}
                    </MenuItem>
                )}
                <MenuSeparator />
                <MenuItem
                    disabled={isPending}
                    onClick={onDelete}
                    variant="destructive"
                >
                    <Trash2
                        aria-hidden
                        className="text-muted-foreground size-4"
                        focusable="false"
                    />
                    <T>Delete</T>
                </MenuItem>
            </MenuPopup>
        </Menu>
    );
}

interface AutomationsListItemDeleteDialogProps {
    onConfirm: () => void;
    onOpenChange: (open: boolean) => void;
    open: boolean;
}

function AutomationsListItemDeleteDialog({
    onConfirm,
    onOpenChange,
    open,
}: AutomationsListItemDeleteDialogProps) {
    const { automation, error, isPending } =
        useAutomationsListManagedItemContext();

    return (
        <Dialog onOpenChange={onOpenChange} open={open}>
            <DialogPopup>
                <DialogHeader>
                    <DialogTitle>
                        <T>Delete automation?</T>
                    </DialogTitle>
                    <DialogDescription>
                        <T>
                            Deleting <Var>{automation.title}</Var> permanently
                            removes its schedule and run history. Existing chats
                            keep their results and follow-up messages.
                        </T>
                    </DialogDescription>
                </DialogHeader>
                <ErrorMessage className="px-6 pt-2">{error}</ErrorMessage>
                <DialogFooter>
                    <DialogClose
                        disabled={isPending}
                        render={<Button size="sm" variant="ghost" />}
                    >
                        <T>Cancel</T>
                    </DialogClose>
                    <Button
                        isLoading={isPending}
                        onClick={onConfirm}
                        size="sm"
                        variant="destructive"
                    >
                        <T>Delete</T>
                    </Button>
                </DialogFooter>
            </DialogPopup>
        </Dialog>
    );
}
