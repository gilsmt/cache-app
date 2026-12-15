import type * as React from "react";
import { BrandIcon } from "@/components/brand/icon";
import { Badge } from "@/components/ui/badge";

export interface BrandBadgeProps
    extends Omit<React.ComponentProps<typeof Badge>, "children"> {
    children?: React.ReactNode;
}

export function BrandBadge({
    children = "Cache",
    size = "lg",
    variant = "outline",
    ...props
}: BrandBadgeProps) {
    return (
        <Badge {...props} size={size} variant={variant}>
            <BrandIcon alt="" height={12} width={12} />
            {children}
        </Badge>
    );
}
