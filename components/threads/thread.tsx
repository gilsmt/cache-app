"use client";

import { useChat } from "@ai-sdk/react";
import type { BaseUIEvent } from "@base-ui/react";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { Markdown } from "@pierre/words/react";
import type { FileUIPart, UIMessage } from "ai";
import { getToolName, isToolUIPart } from "ai";
import { T, useGT, useLocale } from "gt-next";
import { useLocalizeHref } from "gt-next/link";
import type { LucideIcon } from "lucide-react";
import {
    ArrowDown,
    CircleAlert,
    GitFork,
    Globe,
    MessageCircle,
    RotateCcw,
    Search,
    TriangleAlert,
    Wrench,
} from "lucide-react";
import type { ErrorInfo } from "next/error";
import { catchError } from "next/error";
import { useRouter } from "next/navigation";
import * as React from "react";
import {
    Composer,
    ComposerAttachButton,
    ComposerAttachmentChip,
    ComposerAttachments,
    ComposerInput,
    ComposerSubmitButton,
    CopyResponseButton,
    useComposerContext,
} from "@/components/composer/composer";
import { useNewThreadDraft } from "@/components/threads/new-thread";
import {
    Alert,
    AlertAction,
    AlertDescription,
    AlertTitle,
} from "@/components/ui/alert";
import { Attachments } from "@/components/ui/attachments";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { CollapsibleListHorizontal } from "@/components/ui/collapsible-list";
import { ReadAloudButton } from "@/components/ui/read-aloud";
import type { StickToBottomActions } from "@/components/ui/stick-to-bottom";
import {
    StickToBottom,
    StickToBottomButton,
    StickToBottomContent,
    StickToBottomViewport,
} from "@/components/ui/stick-to-bottom";
import { Textarea } from "@/components/ui/textarea";
import {
    Thinking,
    ThinkingIndicator,
    ThinkingValue,
} from "@/components/ui/thinking";
import { getErrorMessage } from "@/lib/common/error";
import { isSubmitKey } from "@/lib/common/keyboard";
import { createLogger } from "@/lib/common/logs/console/logger";
import { getMarkdownSpeechText } from "@/lib/common/markdown";
import { isHttpUrl, normalizePathname, normalizeURL } from "@/lib/common/url";
import { THREAD_NEW_ROUTE_ID } from "@/lib/session/threads/constants";
import {
    getMessageCreatedAt,
    getMessageText,
} from "@/lib/session/threads/message";
import { getThreadNavigationRevision } from "@/lib/session/threads/navigation";
import type { ThreadSource } from "@/lib/session/threads/sources";
import {
    INCOMPLETE_THREAD_STREAM_ERROR,
    ThreadChatTransport,
} from "@/lib/session/threads/transport";

const MESSAGE_RECENCY_MS = 60_000;

const THREAD_TOOL_ICONS: Record<string, LucideIcon> = {
    getAutomationPayloadSummary: Search,
    github_repo: GitFork,
    listAutomationPayloadItems: Search,
    search_library: Search,
    web_fetch: Globe,
    web_search: Globe,
};

const log = createLogger("Threads");

function useMessageTimestampStatus(createdAtMs: number) {
    const expiresAt = createdAtMs + MESSAGE_RECENCY_MS;

    return React.useSyncExternalStore(
        (onExpire) => {
            const now = Date.now();
            if (now < createdAtMs || now >= expiresAt) {
                return () => undefined;
            }

            const timeout = window.setTimeout(onExpire, expiresAt - now);
            return () => window.clearTimeout(timeout);
        },
        () => {
            const now = Date.now();
            return now >= createdAtMs && now < expiresAt
                ? "recent"
                : "absolute";
        },
        // Server and browser may have different clocks and time zones.
        () => "server"
    );
}

function createThreadTransport(
    threadId: string,
    createdThreadId: React.RefObject<string | null>
) {
    return new ThreadChatTransport({
        api: `/api/threads/${threadId}`,
        prepareSendMessagesRequest: ({ messages }) => ({
            api: `/api/threads/${createdThreadId.current ?? threadId}`,
            body: { message: messages.at(-1) },
        }),
    });
}

function getThreadErrorMessage(error: Error): string {
    try {
        // AI SDK surfaces the response body as Error.message.
        return getErrorMessage(JSON.parse(error.message), error.message);
    } catch {
        // Non-JSON message; use the raw message below.
    }
    return error.message;
}

