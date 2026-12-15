"use client";

import { useRefWithInit } from "@base-ui/utils/useRefWithInit";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { useTimeout } from "@base-ui/utils/useTimeout";
import { cn } from "cn";
import { T, useGT, useMessages } from "gt-next";
import Link from "gt-next/link";
import { ArrowUpRight } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import * as React from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { createStore } from "stan-js";
import { storage } from "stan-js/storage";
import { useIsExtensionInstalled } from "@/components/hooks/use-extension-installed";
import {
    MarkdownImportDialog,
    openMarkdownImportDialog,
} from "@/components/integrations/markdown";
import {
    openRssManageDialog,
    RssManageDialog,
} from "@/components/integrations/rss";
import { Avatar, AvatarFallback, AvatarGroup } from "@/components/ui/avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import {
    Collapsible,
    CollapsiblePanel,
    CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { CollapsibleListVertical } from "@/components/ui/collapsible-list";
import { ChevronDownFilledIcon } from "@/components/ui/icons";
import { Kbd, KbdCombo } from "@/components/ui/kbd";
import {
    PreviewCard,
    PreviewCardDescription,
    PreviewCardPopup,
    PreviewCardTitle,
    PreviewCardTrigger,
} from "@/components/ui/preview-card";
import { SidebarItem } from "@/components/ui/sidebar";
import { getErrorMessage } from "@/lib/common/error";
import { createLogger } from "@/lib/common/logs/console/logger";
import type { TranslateMessage } from "@/lib/integrations/client";
import {
    executeConnectBehavior,
    executeCopyPromptBehavior,
    executeOpenBehavior,
    executeSyncBehavior,
} from "@/lib/integrations/client";
import type {
    Integration,
    IntegrationAction,
    IntegrationActionRole,
    IntegrationBehavior,
    IntegrationId,
} from "@/lib/integrations/registry";
import {
    INTEGRATION_DEFINITIONS,
    isIntegrationActionVisible,
} from "@/lib/integrations/registry";
import { getIntegrationIcon } from "@/lib/integrations/resolver";
import IntegrationsPreviewImage from "@/public/integrations-preview.webp";

const INTEGRATIONS_LIST_OPEN_STORAGE_KEY = "cache:integrations:list-open";
const INTEGRATIONS_DISCLAIMER_VISIBLE_STORAGE_KEY =
    "cache:integrations:disclaimer-visible";

const ACTION_STATUS_DISMISS_MS = 6000;

const INTEGRATIONS_LIST_MAX_VISIBLE = 6;
const INTEGRATIONS_LIST_OVERFLOW_PREVIEW_COUNT = 3;

const NO_ACTION_FEEDBACK: IntegrationActionResult = {
    refresh: false,
    successMessage: null,
};

type IntegrationActionStatusTone = "error" | "success";

interface IntegrationActionStatus {
    message: string;
    tone: IntegrationActionStatusTone;
}

interface IntegrationActionResult {
    refresh: boolean;
    successMessage: string | null;
}

interface IntegrationActionViewModel {
    isLoading: boolean;
    label: React.ReactNode;
    onClick: () => void | Promise<void>;
    onControlClick: React.MouseEventHandler<HTMLButtonElement>;
    role: IntegrationActionRole;
}

interface UseIntegrationActionsArgs {
    integration: Integration;
    isConnected: boolean;
    isExtensionInstalled: boolean;
    m: TranslateMessage;
}

interface UseIntegrationActionsResult {
    actionStatus: IntegrationActionStatus | null;
    actions: IntegrationActionViewModel[];
}

interface IntegrationsListContext {
    connectedIntegrations: ReadonlySet<IntegrationId>;
    isExtensionInstalled: boolean;
}

interface IntegrationsListItemContext {
    actionState: UseIntegrationActionsResult;
    description: string;
    integration: Integration;
}

const log = createLogger("library:integrations");

const { actions: integrationsListActions, useStore: useIntegrationsListStore } =
    createStore({
        isIntegrationsDisclaimerVisible: storage(true, {
            storageKey: INTEGRATIONS_DISCLAIMER_VISIBLE_STORAGE_KEY,
        }),
        isIntegrationsListOpen: storage(true, {
            storageKey: INTEGRATIONS_LIST_OPEN_STORAGE_KEY,
        }),
    });

const IntegrationsListContext =
    React.createContext<IntegrationsListContext | null>(null);

function useIntegrationsListContext(): IntegrationsListContext {
    const context = React.use(IntegrationsListContext);
    if (!context) {
        throw new Error(
            "IntegrationsList compound components must be used within IntegrationsListContent."
        );
    }
    return context;
}

