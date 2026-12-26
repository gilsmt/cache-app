"use client";

import { Combobox as BaseUICombobox } from "@base-ui/react/combobox";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { parseDate } from "chrono-node";
import { T, useGT, useLocale, Var } from "gt-next";
import type { LucideIcon } from "lucide-react";
import { CalendarDays, ChevronRight, Clock, FolderOpen } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { PaywallDialog } from "@/components/billing/paywall";
import { useSubscriptionAccess } from "@/components/billing/subscription";
import { BrandBadge } from "@/components/brand/badge";
import { usePreviousValue } from "@/components/hooks/use-previous-value";
import { Button } from "@/components/ui/button";
import {
    Combobox,
    ComboboxCollection,
    ComboboxEmpty,
    ComboboxInput,
    ComboboxItem,
    ComboboxList,
    ComboboxPopup,
    ComboboxTrigger,
    ComboboxValue,
} from "@/components/ui/combobox";
import {
    Dialog,
    DialogFooter,
    DialogHeader,
    DialogPanel,
    DialogPopup,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { ErrorMessage } from "@/components/ui/error-message";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectEmpty,
    SelectFilterProvider,
    SelectInput,
    SelectItem,
    SelectItemText,
    SelectList,
    SelectPopup,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getMonthDayLabel } from "@/lib/common/date";
import { isSubmitKey } from "@/lib/common/keyboard";
import { createLogger } from "@/lib/common/logs/console/logger";
import type { TimeOfDayOption } from "@/lib/common/time";
import {
    DEFAULT_TIME_OF_DAY_MINUTES,
    formatTimeOfDayMinutes,
    getTimeOfDayOption,
    getTimeOfDayOptionByLabel,
    parseTimeOfDayMinutes,
    roundTimeOfDayMinutes,
    TIME_OF_DAY_OPTIONS_12H,
    TIME_OF_DAY_OPTIONS_24H,
    uses24HourClock,
} from "@/lib/common/time";
import {
    createAutomation,
    resumeAutomation,
    updateAutomation,
} from "@/lib/session/automations/actions";
import { getMatchingAutomationTemplate } from "@/lib/session/automations/constants";
import type {
    AutomationCadence,
    AutomationPayloadScope,
    AutomationStatus,
    AutomationTemplateKey,
} from "@/prisma/client/enums";

const ALL_LIBRARY_COLLECTION_ID = "all_library";
const DEFAULT_CADENCE: AutomationCadence = "weekly";
const DEFAULT_WEEK_DAY = 1;
const DEFAULT_MONTH_DAY = 1;

const WEEK_DAYS: ScheduleSelectOption<number>[] = [
    { label: "Sunday", value: 0 },
    { label: "Monday", value: 1 },
    { label: "Tuesday", value: 2 },
    { label: "Wednesday", value: 3 },
    { label: "Thursday", value: 4 },
    { label: "Friday", value: 5 },
    { label: "Saturday", value: 6 },
];

const CADENCE_OPTIONS: ScheduleSelectOption<AutomationCadence>[] = [
    { label: "Daily", value: "daily" },
    { label: "Weekly", value: "weekly" },
    { label: "Monthly", value: "monthly" },
];

const MONTH_DAY_OPTIONS: ScheduleSelectOption<number>[] = Array.from(
    { length: 31 },
    (_, index) => {
        const value = index + 1;
        return {
            label: getMonthDayLabel(value),
            value,
        };
    }
);

const TIME_OF_DAY_COMBOBOX_ITEMS_12H = BaseUICombobox.createItems(
    TIME_OF_DAY_OPTIONS_12H,
    {
        getLabel: (option) => option.label,
        getValue: (option) => option.value,
    }
);

const TIME_OF_DAY_COMBOBOX_ITEMS_24H = BaseUICombobox.createItems(
    TIME_OF_DAY_OPTIONS_24H,
    {
        getLabel: (option) => option.label,
        getValue: (option) => option.value,
    }
);

function getAutomationCollectionLabel(option: AutomationCollectionOption) {
    return option.name;
}

function isAutomationCollectionEqual(
    item: AutomationCollectionOption,
    value: AutomationCollectionOption
) {
    return item.id === value.id;
}

const ALL_LIBRARY_OPTION: AutomationCollectionOption = {
    id: ALL_LIBRARY_COLLECTION_ID,
    name: "All library",
};