interface ThreadToolActivity {
    key: string;
    name: string;
    state: string;
}

function getThreadToolActivities(message: UIMessage): ThreadToolActivity[] {
    return message.parts.flatMap((part, index) =>
        isToolUIPart(part)
            ? [
                  {
                      // Parts only append during streaming, so the index key is stable.
                      key: `${getToolName(part)}:${index}`,
                      name: getToolName(part),
                      state: part.state ?? "input-available",
                  },
              ]
            : []
    );
}

function isActiveThreadToolState(state: string): boolean {
    // Terminal states end the activity. Unknown future states stay visible
    // so new tool behavior fails loud instead of vanishing.
    return (
        state !== "output-available" &&
        state !== "output-error" &&
        state !== "output-denied"
    );
}

export function NewThread() {
    const draft = useNewThreadDraft();
    const localizeHref = useLocalizeHref();
    const { refresh, replace } = useRouter();

    if (!draft) {
        throw new Error(
            "NewThread must be used within NewThreadDraftProvider."
        );
    }

    const { generation, isCurrent } = draft;

    const handleCreated = React.useCallback(
        (id: string) => {
            if (
                normalizePathname(window.location.pathname) !==
                    normalizePathname(localizeHref("/c/new")) ||
                !isCurrent(generation)
            ) {
                return;
            }
            replace(localizeHref(`/c/${id}`));
            refresh();
        },
        [generation, isCurrent, localizeHref, refresh, replace]
    );

    return (
        <Thread
            initialMessages={[]}
            key={generation}
            onCreated={handleCreated}
            sources={[]}
            threadId={THREAD_NEW_ROUTE_ID}
        />
    );
}

interface ThreadProps {
    initialMessages: UIMessage[];
    onCreated?: (threadId: string) => void;
    sources: ThreadSource[];
    threadId: string;
}

