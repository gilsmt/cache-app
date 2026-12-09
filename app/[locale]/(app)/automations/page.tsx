import { T } from "gt-next";
import { getGT } from "gt-next/server";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import * as React from "react";
import { buildPageMetadata } from "@/app/metadata";
import { AutomationComposerDialog } from "@/components/automations/composer";
import { AutomationsList } from "@/components/automations/list";
import { SidebarPanel } from "@/components/session/sidebar";
import { Threads } from "@/components/session/threads";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionUserId } from "@/lib/auth/session";
import { listCollectionOptions } from "@/lib/collections/service";
import { listAutomations } from "@/lib/session/automations/service";
import {
    getNextScheduledRunDelay,
    listThreads,
} from "@/lib/session/threads/service";

export async function generateMetadata({
    params,
}: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await params;
    const gt = await getGT();

    return {
        ...buildPageMetadata({
            description: gt(
                "Manage lightweight automations that organize and summarize your saved content."
            ),
            locale,
            path: "/automations",
            title: gt("Automations"),
        }),
        robots: {
            follow: false,
            index: false,
        },
    };
}

export default function AutomationsPage() {
    return (
        <React.Suspense fallback={<AutomationsPageSkeleton />}>
            <AutomationsPageBody />
        </React.Suspense>
    );
}

function AutomationsPageHeader({ children }: { children: React.ReactNode }) {
    return (
        <header className="flex items-end justify-between gap-4">
            <div className="flex flex-col gap-1.5">
                <h1 className="text-foreground text-2xl font-semibold tracking-tight">
                    <T>Automations</T>
                </h1>
                <p className="text-muted-foreground text-sm">
                    <T>
                        Ask Cache to do more with your library, research topics,
                        schedule tasks, or monitor for updates
                    </T>
                </p>
            </div>
            {children}
        </header>
    );
}

async function AutomationsPageBody() {
    await connection();

    const userId = await getSessionUserId();

    if (!userId) {
        return redirect("/");
    }

    const [{ automations, suggestions }, collections, threadSnapshot] =
        await Promise.all([
            listAutomations({ userId }),
            listCollectionOptions({ userId }),
            listThreads({ userId }),
        ]);

    return (
        <>
            <SidebarPanel>
                <Threads
                    nextScheduledRunInMs={getNextScheduledRunDelay(
                        threadSnapshot.nextScheduledRunAtUtc
                    )}
                    threads={threadSnapshot.threads}
                />
            </SidebarPanel>
            <div className="relative z-0 flex w-full min-w-0 flex-1 flex-col gap-6 p-8">
                <div className="flex flex-col gap-8">
                    <AutomationsPageHeader>
                        <AutomationComposerDialog collections={collections} />
                    </AutomationsPageHeader>
                    <AutomationsList
                        automations={automations}
                        collections={collections}
                        suggestions={suggestions}
                    />
                </div>
            </div>
        </>
    );
}

function AutomationsPageSkeleton() {
    return (
        <>
            <SidebarPanel>
                <div
                    className="relative flex flex-col gap-0.5"
                    data-sidebar-collapsible=""
                >
                    <Skeleton className="h-8 w-full rounded-lg" />
                    <div className="flex flex-col gap-px">
                        <Skeleton className="h-8 w-full rounded-lg" />
                        <Skeleton className="h-8 w-full rounded-lg" />
                        <Skeleton className="h-8 w-full rounded-lg" />
                    </div>
                </div>
            </SidebarPanel>
            <div className="relative z-0 flex w-full min-w-0 flex-1 flex-col gap-6 p-8">
                <AutomationsPageHeader>
                    <Skeleton className="h-8 w-36 rounded-xl" />
                </AutomationsPageHeader>
                <div
                    aria-busy="true"
                    aria-label="Loading automations"
                    className="flex flex-col gap-8"
                    role="status"
                >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        <div className="bg-muted/60 flex flex-col gap-3 rounded-2xl p-4">
                            <div className="flex items-start justify-between gap-3">
                                <Skeleton className="size-9 rounded-xl" />
                                <Skeleton className="size-7 rounded-full" />
                            </div>
                            <Skeleton className="h-4 w-32" />
                            <Skeleton className="h-3 w-full" />
                            <Skeleton className="h-3 w-2/3" />
                        </div>
                        <div className="bg-muted/60 flex flex-col gap-3 rounded-2xl p-4">
                            <div className="flex items-start justify-between gap-3">
                                <Skeleton className="size-9 rounded-xl" />
                                <Skeleton className="size-7 rounded-full" />
                            </div>
                            <Skeleton className="h-4 w-32" />
                            <Skeleton className="h-3 w-full" />
                            <Skeleton className="h-3 w-2/3" />
                        </div>
                        <div className="bg-muted/60 flex flex-col gap-3 rounded-2xl p-4">
                            <div className="flex items-start justify-between gap-3">
                                <Skeleton className="size-9 rounded-xl" />
                                <Skeleton className="size-7 rounded-full" />
                            </div>
                            <Skeleton className="h-4 w-32" />
                            <Skeleton className="h-3 w-full" />
                            <Skeleton className="h-3 w-2/3" />
                        </div>
                    </div>
                </div>
            </div>
        </>
    );
}
