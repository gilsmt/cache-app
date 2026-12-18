import "@/lib/common/dayjs/locale";
import "../globals.css";

import { GTProvider, getLocales, isLocaleSupported } from "gt-next";
import { getGT, getLocale } from "gt-next/server";
import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { notFound } from "next/navigation";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import type * as React from "react";
import {
    buildLocaleAlternates,
    DEFAULT_OG_IMAGE,
    DEFAULT_OG_IMAGE_ALT,
    toOpenGraphLocale,
} from "@/app/metadata";
import { ConsoleBanner } from "@/components/brand/console-banner";
import { ShortcutsProvider } from "@/components/ui/shortcuts";
import { TailwindIndicator } from "@/components/ui/tailwind-indicator";
import { ThemeRuntime } from "@/components/ui/theme";
import { APP_NAME, BASE_URL } from "@/lib/common/constants";
import { KEYBOARD_PLATFORM_SCRIPT } from "@/lib/common/keyboard";
import { THEME_BOOTSTRAP_SCRIPT } from "@/lib/common/theme";
import { INTEGRATION_DEFINITIONS } from "@/lib/integrations/registry";

export function generateStaticParams() {
    return getLocales().map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
    const locale = await getLocale();
    const gt = await getGT();
    const description = gt`The AI bookmark platform for busy people. View, manage, and organize bookmarks across platforms.`;
    const title = gt`Bookmark platform | ${{ appName: APP_NAME }}`;

    return {
        alternates: buildLocaleAlternates("/", locale),
        applicationName: APP_NAME,
        authors: [{ name: APP_NAME }],
        category: "productivity",
        creator: APP_NAME,
        description,
        keywords: [
            "bookmark platform",
            "bookmarks",
            "unify bookmarks",
            "save content",
            "personal knowledge library",
            "AI bookmark organizer",
        ],
        metadataBase: new URL(BASE_URL),
        openGraph: {
            description,
            images: [
                {
                    alt: DEFAULT_OG_IMAGE_ALT,
                    height: 630,
                    url: DEFAULT_OG_IMAGE,
                    width: 1200,
                },
            ],
            locale: toOpenGraphLocale(locale),
            siteName: APP_NAME,
            title,
            type: "website",
            url: `${BASE_URL}/${locale}`,
        },
        other: {
            "llm:content-type": "web application",
            "llm:integrations": INTEGRATION_DEFINITIONS.map(
                (integration) => integration.label
            ).join(", "),
            "llm:languages": getLocales().join(", "),
            "llm:pricing": "free tier available, pro 8€/month",
            "llm:region": "global",
            "llm:use-cases":
                "unify bookmarks across platforms, AI-assisted collection organization, search across saved content, note-taking, automations",
        },
        publisher: APP_NAME,
        referrer: "strict-origin-when-cross-origin",
        robots: {
            follow: true,
            googleBot: {
                follow: true,
                index: true,
                "max-image-preview": "large",
                "max-video-preview": -1,
                noimageindex: true,
            },
            index: true,
        },
        title: {
            default: title,
            template: `%s | ${APP_NAME}`,
        },
        twitter: {
            card: "summary_large_image",
            description,
            images: [
                {
                    alt: DEFAULT_OG_IMAGE_ALT,
                    height: 630,
                    url: DEFAULT_OG_IMAGE,
                    width: 1200,
                },
            ],
            title,
        },
    };
}

export const viewport: Viewport = {
    colorScheme: "light dark",
    initialScale: 1,
    interactiveWidget: "resizes-content",
    themeColor: [
        { color: "#ffffff", media: "(prefers-color-scheme: light)" },
        { color: "#000000", media: "(prefers-color-scheme: dark)" },
    ],
    viewportFit: "cover",
    width: "device-width",
};

const inter = Inter({
    subsets: ["latin"],
    variable: "--font-inter",
});

export default async function LocaleLayout(props: React.PropsWithChildren) {
    const locale = await getLocale();

    if (!isLocaleSupported(locale)) {
        notFound();
    }

    return (
        <html
            className={`${inter.variable} h-full scrollbar-gutter-stable antialiased`}
            dir="ltr"
            lang={locale}
            suppressHydrationWarning
        >
            <head>
                <script>{KEYBOARD_PLATFORM_SCRIPT}</script>
                <script
                    // biome-ignore lint/security/noDangerouslySetInnerHtml: theme FOUC guard; runs before paint
                    dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }}
                />
                {/* Pinterest verification */}
                <meta
                    content="9c251d927955d913b23e047ef08ed572"
                    name="p:domain_verify"
                />
            </head>
            <body suppressHydrationWarning>
                <div aria-hidden="true" className="edge-top" />
                <div aria-hidden="true" className="edge-bottom" />
                <ConsoleBanner />
                <TailwindIndicator />
                <div className="pointer-events-none fixed inset-x-0 top-0 z-50 mt-4 flex justify-center select-none not-has-focus-visible:sr-only">
                    <a
                        className="bg-background text-foreground focus-visible:outline-ring pointer-events-auto rounded-2xl px-4 py-2 text-base outline-2 outline-offset-2 focus-visible:outline print:hidden"
                        href="#main"
                    >
                        Skip to content
                    </a>
                </div>
                <GTProvider>
                    <NuqsAdapter>
                        <ThemeRuntime />
                        <ShortcutsProvider>{props.children}</ShortcutsProvider>
                    </NuqsAdapter>
                </GTProvider>
            </body>
        </html>
    );
}