interface ScheduleSelectOption<Value extends string | number> {
    label: string;
    value: Value;
}

export interface AutomationCollectionOption {
    id: string;
    name: string;
}

export interface AutomationComposerAutomation {
    cadence: AutomationCadence;
    collectionId?: string;
    collectionName?: string;
    /** Absent when the user is adding a catalog template for the first time. */
    id?: string;
    monthDay?: number;
    payloadScope: AutomationPayloadScope;
    prompt: string;
    status: AutomationStatus;
    templateKey?: AutomationTemplateKey;
    timeOfDayMinutes: number;
    timezone: string;
    title: string;
    weekDay?: number;
}

interface AutomationComposerFormState {
    cadence: AutomationCadence;
    collection: AutomationCollectionOption;
    errorMessage: string | null;
    monthDay: number;
    prompt: string;
    timeValue: string;
    title: string;
    weekDay: number;
}

const log = createLogger("automations:composer");

function getInitialFormState(
    automation: AutomationComposerAutomation | undefined,
    collections: AutomationCollectionOption[]
): AutomationComposerFormState {
    return {
        cadence: automation?.cadence ?? DEFAULT_CADENCE,
        collection: getCollectionOption(collections, automation),
        errorMessage: null,
        monthDay: automation?.monthDay ?? DEFAULT_MONTH_DAY,
        prompt: automation === undefined ? "" : automation.prompt,
        timeValue: formatTimeOfDayMinutes(
            automation === undefined
                ? DEFAULT_TIME_OF_DAY_MINUTES
                : automation.timeOfDayMinutes
        ),
        title: automation === undefined ? "" : automation.title,
        weekDay: automation?.weekDay ?? DEFAULT_WEEK_DAY,
    };
}

function getSubmitLabel(args: {
    isEditing: boolean;
    isTemplate: boolean;
    shouldResumeAfterSave: boolean;
}): string {
    if (!args.isEditing) {
        return args.isTemplate ? "Enable automation" : "Create automation";
    }
    if (args.shouldResumeAfterSave) {
        return "Enable automation";
    }
    return "Save automation";
}

function getCollectionOption(
    collections: AutomationCollectionOption[],
    automation: AutomationComposerAutomation | undefined
) {
    if (automation?.payloadScope !== "collection") {
        return ALL_LIBRARY_OPTION;
    }

    const collection = collections.find(
        (option) => option.id === automation.collectionId
    );
    if (collection) {
        return collection;
    }

    // Preserve the saved scope when the collection is absent from the picker.
    // The server checks whether the saved collection can still be used.
    return {
        id: automation.collectionId ?? "missing_collection",
        name: automation.collectionId
            ? (automation.collectionName ?? "Collection unavailable")
            : "Collection missing",
    };
}

function getScopeError(
    gt: ReturnType<typeof useGT>,
    templateKey: AutomationTemplateKey | undefined,
    formState: AutomationComposerFormState
) {
    if (formState.collection.id === ALL_LIBRARY_COLLECTION_ID) {
        return null;
    }

    const template = getMatchingAutomationTemplate(
        templateKey,
        formState.prompt.trim()
    );
    if (!template?.requiresAllLibrary) {
        return null;
    }

    return gt`Choose ${{ scope: ALL_LIBRARY_OPTION.name }} to find saves without a collection, or change the instructions.`;
}

function buildAutomationInput(
    formState: AutomationComposerFormState,
    automation: AutomationComposerAutomation | undefined
): Parameters<typeof createAutomation>[0] {
    const collectionId = formState.collection.id;
    const isAllLibraryPayload = collectionId === ALL_LIBRARY_COLLECTION_ID;
    const { cadence } = formState;

    return {
        collectionId: isAllLibraryPayload ? null : collectionId,
        payloadScope: isAllLibraryPayload ? "all_library_items" : "collection",
        prompt: formState.prompt,
        schedule: {
            cadence,
            monthDay: cadence === "monthly" ? formState.monthDay : null,
            timeOfDayMinutes: parseTimeOfDayMinutes(formState.timeValue),
            timezone:
                automation?.timezone ??
                Intl.DateTimeFormat().resolvedOptions().timeZone,
            weekDay: cadence === "weekly" ? formState.weekDay : null,
        },
        templateKey: automation?.id ? undefined : automation?.templateKey,
        title: formState.title,
    };
}

