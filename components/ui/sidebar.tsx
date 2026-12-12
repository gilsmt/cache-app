"use client";

import { mergeProps } from "@base-ui/react/merge-props";
import type { BaseUIEvent } from "@base-ui/react/types";
import { useRender } from "@base-ui/react/use-render";
import { useIsoLayoutEffect } from "@base-ui/utils/useIsoLayoutEffect";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { cn } from "cn";
import { useGT, useMessages } from "gt-next";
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
    MenuShortcut,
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

function useTriggerTitle(open: boolean): string {
    const gt = useGT();
    const controlKey = useSystemControlKey();
    if (!controlKey) {
        return open ? gt("Close sidebar") : gt("Open sidebar");
    }
    const shortcut = `${controlKey}B`;
    return open
        ? gt("Close sidebar ({shortcut})", { shortcut })
        : gt("Open sidebar ({shortcut})", { shortcut });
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
    content: React.ReactNode;
    href: string;
    icon: React.ReactNode;
    label: string;
    shortcutKeys?: string;
    trailing?: React.ReactNode;
}

interface SidebarNavigationHotkeyProps {
    href: string;
    label: string;
    shortcutKeys: string;
}

export function SidebarNavigationHotkey({
    href,
    label,
    shortcutKeys,
}: SidebarNavigationHotkeyProps) {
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
        description: gt("Navigate to {label}", { label: translatedLabel }),
        preventDefault: true,
    });

    return null;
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
    return React.Children.toArray(popup.props.children).filter(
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
                href?: unknown;
                icon?: React.ReactNode;
                label?: unknown;
                shortcutKeys?: unknown;
                trailing?: React.ReactNode;
                children?: React.ReactNode;
            }>(element)
        ) {
            continue;
        }
        const { href, icon, label, shortcutKeys, trailing, children } =
            element.props;
        if (typeof href !== "string") {
            continue;
        }
        if (typeof label !== "string") {
            continue;
        }
        if (!isActive(href)) {
            continue;
        }
        return {
            content: children,
            href,
            icon,
            label,
            shortcutKeys:
                typeof shortcutKeys === "string" ? shortcutKeys : undefined,
            trailing,
        };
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
    const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
    const isOpen = open ?? uncontrolledOpen;
    const hasAppliedCookieDefaultRef = React.useRef(open !== undefined);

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
        description: gt("Expand or collapse sidebar"),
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
                "peer group/sidebar relative inset-y-0 flex min-h-full w-full shrink-0 flex-col gap-8 overscroll-contain px-8 py-7 transition-[left,right,width,padding] duration-100 ease-[cubic-bezier(0.32,0.72,0,1)] data-[side=left]:left-0 data-[side=right]:right-0 motion-reduce:transition-none lg:w-[400px] lg:max-w-[400px] lg:justify-between lg:data-[state=collapsed]:w-16 lg:data-[state=collapsed]:px-3 lg:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:transition-[opacity,display] lg:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:transition-discrete lg:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:duration-100 lg:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:ease-out lg:data-[state=collapsed]:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:hidden lg:data-[state=collapsed]:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:opacity-0 motion-reduce:lg:[&_[data-sidebar-collapsible],&_[data-sidebar-label]]:transition-none lg:[&_[data-sidebar-label]]:min-w-0 lg:[&_[data-sidebar-label]]:overflow-hidden lg:[&_[data-sidebar-label]]:text-nowrap lg:data-[state=collapsed]:[&_[data-sidebar=item]]:justify-center lg:data-[state=collapsed]:[&_[data-sidebar=item]]:px-0",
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
            if (event.defaultPrevented) {
                return;
            }
            toggleSidebar();
        }
    );

    return (
        <Button
            aria-expanded={isOpen}
            aria-label={isOpen ? gt("Close sidebar") : gt("Open sidebar")}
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
        >
            {isOpen ? (
                <PanelLeft
                    aria-hidden
                    className="inline-block size-4 shrink-0"
                    focusable="false"
                />
            ) : (
                <PanelLeftOpen
                    aria-hidden
                    className="inline-block size-4 shrink-0"
                    focusable="false"
                />
            )}
        </Button>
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
            "group text-foreground before:bg-muted relative flex h-8 max-h-8 min-h-8 min-w-0 flex-1 cursor-default items-center gap-1.5 truncate rounded-lg bg-clip-padding px-2.5 text-left text-[13px] leading-[normal] font-medium opacity-70 select-none before:absolute before:inset-0 before:-z-10 before:rounded-lg before:opacity-0 before:transition-transform before:duration-50 before:will-change-transform hover:opacity-100 hover:before:opacity-100 focus-visible:opacity-100 active:before:scale-x-[0.99] active:before:scale-y-[0.98] active:before:opacity-80! data-[active=true]:before:opacity-100",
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

    const menuChildren = React.Children.toArray(children);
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

    const popupChildren = React.Children.toArray(popup.props.children);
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
            <SidebarNavigationItem
                href={promoted.href}
                icon={promoted.icon}
                label={promoted.label}
                shortcutKeys={promoted.shortcutKeys}
                trailing={promoted.trailing}
            >
                {promoted.content}
            </SidebarNavigationItem>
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
            <SidebarNavigationItem
                href={promoted.href}
                icon={promoted.icon}
                label={promoted.label}
                shortcutKeys={promoted.shortcutKeys}
                trailing={promoted.trailing}
            >
                {promoted.content}
            </SidebarNavigationItem>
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
    icon: React.ReactNode;
    label: string;
}

