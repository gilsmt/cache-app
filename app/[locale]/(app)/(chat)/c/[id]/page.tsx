import { getGT } from "gt-next/server";
import { MessageCircle, Zap } from "lucide-react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import * as React from "react";
import { buildPageMetadata } from "@/app/metadata";
import { Thread } from "@/components/session/thread";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionUserId } from "@/lib/auth/session";
import { ThreadError } from "@/lib/session/threads/error";
import type { ThreadDetail } from "@/lib/session/threads/service";
import {
    getThread,
    getThreadTitle,
    toUIMessages,
} from "@/lib/session/threads/service";

export const instant = false;

interface ThreadPageParams {
    params: Promise<{ id: string; locale: string }>;
}

export async function generateMetadata({
    params,
}: ThreadPageParams): Promise<Metadata> {
    await connection();

    const { id, locale } = await params;
    const gt = await getGT();

    const userId = await getSessionUserId();
    if (!userId) {
        return {
            ...buildPageMetadata({
                description: gt("Chat with Cache about your saved content."),
                locale,
                path: `/c/${id}`,
                title: gt("Chat"),
            }),
            robots: {
                follow: false,
                index: false,
            },
        };
    }

    try {
        const thread = await getThreadTitle({ threadId: id, userId });
        return {
            ...buildPageMetadata({
                description: gt("Follow up on this automation run."),
                locale,
                path: `/c/${thread.id}`,
                title: thread.title,
            }),
            robots: {
                follow: false,
                index: false,
            },
        };
    } catch {
        return {
            ...buildPageMetadata({
                description: gt("Chat with Cache about your saved content."),
                locale,
                path: `/c/${id}`,
                title: gt("Chat"),
            }),
            robots: {
                follow: false,
                index: false,
            },
        };
    }
}

export default function ThreadPage({ params }: ThreadPageParams) {
    return (
        <React.Suspense fallback={<ThreadPageSkeleton />}>
            <ThreadPageBody params={params} />
        </React.Suspense>
    );
}

async function ThreadPageBody({ params }: ThreadPageParams) {
    await connection();

    const { id } = await params;
    const userId = await getSessionUserId();

    if (!userId) {
        return redirect("/");
    }

    let thread: ThreadDetail;
    try {
        thread = await getThread({ threadId: id, userId });
    } catch (error) {
        if (ThreadError.isInstance(error) && error.data.code === "not_found") {
            return notFound();
        }
        throw error;
    }
    return (
        <div className="relative z-0 flex w-full min-w-0 flex-1 flex-col p-4">
            <div className="flex h-[calc(100dvh-1rem)] min-h-0 flex-col">
                <ThreadPageHeader thread={thread} />
                <Thread
                    initialMessages={toUIMessages(thread.messages)}
                    key={thread.id}
                    sources={thread.run?.sources ?? []}
                    threadId={thread.id}
                />
            </div>
        </div>
    );
}

function ThreadPageHeader({ thread }: { thread: ThreadDetail }) {
    return (
        <header className="mx-auto flex w-full max-w-3xl flex-col gap-1 px-6 pt-2 pb-4">
            <h1 className="text-foreground flex min-w-0 items-center gap-3 text-sm font-semibold tracking-tight">
                <span className="bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-lg">
                    {thread.run ? (
                        <Zap aria-hidden className="size-4" focusable="false" />
                    ) : (
                        <MessageCircle
                            aria-hidden
                            className="size-4"
                            focusable="false"
                        />
                    )}
                </span>
                <span className="truncate">{thread.title}</span>
            </h1>
        </header>
    );
}

function ThreadPageSkeleton() {
    return (
        <div className="relative z-0 flex w-full min-w-0 flex-1 flex-col p-4">
            <div className="flex h-[calc(100dvh-1rem)] min-h-0 flex-col">
                <div
                    aria-hidden
                    className="mx-auto flex w-full max-w-3xl items-center gap-3 px-6 pt-2 pb-4"
                >
                    <Skeleton className="size-7 shrink-0 rounded-lg" />
                    <Skeleton className="h-4 w-32" />
                </div>
                <div className="flex min-h-0 w-full flex-1 flex-col">
                    <div className="h-full min-h-0 overflow-hidden">
                        <div
                            aria-busy="true"
                            aria-label="Loading thread"
                            className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-6"
                            role="status"
                        >
                            <ThreadAssistantSkeleton />
                            <ThreadUserSkeleton />
                            <ThreadAssistantSkeleton showSources={false} />
                        </div>
                    </div>
                    <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-6 pb-6">
                        <ThreadComposerSkeleton />
                    </div>
                </div>
            </div>
        </div>
    );
}

interface ThreadAssistantSkeletonProps {
    showSources?: boolean;
}

function ThreadAssistantSkeleton({
    showSources = true,
}: ThreadAssistantSkeletonProps) {
    return (
        <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-2/3" />
            </div>
            {showSources ? (
                <div className="flex items-center gap-2">
                    <Skeleton className="h-5.5 w-28 rounded-full" />
                    <Skeleton className="h-5.5 w-32 rounded-full" />
                </div>
            ) : null}
        </div>
    );
}

function ThreadUserSkeleton() {
    return (
        <div className="flex flex-col items-end">
            <Skeleton className="h-16 w-2/3 rounded-3xl" />
        </div>
    );
}

function ThreadComposerSkeleton() {
    return (
        <div className="squircle relative rounded-3xl px-3 py-3 ring-1 ring-black/10 ring-inset dark:ring-white/10">
            <div className="flex flex-col gap-3">
                <Skeleton className="h-4 w-1/3" />
                <div className="flex items-center justify-end">
                    <Skeleton className="size-9 rounded-full" />
                </div>
            </div>
        </div>
    );
}