function useAutomationComposerFormState(
    automation: AutomationComposerAutomation | undefined,
    collections: AutomationCollectionOption[],
    isOpen: boolean
) {
    const [formState, setFormState] =
        React.useState<AutomationComposerFormState>(() =>
            getInitialFormState(automation, collections)
        );
    const resetKey = isOpen ? (automation?.id ?? "") : null;
    const prevResetKey = usePreviousValue(resetKey);

    if (resetKey !== prevResetKey && resetKey !== null) {
        setFormState(getInitialFormState(automation, collections));
    }

    const updateFormState = useStableCallback(
        (nextState: Partial<AutomationComposerFormState>) => {
            setFormState((currentState) => ({
                ...currentState,
                ...nextState,
                ...("errorMessage" in nextState ? {} : { errorMessage: null }),
            }));
        }
    );

    const resetFormState = useStableCallback(() => {
        setFormState(getInitialFormState(undefined, collections));
    });

    return { formState, resetFormState, updateFormState };
}

type AutomationComposerDialogProps = {
    automation?: AutomationComposerAutomation;
    children?: React.ReactNode;
    collections: AutomationCollectionOption[];
    /** Pass `null` to hide the trigger (controlled open only). */
    trigger?: React.ReactElement | null;
} & (
    | { onOpenChange?: (open: boolean) => void; open?: undefined }
    | { onOpenChange: (open: boolean) => void; open: boolean }
);