const IntegrationsListItemContext =
    React.createContext<IntegrationsListItemContext | null>(null);

function useIntegrationsListItemContext(): IntegrationsListItemContext {
    const context = React.use(IntegrationsListItemContext);
    if (!context) {
        throw new Error(
            "IntegrationsListItem compound components must be used within IntegrationsListItem."
        );
    }
    return context;
}

function useIntegrationActions({
    integration,
    isConnected,
    isExtensionInstalled,
    m,
}: UseIntegrationActionsArgs): UseIntegrationActionsResult {
    const gt = useGT();
    const router = useRouter();

    const [actionStatus, setActionStatus] =
        React.useState<IntegrationActionStatus | null>(null);
    const pendingActionRoles = useRefWithInit(
        () => new Set<IntegrationActionRole>()
    ).current;
    const [loadingRoles, setLoadingRoles] = React.useState<
        ReadonlySet<IntegrationActionRole>
    >(() => new Set());

    const statusDismissTimeout = useTimeout();

    const showActionStatus = useStableCallback(
        (status: IntegrationActionStatus) => {
            statusDismissTimeout.start(ACTION_STATUS_DISMISS_MS, () =>
                setActionStatus(null)
            );
            setActionStatus(status);
        }
    );

    const handleIntegrationAction = useStableCallback(
        async (action: IntegrationAction) => {
            if (pendingActionRoles.has(action.role)) {
                return;
            }
            pendingActionRoles.add(action.role);

            setActionStatus(null);
            setLoadingRoles((current) => new Set(current).add(action.role));

            try {
                const result = await executeIntegrationAction(
                    { action, integration, isExtensionInstalled, m },
                    gt
                );

                if (result.refresh) {
                    router.refresh();
                }

                if (result.successMessage) {
                    showActionStatus({
                        message: result.successMessage,
                        tone: "success",
                    });
                }
            } catch (error) {
                log.error("Integration action failed", {
                    error,
                    integrationId: integration.id,
                    role: action.role,
                });

                showActionStatus({
                    message: getErrorMessage(
                        error,
                        gt("Could not complete this integration action.")
                    ),
                    tone: "error",
                });
            } finally {
                pendingActionRoles.delete(action.role);
                setLoadingRoles((current) => {
                    const nextRoles = new Set(current);
                    nextRoles.delete(action.role);
                    return nextRoles;
                });
            }
        }
    );

    const visibleActions: IntegrationActionViewModel[] = [];

    for (const action of integration.actions) {
        if (!isIntegrationActionVisible(action, isConnected)) {
            continue;
        }
        visibleActions.push({
            isLoading: loadingRoles.has(action.role),
            label: resolveActionLabel({
                action,
                isConnected,
                isExtensionInstalled,
                m,
            }),
            onClick: () => handleIntegrationAction(action),
            onControlClick: (event) => {
                event.stopPropagation();
                void handleIntegrationAction(action);
            },
            role: action.role,
        } satisfies IntegrationActionViewModel);
    }

    return { actionStatus, actions: visibleActions };
}

interface ResolveActionLabelArgs {
    action: IntegrationAction;
    isConnected: boolean;
    isExtensionInstalled: boolean;
    m: TranslateMessage;
}

function resolveActionLabel({
    action,
    isConnected,
    isExtensionInstalled,
    m,
}: ResolveActionLabelArgs) {
    const { role } = action;

    if (action.label) {
        return m(action.label);
    }

    switch (role) {
        case "open":
            return isExtensionInstalled ? <T>Open</T> : <T>Get extension</T>;
        case "connect":
            return isConnected ? <T>Reconnect</T> : <T>Connect</T>;
        case "sync":
            return <T>Sync</T>;
        case "copy":
            return <T>Copy prompt</T>;
        case "import":
            return <T>Import</T>;
        default:
            throw new Error(
                `Unhandled integration action role: ${role satisfies never}.`
            );
    }
}

function resolvePrimaryAction(
    actions: IntegrationActionViewModel[]
): IntegrationActionViewModel | undefined {
    return (
        actions.find((action) => action.role === "sync") ??
        actions.find((action) => action.role !== "connect") ??
        actions[0]
    );
}

interface ExecuteIntegrationActionArgs {
    action: IntegrationAction;
    integration: Integration;
    isExtensionInstalled: boolean;
    m: TranslateMessage;
}

