import { cn } from "cn";
import { msg, T } from "gt-next";
import {
    Clock,
    Compass,
    History,
    LayoutFreeform,
    MessageSquare,
} from "lucide-react";
import type * as React from "react";
import { Suspense } from "react";
import {
    AccountMenu,
    AccountMenuContent,
    AccountMenuFooter,
    AccountMenuHeader,
    AccountMenuPopup,
    AccountMenuTrigger,
    AccountMenuTriggerValue,
} from "@/components/accounts/account-menu";
import { AutomationsCount } from "@/components/automations/count";
import { CommentsCount } from "@/components/comments/count";
import { DeletedCount } from "@/components/deleted/count";
import { NewThreadSidebarLinkItem } from "@/components/threads/new-thread";
import { OfflineBadge } from "@/components/ui/offline";
import {
    Sidebar,
    SidebarContent,
    SidebarGroup,
    SidebarHeader,
    SidebarHotkey,
    SidebarItem,
    SidebarItemShortcut,
    SidebarItemTrailing,
    SidebarItemValue,
    SidebarLinkItem,
    SidebarMenu,
    SidebarMenuLinkItem,
    SidebarMenuPopup,
    SidebarMenuTrigger,
    SidebarRail,
    SidebarTrigger,
    SidebarTriggerIcon,
} from "@/components/ui/sidebar";

const LIBRARY_NAVIGATION = {
    href: "/library",
    label: msg("Library"),
    shortcutKeys: "mod+alt+h",
};

const AUTOMATIONS_NAVIGATION = {
    href: "/automations",
    label: msg("Automations"),
    shortcutKeys: "mod+alt+a",
};

const COMMENTS_NAVIGATION = {
    href: "/comments",
    label: msg("Comments"),
    shortcutKeys: "mod+alt+c",
};

const DELETED_NAVIGATION = {
    href: "/deleted",
    label: msg("Recently deleted"),
    shortcutKeys: "mod+alt+r",
};

export function SidebarNavigation({
    children,
    className,
    ...props
}: React.ComponentProps<typeof Sidebar>) {
    return (
        <Sidebar {...props} className={cn("pt-0", className)}>
            <SidebarContent className="gap-3 py-8 lg:top-0 lg:max-h-dvh">
                <SidebarHeader>
                    <AccountMenu>
                        <SidebarItem
                            className="px-2 opacity-100 data-popup-open:before:opacity-100"
                            data-sidebar-collapsible=""
                            render={<AccountMenuTrigger />}
                        >
                            <AccountMenuTriggerValue />
                        </SidebarItem>
                        <AccountMenuPopup>
                            <AccountMenuHeader />
                            <AccountMenuContent />
                            <AccountMenuFooter />
                        </AccountMenuPopup>
                    </AccountMenu>
                    <OfflineBadge />
                    <SidebarTrigger>
                        <SidebarTriggerIcon />
                    </SidebarTrigger>
                </SidebarHeader>
                <SidebarHotkey {...LIBRARY_NAVIGATION} />
                <SidebarHotkey {...AUTOMATIONS_NAVIGATION} />
                <SidebarHotkey {...COMMENTS_NAVIGATION} />
                <SidebarHotkey {...DELETED_NAVIGATION} />
                <nav aria-label="Main navigation">
                    <SidebarGroup>
                        <SidebarLinkItem
                            href={LIBRARY_NAVIGATION.href}
                            label={LIBRARY_NAVIGATION.label}
                        >
                            <Compass aria-hidden />
                            <SidebarItemValue>
                                <T>Library</T>
                            </SidebarItemValue>
                            <SidebarItemShortcut
                                keys={LIBRARY_NAVIGATION.shortcutKeys}
                            />
                        </SidebarLinkItem>
                        <SidebarLinkItem
                            href={AUTOMATIONS_NAVIGATION.href}
                            label={AUTOMATIONS_NAVIGATION.label}
                        >
                            <Clock aria-hidden />
                            <SidebarItemValue>
                                <T>Automations</T>
                            </SidebarItemValue>
                            <SidebarItemTrailing>
                                <Suspense>
                                    <AutomationsCount />
                                </Suspense>
                                <SidebarItemShortcut
                                    keys={AUTOMATIONS_NAVIGATION.shortcutKeys}
                                />
                            </SidebarItemTrailing>
                        </SidebarLinkItem>
                        <NewThreadSidebarLinkItem />
                        <SidebarMenu>
                            <SidebarMenuTrigger label={msg("More navigation")}>
                                <LayoutFreeform aria-hidden />
                                <SidebarItemValue>
                                    <T context="sidebar.more-menu">More</T>
                                </SidebarItemValue>
                            </SidebarMenuTrigger>
                            <SidebarMenuPopup>
                                <SidebarMenuLinkItem
                                    href={COMMENTS_NAVIGATION.href}
                                    label={COMMENTS_NAVIGATION.label}
                                >
                                    <MessageSquare aria-hidden />
                                    <SidebarItemValue>
                                        <T>Comments</T>
                                    </SidebarItemValue>
                                    <SidebarItemTrailing>
                                        <Suspense>
                                            <CommentsCount />
                                        </Suspense>
                                        <SidebarItemShortcut
                                            keys={
                                                COMMENTS_NAVIGATION.shortcutKeys
                                            }
                                        />
                                    </SidebarItemTrailing>
                                </SidebarMenuLinkItem>
                                <SidebarMenuLinkItem
                                    href={DELETED_NAVIGATION.href}
                                    label={DELETED_NAVIGATION.label}
                                >
                                    <History aria-hidden />
                                    <SidebarItemValue>
                                        <T>Recently deleted</T>
                                    </SidebarItemValue>
                                    <SidebarItemTrailing>
                                        <Suspense>
                                            <DeletedCount />
                                        </Suspense>
                                        <SidebarItemShortcut
                                            keys={
                                                DELETED_NAVIGATION.shortcutKeys
                                            }
                                        />
                                    </SidebarItemTrailing>
                                </SidebarMenuLinkItem>
                            </SidebarMenuPopup>
                        </SidebarMenu>
                    </SidebarGroup>
                </nav>
                {children}
            </SidebarContent>
            <SidebarRail />
        </Sidebar>
    );
}
