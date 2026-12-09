"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { cn } from "cn";
import { LocaleSelector, T, useGT, Var } from "gt-next";
import Link from "gt-next/link";
import {
    ArrowUpRight,
    ChevronDown,
    Download,
    Ellipsis,
    LoaderCircle,
    UserRoundPlus,
} from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { AccountDeleteDialogTrigger } from "@/components/accounts/account-delete-dialog";
import { AccountExportDialogTrigger } from "@/components/accounts/account-export-dialog";
import { WithSessionOnly } from "@/components/auth/session";
import { SignOutDialogTrigger } from "@/components/auth/sign-out";
import {
    CloudHostOnly,
    SubscribedOnly,
    SubscriptionLoadingOnly,
    SubscriptionStatus,
    UnsubscribedOnly,
    useSubscriptionBillingPortalAction,
    useSubscriptionUpgradeAction,
} from "@/components/billing/subscription";
import { useDesktopDownloads } from "@/components/hooks/queries/use-desktop-downloads";
import type { DeviceSession } from "@/components/hooks/queries/use-device-sessions";
import type { AccountMenuError } from "@/components/hooks/use-account-switcher";
import { useAccountSwitcher } from "@/components/hooks/use-account-switcher";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { AltKbd, CmdKbd, Kbd } from "@/components/ui/kbd";
import {
    Menu,
    MenuGroup,
    MenuGroupLabel,
    MenuItem,
    MenuLinkItem,
    MenuPopup,
    MenuRadioGroup,
    MenuRadioItem,
    MenuSeparator,
    MenuSub,
    MenuSubPopup,
    MenuSubTrigger,
    MenuTrigger,
} from "@/components/ui/menu";
import { ShortcutsDialogTrigger } from "@/components/ui/shortcuts";
import { Skeleton } from "@/components/ui/skeleton";
import { ThemeSelector } from "@/components/ui/theme";
import {
    CHANGELOG_URL,
    DOCS_URL,
    GITHUB_URL,
    STATUS_URL,
    SUPPORT_ADDRESS,
} from "@/lib/common/constants";
import { getInitials } from "@/lib/common/string";
import { DESKTOP_ASSETS } from "@/lib/desktop/constants";
import { detectDesktopPlatform } from "@/lib/desktop/platform";
import type { DesktopDownload } from "@/lib/desktop/releases";
import {
    getDesktopReleasesPageUrl,
    getStaticDesktopDownloads,
} from "@/lib/desktop/releases";
import { useDesktopApp } from "@/lib/desktop/use-desktop-platform";

export function AccountMenu(
    props: Omit<React.ComponentProps<typeof Menu>, "open" | "onOpenChange">
) {
    const router = useRouter();
    const [isOpen, setIsOpen] = React.useState(false);

    const toggle = useStableCallback(() => {
        setIsOpen((prev) => !prev);
    });

    useHotkeys("mod+alt+g", toggle, {
        description: "Open account menu",
        preventDefault: true,
    });

    useHotkeys("alt+shift+q", () => router.push("/signout"), {
        description: "Sign out",
    });

    return <Menu {...props} onOpenChange={setIsOpen} open={isOpen} />;
}

export function AccountMenuTrigger({
    openOnHover = true,
    ...props
}: React.ComponentProps<typeof MenuTrigger>) {
    const gt = useGT();

    return (
        <MenuTrigger
            {...props}
            aria-label={props["aria-label"] ?? gt("Open account menu")}
            openOnHover={openOnHover}
        />
    );
}

export function AccountMenuPopup({
    children,
    align = "start",
    className,
    ...props
}: React.ComponentProps<typeof MenuPopup>) {
    return (
        <MenuPopup
            {...props}
            align={align}
            className={cn("min-w-62", className)}
        >
            <div className="flex flex-col gap-1">{children}</div>
        </MenuPopup>
    );
}

export function AccountMenuHeader() {
    return (
        <WithSessionOnly>
            {(user) => (
                <div className="w-full min-w-0 flex-1 pb-1">
                    <MenuSub>
                        <MenuSubTrigger className="gap-5 rounded-xl">
                            <AccountIdentityValue
                                className="text-sm"
                                user={user}
                            />
                        </MenuSubTrigger>
                        <MenuSubPopup align="end">
                            <MenuGroup>
                                <MenuGroupLabel>
                                    <T>Your accounts</T>
                                </MenuGroupLabel>
                                <AccountSwitcherSubMenuContent />
                            </MenuGroup>
                        </MenuSubPopup>
                    </MenuSub>
                    <CloudHostOnly>
                        <div className="flex items-center px-2 py-1">
                            <SubscriptionStatus />
                        </div>
                    </CloudHostOnly>
                </div>
            )}
        </WithSessionOnly>
    );
}

