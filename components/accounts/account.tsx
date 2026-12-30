"use client";

import { cn } from "cn";
import { T } from "gt-next";
import type * as React from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { Session } from "@/lib/auth/session";
import { getInitials } from "@/lib/common/string";

interface AccountAvatarProps
    extends Omit<React.ComponentProps<typeof Avatar>, "children"> {
    user: Session["user"];
}

export function AccountAvatar({
    className,
    user,
    ...props
}: AccountAvatarProps) {
    return (
        <Avatar
            aria-hidden
            {...props}
            className={cn("size-5.5 rounded-md", className)}
        >
            <AvatarImage alt="" src={user.image ?? undefined} />
            <AvatarFallback className="rounded-md text-xs">
                {getInitials(user.name, user.email)}
            </AvatarFallback>
        </Avatar>
    );
}

interface AccountLabelProps
    extends Omit<React.ComponentProps<"span">, "children"> {
    user: Session["user"];
}

export function AccountLabel({ className, user, ...props }: AccountLabelProps) {
    return (
        <span {...props} className={cn("min-w-0 flex-1", className)}>
            <span className="block truncate font-medium">
                {user.name ?? <T>Cache account</T>}
            </span>
            <span className="text-muted-foreground block truncate text-xs">
                {user.email}
            </span>
        </span>
    );
}