export function AutomationComposerDialog({
    automation,
    children,
    collections,
    onOpenChange,
    open,
    trigger,
}: AutomationComposerDialogProps) {
    const router = useRouter();
    const gt = useGT();
    const errorId = React.useId();

    const [uncontrolledOpen, setUncontrolledOpen] = React.useState(false);
    const isOpenControlled = open !== undefined;
    const isOpen = isOpenControlled ? open : uncontrolledOpen;
    const [isPending, startTransition] = React.useTransition();
    const {
        hasAccess,
        isLoading: isSubscriptionLoading,
        isSelfHosted,
    } = useSubscriptionAccess();
    const submissionPendingRef = React.useRef(false);
    const { formState, resetFormState, updateFormState } =
        useAutomationComposerFormState(automation, collections, isOpen);
    const [isPaywallOpen, setIsPaywallOpen] = React.useState(false);

    const scopeError = getScopeError(gt, automation?.templateKey, formState);
    const isEditing = automation?.id !== undefined;
    const shouldRenderTrigger = trigger !== null;
    const shouldResumeAfterSave = isEditing && automation?.status === "paused";
    const shouldShowPaywall = !(
        isSubscriptionLoading ||
        isSelfHosted ||
        hasAccess
    );

    const submitLabel = getSubmitLabel({
        isEditing,
        isTemplate: automation?.templateKey !== undefined,
        shouldResumeAfterSave,
    });

    const handleOpenChange = useStableCallback((nextOpen: boolean) => {
        if (nextOpen || !submissionPendingRef.current) {
            if (!isOpenControlled) {
                setUncontrolledOpen(nextOpen);
            }
            onOpenChange?.(nextOpen);
            if (!nextOpen) {
                setIsPaywallOpen(false);
            }
        }
    });

    const automationId = automation?.id;

    const handleSubmit = useStableCallback(
        (event: React.ChangeEvent<HTMLFormElement>) => {
            event.preventDefault();

            if (submissionPendingRef.current || scopeError) {
                return;
            }

            if (!isSelfHosted) {
                if (isSubscriptionLoading) {
                    return;
                }
                if (!hasAccess) {
                    setIsPaywallOpen(true);
                    return;
                }
            }

            if (!(formState.title.trim() && formState.prompt.trim())) {
                updateFormState({
                    errorMessage: gt`Title and instructions are required.`,
                });
                return;
            }

            submissionPendingRef.current = true;

            startTransition(async () => {
                try {
                    const input = buildAutomationInput(formState, automation);

                    const result = automationId
                        ? await updateAutomation({
                              automation: input,
                              automationId,
                          })
                        : await createAutomation(input);

                    if (result.status !== "SUCCESS") {
                        updateFormState({ errorMessage: result.message });
                        return;
                    }

                    if (automationId && shouldResumeAfterSave) {
                        const resumeResult = await resumeAutomation({
                            automationId,
                            schedule: input.schedule,
                        });

                        if (resumeResult.status !== "SUCCESS") {
                            updateFormState({
                                errorMessage: resumeResult.message,
                            });

                            return;
                        }
                    }

                    submissionPendingRef.current = false;
                    handleOpenChange(false);
                    resetFormState();
                    router.refresh();
                } catch (error) {
                    log.error("Automation submit action failed", error);
                    updateFormState({
                        errorMessage: gt`We couldn't save this automation. Try again.`,
                    });
                } finally {
                    submissionPendingRef.current = false;
                }
            });
        }
    );

    return (
        <Dialog onOpenChange={handleOpenChange} open={isOpen}>
            {shouldRenderTrigger ? (
                <DialogTrigger render={trigger ?? <Button size="sm" />}>
                    {children ?? "New automation"}
                </DialogTrigger>
            ) : null}
            <DialogPopup>
                <form className="contents" onSubmit={handleSubmit}>
                    <DialogHeader>
                        <div className="flex items-center gap-1">
                            <BrandBadge />
                            <ChevronRight className="text-muted-foreground inline-block size-3.5 shrink-0" />
                            <DialogTitle className="text-sm font-medium">
                                {isEditing ? "Edit" : "New"} automation
                            </DialogTitle>
                        </div>
                    </DialogHeader>
                    <DialogPanel className="space-y-4">
                        <AutomationComposerInstructionFields
                            describedBy={
                                formState.errorMessage ? errorId : undefined
                            }
                            formState={formState}
                            onChange={updateFormState}
                        />
                        <AutomationComposerScheduleFields
                            collections={collections}
                            formState={formState}
                            onChange={updateFormState}
                            scopeErrorId={scopeError ? errorId : undefined}
                            timezone={automation?.timezone}
                        />
                        <ErrorMessage
                            className="text-sm leading-relaxed"
                            id={errorId}
                        >
                            {scopeError ?? formState.errorMessage}
                        </ErrorMessage>
                    </DialogPanel>
                    <DialogFooter>
                        {shouldShowPaywall ? (
                            <PaywallDialog
                                onOpenChange={setIsPaywallOpen}
                                open={isPaywallOpen}
                                render={
                                    <Button
                                        disabled={!!scopeError}
                                        size="sm"
                                        type="button"
                                    >
                                        {submitLabel}
                                    </Button>
                                }
                            />
                        ) : (
                            <Button
                                disabled={!!scopeError}
                                isLoading={
                                    isPending ||
                                    (isSubscriptionLoading && !isSelfHosted)
                                }
                                size="sm"
                                type="submit"
                            >
                                {submitLabel}
                            </Button>
                        )}
                    </DialogFooter>
                </form>
            </DialogPopup>
        </Dialog>
    );
}

interface AutomationComposerFieldsProps {
    formState: AutomationComposerFormState;
    onChange: (patch: Partial<AutomationComposerFormState>) => void;
}

interface AutomationComposerInstructionFieldsProps
    extends AutomationComposerFieldsProps {
    describedBy?: string;
}

function AutomationComposerInstructionFields({
    formState,
    describedBy,
    onChange,
}: AutomationComposerInstructionFieldsProps) {
    const titleId = React.useId();
    const promptId = React.useId();

    const handleTitleChange = useStableCallback(
        (event: React.ChangeEvent<HTMLInputElement>) =>
            onChange({ title: event.currentTarget.value })
    );

    const handlePromptChange = useStableCallback(
        (event: React.ChangeEvent<HTMLTextAreaElement>) =>
            onChange({ prompt: event.currentTarget.value })
    );

    return (
        <div className="space-y-1">
            <label className="sr-only text-sm font-medium" htmlFor={titleId}>
                Title
            </label>
            <Input
                aria-describedby={describedBy}
                autoFocus
                className="-mx-[calc(--spacing(3)-1px)] text-xl font-semibold"
                id={titleId}
                isUnstyled
                onChange={handleTitleChange}
                placeholder="Automation title"
                required
                size="lg"
                value={formState.title}
            />
            <label className="sr-only text-sm font-medium" htmlFor={promptId}>
                Instructions
            </label>
            <Textarea
                aria-describedby={describedBy}
                className="-mx-[calc(--spacing(3)-1px)]"
                id={promptId}
                isUnstyled
                onChange={handlePromptChange}
                placeholder="Describe what Cache should do…"
                required
                rows={5}
                size="lg"
                value={formState.prompt}
            />
        </div>
    );
}

