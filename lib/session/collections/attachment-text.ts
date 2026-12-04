import { Parser } from "htmlparser2";
import { MIME_TYPES } from "@/lib/common/constants";
import { normalizeWhitespace, truncateText } from "@/lib/common/string";

const ATTACHMENT_MARKUP_DEPTH_MAX = 512;
const ATTACHMENT_TEXT_LENGTH_MAX = 12_000;

export function extractAttachmentText(input: string, mimeType: string): string {
    const xmlMode =
        mimeType === MIME_TYPES.xml || mimeType === MIME_TYPES.xhtml;
    const text =
        xmlMode || mimeType === MIME_TYPES.html
            ? extractMarkupText(input, xmlMode)
            : input;

    return truncateText(
        normalizeWhitespace(text),
        ATTACHMENT_TEXT_LENGTH_MAX,
        ""
    );
}

function extractMarkupText(input: string, xmlMode: boolean): string {
    const titleParts: string[] = [];
    const bodyParts: string[] = [];
    let description: string | undefined;
    let depth = 0;
    let ignoredDepth = 0;
    let titleDepth = 0;
    let hasTitle = false;

    const parser = new Parser(
        {
            onclosetag() {
                if (ignoredDepth === depth) {
                    ignoredDepth = 0;
                }
                if (titleDepth === depth) {
                    titleDepth = 0;
                }
                depth -= 1;
                if (ignoredDepth === 0) {
                    (titleDepth ? titleParts : bodyParts).push(" ");
                }
            },
            onopentag(tag, attrs) {
                depth += 1;
                if (depth > ATTACHMENT_MARKUP_DEPTH_MAX) {
                    parser.pause();
                    return;
                }
                if (ignoredDepth !== 0) {
                    return;
                }
                const parts = titleDepth ? titleParts : bodyParts;
                parts.push(" ");
                if (tag === "script" || tag === "style" || tag === "noscript") {
                    ignoredDepth = depth;
                    return;
                }
                if (tag === "title" && !hasTitle) {
                    titleDepth = depth;
                    hasTitle = true;
                }
                if (
                    tag === "meta" &&
                    attrs.name?.toLowerCase() === "description"
                ) {
                    description ??= attrs.content;
                }
            },
            ontext(text) {
                if (ignoredDepth === 0) {
                    (titleDepth ? titleParts : bodyParts).push(text);
                }
            },
        },
        { lowerCaseAttributeNames: true, lowerCaseTags: true, xmlMode }
    );
    parser.end(input);

    const title = normalizeWhitespace(titleParts.join(""));
    return [
        title ? `Title: ${title}` : "",
        description?.trim() ? `Description: ${description}` : "",
        bodyParts.join(""),
    ].join(" ");
}
