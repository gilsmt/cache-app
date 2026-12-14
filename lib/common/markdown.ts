import type { Nodes, Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import { normalizeWhitespace } from "@/lib/common/string";

const MARKDOWN = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkStringify)
    .freeze();

const BARE_URL = /https?:\/\/\S+/giu;
const HTML_TAG = /<[^>]*>/gu;
const LINE_BREAK = /\r\n?|\n/u;
const SAFE_DOCUMENT_LINK = /^(?:https?:\/\/|mailto:|#)/iu;

export interface UnsupportedConstructReport {
    htmlCount: number;
    imageCount: number;
    tableCount: number;
    taskListCount: number;
}

function parseMarkdown(source: string): Root {
    return MARKDOWN.parse(source);
}

export function prepareDocumentMarkdown(source: string) {
    const markdown = source.replaceAll("\u0000", "\uFFFD");
    const tree = parseMarkdown(markdown);
    const unsupported: UnsupportedConstructReport = {
        htmlCount: 0,
        imageCount: 0,
        tableCount: 0,
        taskListCount: 0,
    };
    const definitions = new Map<string, string>();
    collectDefinitions(tree, definitions);
    const changed = prepareChildren(tree.children, definitions, unsupported);
    return {
        contentMarkdown: changed
            ? MARKDOWN.stringify(tree).trimEnd()
            : markdown,
        unsupported,
    };
}

export function getMarkdownPlainText(markdown: string): string {
    return nodeText(parseMarkdown(markdown)).trim();
}

export function getMarkdownSpeechText(markdown: string): string {
    const text = nodeText(parseMarkdown(markdown), "speech");
    return normalizeWhitespace(text.replace(BARE_URL, " "));
}

export function getMarkdownTextMetrics(markdown: string) {
    const root = parseMarkdown(markdown);
    const plainText = nodeText(root).trim();
    return {
        paragraphCount: plainText ? Math.max(1, countParagraphs(root)) : 0,
        plainText,
    };
}

function countParagraphs(node: Nodes): number {
    if (node.type === "paragraph" || node.type === "heading") {
        return nodeText(node).trim() ? 1 : 0;
    }
    if (!("children" in node)) {
        return 0;
    }
    let count = 0;
    for (const child of node.children) {
        count += countParagraphs(child);
    }
    return count;
}

export function plainTextToMarkdown(value: string): string {
    const paragraph: Extract<Nodes, { type: "paragraph" }> = {
        children: [],
        type: "paragraph",
    };
    for (const line of value.trim().split(LINE_BREAK)) {
        if (paragraph.children.length > 0) {
            paragraph.children.push({ type: "break" });
        }
        paragraph.children.push({ type: "text", value: line });
    }
    const tree: Root = { children: [paragraph], type: "root" };
    return MARKDOWN.stringify(tree).trimEnd();
}

function collectDefinitions(
    node: Nodes,
    definitions: Map<string, string>
): void {
    if (node.type === "definition" && !definitions.has(node.identifier)) {
        definitions.set(node.identifier, node.url);
        return;
    }
    if ("children" in node) {
        for (const child of node.children) {
            collectDefinitions(child, definitions);
        }
    }
}

function prepareChildren(
    children: Nodes[],
    definitions: ReadonlyMap<string, string>,
    unsupported: UnsupportedConstructReport
): boolean {
    let changed = false;
    for (let index = children.length - 1; index >= 0; index -= 1) {
        const node = children[index];
        if (!node) {
            continue;
        }
        if (
            "children" in node &&
            prepareChildren(node.children, definitions, unsupported)
        ) {
            changed = true;
        }
        if (prepareNodeAt(children, index, definitions, unsupported)) {
            changed = true;
        }
    }
    return changed;
}

/** Rewrites the node at `index` in place, reporting whether it changed. */
function prepareNodeAt(
    children: Nodes[],
    index: number,
    definitions: ReadonlyMap<string, string>,
    unsupported: UnsupportedConstructReport
): boolean {
    const node = children[index];
    if (!node) {
        return false;
    }
    switch (node.type) {
        case "html":
            unsupported.htmlCount += 1;
            children.splice(index, 1);
            return true;
        case "image":
        case "imageReference":
            unsupported.imageCount += 1;
            children[index] = { type: "text", value: node.alt ?? "" };
            return true;
        case "table":
            unsupported.tableCount += 1;
            children[index] = {
                children: [{ type: "text", value: nodeText(node) }],
                type: "paragraph",
            };
            return true;
        case "listItem": {
            if (typeof node.checked !== "boolean") {
                return false;
            }
            const marker = {
                type: "text",
                value: node.checked ? "☒ " : "☐ ",
            } as const;
            const first = node.children[0];
            if (first?.type === "paragraph") {
                first.children.unshift(marker);
            } else {
                node.children.unshift({
                    children: [marker],
                    type: "paragraph",
                });
            }
            node.checked = null;
            unsupported.taskListCount += 1;
            return true;
        }
        case "link":
            if (SAFE_DOCUMENT_LINK.test(node.url)) {
                return false;
            }
            children.splice(index, 1, ...node.children);
            return true;
        case "linkReference":
            if (
                SAFE_DOCUMENT_LINK.test(definitions.get(node.identifier) ?? "")
            ) {
                return false;
            }
            children.splice(index, 1, ...node.children);
            return true;
        case "definition":
            if (SAFE_DOCUMENT_LINK.test(node.url)) {
                return false;
            }
            children.splice(index, 1);
            return true;
        case "footnoteReference":
            children[index] = {
                type: "text",
                value: `[${node.label ?? node.identifier}]`,
            };
            return true;
        case "footnoteDefinition":
            children.splice(
                index,
                1,
                {
                    children: [
                        {
                            type: "text",
                            value: `[${node.label ?? node.identifier}]`,
                        },
                    ],
                    type: "paragraph",
                },
                ...node.children
            );
            return true;
        default:
            return false;
    }
}

function nodeText(node: Nodes, mode: "plain" | "speech" = "plain"): string {
    const isSpeech = mode === "speech";
    const readChild = (child: Nodes) => nodeText(child, mode);

    switch (node.type) {
        case "break":
            return "\n";
        case "code":
            return isSpeech ? " " : node.value;
        case "html":
            return isSpeech ? node.value.replace(HTML_TAG, " ") : "";
        case "inlineCode":
        case "text":
            return node.value;
        case "blockquote":
        case "footnoteDefinition":
        case "list":
        case "listItem":
        case "root":
        case "table":
            return node.children.map(readChild).join("\n");
        case "tableRow":
            return node.children.map(readChild).join(isSpeech ? ", " : " ");
        case "emphasis":
        case "delete":
        case "heading":
        case "link":
        case "linkReference":
        case "paragraph":
        case "strong":
        case "tableCell":
            return node.children.map(readChild).join("");
        case "image":
        case "imageReference":
            return node.alt ?? "";
        default:
            return "";
    }
}
