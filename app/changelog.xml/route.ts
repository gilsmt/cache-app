import { generateRssFeed } from "feedsmith";
import * as z from "zod";
import { BASE_URL } from "@/lib/common/constants";

const revalidate = 3600;

const ReleasesSchema = z.array(
    z.object({
        body: z.string().nullish(),
        html_url: z.string(),
        name: z.string().nullish(),
        prerelease: z.boolean(),
        published_at: z.iso.datetime(),
        tag_name: z.string(),
    })
);

export async function GET() {
    try {
        const response = await fetch(
            "https://api.github.com/repos/gilsmt/cache-app/releases",
            {
                headers: { Accept: "application/vnd.github+json" },
                next: { revalidate },
            }
        );
        if (!response.ok) {
            return new Response("Service Unavailable", { status: 503 });
        }
        const releases = ReleasesSchema.parse(await response.json());
        const xml = generateRssFeed({
            title: "Cache App Changelog",
            link: `${BASE_URL}/changelog`,
            description: "Latest changes, fixes and updates in Cache App.",
            language: "en-us",
            items: releases
                .filter((release) => !release.prerelease)
                .map((release) => ({
                    title: release.name || release.tag_name,
                    link: release.html_url,
                    guid: { isPermaLink: true, value: release.html_url },
                    pubDate: new Date(release.published_at),
                    description: release.body || "",
                })),
        });

        return new Response(xml, {
            headers: {
                "Cache-Control": `public, s-maxage=${revalidate}, stale-while-revalidate=${revalidate}`,
                "Content-Type": "application/rss+xml; charset=utf-8",
            },
            status: 200,
        });
    } catch {
        return new Response("Service Unavailable", { status: 503 });
    }
}