async function executeIntegrationAction(
    args: ExecuteIntegrationActionArgs,
    gt: ReturnType<typeof useGT>
): Promise<IntegrationActionResult> {
    const { action, integration, isExtensionInstalled, m } = args;
    const behavior: IntegrationBehavior = action.behavior;

    switch (behavior.kind) {
        case "extension-entry":
            executeOpenBehavior(behavior, isExtensionInstalled);
            return NO_ACTION_FEEDBACK;
        case "rss-manage":
            openRssManageDialog();
            return NO_ACTION_FEEDBACK;
        case "oauth-link":
            await executeConnectBehavior(behavior);
            return NO_ACTION_FEEDBACK;
        case "copy-prompt":
            await executeCopyPromptBehavior(behavior);
            return {
                refresh: false,
                successMessage: gt("Copied to clipboard."),
            };
        case "route":
        case "google-photos-picker":
            return {
                refresh: true,
                successMessage: await executeSyncBehavior(behavior, m),
            };
        case "markdown-import":
            openMarkdownImportDialog();
            return NO_ACTION_FEEDBACK;
        default:
            throw new Error(
                `Unhandled behavior for integration action ${integration.id}/${action.role}: ${behavior satisfies never}.`
            );
    }
}

export function openIntegrationsList() {
    integrationsListActions.setIsIntegrationsListOpen(true);
}

interface IntegrationsProps {
    connectedIntegrations: ReadonlySet<IntegrationId>;
}

export function Integrations({ connectedIntegrations }: IntegrationsProps) {
    return (
        <IntegrationsList
            className="group/collapsible"
            data-sidebar-collapsible=""
        >
            <IntegrationsListTrigger>
                <T>Integrations</T>
            </IntegrationsListTrigger>
            <IntegrationsListPanel>
                <IntegrationsListContent
                    connectedIntegrations={connectedIntegrations}
                >
                    {(integration) => (
                        <IntegrationsListItem
                            integration={integration}
                            key={integration.id}
                        >
                            <IntegrationsListItemIcon />
                            <IntegrationsListItemTrigger>
                                {integration.label}
                            </IntegrationsListItemTrigger>
                            <IntegrationsListItemControls />
                        </IntegrationsListItem>
                    )}
                </IntegrationsListContent>
                <IntegrationsListDisclaimer />
            </IntegrationsListPanel>
            <RssManageDialog />
            <MarkdownImportDialog />
        </IntegrationsList>
    );
}

function IntegrationsList(props: React.ComponentProps<typeof Collapsible>) {
    const gt = useGT();
    const { isIntegrationsListOpen, setIsIntegrationsListOpen } =
        useIntegrationsListStore();

    const handleIntegrationsListShortcutPress = useStableCallback(() => {
        setIsIntegrationsListOpen((current) => !current);
    });

    useHotkeys("mod+shift+i", handleIntegrationsListShortcutPress, {
        description: gt("Toggle integrations panel"),
        preventDefault: true,
    });

    return (
        <Collapsible
            {...props}
            onOpenChange={setIsIntegrationsListOpen}
            open={isIntegrationsListOpen}
        />
    );
}

function IntegrationsListTrigger({
    children,
    render,
    ...props
}: React.ComponentProps<typeof CollapsibleTrigger>) {
    const gt = useGT();
    const { isIntegrationsListOpen } = useIntegrationsListStore();

    return (
        <PreviewCard>
            <PreviewCardTrigger
                render={
                    <CollapsibleTrigger
                        {...props}
                        render={
                            render ?? (
                                <SidebarItem
                                    render={<button type="button" />}
                                />
                            )
                        }
                        title={
                            isIntegrationsListOpen
                                ? gt("Collapse group")
                                : gt("Expand group")
                        }
                    />
                }
            >
                <span className="min-w-0 text-xs">{children}</span>
                <ChevronDownFilledIcon
                    aria-hidden
                    className="-ml-0.5"
                    focusable="false"
                />
                <Kbd className="invisible ml-auto bg-transparent opacity-80 group-hover:visible group-focus-visible:visible group-data-open/collapsible:hidden">
                    <KbdCombo keys="mod+shift+i" />
                </Kbd>
            </PreviewCardTrigger>
            <PreviewCardPopup
                align="start"
                className="flex flex-col p-0"
                positionMethod="fixed"
                side="right"
            >
                <Image
                    alt=""
                    aria-hidden
                    placeholder="blur"
                    sizes="400px"
                    src={IntegrationsPreviewImage}
                />
                <div className="m-3 flex max-w-64 flex-col gap-2">
                    <PreviewCardTitle>
                        <T>Integrations</T>
                    </PreviewCardTitle>
                    <PreviewCardDescription>
                        <T>
                            Enable Cache to sync content from other platforms
                            into your library.
                        </T>
                    </PreviewCardDescription>
                </div>
            </PreviewCardPopup>
        </PreviewCard>
    );
}

