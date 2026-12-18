"use client";

import { mergeProps } from "@base-ui/react/merge-props";
import type { BaseUIEvent } from "@base-ui/react/types";
import { useRender } from "@base-ui/react/use-render";
import { useIsoLayoutEffect } from "@base-ui/utils/useIsoLayoutEffect";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { cn } from "cn";
import type { Msg } from "gt-next";
import { isMsg, useGT, useMessages } from "gt-next";
import type { LinkProps } from "gt-next/link";
import Link, { useLocalizeHref } from "gt-next/link";
import { ChevronRight, PanelLeft, PanelLeftOpen } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";
import { useHotkeys } from "react-hotkeys-hook";
import {
    ActivePathname,
    isPathnameActive,
} from "@/components/ui/active-pathname";
import { Button } from "@/components/ui/button";
import { Kbd, KbdCombo, useSystemControlKey } from "@/components/ui/kbd";
import {
    Menu,
    MenuLinkItem,
    MenuPopup,
    MenuTrigger,
} from "@/components/ui/menu";
import {
    getOwnerDocument,
    getOwnerWindow,
    isTextEntryTarget,
} from "@/lib/common/dom";
import { normalizePathname } from "@/lib/common/url";

const SIDEBAR_COOKIE_NAME = "sidebar_state";
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;
const SIDEBAR_DESKTOP_MEDIA_QUERY = "(min-width: 64rem)";
const SIDEBAR_KEYBOARD_SHORTCUT = "b";

type SidebarState = "expanded" | "collapsed";

interface SidebarContext {
    isOpen: boolean;
    setIsOpen: (open: boolean) => void;
    state: SidebarState;
    toggleSidebar: () => void;
}

const SidebarContext = React.createContext<SidebarContext | null>(null);

export function useSidebarContext() {
    const context = React.use(SidebarContext);
    if (!context) {
        throw new Error(
            "useSidebarContext must be used within a SidebarProvider."
        );
    }
    return context;
}

function useTriggerTitle(isOpen: boolean): string {
    const gt = useGT();
    const controlKey = useSystemControlKey();
    if (!controlKey) {
        return isOpen ? gt`Close sidebar` : gt`Open sidebar`;
    }
    const shortcut = `${controlKey}B`;
    return isOpen
        ? gt`Close sidebar (${{ shortcut }})`
        : gt`Open sidebar (${{ shortcut }})`;
}

function readSidebarCookieOpen(): boolean {
    try {
        const match = getOwnerDocument().cookie.match(
            new RegExp(`(?:^|; )${SIDEBAR_COOKIE_NAME}=([^;]*)`, "u")
        );
        return match?.[1] !== "false";
    } catch {
        return true;
    }
}

interface SidebarMenuPromotedLink {
    children: React.ReactNode;
    href: string;
    label: string | Msg;
}

interface SidebarHotkeyProps {
    href: string;
    label: string | Msg;
    shortcutKeys: string;
}

export function SidebarHotkey({
    href,
    label,
    shortcutKeys,
}: SidebarHotkeyProps) {
    const gt = useGT();
    const m = useMessages();
    const localizeHref = useLocalizeHref();
    const router = useRouter();
    const pathname = usePathname();

    const handleShortcut = useStableCallback(() => {
        const localizedHref = localizeHref(href);
        if (normalizePathname(pathname) === normalizePathname(localizedHref)) {
            return;
        }
        router.push(localizedHref);
    });

    const translatedLabel = m(label);

    useHotkeys(shortcutKeys, handleShortcut, {
        description: gt`Navigate to ${{ label: translatedLabel }}`,
        preventDefault: true,
    });

    return null;
}

// Unlike Children.toArray(), forEach passes each element through with its
// original key (and still unwraps lazy Flight children). SidebarMenu renders
// either the raw children or a filtered array built from these elements, so
// toArray's rekeying would remount the menu subtree when navigation flips
// between the branches.
function getChildArray(children: React.ReactNode): React.ReactNode[] {
    const childArray: React.ReactNode[] = [];
    React.Children.forEach(children, (child) => {
        if (
            child !== null &&
            child !== undefined &&
            typeof child !== "boolean"
        ) {
            childArray.push(child);
        }
    });
    return childArray;
}

