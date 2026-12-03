import { MIME_TYPES } from "@/lib/common/constants";
import { toCsv } from "@/lib/common/csv";
import { slugify } from "@/lib/common/string";
import { normalizeURL } from "@/lib/common/url";
import type { ArtifactWithCollections } from "./service";

export function buildCsvExport(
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

export function getExportTitle(plainText: string): string {
    for (const line of plainText.split("\n")) {
        const trimmed = line.trim();
        if (trimmed.length > 0) {
            return trimmed;
        }
    }
    return "";
}

export function buildMarkdownExport(
    contentMarkdown: string,
    plainText: string
): { blob: Blob; name: string } {
    return {
        blob: new Blob([contentMarkdown], {
            type: MIME_TYPES.markdown,
        }),
        name: slugify(getExportTitle(plainText)) || "note",
    };
}