interface AutomationComposerScheduleFieldsProps
    extends AutomationComposerFieldsProps {
    collections: AutomationCollectionOption[];
    scopeErrorId?: string;
    timezone?: string;
}

function AutomationComposerScheduleFields({
    formState,
    collections,
    onChange,
    scopeErrorId,
    timezone,
}: AutomationComposerScheduleFieldsProps) {
    const gt = useGT();
    const locale = useLocale();

    const collectionId = React.useId();
    const cadenceId = React.useId();
    const timeId = React.useId();
    const weekDayId = React.useId();
    const monthDayId = React.useId();

    const shouldUse24HourClock = uses24HourClock(locale);

    const handleCollectionChange = useStableCallback(
        (collection: AutomationCollectionOption) => onChange({ collection })
    );
    const handleCadenceChange = useStableCallback(
        (cadence: AutomationCadence) => onChange({ cadence })
    );
    const handleTimeValueChange = useStableCallback((timeValue: string) =>
        onChange({ timeValue })
    );
    const handleWeekDayChange = useStableCallback((weekDay: number) =>
        onChange({ weekDay })
    );
    const handleMonthDayChange = useStableCallback((monthDay: number) =>
        onChange({ monthDay })
    );

    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <span className="sr-only text-sm font-medium" id={collectionId}>
                Collection
            </span>
            <AutomationComposerCollectionSelect
                collections={collections}
                errorId={scopeErrorId}
                labelId={collectionId}
                onValueChange={handleCollectionChange}
                value={formState.collection}
            />
            <span className="sr-only text-sm font-medium" id={cadenceId}>
                Cadence
            </span>
            <AutomationComposerScheduleSelect
                items={CADENCE_OPTIONS}
                labelId={cadenceId}
                onValueChange={handleCadenceChange}
                value={formState.cadence}
            />
            <span className="sr-only text-sm font-medium" id={timeId}>
                {timezone ? (
                    <T>
                        Time in <Var>{timezone}</Var>
                    </T>
                ) : (
                    <T>Local time</T>
                )}
            </span>
            <AutomationComposerTimeCombobox
                labelId={timeId}
                onValueChange={handleTimeValueChange}
                shouldUse24HourClock={shouldUse24HourClock}
                value={formState.timeValue}
            />
            {!!timezone && (
                <span aria-hidden className="text-muted-foreground text-xs">
                    {timezone}
                </span>
            )}
            {formState.cadence === "weekly" ? (
                <>
                    <span
                        className="sr-only text-sm font-medium"
                        id={weekDayId}
                    >
                        Weekday
                    </span>
                    <AutomationComposerScheduleSelect
                        items={WEEK_DAYS}
                        labelId={weekDayId}
                        onValueChange={handleWeekDayChange}
                        value={formState.weekDay}
                    />
                </>
            ) : null}
            {formState.cadence === "monthly" ? (
                <>
                    <span
                        className="sr-only text-sm font-medium"
                        id={monthDayId}
                    >
                        Month day
                    </span>
                    <AutomationComposerScheduleSelect
                        filter={{
                            emptyText: "No matching days",
                            inputLabel: "Search month days",
                            placeholder: "Day",
                        }}
                        items={MONTH_DAY_OPTIONS}
                        labelId={monthDayId}
                        onValueChange={handleMonthDayChange}
                        popupLabel={gt`Choose a day of the month`}
                        value={formState.monthDay}
                    />
                </>
            ) : null}
        </div>
    );
}

interface AutomationComposerOptionTriggerProps
    extends Omit<React.ComponentProps<typeof ComboboxTrigger>, "render"> {
    icon: LucideIcon;
    labelId: string;
}

