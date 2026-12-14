"use client";

import { useChat } from "@ai-sdk/react";
import type {
    AutocompleteRootChangeEventDetails,
    BaseUIEvent,
} from "@base-ui/react";
import { useAnimationFrame } from "@base-ui/utils/useAnimationFrame";
import { useIsoLayoutEffect } from "@base-ui/utils/useIsoLayoutEffect";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { useTimeout } from "@base-ui/utils/useTimeout";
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
    Mic,
    RotateCcw,
    Search,
    Square,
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
    ReadAloudResponseButton,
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
import { ErrorMessage } from "@/components/ui/error-message";
import { Textarea } from "@/components/ui/textarea";
import {
    Thinking,
    ThinkingIndicator,
    ThinkingValue,
} from "@/components/ui/thinking";
import { ToBottomButton } from "@/components/ui/to-bottom-button";
import { getErrorMessage } from "@/lib/common/error";
import { isComposingEvent, isSubmitKey } from "@/lib/common/keyboard";
import { createLogger } from "@/lib/common/logs/console/logger";
import { isHttpUrl, normalizePathname, normalizeURL } from "@/lib/common/url";
import { AI_INPUT_MAX_LENGTH } from "@/lib/session/ai/constants";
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
const DICTATION_HOLD_MS = 550;
const DICTATION_FINALIZE_TIMEOUT_MS = 8000;
const WORD_JOIN_START_PATTERN = /^[\s,.;:!?%)\]}]/u;
const WORD_JOIN_END_PATTERN = /[\s¿¡([{]$/u;
const UNPAIRED_HIGH_SURROGATE_PATTERN = /[\uD800-\uDBFF]$/u;

const THREAD_TOOL_ICONS: Record<string, LucideIcon> = {
    getAutomationPayloadSummary: Search,
    github_repo: GitFork,
    listAutomationPayloadItems: Search,
    search_library: Search,
    web_fetch: Globe,
    web_search: Globe,
};

interface DictationResult {
    0: { transcript: string };
    isFinal: boolean;
}

interface DictationRecognition {
    abort: () => void;
    continuous: boolean;
    lang: string;
    onend: (() => void) | null;
    onerror: ((event: { error: string }) => void) | null;
    onresult: ((event: { results: ArrayLike<DictationResult> }) => void) | null;
    start: () => void;
    stop: () => void;
}

interface DictationDraft {
    edited: boolean;
    end: number;
    start: number;
    text: string;
}

interface DictationSession {
    awaitingComposition?: boolean;
    draft: DictationDraft;
    ended: boolean;
    navigationRevision: number;
    recognition: DictationRecognition;
    send: ((draft: string) => boolean) | null;
    timeout?: number;
    transcript: string;
}

interface DictationPress {
    id: number | string;
    startedAt: number;
    startedSession: boolean;
}

const log = createLogger("Threads");

function useThreadDictation(
    inputRef: React.RefObject<HTMLTextAreaElement | null>
) {
    const gt = useGT();
    const locale = useLocale();
    const {
        captureSubmission,
        input,
        isBusy,
        isPreparingFiles,
        onSubmitRequestRef,
        setInput,
    } = useComposerContext();
    const [phase, setPhase] = React.useState<
        "idle" | "listening" | "finishing"
    >("idle");
    const [error, setError] = React.useState<string | null>(null);
    const sessionRef = React.useRef<DictationSession | null>(null);
    const pressRef = React.useRef<DictationPress | null>(null);
    const permissionRef = React.useRef<object | null>(null);
    const compositionRef = React.useRef<"idle" | "active" | "settling">("idle");
    const compositionTimer = useTimeout();
    const pendingCaretRef = React.useRef<{
        caret: number;
        text: string;
    } | null>(null);

    useIsoLayoutEffect(() => {
        const pending = pendingCaretRef.current;
        pendingCaretRef.current = null;
        if (pending?.text === input) {
            inputRef.current?.setSelectionRange(pending.caret, pending.caret);
        }
    }, [input, inputRef]);

    const cancel = useStableCallback(() => {
        const session = sessionRef.current;
        sessionRef.current = null;
        pressRef.current = null;

        if (!session) {
            return false;
        }
        disposeDictation(session);
        setPhase("idle");
        return true;
    });

    const finish = useStableCallback(
        (session: DictationSession, allowSend = true) => {
            if (sessionRef.current !== session) {
                return;
            }

            if (session.navigationRevision !== getThreadNavigationRevision()) {
                cancel();
                return;
            }

            if (session.transcript && compositionRef.current !== "idle") {
                if (!session.awaitingComposition) {
                    session.awaitingComposition = true;
                    session.draft.edited = true;
                    session.send = null;
                    pressRef.current = null;
                    disposeDictation(session);
                    session.ended = true;
                    setPhase("finishing");
                }
                return;
            }

            sessionRef.current = null;
            pressRef.current = null;
            disposeDictation(session);
            setPhase("idle");

            if (!session.transcript) {
                if (allowSend && session.send) {
                    setError(
                        gt("No speech was detected. Your draft was kept.")
                    );
                }
                return;
            }

            const textarea = inputRef.current;
            const draft = textarea?.value ?? input;
            const insertion = insertDictation(
                session.draft,
                draft,
                textarea?.selectionEnd ?? draft.length,
                session.transcript
            );

            if (insertion.truncated) {
                setError(
                    gt("The message is too long to add all of the dictation.")
                );
            } else if (
                allowSend &&
                draft === input &&
                session.send?.(insertion.text)
            ) {
                return;
            }

            if (insertion.caret !== null) {
                if (insertion.text === draft && draft === input) {
                    textarea?.setSelectionRange(
                        insertion.caret,
                        insertion.caret
                    );
                } else {
                    pendingCaretRef.current = {
                        caret: insertion.caret,
                        text: insertion.text,
                    };
                    setInput(insertion.text);
                }
            }
        }
    );

    const start = () => {
        const recognitionWindow: Window & {
            SpeechRecognition?: new () => DictationRecognition;
            webkitSpeechRecognition?: new () => DictationRecognition;
        } = window;
        const Recognition =
            recognitionWindow.SpeechRecognition ??
            recognitionWindow.webkitSpeechRecognition;
        if (!Recognition) {
            setError(gt("Dictation isn’t supported by this browser."));
            return;
        }

        const recognition = new Recognition();
        const textarea = inputRef.current;
        const session: DictationSession = {
            draft: {
                edited: false,
                end: textarea?.selectionEnd ?? input.length,
                start: textarea?.selectionStart ?? input.length,
                text: input,
            },
            ended: false,
            navigationRevision: getThreadNavigationRevision(),
            recognition,
            send: null,
            transcript: "",
        };
        recognition.lang = locale;
        recognition.continuous = true;
        recognition.onresult = ({ results }) => {
            const transcript: string[] = [];
            for (const result of Array.from(results)) {
                if (result.isFinal) {
                    transcript.push(result[0].transcript.trim());
                }
            }
            session.transcript = transcript.filter(Boolean).join(" ");
        };
        recognition.onend = () => {
            session.ended = true;
            if (!pressRef.current?.startedSession) {
                finish(session);
            }
        };
        recognition.onerror = ({ error: reason }) => {
            if (sessionRef.current !== session) {
                return;
            }
            if (reason === "not-allowed" || reason === "service-not-allowed") {
                setError(
                    gt("Allow microphone access in your browser to dictate.")
                );
            } else if (reason === "no-speech" && session.send) {
                setError(gt("No speech was detected. Your draft was kept."));
            } else if (reason !== "aborted" && reason !== "no-speech") {
                setError(gt("Dictation stopped unexpectedly. Try again."));
            }
            finish(session, false);
        };

        sessionRef.current = session;
        setError(null);
        setPhase("listening");

        try {
            recognition.start();
        } catch {
            setError(gt("Could not start dictation. Try again."));
            finish(session, false);
        }
    };

    const stop = useStableCallback(
        (session: DictationSession, send: boolean) => {
            if (session.awaitingComposition) {
                return;
            }
            if (send) {
                const draft = inputRef.current?.value ?? input;
                session.send =
                    compositionRef.current === "idle" && draft === input
                        ? captureSubmission()
                        : null;
            }
            if (session.ended) {
                finish(session);
                return;
            }
            if (session.timeout !== undefined) {
                return;
            }

            setPhase("finishing");
            session.timeout = window.setTimeout(() => {
                setError(gt("Dictation took too long to finish. Try again."));
                finish(session, false);
            }, DICTATION_FINALIZE_TIMEOUT_MS);
            try {
                session.recognition.stop();
            } catch {
                setError(gt("Dictation stopped unexpectedly. Try again."));
                finish(session, false);
            }
        }
    );

    useIsoLayoutEffect(() => {
        const session = sessionRef.current;
        if (isBusy && session) {
            pressRef.current = null;
            session.send = null;
            stop(session, false);
        }
    }, [isBusy, stop]);

    const requestSend = useStableCallback(() => {
        const session = sessionRef.current;
        if (!session) {
            return false;
        }
        pressRef.current = null;
        stop(session, true);
        return true;
    });

    useIsoLayoutEffect(() => {
        onSubmitRequestRef.current = requestSend;
        return () => {
            if (onSubmitRequestRef.current === requestSend) {
                onSubmitRequestRef.current = null;
            }
            compositionTimer.clear();
            compositionRef.current = "idle";
            permissionRef.current = null;
            pendingCaretRef.current = null;
            cancel();
        };
    }, [cancel, compositionTimer, onSubmitRequestRef, requestSend]);

    React.useEffect(() => {
        const form = inputRef.current?.form;
        if (phase === "idle" || !form) {
            return;
        }
        const { ownerDocument } = form;
        const handleEscape = (event: KeyboardEvent) => {
            if (
                event.key !== "Escape" ||
                event.defaultPrevented ||
                isComposingEvent(event) ||
                !(event.target instanceof Node) ||
                !form.contains(event.target) ||
                !sessionRef.current
            ) {
                return;
            }
            event.preventDefault();
            cancel();
        };

        ownerDocument.addEventListener("keydown", handleEscape);

        return () => ownerDocument.removeEventListener("keydown", handleEscape);
    }, [cancel, inputRef, phase]);

    const handleCompositionStart = useStableCallback(() => {
        compositionTimer.clear();
        compositionRef.current = "active";
        const session = sessionRef.current;
        if (session) {
            session.send = null;
        }
    });

    const handleCompositionEnd = useStableCallback(() => {
        compositionRef.current = "settling";
        compositionTimer.start(0, () => {
            compositionRef.current = "idle";
            const session = sessionRef.current;
            if (session?.awaitingComposition) {
                finish(session, false);
            }
        });
    });

    const handleDraftChange = useStableCallback(
        (next: string, details: AutocompleteRootChangeEventDetails) => {
            const session = sessionRef.current;
            if (session && !details.isCanceled && next !== input) {
                session.draft.edited = true;
            }
        }
    );

    const press = (id: number | string) => {
        if (
            isBusy ||
            (isPreparingFiles && !sessionRef.current) ||
            permissionRef.current ||
            pressRef.current ||
            phase === "finishing"
        ) {
            return false;
        }

        const startedSession = !sessionRef.current;
        pressRef.current = { id, startedAt: performance.now(), startedSession };
        if (startedSession) {
            start();
        }
        return true;
    };

    const release = (id: number | string, canceled = false) => {
        const gesture = pressRef.current;
        if (gesture?.id !== id) {
            return;
        }
        pressRef.current = null;

        const session = sessionRef.current;
        if (!session) {
            return;
        }
        if (canceled) {
            if (gesture.startedSession) {
                cancel();
            }
            return;
        }

        const shouldSend =
            gesture.startedSession &&
            performance.now() - gesture.startedAt >= DICTATION_HOLD_MS;
        if (!gesture.startedSession || shouldSend) {
            stop(session, shouldSend);
        } else if (session.ended) {
            finish(session);
        }
    };

    const toggle = () => {
        if (
            isBusy ||
            (isPreparingFiles && !sessionRef.current) ||
            permissionRef.current ||
            pressRef.current ||
            phase === "finishing"
        ) {
            return;
        }
        const session = sessionRef.current;
        if (session) {
            stop(session, false);
        } else {
            start();
        }
    };

    const requestPermission = async () => {
        if (permissionRef.current || sessionRef.current || isBusy) {
            return;
        }
        const request = {};
        permissionRef.current = request;
        setError(null);

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: true,
            });
            for (const track of stream.getTracks()) {
                track.stop();
            }
        } catch {
            if (permissionRef.current === request) {
                setError(
                    gt(
                        "Microphone access is unavailable. Check your browser settings."
                    )
                );
            }
        } finally {
            if (permissionRef.current === request) {
                permissionRef.current = null;
            }
        }
    };

    return {
        cancel,
        error,
        handleCompositionEnd,
        handleCompositionStart,
        handleDraftChange,
        phase,
        press,
        release,
        requestPermission,
        toggle,
    };
}

