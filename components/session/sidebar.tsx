import { cn } from "cn";
import { msg, T } from "gt-next";
import { Clock, Compass, Ellipsis, History, MessageSquare } from "lucide-react";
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
    SidebarNavigationItem,
    SidebarRail,
    SidebarTrigger,
} from "@/components/ui/sidebar";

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
                <nav aria-label="Main navigation">
                    <SidebarGroup>
                        <SidebarNavigationItem
                            href="/library"
                            icon={<Compass />}
                            label={msg("Library")}
                            shortcutKeys="mod+alt+h"
                        >
                            <T>Library</T>
                        </SidebarNavigationItem>
                        <SidebarNavigationItem
                            href="/automations"
                            icon={<Clock />}
                            label={msg("Automations")}
                            shortcutKeys="mod+alt+a"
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
                            <SidebarMenuTrigger icon={<Ellipsis />}>
                                <T context="sidebar.more-menu">More</T>
                            </SidebarMenuTrigger>
                            <SidebarMenuPopup>
                                <SidebarMenuLinkItem
                                    href="/comments"
                                    icon={<MessageSquare />}
                                    label={msg("Comments")}
                                    shortcutKeys="mod+alt+c"
                                    trailing={
                                        <Suspense>
                                            <CommentsCount />
                                        </Suspense>
                                    }
                                >
                                    <T>Comments</T>
                                </SidebarMenuLinkItem>
                                <SidebarMenuLinkItem
                                    href="/deleted"
                                    icon={<History />}
                                    label={msg("Recently deleted")}
                                    shortcutKeys="mod+alt+r"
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
