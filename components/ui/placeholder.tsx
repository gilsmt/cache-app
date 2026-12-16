import { cn } from "cn";
import { GlobeX } from "lucide-react";
import * as React from "react";
import { fnv1aHash } from "@/lib/common/hash";

interface PlaceholderStyle extends React.CSSProperties {
    "--texture-position": string;
}

export function Placeholder({
    className,
    children,
    style,
    ...props
}: React.ComponentProps<"div">) {
    const id = React.useId();

    const hash = fnv1aHash(id);
    const xPercent = hash % 101; // x in [0, 100] percent
    const yPercent = (hash >>> 8) % 101; // y in [0, 100] percent
    const textureStyle: PlaceholderStyle = {
        "--texture-position": `${xPercent}% ${yPercent}%`,
    };

    return (
        <div
            {...props}
            className={cn(
                "texture-screen bg-muted/80 relative flex size-full flex-col items-center justify-center gap-2",
                className
            )}
            style={{ ...textureStyle, ...style }}
        >
            {children ?? (
                <GlobeX className="text-muted-foreground size-6 opacity-50" />
            )}
        </div>
    );
}