export function AccountMenuContent() {
    const { isDesktopApp } = useDesktopApp();

    return (
        <>
            <MenuGroup>
                <div className="flex items-center justify-between pr-2 pl-2.5">
                    <span className="text-foreground text-sm font-normal">
                        <T>Theme</T>
                    </span>
                    <ThemeSelector />
                </div>
            </MenuGroup>
            <MenuSeparator />
            <MenuGroup>
                <CloudHostOnly>
                    <SubscriptionLoadingOnly>
                        <MenuItem disabled>
                            <Skeleton className="h-5 w-24" />
                            <ArrowUpRight className="text-muted-foreground/50 ml-auto! inline-block size-3.5" />
                        </MenuItem>
                    </SubscriptionLoadingOnly>
                    <SubscribedOnly>
                        <AccountMenuBillingItem />
                    </SubscribedOnly>
                    <UnsubscribedOnly>
                        <AccountMenuUpgradeItem />
                    </UnsubscribedOnly>
                </CloudHostOnly>
                {isDesktopApp ? null : <AccountMenuDesktopDownloadSubMenu />}
                <SignOutDialogTrigger
                    nativeButton={false}
                    render={
                        <MenuItem
                            className="justify-between"
                            closeOnClick={false}
                        />
                    }
                >
                    <T context="User Sign out of the app">Sign out</T>
                </SignOutDialogTrigger>
            </MenuGroup>
        </>
    );
}

export function AccountMenuFooter() {
    return (
        <>
            <MenuSeparator />
            <div className="flex w-full items-center px-1.5 py-1">
                <LocaleSelector
                    className="w-full text-sm font-normal opacity-50"
                    id="language-selector"
                    name="language"
                />
            </div>
            <div className="flex flex-wrap items-center px-0.5 py-1 opacity-50">
                <AccountFooterLink href="/legal/privacy-policy">
                    <T>Privacy</T>
                </AccountFooterLink>
                <AccountFooterLink href="/legal/terms-of-service">
                    <T>Terms</T>
                </AccountFooterLink>
                <AccountFooterLink href="/security">
                    <T>Security</T>
                </AccountFooterLink>
                <AccountActionsSubMenu className="ml-auto">
                    <Ellipsis
                        aria-hidden
                        className="inline-block size-3.5 shrink-0"
                        focusable="false"
                    />
                </AccountActionsSubMenu>
            </div>
        </>
    );
}

interface AccountFooterLinkProps {
    children: React.ReactNode;
    href: string;
}

function AccountFooterLink({ children, href }: AccountFooterLinkProps) {
    return (
        <Button
            nativeButton={false}
            render={
                <Link
                    href={href}
                    prefetch={false}
                    rel="noopener noreferrer"
                    target="_blank"
                />
            }
            size="xs"
            variant="ghost"
        >
            {children}
        </Button>
    );
}

export function AccountMenuTriggerValue() {
    return (
        <>
            <WithSessionOnly fallback={<AccountMenuTriggerSkeleton />}>
                {(user) => (
                    <span className="flex min-w-0 items-center gap-2">
                        <AccountAvatar user={user} />
                        <span className="max-w-full min-w-0 truncate text-left text-sm font-medium">
                            {user.name ?? <T>Account</T>}
                        </span>
                    </span>
                )}
            </WithSessionOnly>
            <ChevronDown
                aria-hidden
                className="text-muted-foreground pointer-events-none invisible inline-block size-4 shrink-0 opacity-80 group-hover:visible group-focus-visible:visible group-data-popup-open:visible group-data-popup-open:opacity-30"
                focusable="false"
            />
            <Kbd
                className="invisible ml-auto bg-transparent opacity-80 group-hover:visible group-focus-visible:visible group-data-popup-open:visible"
                data-sidebar-label=""
            >
                <CmdKbd />
                <AltKbd />G
            </Kbd>
        </>
    );
}

function AccountMenuTriggerSkeleton() {
    return (
        <span className="flex min-w-0 items-center gap-2">
            <Skeleton className="size-5.5 rounded-md" />
            <Skeleton className="h-4 w-16" />
        </span>
    );
}

interface AccountIdentityProps {
    user: DeviceSession["user"];
}

function AccountAvatar({ user }: AccountIdentityProps) {
    return (
        <Avatar className="size-5.5 rounded-md">
            <AvatarImage
                alt={user.name ?? user.email}
                loading="lazy"
                src={user.image ?? undefined}
            />
            <AvatarFallback className="rounded-md text-xs">
                {getInitials(user.name, user.email)}
            </AvatarFallback>
        </Avatar>
    );
}

interface AccountIdentityValueProps extends AccountIdentityProps {
    className?: string;
}

