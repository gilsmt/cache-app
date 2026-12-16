import type { UIMessage } from "ai";
import { isTextUIPart } from "ai";
import { parseDate } from "@/lib/common/date";

export function getMessageText(message: UIMessage): string {
    let text = "";
    for (const part of message.parts) {
        if (isTextUIPart(part)) {
            text += part.text;
        }
    }
    return text;
}

export function getMessageCreatedAt(message: UIMessage): Date | null {
    if (!isThreadMessageMetadata(message.metadata)) {
        return null;
    }
    return parseDate(message.metadata.createdAt);
}

interface ThreadMessageMetadata {
    createdAt: string;
}

function isThreadMessageMetadata(
    value: unknown
): value is ThreadMessageMetadata {
    return (
        typeof value === "object" &&
        value !== null &&
        "createdAt" in value &&
        typeof value.createdAt === "string"
    );
}
