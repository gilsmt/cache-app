import sitemap from "@/app/sitemap";
import { BASE_URL, MIME_TYPES } from "@/lib/common/constants";

const MARKDOWN_SITEMAP = [
    "# Cache App sitemap",
    "",
    "Public pages for Cache App:",
    "",
    ...Array.from(
        new Set(
            sitemap().flatMap(({ url, alternates }) => [
                url,
                ...Object.values(alternates?.languages ?? {}),
            ])
        )
    ).map((url) => `- <${url}>`),
    "",
    "Agent-readable endpoints:",
    "",
    `- [Agent guide (llms.txt)](${BASE_URL}/llms.txt)`,
    `- [Home (English Markdown)](${BASE_URL}/en-US.md)`,
    `- [Home (Spanish Markdown)](${BASE_URL}/es-ES.md)`,
    "",
].join("\n");

export function GET(): Response {
    return new Response(MARKDOWN_SITEMAP, {
        headers: {
            "Cache-Control": "public, max-age=86400, s-maxage=86400",
            "Content-Type": `${MIME_TYPES.markdown}; charset=utf-8`,
            Link: `<${BASE_URL}/llms.txt>; rel="describedby"; type="${MIME_TYPES.markdown}"`,
        },
    });
}