export function SidebarMenuTrigger({
    icon,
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
            <SidebarItemIcon>{icon}</SidebarItemIcon>
            <SidebarItemValue>{children}</SidebarItemValue>
            <ChevronRight
                aria-hidden
                className="text-muted-foreground invisible ml-auto inline-block size-4.5 shrink-0 opacity-80 group-hover:visible group-focus-visible:visible group-data-popup-open:visible group-data-popup-open:opacity-30"
                data-sidebar-label=""
                focusable="false"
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
    extends React.ComponentProps<typeof MenuLinkItem> {
    href: string;
    icon: React.ReactNode;
    label: string;
    shortcutKeys?: string;
    trailing?: React.ReactNode;
}

export function SidebarMenuLinkItem({
    className,
    href,
    icon,
    label,
    shortcutKeys,
    trailing,
    children,
    "aria-label": ariaLabelProp,
    title: titleProp,
    ...props
}: SidebarMenuLinkItemProps) {
    const m = useMessages();

    const ariaLabel = ariaLabelProp ?? m(label);
    const title = titleProp ?? ariaLabel;
    const inlineShortcut = shortcutKeys ? (
        <SidebarMenuShortcut keys={shortcutKeys} />
    ) : null;
    const overlayShortcut = shortcutKeys ? (
        <SidebarMenuShortcut className="[grid-area:1/1]" keys={shortcutKeys} />
    ) : null;

    return (
        <MenuLinkItem
            {...props}
            aria-label={ariaLabel}
            className={cn("group", className)}
            href={href}
            title={title}
        >
            <SidebarItemIcon>{icon}</SidebarItemIcon>
            <span className="truncate">{children}</span>
            {trailing ? (
                <span
                    className="ml-auto grid shrink-0 items-center justify-items-end *:col-start-1 *:row-start-1"
                    data-sidebar-label=""
                >
                    <span
                        className={cn(
                            "min-w-0 shrink-0 [grid-area:1/1]",
                            shortcutKeys &&
                                "sm:group-hover:hidden sm:group-focus-visible:hidden"
                        )}
                    >
                        {trailing}
                    </span>
                    {overlayShortcut}
                </span>
            ) : (
                inlineShortcut
            )}
        </MenuLinkItem>
    );
}

interface SidebarMenuShortcutProps
    extends React.ComponentProps<typeof MenuShortcut> {
    keys: string;
}

export function SidebarMenuShortcut({
    className,
    keys,
    ...props
}: SidebarMenuShortcutProps) {
    return (
        <MenuShortcut
            {...props}
            className={cn(
                "text-muted-foreground invisible opacity-80 group-hover:visible group-focus-visible:visible group-data-highlighted:visible",
                className
            )}
        >
            <KbdCombo keys={keys} />
        </MenuShortcut>
    );
}

interface SidebarNavigationItemProps extends LinkProps {
    href: string;
    icon: React.ReactNode;
    label: string;
    shortcutKeys?: string;
    trailing?: React.ReactNode;
}

export function SidebarNavigationItem({
    href,
    icon,
    label,
    shortcutKeys,
    trailing,
    children,
    "aria-label": ariaLabelProp,
    title: titleProp,
    ...props
}: SidebarNavigationItemProps) {
    const m = useMessages();

    const ariaLabel = ariaLabelProp ?? m(label);
    const title = titleProp ?? ariaLabel;
    const localizeHref = useLocalizeHref();
    const shortcut = shortcutKeys ? (
        <SidebarItemShortcut keys={shortcutKeys} />
    ) : null;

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
                    >
                        <SidebarItemIcon>{icon}</SidebarItemIcon>
                        <SidebarItemValue>{children}</SidebarItemValue>
                        {trailing ? (
                            <span
                                className="ml-auto grid shrink-0 items-center justify-items-end *:col-start-1 *:row-start-1"
                                data-sidebar-label=""
                            >
                                <span
                                    className={cn(
                                        "absolute min-w-0 shrink-0 [grid-area:1/1]",
                                        shortcutKeys &&
                                            "group-hover:hidden group-focus-visible:hidden"
                                    )}
                                >
                                    {trailing}
                                </span>
                                {shortcut}
                            </span>
                        ) : (
                            shortcut
                        )}
                    </SidebarItem>
                }
            />
        </li>
    );
}

interface SidebarItemIconProps {
    children: React.ReactNode;
}

function SidebarItemIcon({ children }: SidebarItemIconProps) {
    return (
        <span
            aria-hidden="true"
            className="flex shrink-0 items-center justify-center [&_svg]:size-4 [&_svg]:shrink-0"
            data-sidebar="item-icon"
        >
            {children}
        </span>
    );
}

interface SidebarItemShortcutProps {
    keys: string;
}

function SidebarItemShortcut({ keys }: SidebarItemShortcutProps) {
    return (
        <Kbd
            className="invisible ml-auto bg-transparent opacity-80 group-hover:visible group-focus-visible:visible"
            data-sidebar-label=""
        >
            <KbdCombo keys={keys} />
        </Kbd>
    );
}
