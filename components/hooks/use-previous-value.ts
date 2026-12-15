"use client";

import * as React from "react";

export function usePreviousValue<Value>(value: Value): Value {
    const [previousValue, setPreviousValue] = React.useState(value);

    if (previousValue !== value) {
        setPreviousValue(value);
    }

    return previousValue;
}
