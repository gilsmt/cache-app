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

export function AccountMenuTrigger(
    props: React.ComponentProps<typeof MenuTrigger>
) {
    const gt = useGT();

    return (
        <MenuTrigger
            {...props}
            aria-label={props["aria-label"] ?? gt("Open account menu")}
            openOnHover
        >
            <WithSessionOnly fallback={<AccountMenuTriggerSkeleton />}>
                {(user) => (
                    <span className="flex min-w-0 items-center gap-2">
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
        </MenuTrigger>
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
                    <AccountSwitcherSubMenu className="gap-5 rounded-xl">
                        <div className="min-w-0">
                            <span className="block truncate text-sm font-medium">
                                {user.name ?? <T>Cache account</T>}
                            </span>
                            <span className="text-muted-foreground block truncate text-xs">
                                {user.email}
                            </span>
                        </div>
                    </AccountSwitcherSubMenu>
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
                <Button
                    nativeButton={false}
                    render={
                        <Link
                            href="/legal/privacy-policy"
                            prefetch={false}
                            rel="noopener noreferrer"
                            target="_blank"
                        />
                    }
                    size="xs"
                    variant="ghost"
                >
                    <T>Privacy</T>
                </Button>
                <Button
                    nativeButton={false}
                    render={
                        <Link
                            href="/legal/terms-of-service"
                            prefetch={false}
                            rel="noopener noreferrer"
                            target="_blank"
                        />
                    }
                    size="xs"
                    variant="ghost"
                >
                    <T>Terms</T>
                </Button>
                <Button
                    nativeButton={false}
                    render={
                        <Link
                            href="/security"
                            prefetch={false}
                            rel="noopener noreferrer"
                            target="_blank"
                        />
                    }
                    size="xs"
                    variant="ghost"
                >
                    <T>Security</T>
                </Button>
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

function AccountSwitcherSubMenu(
    props: React.ComponentProps<typeof MenuSubTrigger>
) {
    return (
        <MenuSub>
            <MenuSubTrigger {...props} />
            <MenuSubPopup align="end">
                <MenuGroup>
                    <MenuGroupLabel>
                        <T>Your accounts</T>
                    </MenuGroupLabel>
                    <AccountSwitcherSubMenuContent />
                </MenuGroup>
            </MenuSubPopup>
        </MenuSub>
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

    if (!activeSession) {
        return null;
    }

    if (isLoadingDeviceSessions) {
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
                                <Avatar className="size-5.5 rounded-md">
                                    <AvatarImage
                                        alt={
                                            deviceSession.user.name ??
                                            deviceSession.user.email
                                        }
                                        loading="lazy"
                                        src={
                                            deviceSession.user.image ??
                                            undefined
                                        }
                                    />
                                    <AvatarFallback className="rounded-md text-xs">
                                        {getInitials(
                                            deviceSession.user.name,
                                            deviceSession.user.email
                                        )}
                                    </AvatarFallback>
                                </Avatar>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate font-medium">
                                        {deviceSession.user.name ?? (
                                            <T>Cache account</T>
                                        )}
                                    </span>
                                    <span className="text-muted-foreground block truncate text-xs">
                                        {deviceSession.user.email}
                                    </span>
                                </span>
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

function AccountSwitcherSubMenuErrorMessage({
    error,
}: {
    error: AccountMenuError;
}) {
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
    const { errorMessage, execute, isPending } = useSubscriptionUpgradeAction();

    return (
        <>
            <MenuItem
                closeOnClick={false}
                disabled={isPending}
                onClick={execute}
            >
                <T>Upgrade to Pro</T>
                {isPending ? (
                    <LoaderCircle className="text-muted-foreground ml-auto size-4 animate-spin" />
                ) : (
                    <ArrowUpRight className="text-muted-foreground ml-auto size-4" />
                )}
            </MenuItem>
            <ErrorMessage className="px-2">{errorMessage}</ErrorMessage>
        </>
    );
}

function AccountMenuBillingItem() {
    const { errorMessage, execute, isPending } =
        useSubscriptionBillingPortalAction();

    return (
        <>
            <MenuItem
                closeOnClick={false}
                disabled={isPending}
                onClick={execute}
            >
                <T>Billing</T>
                {isPending ? (
                    <LoaderCircle className="text-muted-foreground ml-auto size-4 animate-spin" />
                ) : (
                    <ArrowUpRight className="text-muted-foreground ml-auto size-4" />
                )}
            </MenuItem>
            <ErrorMessage className="px-2">{errorMessage}</ErrorMessage>
        </>
    );
}

function AccountActionsSubMenu(
    props: React.ComponentProps<typeof MenuSubTrigger>
) {
    const gt = useGT();
    const label = gt("Account actions");

    return (
        <MenuSub>
            <MenuSubTrigger
                {...props}
                aria-label={label}
                nativeButton
                render={<Button size="xs" variant="ghost" />}
                title={label}
            />
            <MenuSubPopup align="end">
                <MenuGroup>
                    <MenuItem
                        className="justify-between"
                        render={
                            <Link
                                href={`mailto:${SUPPORT_ADDRESS}`}
                                rel="noopener noreferrer"
                                target="_blank"
                            />
                        }
                    >
                        <T>Support</T>
                        <ArrowUpRight className="text-muted-foreground ml-auto! inline-block size-3.5" />
                    </MenuItem>
                    <MenuItem
                        className="justify-between"
                        render={
                            <Link
                                href={CHANGELOG_URL}
                                rel="noopener noreferrer"
                                target="_blank"
                            />
                        }
                    >
                        <T>Changelog</T>
                        <ArrowUpRight className="text-muted-foreground ml-auto! inline-block size-3.5" />
                    </MenuItem>
                    <MenuItem
                        className="justify-between"
                        render={
                            <Link
                                href={DOCS_URL}
                                rel="noopener noreferrer"
                                target="_blank"
                            />
                        }
                    >
                        <T>Documentation</T>
                        <ArrowUpRight className="text-muted-foreground ml-auto! inline-block size-3.5" />
                    </MenuItem>
                    <MenuItem
                        className="justify-between"
                        render={
                            <Link
                                href={STATUS_URL}
                                rel="noopener noreferrer"
                                target="_blank"
                            />
                        }
                    >
                        <T>Cache App status</T>
                        <ArrowUpRight className="text-muted-foreground ml-auto! inline-block size-3.5" />
                    </MenuItem>
                    <MenuItem
                        className="justify-between"
                        render={
                            <Link
                                href={GITHUB_URL}
                                rel="noopener noreferrer"
                                target="_blank"
                            />
                        }
                    >
                        <T>GitHub</T>
                        <ArrowUpRight className="text-muted-foreground ml-auto! inline-block size-3.5" />
                    </MenuItem>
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
                        <span className="text-muted-foreground text-xs">
                            <T>Coming soon</T>
                        </span>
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
