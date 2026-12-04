import { ITEM_KIND_DOCUMENT } from "@/lib/common/constants";
import {
    GRAPHEME_SEGMENTER,
    normalizeAndTruncateText,
    truncateText,
} from "@/lib/common/string";
import { parseDisplayUrl } from "@/lib/common/url";
import type { ArtifactWithCollections } from "./record";

const WHITESPACE_PATTERN = /\s/u;

export function getArtifactDisplayUrl(artifact: {
    url: string | null;
}): string {
    return artifact.url === null ? "" : parseDisplayUrl(artifact.url);
}

export function getArtifactLabel(
    artifact: ArtifactWithCollections,
    format: "compact" | "full" = "compact"
): string {
    if (artifact.kind === ITEM_KIND_DOCUMENT) {
        const text =
            format === "compact"
                ? normalizeAndTruncateText(artifact.contentText)
                : artifact.contentText.trim();
        return text || "Untitled note";
    }

    return (
        artifact.caption?.trim() ||
        (format === "compact" ? getArtifactDisplayUrl(artifact) : artifact.url)
    );
}

export function getArtifactNotePreview(
    text: string,
    terms: readonly string[],
    maxLength: number
): string {
    if (text.length <= maxLength || terms.length === 0 || maxLength < 3) {
        return truncateText(text, maxLength);
    }

    const lowercaseText = text.toLowerCase();
    let matchIndexLowercase = lowercaseText.length;
    let matchLength = 0;

    for (const term of terms) {
        const index = lowercaseText.indexOf(term.toLowerCase());
        if (index < 0 || index >= matchIndexLowercase) {
            continue;
        }
        matchIndexLowercase = index;
        matchLength = term.length;
        if (index === 0) {
            break;
        }
    }

    if (matchIndexLowercase === lowercaseText.length) {
        return truncateText(text, maxLength);
    }

    const matchStart =
        lowercaseText.length === text.length
            ? matchIndexLowercase
            : getSourceIndexFromLowercase(text, matchIndexLowercase);

    const contextLength = Math.max(
        0,
        Math.floor((maxLength - matchLength - 2) / 2)
    );

    const previewStart = Math.min(
        matchStart - contextLength,
        text.length - maxLength + 1
    );

    if (previewStart <= 0) {
        return truncateText(text, maxLength);
    }

    const whitespaceOffset = text
        .slice(previewStart, matchStart)
        .search(WHITESPACE_PATTERN);
    const boundary = previewStart + Math.max(0, whitespaceOffset);
    const graphemeStart =
        GRAPHEME_SEGMENTER?.segment(text).containing(boundary)?.index ??
        boundary;

    return `…${truncateText(text.slice(graphemeStart).trimStart(), maxLength - 1)}`;
}

function getSourceIndexFromLowercase(
    text: string,
    lowercaseIndex: number
): number {
    let sourceIndex = 0;
    let lowercaseEnd = 0;
    for (const character of text) {
        lowercaseEnd += character.toLowerCase().length;
        if (lowercaseEnd > lowercaseIndex) {
            break;
        }
        sourceIndex += character.length;
    }
    return sourceIndex;
}

export function getArtifactNoteTitle(plainText: string): string {
    return plainText.trimStart().split("\n", 1)[0]?.trimEnd() ?? "";
}