function AccountIdentityValue({ user, className }: AccountIdentityValueProps) {
    return (
        <span className={cn("min-w-0", className)}>
            <span className="block truncate font-medium">
                {user.name ?? <T>Cache account</T>}
            </span>
            <span className="text-muted-foreground block truncate text-xs">
                {user.email}
            </span>
        </span>
    );
}

function AccountSwitcherSubMenuContent() {
    const {
        accountMenuError,
        accountOptions,
        activeSession,
        handleAccountChange,
        handleAddAccount,
        isAddingAccount,
        isLoadingDeviceSessions,
        pendingSessionToken,
        switchAccountError,
    } = useAccountSwitcher();

    if (!activeSession || isLoadingDeviceSessions) {
        return (
            <MenuItem disabled>
                <LoaderCircle className="text-muted-foreground size-4 animate-spin" />
                <T>Loading accounts</T>
            </MenuItem>
        );
    }

    return (
        <>
            <MenuRadioGroup
                disabled={!!pendingSessionToken}
                onValueChange={handleAccountChange}
                value={activeSession.session.token}
            >
                {accountOptions.map((deviceSession) => {
                    const accountLabel =
                        deviceSession.user.name ?? deviceSession.user.email;
                    const isPendingSession =
                        pendingSessionToken === deviceSession.session.token;

                    return (
                        <MenuRadioItem
                            closeOnClick={false}
                            key={deviceSession.user.id}
                            label={accountLabel}
                            value={deviceSession.session.token}
                        >
                            <span className="flex min-w-0 items-center gap-2">
                                <AccountAvatar user={deviceSession.user} />
                                <AccountIdentityValue
                                    className="flex-1"
                                    user={deviceSession.user}
                                />
                                {isPendingSession ? (
                                    <LoaderCircle className="text-muted-foreground ml-auto size-4 animate-spin" />
                                ) : null}
                            </span>
                        </MenuRadioItem>
                    );
                })}
            </MenuRadioGroup>
            {accountMenuError ? (
                <MenuItem disabled>
                    <AccountSwitcherSubMenuErrorMessage
                        error={accountMenuError}
                    />
                </MenuItem>
            ) : null}
            {switchAccountError ? (
                <MenuItem disabled>
                    <AccountSwitcherSubMenuErrorMessage error="switch" />
                </MenuItem>
            ) : null}
            <MenuSeparator />
            <MenuItem
                closeOnClick={false}
                disabled={isAddingAccount}
                onClick={handleAddAccount}
            >
                {isAddingAccount ? (
                    <LoaderCircle className="text-muted-foreground size-4 animate-spin" />
                ) : (
                    <UserRoundPlus className="text-muted-foreground size-4" />
                )}
                <T>Add another account…</T>
            </MenuItem>
        </>
    );
}

interface AccountSwitcherSubMenuErrorMessageProps {
    error: AccountMenuError;
}

function AccountSwitcherSubMenuErrorMessage({
    error,
}: AccountSwitcherSubMenuErrorMessageProps) {
    switch (error) {
        case "add":
            return <T>Could not add another account.</T>;
        case "load":
            return <T>Could not load saved accounts.</T>;
        case "switch":
            return <T>Could not switch accounts.</T>;
        default:
            return null;
    }
}

function AccountMenuDesktopDownloadSubMenu() {
    const platform = detectDesktopPlatform();
    const { data } = useDesktopDownloads();

    const downloads = data?.downloads ?? getStaticDesktopDownloads();
    const versionLabel = data?.version;

    return (
        <MenuSub>
            <MenuSubTrigger>
                <T>Download desktop app</T>
            </MenuSubTrigger>
            <MenuSubPopup align="end" className="min-w-50">
                <MenuGroup>
                    {versionLabel ? (
                        <MenuGroupLabel>
                            <T>
                                Version <Var>{versionLabel}</Var>
                            </T>
                        </MenuGroupLabel>
                    ) : null}
                    {downloads.map((download) => (
                        <DesktopDownloadMenuItem
                            download={download}
                            isRecommended={download.platform === platform}
                            key={download.platform}
                        />
                    ))}
                    <MenuSeparator />
                    <MenuItem
                        className="justify-between"
                        render={
                            <a
                                href={getDesktopReleasesPageUrl()}
                                rel="noopener noreferrer"
                                target="_blank"
                            />
                        }
                    >
                        <T>All releases</T>
                        <ArrowUpRight className="text-muted-foreground ml-auto inline-block size-4" />
                    </MenuItem>
                </MenuGroup>
            </MenuSubPopup>
        </MenuSub>
    );
}

interface DesktopDownloadMenuItemProps {
    download: DesktopDownload;
    isRecommended: boolean;
}