export function Thread({
    initialMessages,
    onCreated,
    sources,
    threadId,
}: ThreadProps) {
    const gt = useGT();
    const router = useRouter();

    const createdThreadIdRef = React.useRef<string | null>(
        threadId === THREAD_NEW_ROUTE_ID ? null : threadId
    );
    const draftNavigationRevisionRef = React.useRef(0);

    const { error, messages, regenerate, sendMessage, status, stop } = useChat({
        id: threadId,
        messages: initialMessages,
        onData: (dataPart) => {
            if (
                threadId !== THREAD_NEW_ROUTE_ID ||
                dataPart.type !== "data-thread-id" ||
                typeof dataPart.data !== "string"
            ) {
                return;
            }
            createdThreadIdRef.current = dataPart.data;
        },
        onFinish: ({ isAbort, isDisconnect, isError, message }) => {
            if (isAbort || isDisconnect || isError) {
                return;
            }

            if (threadId === THREAD_NEW_ROUTE_ID) {
                const createdThreadId = createdThreadIdRef.current;
                if (
                    createdThreadId &&
                    draftNavigationRevisionRef.current ===
                        getThreadNavigationRevision()
                ) {
                    onCreated?.(createdThreadId);
                }
                return;
            }

            if (getMessageText(message).trim()) {
                router.refresh();
            }
        },
        transport: createThreadTransport(threadId, createdThreadIdRef),
    });
    const stickToBottomRef = React.useRef<StickToBottomActions>(null);

    const isBusy = status === "submitted" || status === "streaming";
    const lastMessage = messages.at(-1);
    const lastMessageText = lastMessage ? getMessageText(lastMessage) : "";
    const isAwaitingFirstToken =
        isBusy &&
        lastMessage?.role === "assistant" &&
        lastMessageText.length === 0;
    const lastMessageTools =
        lastMessage?.role === "assistant"
            ? getThreadToolActivities(lastMessage)
            : [];
    const hasActiveThreadTools = lastMessageTools.some((activity) =>
        isActiveThreadToolState(activity.state)
    );

    const handleSubmit = useStableCallback(
        (text: string, files: FileUIPart[]) => {
            stickToBottomRef.current?.scrollToBottom("auto");
            if (threadId === THREAD_NEW_ROUTE_ID) {
                draftNavigationRevisionRef.current =
                    getThreadNavigationRevision();
            }
            sendMessage({
                files,
                metadata: { createdAt: new Date().toISOString() },
                text,
            });
        }
    );

    const handleRetry = useStableCallback(() => {
        stickToBottomRef.current?.scrollToBottom("auto");
        if (threadId === THREAD_NEW_ROUTE_ID) {
            draftNavigationRevisionRef.current = getThreadNavigationRevision();
        }
        regenerate();
    });

    return (
        <StickToBottom actionsRef={stickToBottomRef} className="w-full flex-1">
            <div className="relative min-h-0 flex-1">
                <StickToBottomViewport>
                    <StickToBottomContent>
                        <ThreadListErrorBoundary threadId={threadId}>
                            <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-6">
                                {messages.length > 0 ? (
                                    messages.map((message, index) => (
                                        <ThreadMessage
                                            isStreaming={
                                                status === "streaming" &&
                                                index === messages.length - 1
                                            }
                                            key={message.id}
                                            message={message}
                                            sources={
                                                index === 0
                                                    ? sources
                                                    : undefined
                                            }
                                        />
                                    ))
                                ) : (
                                    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-center">
                                        <span className="bg-muted text-muted-foreground flex size-10 items-center justify-center rounded-2xl">
                                            <MessageCircle
                                                aria-hidden
                                                className="size-5"
                                            />
                                        </span>
                                        <p className="text-muted-foreground text-sm">
                                            <T>
                                                Ask a question, find something,
                                                or work through an idea with
                                                Cache.
                                            </T>
                                        </p>
                                    </div>
                                )}
                                {(status === "submitted" ||
                                    isAwaitingFirstToken) &&
                                !hasActiveThreadTools ? (
                                    <Thinking className="px-1 py-1">
                                        <ThinkingIndicator />
                                        <ThinkingValue>
                                            <T>Thinking</T>
                                        </ThinkingValue>
                                    </Thinking>
                                ) : null}
                            </div>
                        </ThreadListErrorBoundary>
                    </StickToBottomContent>
                </StickToBottomViewport>
                <StickToBottomButton aria-label={gt("Scroll to bottom")}>
                    <ArrowDown aria-hidden />
                </StickToBottomButton>
            </div>
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-6 pb-6">
                {error ? (
                    <Alert variant="error">
                        <AlertTitle>
                            <T>Request failed</T>
                        </AlertTitle>
                        <AlertDescription>
                            {error.name === INCOMPLETE_THREAD_STREAM_ERROR ? (
                                <T>
                                    The connection ended before the answer
                                    finished. If you asked it to change your
                                    Library, check there before retrying.
                                </T>
                            ) : (
                                getThreadErrorMessage(error)
                            )}
                        </AlertDescription>
                        <AlertAction>
                            <Button
                                onClick={handleRetry}
                                size="xs"
                                type="button"
                                variant="outline"
                            >
                                <RotateCcw aria-hidden />
                                <T>Retry</T>
                            </Button>
                        </AlertAction>
                    </Alert>
                ) : null}
                <Composer
                    allowAttachments
                    isBusy={isBusy}
                    onStop={stop}
                    onSubmit={handleSubmit}
                >
                    <ThreadComposerInput key={threadId} />
                </Composer>
            </div>
        </StickToBottom>
    );
}

interface ThreadMessageProps {
    isStreaming?: boolean;
    message: UIMessage;
    sources?: ThreadSource[];
}

