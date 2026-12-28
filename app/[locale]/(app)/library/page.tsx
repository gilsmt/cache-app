import { T } from "gt-next";
import { getGT, getLocalizeHref } from "gt-next/server";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { buildPageMetadata } from "@/app/metadata";
import { DimensionCacheProvider } from "@/components/artifacts/dimension-cache";
import { Integrations } from "@/components/integrations/list";
import {
    Collections,
    CollectionsProvider,
} from "@/components/session/collections";
import { ItemsStateProvider } from "@/components/session/items";
import { ItemsList } from "@/components/session/list";
import { SidebarNavigation } from "@/components/session/sidebar";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { listArtifacts } from "@/lib/artifacts/service";
import { getSessionUserId } from "@/lib/auth/session";
import { userHasProAccess } from "@/lib/billing/service";
import { listCollections } from "@/lib/collections/service";
import { loadIntegrationConnectionState } from "@/lib/integrations/connection";
import type { IntegrationId } from "@/lib/integrations/registry";
import { listConnectedIntegrationIds } from "@/lib/integrations/registry";

export const instant = false;

export async function generateMetadata({
    params,
}: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await params;
    const gt = await getGT();

    return {
        ...buildPageMetadata({
            description: gt`Saved items from your connected accounts and extension imports appear below by host.`,
            locale,
            path: "/library",
            title: gt`Library`,
        }),
        robots: {
            follow: false,
            index: false,
        },
    };
}

export default async function LibraryPage() {
    await connection();

    const userId = await getSessionUserId();

    if (!userId) {
        const localizeHref = await getLocalizeHref();
        return redirect(localizeHref("/"));
    }

    const [
        { items, lockedItemCount, totalItemCount },
        collections,
        connectionState,
    ] = await Promise.all([
        userHasProAccess(userId).then((hasAccess) =>
            listArtifacts({ hasAccess, userId })
        ),
        listCollections({ userId }),
        loadIntegrationConnectionState({ userId }),
    ]);

    const connectedIntegrations: Set<IntegrationId> = new Set(
        listConnectedIntegrationIds(connectionState)
    );

    return (
        <ItemsStateProvider initialItems={items} key={userId}>
            <DimensionCacheProvider>
                <CollectionsProvider initialCollections={collections}>
                    <ItemsList
                        hasUsedIntegration={
                            connectedIntegrations.size > 0 ||
                            connectionState.hasImportedArtifacts
                        }
                        lockedItemCount={lockedItemCount}
                        totalItemCount={totalItemCount}
                    >
                        <SidebarNavigation>
                            <Integrations
                                connectedIntegrations={connectedIntegrations}
                            />
                            <ErrorBoundary
                                data-sidebar-collapsible=""
                                title={<T>Could not load collections</T>}
                            >
                                <Collections />
                            </ErrorBoundary>
                        </SidebarNavigation>
                    </ItemsList>
                </CollectionsProvider>
            </DimensionCacheProvider>
        </ItemsStateProvider>
    );
}