function DesktopDownloadMenuItem({
    download,
    isRecommended,
}: DesktopDownloadMenuItemProps) {
    return (
        <MenuItem
            className="justify-between"
            render={
                <a
                    download={download.fileName}
                    href={download.url}
                    rel="noopener noreferrer"
                    target="_blank"
                />
            }
        >
            <span className="flex min-w-0 items-center gap-2">
                <span>{DESKTOP_ASSETS[download.platform].label}</span>
                {isRecommended ? (
                    <span className="text-muted-foreground text-xs">
                        <T>Recommended</T>
                    </span>
                ) : null}
            </span>
            <Download className="text-muted-foreground ml-auto inline-block size-3.5" />
        </MenuItem>
    );
}

function AccountMenuUpgradeItem() {
    const action = useSubscriptionUpgradeAction();
    return (
        <AccountBillingActionItem {...action}>
            <T>Upgrade to Pro</T>
        </AccountBillingActionItem>
    );
}

function AccountMenuBillingItem() {
    const action = useSubscriptionBillingPortalAction();
    return (
        <AccountBillingActionItem {...action}>
            <T>Billing</T>
        </AccountBillingActionItem>
    );
}

interface AccountBillingActionItemProps {
    children: React.ReactNode;
    errorMessage: React.ReactNode;
    execute: () => void;
    isPending: boolean;
}

function AccountBillingActionItem({
    children,
    errorMessage,
    execute,
    isPending,
}: AccountBillingActionItemProps) {
    return (
        <>
            <MenuItem
                closeOnClick={false}
                disabled={isPending}
                onClick={execute}
            >
                {children}
                {isPending ? (
                    <LoaderCircle
                        aria-hidden
                        className="text-muted-foreground ml-auto size-4 animate-spin"
                    />
                ) : (
                    <ArrowUpRight
                        aria-hidden
                        className="text-muted-foreground ml-auto size-4"
                    />
                )}
            </MenuItem>
            <ErrorMessage className="px-2">{errorMessage}</ErrorMessage>
        </>
    );
}

interface AccountActionsLinkItemProps {
    children: React.ReactNode;
    href: string;
}

function AccountActionsLinkItem({
    children,
    href,
}: AccountActionsLinkItemProps) {
    return (
        <MenuLinkItem
            className="justify-between"
            href={href}
            rel="noopener noreferrer"
            target="_blank"
        >
            {children}
            <ArrowUpRight
                aria-hidden
                className="text-muted-foreground ml-auto! inline-block size-3.5"
            />
        </MenuLinkItem>
    );
}

function AccountActionsSubMenu(
    props: React.ComponentProps<typeof MenuSubTrigger>
) {
    const gt = useGT();

    return (
        <MenuSub>
            <MenuSubTrigger
                {...props}
                nativeButton
                render={<Button size="xs" variant="ghost" />}
                title={gt("Account actions")}
            />
            <MenuSubPopup align="end">
                <MenuGroup>
                    <AccountActionsLinkItem href={`mailto:${SUPPORT_ADDRESS}`}>
                        <T>Support</T>
                    </AccountActionsLinkItem>
                    <AccountActionsLinkItem href={CHANGELOG_URL}>
                        <T>Changelog</T>
                    </AccountActionsLinkItem>
                    <AccountActionsLinkItem href={DOCS_URL}>
                        <T>Documentation</T>
                    </AccountActionsLinkItem>
                    <AccountActionsLinkItem href={STATUS_URL}>
                        <T>Status Page</T>
                    </AccountActionsLinkItem>
                    <AccountActionsLinkItem href={GITHUB_URL}>
                        <T>GitHub repository</T>
                    </AccountActionsLinkItem>
                    <ShortcutsDialogTrigger
                        nativeButton={false}
                        render={
                            <MenuItem
                                className="justify-between"
                                closeOnClick={false}
                            >
                                <T>Keyboard shortcuts</T>
                                <Kbd className="ml-auto inline-flex items-center gap-1 bg-transparent px-0">
                                    <CmdKbd />/
                                </Kbd>
                            </MenuItem>
                        }
                    />
                    <MenuSeparator />
                    <AccountExportDialogTrigger
                        nativeButton={false}
                        render={
                            <MenuItem
                                className="justify-between"
                                closeOnClick={false}
                                nativeButton={false}
                            />
                        }
                    >
                        <T>Export account data</T>
                    </AccountExportDialogTrigger>
                    <AccountDeleteDialogTrigger
                        nativeButton={false}
                        render={
                            <MenuItem
                                closeOnClick={false}
                                nativeButton={false}
                                variant="destructive"
                            />
                        }
                    >
                        <T context="Delete account menu item">Delete account</T>
                    </AccountDeleteDialogTrigger>
                </MenuGroup>
            </MenuSubPopup>
        </MenuSub>
    );
}
