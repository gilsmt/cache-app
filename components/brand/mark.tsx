import { cn } from "cn";
import type * as React from "react";

export interface BrandMarkProps extends React.SVGProps<SVGSVGElement> {}

export function BrandMark({ className, ...props }: BrandMarkProps) {
    return (
        <svg
            {...props}
            aria-hidden="true"
            className={cn("h-auto w-full", className)}
            fill="none"
            height="200"
            viewBox="0 0 426 200"
            width="426"
        >
            <rect
                className="fill-foreground origin-top transition-transform duration-300 hover:scale-95"
                height="100"
                rx="30"
                width="100"
                y="50"
            />
            <rect
                className="fill-foreground origin-top transition-transform duration-300 hover:scale-95"
                height="100"
                rx="48"
                width="100"
                x="108.667"
                y="50"
            />
            <rect
                className="fill-foreground origin-top transition-transform duration-300 hover:scale-95"
                height="100"
                rx="28"
                width="100"
                x="217.333"
                y="50"
            />
            <rect
                className="fill-foreground origin-top transition-transform duration-300 hover:scale-95"
                height="100"
                rx="38"
                width="100"
                x="326"
                y="50"
            />
        </svg>
    );
}
