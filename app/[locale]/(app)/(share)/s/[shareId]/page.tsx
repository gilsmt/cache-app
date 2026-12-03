import { getGT } from "gt-next/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { DEFAULT_OG_IMAGE, DEFAULT_OG_IMAGE_ALT } from "@/app/metadata";
import type { PublicShareGridItem } from "@/components/share/list";
import {
    PublicShareGrid,
    PublicShareGridSkeleton,
} from "@/components/share/list";
import { BrandLogo } from "@/components/ui/brand-logo";
import {
    getPublicCollectionShareById,
    getPublicCollectionShareMetadataById,
} from "@/lib/collections/share/service";
import { FALLBACK_URL, ITEM_KIND_DOCUMENT } from "@/lib/common/constants";
import { normalizeAndTruncateText } from "@/lib/common/string";
import { normalizeURL } from "@/lib/common/url";
import { buildPreviewUrl } from "@/lib/preview/url";
import LogoIconImage from "@/public/cache-app-icon.png";

export const instant = false;

interface CollectionSharePageProps {
    params: Promise<{
        shareId: string;
    }>;
}

function getSharedItemTitle(
    item: {
        caption: string | null;
        kind: string;
        contentText: string | null;
        url: string | null;
    },
    untitledNoteLabel: string
): string {
    if (item.kind === ITEM_KIND_DOCUMENT) {
        return (
            normalizeAndTruncateText(item.contentText, 80) || untitledNoteLabel
        );
    }
    const caption = item.caption?.trim();
    return caption && caption.length > 0 ? caption : normalizeURL(item.url);
}

function getSharedItemHref(item: {
    kind: string;
    url: string | null;
}): string | null {
    if (item.kind === ITEM_KIND_DOCUMENT) {
        return null;
    }
    const href = normalizeURL(item.url);
    return href === FALLBACK_URL ? null : href;
}

export async function generateMetadata(
    props: CollectionSharePageProps
): Promise<Metadata> {
    const { shareId } = await props.params;
    const collection = await getPublicCollectionShareMetadataById(shareId);
    const gt = await getGT();
    const title = collection
        ? gt("{collectionName} shared collection", {
              collectionName: collection.name,
          })
        : gt("Shared collection");
    const fallbackDescription = collection
        ? gt("A read-only collection shared by {ownerName} on Cache.", {
              ownerName: collection.ownerName,
          })
        : gt("A shared collection on Cache.");
    const description = `${collection?.description ?? fallbackDescription} ${gt(
        "Create your own."
    )}`;
    const images = [
        {
            alt: DEFAULT_OG_IMAGE_ALT,
            height: 630,
            url: DEFAULT_OG_IMAGE,
            width: 1200,
        },
    ];

    return {
        description,
        openGraph: {
            description,
            images,
            title,
            type: "website",
        },
        robots: {
            follow: false,
            googleBot: {
                follow: false,
                index: false,
            },
            index: false,
            noarchive: true,
            noimageindex: true,
        },
        title,
        twitter: {
            card: "summary_large_image",
            description,
            images,
            title,
        },
    };
}

async function CollectionShareBody(props: CollectionSharePageProps) {
    await connection();

    const gt = await getGT();
    const { shareId } = await props.params;
    const collection = await getPublicCollectionShareById(shareId);

    if (!collection) {
        notFound();
    }

    const untitledNoteLabel = gt("Untitled note");
    const items: PublicShareGridItem[] = collection.items.map((item) => {
        const href = getSharedItemHref(item);

        return {
            href,
            id: item.id,
            kind: item.kind,
            noteExcerpt:
                item.kind === "document"
                    ? normalizeAndTruncateText(item.contentText, 320)
                    : null,
            previewImageUrl: href ? buildPreviewUrl(href) : null,
            title: getSharedItemTitle(item, untitledNoteLabel),
        };
    });

    return (
        <div className="flex flex-col gap-6">
            {collection.name ? (
                <div className="text-muted-foreground flex flex-col items-center justify-center text-sm">
                    <h1 className="text-foreground text-xl font-medium">
                        {collection.name}
                    </h1>
                    <span className="tabular-nums">
                        {collection.itemCount}{" "}
                        {collection.itemCount === 1 ? gt("item") : gt("items")}
                    </span>
                </div>
            ) : null}
            <PublicShareGrid items={items} />
        </div>
    );
}

export default function CollectionSharePage(props: CollectionSharePageProps) {
    return (
        <div className="flex w-full flex-1 flex-col justify-stretch gap-6 p-2 sm:px-4 sm:py-4">
            <BrandLogo
                className="mx-auto my-3 scale-80"
                href="/library"
                src={LogoIconImage}
            />
            <Suspense fallback={<PublicShareGridSkeleton />}>
                <CollectionShareBody {...props} />
            </Suspense>
        </div>
    );
}
