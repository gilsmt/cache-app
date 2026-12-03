import { MIME_TYPES } from "@/lib/common/constants";
import { toCsv } from "@/lib/common/csv";
import { slugify } from "@/lib/common/string";
import { normalizeURL } from "@/lib/common/url";
import { getArtifactNoteTitle } from "./display";
import type { ArtifactWithCollections } from "./record";

export function buildArtifactCsvExport(
    group: "Collection" | "Section",
    label: string,
    items: readonly ArtifactWithCollections[]
): { blob: Blob; name: string } {
    const fallbackName = group === "Collection" ? "collection" : "results";
    const csv = toCsv([
        [group, "Caption", "URL", "Host", "Kind", "Saved At", "Posted At"],
        ...items.map((item) => [
            label,
            item.caption ?? "",
            item.url === null ? "" : normalizeURL(item.url),
            item.host,
            item.kind,
            item.createdAt.toISOString(),
            item.postedAt?.toISOString() ?? "",
        ]),
    ]);

    return {
        blob: new Blob([csv], { type: MIME_TYPES.csv }),
        name: `${slugify(label) || fallbackName}-links`,
    };
}

export function buildArtifactNoteMarkdownExport(
    contentMarkdown: string,
    plainText: string
): { blob: Blob; name: string } {
    return {
        blob: new Blob([contentMarkdown], {
            type: MIME_TYPES.markdown,
        }),
        name: slugify(getArtifactNoteTitle(plainText)) || "note",
    };
}
