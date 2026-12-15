import { T } from "gt-next";
import type * as React from "react";

export interface BrandCopyrightProps
    extends Omit<React.ComponentProps<"p">, "children"> {}

export function BrandCopyright(props: BrandCopyrightProps) {
    return (
        <p {...props}>
            <T>&copy; Cache App. All rights reserved.</T>
        </p>
    );
}