function insertDictation(
    draft: DictationDraft,
    input: string,
    currentCaret: number,
    transcript: string
) {
    const unchanged = !draft.edited && input === draft.text;
    const start = unchanged ? draft.start : currentCaret;
    const end = unchanged ? draft.end : start;
    const left = input.slice(0, start);
    const right = input.slice(end);
    const before =
        left &&
        !WORD_JOIN_END_PATTERN.test(left) &&
        !WORD_JOIN_START_PATTERN.test(transcript)
            ? " "
            : "";
    const available =
        AI_INPUT_MAX_LENGTH - left.length - right.length - before.length;
    const clip = (limit: number) =>
        transcript
            .slice(0, Math.max(0, limit))
            .replace(UNPAIRED_HIGH_SURROGATE_PATTERN, "")
            .trimEnd();
    const getAfterSpace = (text: string) =>
        right &&
        !WORD_JOIN_END_PATTERN.test(text) &&
        !WORD_JOIN_START_PATTERN.test(right)
            ? " "
            : "";

    let spoken = clip(available);
    let after = getAfterSpace(spoken);

    if (spoken.length + after.length > available) {
        spoken = clip(available - after.length);
        after = getAfterSpace(spoken);
    }
    if (!spoken) {
        return { caret: null, text: input, truncated: true };
    }

    return {
        caret: left.length + before.length + spoken.length,
        text: `${left}${before}${spoken}${after}${right}`,
        truncated: spoken.length < transcript.length,
    };
}

