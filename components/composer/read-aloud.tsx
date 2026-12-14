"use client";

import { useGT } from "gt-next";
import { ReadAloudButton } from "@/components/ui/read-aloud";
import { getMarkdownSpeechText } from "@/lib/common/markdown";

interface ReadAloudResponseButtonProps {
    value: string;
}

export function ReadAloudResponseButton({
    value,
}: ReadAloudResponseButtonProps) {
    const gt = useGT();

    return (
        <ReadAloudButton
            getSpeechText={getMarkdownSpeechText}
            label={gt("Read aloud response")}
            value={value}
        />
    );
}