function AutomationComposerOptionTrigger({
    children,
    icon: Icon,
    labelId,
    ...props
}: AutomationComposerOptionTriggerProps) {
    return (
        <ComboboxTrigger
            {...props}
            render={
                <Button
                    aria-labelledby={labelId}
                    className="text-muted-foreground hover:text-foreground gap-1.5"
                    size="xs"
                    variant="ghost"
                />
            }
        >
            <Icon aria-hidden className="size-3.5" />
            <span className="min-w-0 truncate">{children}</span>
        </ComboboxTrigger>
    );
}

interface AutomationComposerOptionSelectTriggerProps
    extends Omit<React.ComponentProps<typeof SelectTrigger>, "render"> {
    icon: LucideIcon;
    labelId: string;
}

function AutomationComposerOptionSelectTrigger({
    children,
    icon: Icon,
    labelId,
    ...props
}: AutomationComposerOptionSelectTriggerProps) {
    return (
        <SelectTrigger
            {...props}
            render={
                <Button
                    aria-labelledby={labelId}
                    className="text-muted-foreground hover:text-foreground gap-1.5"
                    size="xs"
                    variant="ghost"
                />
            }
        >
            <Icon aria-hidden className="size-3.5" />
            <span className="min-w-0 truncate">{children}</span>
        </SelectTrigger>
    );
}

interface AutomationComposerCollectionSelectProps {
    collections: AutomationCollectionOption[];
    errorId?: string;
    labelId: string;
    onValueChange: (value: AutomationCollectionOption) => void;
    value: AutomationCollectionOption;
}

function AutomationComposerCollectionSelect({
    collections,
    errorId,
    labelId,
    onValueChange,
    value,
}: AutomationComposerCollectionSelectProps) {
    const gt = useGT();

    const baseOptions = [ALL_LIBRARY_OPTION, ...collections];
    const hasCurrentOption = baseOptions.some(
        (option) => option.id === value.id
    );
    const options = hasCurrentOption ? baseOptions : [value, ...baseOptions];

    const handleValueChange = useStableCallback(
        (nextCollection: AutomationCollectionOption | null) => {
            if (!nextCollection) {
                return;
            }
            onValueChange(nextCollection);
        }
    );

    return (
        <SelectFilterProvider autoHighlight>
            <Select
                isItemEqualToValue={isAutomationCollectionEqual}
                itemToStringLabel={getAutomationCollectionLabel}
                onValueChange={handleValueChange}
                value={value}
            >
                <AutomationComposerOptionSelectTrigger
                    aria-describedby={errorId}
                    aria-invalid={errorId ? true : undefined}
                    icon={FolderOpen}
                    labelId={labelId}
                >
                    <SelectValue />
                </AutomationComposerOptionSelectTrigger>
                <SelectPopup aria-label={gt`Choose a collection`}>
                    <SelectInput
                        aria-label="Search collections"
                        placeholder="Collection"
                    />
                    <SelectEmpty>No matching collections</SelectEmpty>
                    <SelectList aria-labelledby={labelId}>
                        {options.map((option) => (
                            <SelectItem
                                key={option.id}
                                shouldShowIndicatorLast
                                value={option}
                            >
                                <SelectItemText className="truncate">
                                    {option.name}
                                </SelectItemText>
                            </SelectItem>
                        ))}
                    </SelectList>
                </SelectPopup>
            </Select>
        </SelectFilterProvider>
    );
}

interface AutomationComposerScheduleSelectFilter {
    emptyText: string;
    inputLabel: string;
    placeholder: string;
}

interface AutomationComposerScheduleSelectProps<Value extends string | number> {
    /** Set for longer option lists; short lists key off typeahead on the trigger. */
    filter?: AutomationComposerScheduleSelectFilter;
    items: readonly ScheduleSelectOption<Value>[];
    labelId: string;
    onValueChange: (value: Value) => void;
    popupLabel?: string;
    value: Value;
}