function IntegrationsListPanel(
    props: React.ComponentProps<typeof CollapsiblePanel>
) {
    return <CollapsiblePanel {...props} />;
}

interface IntegrationsListContentProps
    extends Omit<
        React.ComponentProps<typeof CollapsibleListVertical>,
        "children"
    > {
    children: (integration: Integration, index: number) => React.ReactNode;
    connectedIntegrations: ReadonlySet<IntegrationId>;
}

function IntegrationsListContent({
    children,
    connectedIntegrations,
    ...props
}: IntegrationsListContentProps) {
    const isExtensionInstalled = useIsExtensionInstalled();

    const contextValue: IntegrationsListContext = {
        connectedIntegrations,
        isExtensionInstalled,
    };

    return (
        <IntegrationsListContext value={contextValue}>
            <CollapsibleListVertical
                {...props}
                collapsedPreview={<IntegrationsListOverflowPreview />}
                maxVisible={INTEGRATIONS_LIST_MAX_VISIBLE}
                triggerProps={{ className: "ms-1.25" }}
            >
                {INTEGRATION_DEFINITIONS.map(children)}
            </CollapsibleListVertical>
        </IntegrationsListContext>
    );
}

function IntegrationsListOverflowPreview() {
    const integrations = INTEGRATION_DEFINITIONS.slice(
        INTEGRATIONS_LIST_MAX_VISIBLE,
        INTEGRATIONS_LIST_MAX_VISIBLE + INTEGRATIONS_LIST_OVERFLOW_PREVIEW_COUNT
    );

    if (integrations.length === 0) {
        return null;
    }

    return (
        <AvatarGroup aria-hidden="true" className="-space-x-1.5">
            {integrations.map((integration) => {
                const PreviewIcon = getIntegrationIcon(integration.id);

                return (
                    <Avatar className="size-5 rounded-md" key={integration.id}>
                        <AvatarFallback className="bg-background ring-border rounded-md ring-1 ring-inset">
                            <PreviewIcon
                                aria-hidden
                                className="size-3.5"
                                focusable="false"
                            />
                        </AvatarFallback>
                    </Avatar>
                );
            })}
        </AvatarGroup>
    );
}

interface IntegrationsListItemProps {
    children: React.ReactNode;
    integration: Integration;
}

function IntegrationsListItem({
    children,
    integration,
}: IntegrationsListItemProps) {
    const m = useMessages();
    const { connectedIntegrations, isExtensionInstalled } =
        useIntegrationsListContext();
    const actionState = useIntegrationActions({
        integration,
        isConnected: connectedIntegrations.has(integration.id),
        isExtensionInstalled,
        m,
    });

    const contextValue: IntegrationsListItemContext = {
        actionState,
        description: m(integration.description),
        integration,
    };

    return (
        <IntegrationsListItemContext value={contextValue}>
            <PreviewCard>
                <PreviewCardTrigger
                    render={
                        <SidebarItem className="grid grid-cols-[auto_minmax(0,1fr)_auto] opacity-100" />
                    }
                >
                    {children}
                </PreviewCardTrigger>
                <PreviewCardPopup
                    className="flex flex-col p-0"
                    positionMethod="fixed"
                    side="right"
                >
                    {integration.image ? (
                        <div className="relative aspect-3/2 w-full shrink-0">
                            <Image
                                alt=""
                                className="object-cover"
                                fill
                                sizes="256px"
                                src={integration.image}
                            />
                        </div>
                    ) : null}
                    <PreviewCardDescription className="p-3">
                        {m(integration.hint)}
                    </PreviewCardDescription>
                </PreviewCardPopup>
            </PreviewCard>
        </IntegrationsListItemContext>
    );
}

function IntegrationsListItemIcon() {
    const { integration } = useIntegrationsListItemContext();

    const IntegrationIcon = getIntegrationIcon(integration.id);

    return (
        <Avatar aria-hidden className="size-6 rounded-md">
            <AvatarFallback className="rounded-md">
                <IntegrationIcon
                    aria-hidden
                    className="size-3.5 shrink-0"
                    focusable="false"
                />
            </AvatarFallback>
        </Avatar>
    );
}

