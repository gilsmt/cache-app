import { cn } from "cn";
import type { ImageProps } from "next/image";
import Image from "next/image";
import { APP_NAME } from "@/lib/common/constants";
import AppIconSmall from "@/public/cache-icon-small.png";

export interface BrandIconProps extends Omit<ImageProps, "alt" | "src"> {
    alt?: string;
}

export function BrandIcon({
    alt = APP_NAME,
    className,
    draggable = false,
    ...props
}: BrandIconProps) {
    return (
        <Image
            {...props}
            alt={alt}
            className={cn("select-none", className)}
            draggable={draggable}
            src={AppIconSmall}
        />
    );
}
