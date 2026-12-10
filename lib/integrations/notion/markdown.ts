import type { ListItem, PhrasingContent, Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import type { ArtifactWithCollections } from "@/lib/artifacts/record";
import { FALLBACK_URL, ITEM_KIND_DOCUMENT } from "@/lib/common/constants";
import {
    normalizeAndTruncateText,
    normalizeWhitespace,
    truncateText,
} from "@/lib/common/string";

import { normalizeURL } from "@/lib/common/url";

const NOTION_COLLECTION_ITEM_LIMIT = 100;

const NOTION_TITLE_MAX_LENGTH = 120;
const NOTION_ITEM_LABEL_MAX_LENGTH = 160;
const NOTION_NOTE_EXCERPT_MAX_LENGTH = 500;

const NOTION_MARKDOWN = unified()
    .use(remarkGfm)
    .use(remarkStringify, {
        bullet: "-",
        resourceLink: true,
        unsafe: Array.from("\\*~`$[]<>{}|^", (character) => ({
            character,
            inConstruct: "phrasing" as const,
        })),
    })
    .freeze();

type NotionCollectionItem = Pick<
    ArtifactWithCollections,
    "caption" | "contentText" | "kind" | "url"
>;

export interface NotionCollectionMarkdownInput {
    description: string | null;
    items: NotionCollectionItem[];
    name: string;
}

export interface NotionMarkdownDocument {
    markdown: string;
    title: string;
}

export function buildNotionNoteMarkdown(input: {
    contentMarkdown: string;
    title: string;
}): NotionMarkdownDocument {
    const title = normalizeTitle(input.title, "Cache note");
    const contentMarkdown = input.contentMarkdown.trim();

    return {
        markdown: contentMarkdown.length > 0 ? contentMarkdown : title,
        title,
    };
}

export function buildNotionCollectionMarkdown(
    input: NotionCollectionMarkdownInput
): (NotionMarkdownDocument & { truncated: boolean }) | null {
    const title = normalizeTitle(input.name, "Cache collection");
    const listItems: ListItem[] = [];
    let truncated = false;
    for (const item of input.items) {
        const content = formatCollectionItem(item);
        if (!content) {
            continue;
        }
        if (listItems.length === NOTION_COLLECTION_ITEM_LIMIT) {
            truncated = true;
            break;
        }
        listItems.push({
            children: [{ children: [content], type: "paragraph" }],
            spread: false,
            type: "listItem",
        });
    }

    if (listItems.length === 0) {
        return null;
    }

    const document: Root = {
        children: [
            {
                children: [{ type: "text", value: title }],
                depth: 1,
                type: "heading",
            },
        ],
        type: "root",
    };
    const description = normalizeWhitespace(input.description ?? "");
    if (description) {
        document.children.push({
            children: [{ type: "text", value: description }],
            type: "paragraph",
        });
    }
    document.children.push({
        children: listItems,
        ordered: false,
        spread: false,
        type: "list",
    });

    return {
        markdown: NOTION_MARKDOWN.stringify(document).trimEnd(),
        title,
        truncated,
    };
}

function formatCollectionItem(
    item: NotionCollectionItem
): PhrasingContent | null {
    if (item.kind === ITEM_KIND_DOCUMENT) {
        const excerpt = normalizeAndTruncateText(
            item.contentText,
            NOTION_NOTE_EXCERPT_MAX_LENGTH
        );
        return excerpt ? { type: "text", value: excerpt } : null;
    }

    const url = normalizeURL(item.url);
    if (!(url && url !== FALLBACK_URL)) {
        return null;
    }

    const label = truncateText(
        normalizeWhitespace(item.caption ?? "") || url,
        NOTION_ITEM_LABEL_MAX_LENGTH
    );

    return { children: [{ type: "text", value: label }], type: "link", url };
}

function normalizeTitle(value: string, fallback: string): string {
    return truncateText(
        normalizeWhitespace(value) || fallback,
        NOTION_TITLE_MAX_LENGTH
    );
}