function AutomationComposerScheduleSelect<Value extends string | number>({
    filter,
    items,
    labelId,
    onValueChange,
    popupLabel,
    value,
}: AutomationComposerScheduleSelectProps<Value>) {
    const handleValueChange = useStableCallback((nextValue: Value | null) => {
        if (nextValue !== null) {
            onValueChange(nextValue);
        }
    });

    const select = (
        <Select items={items} onValueChange={handleValueChange} value={value}>
            <AutomationComposerOptionSelectTrigger
                icon={CalendarDays}
                labelId={labelId}
            >
                <SelectValue />
            </AutomationComposerOptionSelectTrigger>
            <SelectPopup alignItemWithTrigger={false} aria-label={popupLabel}>
                {filter ? (
                    <>
                        <SelectInput
                            aria-label={filter.inputLabel}
                            placeholder={filter.placeholder}
                        />
                        <SelectEmpty>{filter.emptyText}</SelectEmpty>
                    </>
                ) : null}
                <SelectList aria-labelledby={labelId}>
                    {items.map((option) => (
                        <SelectItem
                            key={option.value}
                            shouldShowIndicatorLast
                            value={option.value}
                        >
                            <SelectItemText>{option.label}</SelectItemText>
                        </SelectItem>
                    ))}
                </SelectList>
            </SelectPopup>
        </Select>
    );

    return filter ? (
        <SelectFilterProvider autoHighlight>{select}</SelectFilterProvider>
    ) : (
        select
    );
}

interface AutomationComposerTimeComboboxProps {
    labelId: string;
    onValueChange: (value: string) => void;
    shouldUse24HourClock: boolean;
    value: string;
}

function AutomationComposerTimeCombobox({
    labelId,
    onValueChange,
    shouldUse24HourClock,
    value,
}: AutomationComposerTimeComboboxProps) {
    const gt = useGT();

    const items = shouldUse24HourClock
        ? TIME_OF_DAY_OPTIONS_24H
        : TIME_OF_DAY_OPTIONS_12H;

    const timeItems = shouldUse24HourClock
        ? TIME_OF_DAY_COMBOBOX_ITEMS_24H
        : TIME_OF_DAY_COMBOBOX_ITEMS_12H;

    const valueLabel = getTimeOfDayOption(items, value).label;
    const [inputValue, setInputValue] = React.useState(valueLabel);
    const prevValueLabel = usePreviousValue(valueLabel);

    if (valueLabel !== prevValueLabel) {
        setInputValue(valueLabel);
    }

    const handleFreeformEnter = useStableCallback(() => {
        const exactOption = getTimeOfDayOptionByLabel(items, inputValue);
        if (exactOption) {
            onValueChange(exactOption.value);
            setInputValue(exactOption.label);
            return;
        }

        const date = parseDate(inputValue);
        if (!date) {
            setInputValue(valueLabel);
            return;
        }

        const roundedValue = formatTimeOfDayMinutes(
            roundTimeOfDayMinutes(date.getHours() * 60 + date.getMinutes())
        );
        const roundedOption = getTimeOfDayOption(items, roundedValue);

        onValueChange(roundedOption.value);
        setInputValue(roundedOption.label);
    });

    const handleKeyDown = useStableCallback(
        (event: React.KeyboardEvent<HTMLInputElement>) => {
            if (
                event.defaultPrevented ||
                !isSubmitKey(event) ||
                event.currentTarget.hasAttribute("aria-activedescendant")
            ) {
                return;
            }
            // Base UI commits highlighted options. Parse only unmatched input.
            event.preventDefault();
            handleFreeformEnter();
        }
    );

    const handleValueChange = useStableCallback((nextTime: string | null) => {
        if (!nextTime) {
            return;
        }

        onValueChange(nextTime);
        setInputValue(getTimeOfDayOption(items, nextTime).label);
    });

    return (
        <Combobox
            autoHighlight
            inputValue={inputValue}
            items={timeItems}
            onInputValueChange={setInputValue}
            onValueChange={handleValueChange}
            value={value}
        >
            <AutomationComposerOptionTrigger icon={Clock} labelId={labelId}>
                <ComboboxValue />
            </AutomationComposerOptionTrigger>
            <ComboboxPopup aria-label={gt`Choose a time`}>
                <ComboboxInput
                    aria-label="Search times"
                    onKeyDown={handleKeyDown}
                    placeholder="Time"
                    size="sm"
                />
                <ComboboxEmpty>No matching times</ComboboxEmpty>
                <ComboboxList>
                    <ComboboxCollection>
                        {(option: TimeOfDayOption) => (
                            <ComboboxItem
                                className="tabular-nums"
                                key={option.value}
                                shouldShowIndicatorLast
                                value={option.value}
                            >
                                {option.label}
                            </ComboboxItem>
                        )}
                    </ComboboxCollection>
                </ComboboxList>
            </ComboboxPopup>
        </Combobox>
    );
}
