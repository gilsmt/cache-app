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

export function getArtifactNoteExcerpt(
    text: string,
    terms: readonly string[],
    maxLength: number
): string {
    if (text.length <= maxLength || terms.length === 0 || maxLength < 3) {
        return truncateText(text, maxLength);
    }

    const folded = text.toLowerCase();
    let first = folded.length;
    let matchLength = 0;
    for (const term of terms) {
        const index = folded.indexOf(term.toLowerCase());
        if (index >= 0 && index < first) {
            first = index;
            matchLength = term.length;
        }
    }
    if (first === folded.length) {
        return truncateText(text, maxLength);
    }

    const matchStart =
        folded.length === text.length ? first : sourceIndex(text, first);
    const context = Math.max(0, Math.floor((maxLength - matchLength - 2) / 2));
    const start = Math.min(matchStart - context, text.length - maxLength + 1);
    if (start <= 0) {
        return truncateText(text, maxLength);
    }

    const nextWord = text.slice(start, matchStart).search(WHITESPACE_PATTERN);
    const boundary = nextWord < 0 ? start : start + nextWord;
    const safeStart =
        GRAPHEME_SEGMENTER?.segment(text).containing(boundary)?.index ??
        boundary;
    return `…${truncateText(text.slice(safeStart).trimStart(), maxLength - 1)}`;
}

function sourceIndex(text: string, foldedIndex: number): number {
    let source = 0;
    let folded = 0;
    for (const character of text) {
        folded += character.toLowerCase().length;
        if (folded > foldedIndex) {
            break;
        }
        source += character.length;
    }
    return source;
}

export function getArtifactNoteTitle(plainText: string): string {
    for (const line of plainText.split("\n")) {
        const trimmed = line.trim();
        if (trimmed.length > 0) {
            return trimmed;
        }
    }
    return "";
}
