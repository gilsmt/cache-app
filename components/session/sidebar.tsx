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
import { NewThreadNavigationItem } from "@/components/session/new-thread";
import { OfflineBadge } from "@/components/ui/offline";
import {
    Sidebar,
    SidebarContent,
    SidebarGroup,
    SidebarItem,
    SidebarMenu,
    SidebarMenuLinkItem,
    SidebarMenuPopup,
    SidebarMenuTrigger,
    SidebarNavigationHotkey,
    SidebarNavigationItem,
    SidebarRail,
    SidebarTrigger,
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

export function SidebarPanel({
    children,
    className,
    ...props
}: React.ComponentProps<typeof Sidebar>) {
    return (
        <Sidebar {...props} className={cn("pt-0", className)}>
            <SidebarContent className="gap-3 py-8 lg:top-0 lg:max-h-dvh">
                <div className="flex items-center justify-between gap-1">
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
                    <SidebarTrigger />
                </div>
                <SidebarNavigationHotkey {...LIBRARY_NAVIGATION} />
                <SidebarNavigationHotkey {...AUTOMATIONS_NAVIGATION} />
                <SidebarNavigationHotkey {...COMMENTS_NAVIGATION} />
                <SidebarNavigationHotkey {...DELETED_NAVIGATION} />
                <nav aria-label="Main navigation">
                    <SidebarGroup>
                        <SidebarNavigationItem
                            {...LIBRARY_NAVIGATION}
                            icon={<Compass />}
                        >
                            <T>Library</T>
                        </SidebarNavigationItem>
                        <SidebarNavigationItem
                            {...AUTOMATIONS_NAVIGATION}
                            icon={<Clock />}
                            trailing={
                                <Suspense>
                                    <AutomationsCount />
                                </Suspense>
                            }
                        >
                            <T>Automations</T>
                        </SidebarNavigationItem>
                        <NewThreadNavigationItem />
                        <SidebarMenu>
                            <SidebarMenuTrigger
                                icon={<LayoutFreeform />}
                                label={msg("More navigation")}
                            >
                                <T context="sidebar.more-menu">More</T>
                            </SidebarMenuTrigger>
                            <SidebarMenuPopup>
                                <SidebarMenuLinkItem
                                    {...COMMENTS_NAVIGATION}
                                    icon={<MessageSquare />}
                                    trailing={
                                        <Suspense>
                                            <CommentsCount />
                                        </Suspense>
                                    }
                                >
                                    <T>Comments</T>
                                </SidebarMenuLinkItem>
                                <SidebarMenuLinkItem
                                    {...DELETED_NAVIGATION}
                                    icon={<History />}
                                    trailing={
                                        <Suspense>
                                            <DeletedCount />
                                        </Suspense>
                                    }
                                >
                                    <T>Recently deleted</T>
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