function disposeDictation(session: DictationSession) {
    window.clearTimeout(session.timeout);
    const { recognition } = session;
    recognition.onend = null;
    recognition.onerror = null;
    recognition.onresult = null;
    if (!session.ended) {
        recognition.abort();
    }
}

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
    const animationFrame = useAnimationFrame();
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
    const scrollViewportRef = React.useRef<HTMLDivElement | null>(null);
    const shouldStickRef = React.useRef(true);

    const isBusy = status === "submitted" || status === "streaming";
    const lastMessage = messages.at(-1);
    const lastMessageId = lastMessage?.id;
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
    const lastMessageToolCount = lastMessageTools.length;

    // biome-ignore lint/correctness/useExhaustiveDependencies: streamed text and tool updates must trigger the effect so the viewport follows each new chunk; the effect only reads refs.
    React.useEffect(() => {
        if (!shouldStickRef.current) {
            return;
        }
        animationFrame.request(() => {
            const viewport = scrollViewportRef.current;
            if (viewport && shouldStickRef.current) {
                viewport.scrollTop = viewport.scrollHeight;
            }
        });
        return animationFrame.cancel;
    }, [
        animationFrame,
        hasActiveThreadTools,
        lastMessageId,
        lastMessageText,
        lastMessageToolCount,
        status,
    ]);

    const handleStickChange = useStableCallback((shouldStick: boolean) => {
        shouldStickRef.current = shouldStick;
    });

    const handleSubmit = useStableCallback(
        (text: string, files: FileUIPart[]) => {
            shouldStickRef.current = true;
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
        shouldStickRef.current = true;
        if (threadId === THREAD_NEW_ROUTE_ID) {
            draftNavigationRevisionRef.current = getThreadNavigationRevision();
        }
        regenerate();
    });

    return (
        <div className="flex min-h-0 w-full flex-1 flex-col">
            <div className="relative min-h-0 flex-1">
                <div
                    className="h-full min-h-0 overflow-y-auto overscroll-contain"
                    ref={scrollViewportRef}
                >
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
                                            index === 0 ? sources : undefined
                                        }
                                    />
                                ))
                            ) : (
                                <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-center">
                                    <span className="bg-muted text-muted-foreground flex size-10 items-center justify-center rounded-2xl">
                                        <MessageCircle
                                            aria-hidden
                                            className="size-5"
                                            focusable="false"
                                        />
                                    </span>
                                    <p className="text-muted-foreground text-sm">
                                        <T>
                                            Ask a question, find something, or
                                            work through an idea with Cache.
                                        </T>
                                    </p>
                                </div>
                            )}
                            {(status === "submitted" || isAwaitingFirstToken) &&
                            !hasActiveThreadTools ? (
                                <Thinking className="px-1 py-1">
                                    <ThinkingIndicator />
                                    <ThinkingValue>
                                        <T>Thinking…</T>
                                    </ThinkingValue>
                                </Thinking>
                            ) : null}
                        </div>
                    </ThreadListErrorBoundary>
                </div>
                <ToBottomButton
                    aria-label={gt("Scroll to bottom")}
                    onStickChange={handleStickChange}
                    viewportRef={scrollViewportRef}
                >
                    <ArrowDown aria-hidden focusable="false" />
                </ToBottomButton>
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
                                <RotateCcw aria-hidden focusable="false" />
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
        </div>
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
                            <ReadAloudResponseButton value={text} />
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
                    focusable="false"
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
            <ToolIcon aria-hidden className="size-3.5" focusable="false" />
            <ThreadToolLabel name={name} />
        </div>
    );
}