function getSidebarMenuLinkHref(child: React.ReactNode): string | null {
    if (
        React.isValidElement<{ href?: unknown }>(child) &&
        typeof child.props.href === "string"
    ) {
        return child.props.href;
    }
    return null;
}

function getSidebarMenuPopupLinks(
    popup: React.ReactElement<{ children?: React.ReactNode }>
): React.ReactElement[] {
    return getChildArray(popup.props.children).filter(
        (child): child is React.ReactElement =>
            React.isValidElement(child) &&
            getSidebarMenuLinkHref(child) !== null
    );
}

function findSidebarMenuPopup(
    menuChildren: React.ReactNode[]
): React.ReactElement<{ children?: React.ReactNode }> | null {
    for (const child of menuChildren) {
        if (
            React.isValidElement<{ children?: React.ReactNode }>(child) &&
            child.props.children !== undefined &&
            getSidebarMenuPopupLinks(child).length > 0
        ) {
            return child;
        }
    }
    return null;
}

function findActiveSidebarMenuLink(
    popupChildren: React.ReactNode[],
    isActive: (href: string) => boolean
): SidebarMenuPromotedLink | null {
    for (const element of popupChildren) {
        if (
            !React.isValidElement<{
                children?: React.ReactNode;
                href?: unknown;
                label?: unknown;
            }>(element)
        ) {
            continue;
        }
        const { children, href, label } = element.props;
        if (
            typeof href !== "string" ||
            (typeof label !== "string" && !isMsg(label))
        ) {
            continue;
        }
        if (!isActive(href)) {
            continue;
        }
        return { children, href, label };
    }
    return null;
}

export function SidebarProvider({
    defaultOpen = true,
    open,
    onOpenChange,
    children,
}: {
    children: React.ReactNode;
    defaultOpen?: boolean;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
}) {
    const gt = useGT();

    const hasAppliedCookieDefaultRef = React.useRef(open !== undefined);
    const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);

    const isOpen = open ?? uncontrolledOpen;

    useIsoLayoutEffect(() => {
        if (hasAppliedCookieDefaultRef.current || open !== undefined) {
            return;
        }
        hasAppliedCookieDefaultRef.current = true;
        setUncontrolledOpen(readSidebarCookieOpen());
    }, [open]);

    const setIsOpen = useStableCallback(
        (nextValue: boolean | ((prev: boolean) => boolean)) => {
            const nextOpen =
                typeof nextValue === "function" ? nextValue(isOpen) : nextValue;

            onOpenChange?.(nextOpen);

            if (open === undefined) {
                setUncontrolledOpen(nextOpen);
            }

            getOwnerDocument().cookie = `${SIDEBAR_COOKIE_NAME}=${nextOpen}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`;
        }
    );

    const toggleSidebar = useStableCallback(() => {
        setIsOpen((prev) => !prev);
    });

    const handleKeyDown = useStableCallback((event: KeyboardEvent) => {
        const ownerWindow = getOwnerWindow();
        const isToggleShortcut =
            event.key.toLowerCase() === SIDEBAR_KEYBOARD_SHORTCUT &&
            !event.altKey &&
            (event.metaKey || event.ctrlKey);

        if (
            event.defaultPrevented ||
            event.isComposing ||
            !ownerWindow.matchMedia(SIDEBAR_DESKTOP_MEDIA_QUERY).matches ||
            !isToggleShortcut ||
            isTextEntryTarget(event.target)
        ) {
            return;
        }

        event.preventDefault();

        if (!event.repeat) {
            toggleSidebar();
        }
    });

    useHotkeys("mod+b", handleKeyDown, {
        description: gt`Expand or collapse sidebar`,
    });

    const state = isOpen ? "expanded" : "collapsed";

    const contextValue: SidebarContext = {
        isOpen,
        setIsOpen,
        state,
        toggleSidebar,
    };

    return <SidebarContext value={contextValue}>{children}</SidebarContext>;
}

interface SidebarProps extends React.ComponentProps<"aside"> {
    side?: "left" | "right";
}

