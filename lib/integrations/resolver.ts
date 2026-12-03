import { Bot, FileText, Rss } from "lucide-react";
import type { ComponentType, SVGProps } from "react";
import {
    ChromeIcon,
    GithubIcon,
    InstagramIcon,
    MarkdownIcon,
    NotionIcon,
    PhotosIcon,
    PinterestIcon,
    RedditIcon,
    TikTokIcon,
    XSocialIcon,
    YouTubeIcon,
} from "@/components/ui/icons";
import type { ArtifactHost } from "@/lib/integrations/registry";
import type { IntegrationId } from "./registry";

type IntegrationIcon = ComponentType<SVGProps<SVGSVGElement>>;

const INTEGRATION_ICONS: Record<IntegrationId, IntegrationIcon> = {
    chrome: ChromeIcon,
    github: GithubIcon,
    "google-photos": PhotosIcon,
    instagram: InstagramIcon,
    markdown: MarkdownIcon,
    mcp: Bot,
    notion: NotionIcon,
    pinterest: PinterestIcon,
    reddit: RedditIcon,
    rss: Rss,
    tiktok: TikTokIcon,
    x: XSocialIcon,
    youtube: YouTubeIcon,
};

export function getIntegrationIcon(id: IntegrationId): IntegrationIcon {
    const icon = INTEGRATION_ICONS[id];
    if (!icon) {
        throw new TypeError(`Missing icon for integration id: ${id}`);
    }
    return icon;
}

export function getHostIcon(host: ArtifactHost): IntegrationIcon | undefined {
    if (host === "note") {
        return FileText;
    }
    return host === "other" ? undefined : INTEGRATION_ICONS[host];
}