function IntegrationsListItemTrigger({ children }: React.PropsWithChildren) {
    const { actionState } = useIntegrationsListItemContext();

    const primaryAction = resolvePrimaryAction(actionState.actions);

    if (!primaryAction) {
        return (
            <span className="min-w-0 text-sm leading-snug font-medium">
                {children}
            </span>
        );
    }

    const isAnyActionLoading = actionState.actions.some(
        (action) => action.isLoading
    );

    return (
        <button
            className="min-w-0 cursor-pointer text-left text-sm leading-snug font-medium after:absolute after:inset-0 disabled:cursor-default"
            disabled={isAnyActionLoading}
            onClick={primaryAction.onClick}
            type="button"
        >
            {children}
        </button>
    );
}

function IntegrationsListItemControls() {
    const { actionState, description } = useIntegrationsListItemContext();

    const { actions, actionStatus } = actionState;
    const hasActions = actions.length > 0;
    const hasActionStatus = actionStatus !== null;

    return (
        <div className="grid min-w-0 items-center justify-items-end *:col-start-1 *:row-start-1">
            <span
                className={cn(
                    "text-muted-foreground pointer-events-none max-w-full truncate text-right text-[11px] leading-snug opacity-0 sm:opacity-100",
                    hasActions &&
                        "sm:group-focus-within:opacity-0 sm:group-hover:opacity-0",
                    hasActionStatus && "sm:opacity-0"
                )}
            >
                {description}
            </span>
            {hasActions ? (
                <div
                    className={cn(
                        "text-muted-foreground z-10 -mr-2.5 flex w-fit min-w-0 shrink-0 items-center justify-end leading-snug",
                        hasActionStatus
                            ? "pointer-events-auto opacity-100"
                            : "pointer-events-auto opacity-100 sm:pointer-events-none sm:opacity-0 sm:group-focus-within:pointer-events-auto sm:group-focus-within:opacity-100 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100"
                    )}
                >
                    <IntegrationsListItemStatus tone={actionStatus?.tone}>
                        {actionStatus?.message}
                    </IntegrationsListItemStatus>
                    {actions.map((action) => (
                        <Button
                            className="rounded-full text-xs!"
                            isLoading={action.isLoading}
                            key={action.role}
                            onClick={action.onControlClick}
                            size="sm"
                            variant="ghost"
                        >
                            {action.label}
                        </Button>
                    ))}
                </div>
            ) : null}
        </div>
    );
}

interface IntegrationsListItemStatusProps extends React.ComponentProps<"p"> {
    tone?: IntegrationActionStatusTone;
}

function IntegrationsListItemStatus({
    className,
    tone = "success",
    ...props
}: IntegrationsListItemStatusProps) {
    const isError = tone === "error";

    return (
        <p
            {...props}
            aria-atomic="true"
            aria-live={isError ? "assertive" : "polite"}
            className={cn(
                "pointer-events-none max-w-full text-right text-xs leading-tight empty:hidden",
                isError ? "text-destructive" : "text-muted-foreground",
                className
            )}
            role={isError ? "alert" : "status"}
        />
    );
}

function IntegrationsListDisclaimer() {
    const {
        isIntegrationsDisclaimerVisible,
        setIsIntegrationsDisclaimerVisible,
    } = useIntegrationsListStore();

    const handleDismiss = useStableCallback(() =>
        setIsIntegrationsDisclaimerVisible(false)
    );

    return (
        <Collapsible
            className="mx-2.5 pb-1"
            onOpenChange={setIsIntegrationsDisclaimerVisible}
            open={isIntegrationsDisclaimerVisible}
        >
            <CollapsiblePanel>
                <p className="text-muted-foreground text-[11px] leading-tight">
                    <T>
                        Only connect accounts you trust. Cache can access what
                        you choose to save with connected apps. You can always
                        change your mind.
                    </T>{" "}
                    <Button
                        className="h-fit! px-0 leading-tight sm:text-[11px]"
                        onClick={handleDismiss}
                        size="xs"
                        variant="link"
                    >
                        <T>Dismiss</T>
                    </Button>{" "}
                    <T>or</T>{" "}
                    <Link
                        className={buttonVariants({
                            className:
                                "h-fit! px-0 leading-tight sm:text-[11px]",
                            size: "xs",
                            variant: "link",
                        })}
                        href="/legal/privacy-policy"
                        prefetch={false}
                        rel="noopener noreferrer"
                        target="_blank"
                    >
                        <T>Cache Privacy</T>
                        <ArrowUpRight
                            aria-hidden
                            className="text-muted-foreground inline-block size-3 shrink-0"
                            focusable="false"
                        />
                    </Link>
                </p>
            </CollapsiblePanel>
        </Collapsible>
    );
}