export function Sidebar({ className, side = "left", ...props }: SidebarProps) {
    // We don't consume useSidebarContext() here so <Sidebar> can optionally be used outside of <SidebarContext>
    const state = React.use(SidebarContext)?.state ?? "expanded";

    return (
        <aside
            {...props}
            aria-label="Sidebar"
            className={cn(
                "peer group/sidebar relative inset-y-0 flex min-h-full w-full shrink-0 flex-col gap-8 overscroll-contain px-8 py-7 transition-[left,right,width,padding] duration-100 ease-[cubic-bezier(0.32,0.72,0,1)] data-[side=left]:left-0 data-[side=right]:right-0 motion-reduce:transition-none lg:w-100 lg:max-w-100 lg:justify-between lg:data-[state=collapsed]:w-16 lg:data-[state=collapsed]:px-3 lg:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:transition-[opacity,display] lg:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:transition-discrete lg:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:duration-100 lg:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:ease-out lg:data-[state=collapsed]:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:hidden lg:data-[state=collapsed]:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:opacity-0 motion-reduce:lg:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:transition-none lg:[&_[data-sidebar-label]]:min-w-0 lg:[&_[data-sidebar-label]]:overflow-hidden lg:[&_[data-sidebar-label]]:text-nowrap lg:data-[state=collapsed]:[&_[data-sidebar=item]]:justify-center lg:data-[state=collapsed]:[&_[data-sidebar=item]]:px-0",
                className
            )}
            data-side={side}
            data-slot="sidebar"
            data-state={state}
        />
    );
}

export function SidebarContent({
    className,
    ...props
}: React.ComponentProps<"section">) {
    return (
        <section
            {...props}
            className={cn(
                "no-scrollbar -mx-1 flex max-h-full min-h-0 w-full min-w-0 flex-col gap-6 overflow-auto p-1 select-none lg:sticky lg:top-8 lg:max-h-[calc(100vh-(var(--spacing)*8))]",
                className
            )}
            data-sidebar="content"
            data-slot="sidebar-content"
        />
    );
}

export function SidebarTrigger({
    className,
    onClick,
    ...props
}: React.ComponentProps<typeof Button>) {
    const gt = useGT();
    const { isOpen, toggleSidebar } = useSidebarContext();
    const title = useTriggerTitle(isOpen);

    const handleClick = useStableCallback(
        (event: BaseUIEvent<React.MouseEvent<HTMLButtonElement>>) => {
            onClick?.(event);
            if (event.defaultPrevented || event.baseUIHandlerPrevented) {
                return;
            }
            toggleSidebar();
        }
    );

    return (
        <Button
            aria-expanded={isOpen}
            aria-label={isOpen ? gt`Close sidebar` : gt`Open sidebar`}
            {...props}
            className={cn(
                "hidden h-8 min-h-8 min-w-8 opacity-80 hover:opacity-100 lg:inline-flex",
                isOpen ? "cursor-w-resize" : "cursor-e-resize",
                className
            )}
            data-sidebar="trigger"
            data-slot="sidebar-trigger"
            onClick={handleClick}
            size="icon-sm"
            title={title}
            variant="ghost"
        />
    );
}

export function SidebarTriggerIcon() {
    const { isOpen } = useSidebarContext();

    if (isOpen) {
        return (
            <PanelLeft aria-hidden className="inline-block size-4 shrink-0" />
        );
    }

    return (
        <PanelLeftOpen aria-hidden className="inline-block size-4 shrink-0" />
    );
}

export function SidebarHeader({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            {...props}
            className={cn("flex items-center justify-between gap-1", className)}
            data-sidebar="header"
            data-slot="sidebar-header"
        />
    );
}

export function SidebarFooter({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            {...props}
            className={cn(
                "flex w-full flex-col gap-6 lg:sticky lg:bottom-8",
                className
            )}
            data-sidebar="footer"
            data-slot="sidebar-footer"
        />
    );
}

export function SidebarGroup({
    className,
    ...props
}: React.ComponentProps<"ul">) {
    return (
        <ul
            {...props}
            className={cn(
                "relative flex w-full min-w-0 list-none flex-col gap-px",
                className
            )}
            data-sidebar="group"
            data-slot="sidebar-group"
        />
    );
}