export function ThreadMessage({
    isStreaming = false,
    message,
    sources,
}: ThreadMessageProps) {
    const gt = useGT();
    const [renderedAt] = React.useState(() => new Date());

    const text = getMessageText(message);
    const createdAt = getMessageCreatedAt(message) ?? renderedAt;
    const toolActivities = getThreadToolActivities(message);

    if (message.role === "user") {
        return (
            <div className="group flex flex-col items-end gap-2">
                {message.parts.some((part) => part.type === "file") ? (
                    <Attachments className="justify-end">
                        {message.parts.map((part, index) =>
                            part.type === "file" ? (
                                // biome-ignore lint/suspicious/noArrayIndexKey: Sent user message parts do not change order.
                                <li key={`${message.id}:${index}`}>
                                    <ComposerAttachmentChip
                                        attachment={{
                                            ...part,
                                            id: `${message.id}:${index}`,
                                        }}
                                    />
                                </li>
                            ) : null
                        )}
                    </Attachments>
                ) : null}
                {text ? (
                    <Bubble align="end" variant="muted">
                        <BubbleContent>
                            <Markdown math mode="static">
                                {text}
                            </Markdown>
                        </BubbleContent>
                    </Bubble>
                ) : null}
                <ThreadMessageTimestamp>{createdAt}</ThreadMessageTimestamp>
            </div>
        );
    }

    const displaySources = sources?.filter((source) => isHttpUrl(source.url));
    const hasText = text.length > 0;
    const hasSources = !!displaySources && displaySources.length > 0;

    if (!hasText && toolActivities.length === 0 && !hasSources) {
        return null;
    }

    return (
        <div className="group min-w-0">
            <AssistantMessageBody>
                {toolActivities.length > 0 ? (
                    <div className="flex flex-col gap-1">
                        {toolActivities.map((activity) => (
                            <ThreadToolRow
                                key={activity.key}
                                name={activity.name}
                                state={activity.state}
                            />
                        ))}
                    </div>
                ) : null}
                <Markdown
                    className="text-sm leading-relaxed"
                    isAnimating={isStreaming}
                    math
                    mode="streaming"
                >
                    {text}
                </Markdown>
                <AssistantMessageActions>
                    {hasSources ? (
                        <ThreadMessageSourcesList>
                            {displaySources?.map((source) => {
                                const key =
                                    source.type === "library_item"
                                        ? source.id
                                        : source.url;

                                return (
                                    <ThreadMessageSource
                                        key={`${source.type}:${key}`}
                                    >
                                        {source}
                                    </ThreadMessageSource>
                                );
                            })}
                        </ThreadMessageSourcesList>
                    ) : null}
                    {hasText ? (
                        <>
                            <CopyResponseButton value={text} />
                            <ReadAloudButton
                                getSpeechText={getMarkdownSpeechText}
                                label={gt("Read aloud response")}
                                value={text}
                            />
                        </>
                    ) : null}
                    <ThreadMessageTimestamp>{createdAt}</ThreadMessageTimestamp>
                </AssistantMessageActions>
            </AssistantMessageBody>
        </div>
    );
}

interface AssistantMessageBodyProps {
    children: React.ReactNode;
}

export function AssistantMessageBody({ children }: AssistantMessageBodyProps) {
    return <div className="flex min-w-0 flex-col gap-2">{children}</div>;
}

interface AssistantMessageActionsProps {
    children: React.ReactNode;
}

export function AssistantMessageActions({
    children,
}: AssistantMessageActionsProps) {
    return <div className="flex flex-wrap items-center gap-1">{children}</div>;
}

interface ThreadMessageTimestampProps {
    children: Date;
}

function ThreadMessageTimestamp({
    children: createdAt,
}: ThreadMessageTimestampProps) {
    const locale = useLocale();

    const createdAtMs = createdAt.getTime();
    const timestamp = useMessageTimestampStatus(createdAtMs);

    if (timestamp === "server") {
        return <span aria-hidden className="inline-block h-4" />;
    }

    const label = new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
    }).format(createdAtMs);

    const content = timestamp === "recent" ? <T>Just now</T> : label;

    return (
        <time
            className="text-muted-foreground/50 text-xs"
            dateTime={createdAt.toISOString()}
            title={label}
        >
            {content}
        </time>
    );
}

interface ThreadMessageSourcesListProps {
    children: React.ReactNode;
}

function ThreadMessageSourcesList({ children }: ThreadMessageSourcesListProps) {
    return (
        <CollapsibleListHorizontal maxVisible={2}>
            {children}
        </CollapsibleListHorizontal>
    );
}

interface ThreadMessageSourceProps {
    children: ThreadSource;
}

function ThreadMessageSource({ children: source }: ThreadMessageSourceProps) {
    const label = source.title?.trim() || source.url;

    return (
        <Badge
            className="max-w-48 justify-start"
            render={
                <a
                    href={normalizeURL(source.url)}
                    rel="noreferrer"
                    target="_blank"
                    title={label}
                />
            }
            variant="secondary"
        >
            <span className="min-w-0 truncate">{label}</span>
        </Badge>
    );
}

interface ThreadToolLabelProps {
    name: string;
}

function ThreadToolLabel({ name }: ThreadToolLabelProps) {
    switch (name) {
        case "getAutomationPayloadSummary":
            return <T>Run overview</T>;
        case "github_repo":
            return <T>GitHub repo</T>;
        case "listAutomationPayloadItems":
            return <T>Saved items</T>;
        case "search_library":
            return <T>Library search</T>;
        case "web_fetch":
            return <T>Web page</T>;
        case "web_search":
            return <T>Web search</T>;
        default:
            return <>{name}</>;
    }
}