function ThreadComposerInput() {
    const gt = useGT();
    const { submit } = useComposerContext();
    const inputRef = React.useRef<HTMLTextAreaElement>(null);
    const dictation = useThreadDictation(inputRef);

    const {
        cancel: cancelDictation,
        handleCompositionEnd,
        handleCompositionStart,
        handleDraftChange,
        phase,
    } = dictation;

    const handleKeyDown = useStableCallback(
        (event: BaseUIEvent<React.KeyboardEvent<HTMLInputElement>>) => {
            if (event.defaultPrevented) {
                return;
            }
            if (event.key === "Escape") {
                // In the absence of suggestions, Escape must not clear the draft.
                event.preventBaseUIHandler();
                if (!isComposingEvent(event) && cancelDictation()) {
                    event.preventDefault();
                }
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
            onValueChange={handleDraftChange}
            open={false}
            openOnInputClick={false}
            render={
                <Textarea
                    aria-label={gt("Chat message")}
                    className="block w-full text-base sm:text-sm"
                    enterKeyHint="send"
                    isUnstyled
                    onCompositionEnd={handleCompositionEnd}
                    onCompositionStart={handleCompositionStart}
                    placeholder={gt("Ask Cache")}
                    ref={inputRef}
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
                    <ThreadComposerDictateButton dictation={dictation} />
                    <ComposerSubmitButton acceptsDictation={phase !== "idle"} />
                </div>
            </div>
        </ComposerInput>
    );
}

interface ThreadComposerDictateButtonProps {
    dictation: ReturnType<typeof useThreadDictation>;
}

function ThreadComposerDictateButton({
    dictation,
}: ThreadComposerDictateButtonProps) {
    const gt = useGT();
    const { isBusy, isPreparingFiles } = useComposerContext();
    const { error, phase, press, release, requestPermission, toggle } =
        dictation;
    const isListening = phase === "listening";
    const isFinishing = phase === "finishing";
    const permissionAskedRef = React.useRef(false);
    const title = gt(
        "Press to dictate. Hold to dictate and send. Control-click to request microphone access."
    );

    const handleBlur = useStableCallback(() => {
        release("Enter", true);
        release(" ", true);
    });

    const requestClickPermission = () => {
        if (!permissionAskedRef.current) {
            permissionAskedRef.current = true;
            requestPermission();
        }
    };

    const handleClick = useStableCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            if (event.ctrlKey) {
                requestClickPermission();
            } else if (event.detail === 0) {
                toggle();
            }
        }
    );

    const handleContextMenu = useStableCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            if (event.ctrlKey) {
                event.preventDefault();
                requestClickPermission();
            } else if (
                "pointerType" in event.nativeEvent &&
                event.nativeEvent.pointerType === "touch"
            ) {
                event.preventDefault();
            }
        }
    );

    const handleKeyDown = useStableCallback(
        (event: React.KeyboardEvent<HTMLButtonElement>) => {
            if (
                isComposingEvent(event) ||
                (event.key !== "Enter" && event.key !== " ")
            ) {
                return;
            }
            event.preventDefault();
            if (event.repeat) {
                return;
            }
            if (event.ctrlKey) {
                requestPermission();
            } else {
                press(event.key);
            }
        }
    );

    const handleKeyUp = useStableCallback(
        (event: React.KeyboardEvent<HTMLButtonElement>) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                release(event.key);
            }
        }
    );

    const handlePointerCancel = useStableCallback(
        (event: React.PointerEvent<HTMLButtonElement>) =>
            release(event.pointerId, true)
    );

    const handlePointerDown = useStableCallback(
        (event: React.PointerEvent<HTMLButtonElement>) => {
            if (!event.isPrimary) {
                return;
            }

            permissionAskedRef.current = false;
            if (event.ctrlKey && (event.button === 0 || event.button === 2)) {
                requestClickPermission();
                return;
            }
            if (event.button === 0 && press(event.pointerId)) {
                event.currentTarget.setPointerCapture(event.pointerId);
            }
        }
    );

    const handlePointerUp = useStableCallback(
        (event: React.PointerEvent<HTMLButtonElement>) => {
            const { clientX, clientY, currentTarget, pointerId } = event;
            const target = currentTarget.ownerDocument.elementFromPoint(
                clientX,
                clientY
            );
            release(pointerId, !currentTarget.contains(target));
        }
    );

    return (
        <div className="relative flex items-center">
            <Button
                aria-disabled={isFinishing || undefined}
                aria-label={isListening ? gt("Stop dictation") : title}
                aria-pressed={isListening}
                className="touch-none rounded-full [-webkit-touch-callout:none]"
                disabled={isBusy || (isPreparingFiles && phase === "idle")}
                onBlur={handleBlur}
                onClick={handleClick}
                onContextMenu={handleContextMenu}
                onKeyDown={handleKeyDown}
                onKeyUp={handleKeyUp}
                onLostPointerCapture={handlePointerCancel}
                onPointerCancel={handlePointerCancel}
                onPointerDown={handlePointerDown}
                onPointerUp={handlePointerUp}
                size="icon-sm"
                title={title}
                type="button"
                variant={isListening ? "destructive" : "secondary"}
            >
                {isListening ? (
                    <Square aria-hidden className="size-3 fill-current" />
                ) : (
                    <Mic aria-hidden className="size-4" />
                )}
            </Button>
            <span className="sr-only" role="status">
                {isFinishing && <T>Finishing dictation</T>}
                {isListening && <T>Listening</T>}
            </span>
            <ErrorMessage className="bg-popover absolute right-0 bottom-full z-10 mb-2 w-max max-w-48 rounded-md px-2 py-1 shadow-sm">
                {error}
            </ErrorMessage>
        </div>
    );
}

interface ThreadListErrorProps {
    threadId: string;
}

function ThreadListError(
    { threadId }: ThreadListErrorProps,
    { error, retry }: ErrorInfo
) {
    // biome-ignore lint/correctness/useHookAtTopLevel: catchError fallbacks take (props, info), so the rule misreads this component
    React.useEffect(() => {
        log.error("Thread message list failed to render", {
            error: error instanceof Error ? error.message : String(error),
            threadId,
        });
    }, [error, threadId]);

    return (
        <div className="mx-auto flex w-full max-w-3xl flex-col px-6 py-6">
            <Alert variant="error">
                <CircleAlert aria-hidden focusable="false" />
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

const ThreadListErrorBoundary = catchError(ThreadListError);