export function SidebarItem({
    className,
    render,
    ...props
}: useRender.ComponentProps<"div">) {
    const defaultProps = {
        className: cn(
            "group text-foreground before:bg-muted relative flex h-8 max-h-8 min-h-8 min-w-0 flex-1 items-center gap-1.5 truncate rounded-lg bg-clip-padding px-2.5 text-left text-[13px] leading-[normal] font-medium opacity-70 select-none before:absolute before:inset-0 before:-z-10 before:rounded-lg before:opacity-0 before:transition-transform before:duration-50 before:will-change-transform hover:opacity-100 hover:before:opacity-100 focus-visible:opacity-100 active:before:scale-x-99 active:before:scale-y-98 active:before:opacity-80! data-[active=true]:before:opacity-100 [&>svg]:shrink-0 [&>svg:not([class*='size-'])]:size-4",
            className
        ),
        "data-sidebar": "item",
        "data-slot": "sidebar-item",
    };

    return useRender({
        defaultTagName: "div",
        props: mergeProps<"div">(defaultProps, props),
        render,
    });
}

export function SidebarItemValue({
    children,
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            {...props}
            className={cn("flex min-w-0 flex-1 grow items-center", className)}
            data-sidebar-label=""
        >
            <span className="min-w-0 truncate">{children}</span>
        </div>
    );
}

export function SidebarItemTrailing({
    className,
    ...props
}: React.ComponentProps<"span">) {
    return (
        <span
            {...props}
            className={cn(
                "ml-auto grid shrink-0 items-center justify-items-end *:col-start-1 *:row-start-1 sm:group-hover:has-data-[sidebar=item-shortcut]:[&>[data-sidebar=item-count]]:hidden sm:group-focus-visible:has-data-[sidebar=item-shortcut]:[&>[data-sidebar=item-count]]:hidden sm:group-data-highlighted:has-data-[sidebar=item-shortcut]:[&>[data-sidebar=item-count]]:hidden",
                className
            )}
            data-sidebar="item-trailing"
            data-sidebar-label=""
            data-slot="sidebar-item-trailing"
        />
    );
}

interface SidebarItemShortcutProps
    extends Omit<React.ComponentProps<typeof Kbd>, "children"> {
    keys: string;
}

export function SidebarItemShortcut({
    className,
    keys,
    ...props
}: SidebarItemShortcutProps) {
    return (
        <Kbd
            {...props}
            className={cn(
                "invisible ml-auto bg-transparent opacity-80 group-hover:visible group-focus-visible:visible group-data-highlighted:visible",
                className
            )}
            data-sidebar="item-shortcut"
            data-sidebar-label=""
        >
            <KbdCombo keys={keys} />
        </Kbd>
    );
}

export function SidebarRail({
    className,
    ...props
}: React.ComponentProps<"button">) {
    const { toggleSidebar, isOpen } = useSidebarContext();
    const title = useTriggerTitle(isOpen);

    return (
        <button
            {...props}
            className={cn(
                "after:bg-muted/70 absolute inset-y-0 z-20 hidden w-2 ease-linear group-data-[side=left]/sidebar:right-0 group-data-[side=right]/sidebar:left-0 after:absolute after:inset-y-0 after:inset-s-1/2 after:w-px hover:after:w-0.5 lg:flex ltr:-translate-x-1/2 rtl:-translate-x-1/2",
                "in-data-[side=left]:cursor-w-resize! in-data-[side=right]:cursor-e-resize!",
                "[[data-side=left][data-state=collapsed]_&]:cursor-e-resize! [[data-side=right][data-state=collapsed]_&]:cursor-w-resize!",
                className
            )}
            data-sidebar="rail"
            data-slot="sidebar-rail"
            onClick={toggleSidebar}
            tabIndex={-1}
            title={title}
        />
    );
}