interface ThreadToolRowProps {
    name: string;
    state: string;
}

function ThreadToolRow({ name, state }: ThreadToolRowProps) {
    if (isActiveThreadToolState(state)) {
        return (
            <Thinking className="text-xs">
                <ThinkingIndicator />
                <ThinkingValue>
                    <ThreadToolLabel name={name} />…
                </ThinkingValue>
            </Thinking>
        );
    }

    if (state === "output-error") {
        return (
            <div className="text-muted-foreground flex items-center gap-1.5 text-xs">
                <TriangleAlert
                    aria-hidden
                    className="text-destructive size-3.5"
                />
                <span className="flex items-baseline gap-1">
                    <ThreadToolLabel name={name} />
                    <T>failed</T>
                </span>
            </div>
        );
    }

    if (state === "output-denied") {
        return (
            <div className="text-muted-foreground flex items-center gap-1.5 text-xs">
                <ThreadToolLabel name={name} />
            </div>
        );
    }

    const ToolIcon = THREAD_TOOL_ICONS[name] ?? Wrench;

    return (
        <div className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <ToolIcon aria-hidden className="size-3.5" />
            <ThreadToolLabel name={name} />
        </div>
    );
}

function ThreadComposerInput() {
    const gt = useGT();
    const { submit } = useComposerContext();

    const handleKeyDown = useStableCallback(
        (event: BaseUIEvent<React.KeyboardEvent<HTMLInputElement>>) => {
            if (event.defaultPrevented) {
                return;
            }
            if (event.key === "Escape") {
                // In the absence of suggestions, Escape must not clear the draft.
                event.preventBaseUIHandler();
                return;
            }
            if (!isSubmitKey(event)) {
                return;
            }
            event.preventDefault();
            if (!event.repeat) {
                submit();
            }
        }
    );

    return (
        <ComposerInput
            onKeyDown={handleKeyDown}
            open={false}
            openOnInputClick={false}
            render={
                <Textarea
                    aria-label={gt("Chat message")}
                    className="block w-full text-base sm:text-sm"
                    enterKeyHint="send"
                    isUnstyled
                    placeholder={gt("Ask Cache")}
                    size="sm"
                    style={{ minHeight: "2rem" }}
                    textareaClassName="max-h-[min(30vh,600px)] overflow-y-auto overscroll-y-contain md:max-h-[min(40vh,600px)] pointer-coarse:max-h-[calc(4lh+0.75rem)] md:pointer-coarse:max-h-[calc(4lh+0.75rem)]"
                />
            }
        >
            <ComposerAttachments />
            <div className="flex items-center justify-between ps-2.5">
                <ComposerAttachButton />
                <div className="flex items-center gap-1 px-2.5 pt-1">
                    <ComposerSubmitButton />
                </div>
            </div>
        </ComposerInput>
    );
}

interface ThreadListErrorProps {
    threadId: string;
}

interface ThreadListErrorViewProps extends ThreadListErrorProps {
    error: unknown;
    retry: () => void;
}

function ThreadListErrorView({
    error,
    retry,
    threadId,
}: ThreadListErrorViewProps) {
    React.useEffect(() => {
        log.error("Thread message list failed to render", {
            error: error instanceof Error ? error.message : String(error),
            threadId,
        });
    }, [error, threadId]);

    return (
        <div className="mx-auto flex w-full max-w-3xl flex-col px-6 py-6">
            <Alert variant="error">
                <CircleAlert aria-hidden />
                <AlertTitle>
                    <T>Something went wrong</T>
                </AlertTitle>
                <AlertDescription>
                    <T>The conversation failed to render.</T>
                </AlertDescription>
                <AlertAction>
                    <Button
                        onClick={retry}
                        size="xs"
                        type="button"
                        variant="outline"
                    >
                        <T>Try again</T>
                    </Button>
                </AlertAction>
            </Alert>
        </div>
    );
}

function ThreadListError(
    { threadId }: ThreadListErrorProps,
    { error, retry }: ErrorInfo
) {
    return (
        <ThreadListErrorView error={error} retry={retry} threadId={threadId} />
    );
}

const ThreadListErrorBoundary = catchError(ThreadListError);