export function SidebarMenu({
    children,
    ...props
}: React.ComponentProps<typeof Menu>) {
    const pathname = usePathname();
    const localizeHref = useLocalizeHref();

    if (typeof children === "function") {
        return (
            <li
                className="list-none"
                data-sidebar="menu"
                data-slot="sidebar-menu"
            >
                <Menu {...props}>{children}</Menu>
            </li>
        );
    }

    const menuChildren = getChildArray(children);
    const popup = findSidebarMenuPopup(menuChildren);

    if (!popup) {
        return (
            <li
                className="list-none"
                data-sidebar="menu"
                data-slot="sidebar-menu"
            >
                <Menu {...props}>{children}</Menu>
            </li>
        );
    }

    const popupChildren = getChildArray(popup.props.children);
    const isActive = (href: string) =>
        !!pathname && isPathnameActive(pathname, localizeHref(href), "exact");
    const promoted = findActiveSidebarMenuLink(popupChildren, isActive);

    if (!promoted) {
        return (
            <li
                className="list-none"
                data-sidebar="menu"
                data-slot="sidebar-menu"
            >
                <Menu {...props}>{children}</Menu>
            </li>
        );
    }

    const remainingPopupChildren = popupChildren.filter((child) => {
        const href = getSidebarMenuLinkHref(child);
        return href === null || !isActive(href);
    });

    if (remainingPopupChildren.length === 0) {
        return (
            <SidebarLinkItem href={promoted.href} label={promoted.label}>
                {promoted.children}
            </SidebarLinkItem>
        );
    }

    const filteredPopup = React.cloneElement(
        popup,
        undefined,
        remainingPopupChildren
    );
    const filteredChildren = menuChildren.map((child) =>
        child === popup ? filteredPopup : child
    );

    return (
        <>
            <SidebarLinkItem href={promoted.href} label={promoted.label}>
                {promoted.children}
            </SidebarLinkItem>
            <li
                className="list-none"
                data-sidebar="menu"
                data-slot="sidebar-menu"
            >
                <Menu {...props}>{filteredChildren}</Menu>
            </li>
        </>
    );
}

interface SidebarMenuTriggerProps
    extends React.ComponentProps<typeof MenuTrigger> {
    label: string | Msg;
}

export function SidebarMenuTrigger({
    label,
    children,
    nativeButton = false,
    openOnHover = true,
    render = <SidebarItem />,
    ...props
}: SidebarMenuTriggerProps) {
    const m = useMessages();

    return (
        <MenuTrigger
            aria-label={m(label)}
            {...props}
            nativeButton={nativeButton}
            openOnHover={openOnHover}
            render={render}
        >
            {children}
            <ChevronRight
                aria-hidden
                className="text-muted-foreground invisible ml-auto inline-block size-4.5 shrink-0 opacity-80 group-hover:visible group-focus-visible:visible group-data-popup-open:visible group-data-popup-open:opacity-30"
                data-sidebar-label=""
            />
        </MenuTrigger>
    );
}

export function SidebarMenuPopup({
    align = "start",
    collisionAvoidance = { fallbackAxisSide: "end" },
    positionMethod = "fixed",
    side = "inline-end",
    ...props
}: React.ComponentProps<typeof MenuPopup>) {
    return (
        <MenuPopup
            {...props}
            align={align}
            collisionAvoidance={collisionAvoidance}
            positionMethod={positionMethod}
            side={side}
        />
    );
}

interface SidebarMenuLinkItemProps
    extends Omit<React.ComponentProps<typeof MenuLinkItem>, "label"> {
    href: string;
    label: string | Msg;
}

export function SidebarMenuLinkItem({
    className,
    href,
    label,
    title: titleProp,
    ...props
}: SidebarMenuLinkItemProps) {
    const m = useMessages();

    const ariaLabel = props["aria-label"] ?? m(label);
    const title = titleProp ?? ariaLabel;

    return (
        <MenuLinkItem
            {...props}
            aria-label={ariaLabel}
            className={cn(
                "group [&>svg]:shrink-0 [&>svg:not([class*='size-'])]:size-4",
                className
            )}
            href={href}
            title={title}
        />
    );
}

interface SidebarLinkItemProps extends LinkProps {
    href: string;
    label: string | Msg;
}

export function SidebarLinkItem({
    href,
    label,
    title: titleProp,
    ...props
}: SidebarLinkItemProps) {
    const m = useMessages();
    const localizeHref = useLocalizeHref();

    const ariaLabel = props["aria-label"] ?? m(label);
    const title = titleProp ?? ariaLabel;

    return (
        <li
            className="list-none"
            data-sidebar="navigation-item"
            data-slot="sidebar-navigation-item"
        >
            <ActivePathname
                href={localizeHref(href, props.locale)}
                render={
                    <SidebarItem
                        render={
                            <Link
                                {...props}
                                aria-label={ariaLabel}
                                href={href}
                                title={title}
                            />
                        }
                    />
                }
            />
        </li>
    );
}
