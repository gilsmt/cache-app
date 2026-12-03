import "server-only";

import type { UIMessage } from "ai";
import { createLogger } from "@/lib/common/logs/console/logger";
import { normalizeWhitespace, truncateText } from "@/lib/common/string";
import { prisma } from "@/prisma";
import type { Prisma } from "@/prisma/client/client";
import { AutomationRunStatus, ChatMessageRole } from "@/prisma/client/enums";
import type { ThreadAttachment } from "./attachments";
import { ThreadAttachmentsSchema } from "./attachments";
import {
    THREAD_LIST_MAX_ITEMS,
    THREAD_STANDALONE_MARKDOWN_MAX_LENGTH,
    THREAD_STANDALONE_PROMPT_MAX_LENGTH,
    THREAD_TITLE_MAX_LENGTH,
    THREAD_TURN_LEASE_DURATION_MS,
} from "./constants";
import { ThreadError } from "./error";
import type { ThreadSource } from "./sources";
import { parseThreadSources } from "./sources";

const log = createLogger("threads:service");

const THREAD_LIST_PREVIEW_MAX_LENGTH = 240;

const THREAD_LIST_SELECT = {
    archivedAt: true,
    automationRun: {
        select: { automation: { select: { title: true } } },
    },
    id: true,
    messages: {
        orderBy: { sequence: "asc" },
        select: { content: true, role: true },
        take: 1,
    },
    title: true,
    updatedAt: true,
} satisfies Prisma.ChatSelect;

const THREAD_RUN_CONTEXT_SELECT = {
    automationRun: {
        select: {
            automation: {
                select: { id: true, title: true },
            },
            createdAt: true,
            errorMessage: true,
            id: true,
            promptSnapshot: true,
            scheduledForUtc: true,
            sources: true,
            status: true,
            summaryMarkdown: true,
        },
    },
    automationRunId: true,
    id: true,
} satisfies Prisma.ChatSelect;

type ThreadListRecord = Prisma.ChatGetPayload<{
    select: typeof THREAD_LIST_SELECT;
}>;

type ThreadRunContextRecord = Prisma.ChatGetPayload<{
    select: typeof THREAD_RUN_CONTEXT_SELECT;
}>;

export interface ThreadListItem {
    id: string;
    isArchived: boolean;
    preview: ThreadListPreview;
    title: string;
    updatedAt: Date;
}

type ThreadListPreview =
    | { automationTitle: string; kind: "automation"; text: string }
    | { kind: "prompt"; text: string }
    | { kind: "response"; text: string };

export interface ThreadMessageItem {
    attachments: ThreadAttachment[];
    content: string;
    createdAt: Date;
    id: string;
    role: ChatMessageRole;
}

export interface ThreadRunContext {
    automationId: string;
    automationTitle: string;
    createdAt: Date;
    errorMessage: string | null;
    promptSnapshot: string;
    runId: string;
    scheduledForUtc: Date;
    sources: ThreadSource[];
    status: AutomationRunStatus;
    summaryMarkdown: string | null;
}

export interface ThreadFollowupContext {
    automationRunId: string | null;
    id: string;
    run: ThreadRunContext | null;
}

export interface ThreadDetail extends ThreadFollowupContext {
    createdAt: Date;
    messages: ThreadMessageItem[];
    title: string;
    updatedAt: Date;
}

export async function listThreads(args: {
    userId: string;
}): Promise<ThreadListItem[]> {
    const [active, archived] = await Promise.all([
        prisma.chat.findMany({
            orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
            select: THREAD_LIST_SELECT,
            take: THREAD_LIST_MAX_ITEMS,
            where: { archivedAt: null, userId: args.userId },
        }),
        prisma.chat.findMany({
            orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
            select: THREAD_LIST_SELECT,
            take: THREAD_LIST_MAX_ITEMS,
            where: { archivedAt: { not: null }, userId: args.userId },
        }),
    ]);

    const threads = [...active, ...archived].sort(compareThreadRecords);

    return threads.map(toThreadListItem);
}

function compareThreadRecords(
    a: ThreadListRecord,
    b: ThreadListRecord
): number {
    const byUpdatedAt = b.updatedAt.getTime() - a.updatedAt.getTime();
    if (byUpdatedAt !== 0) {
        return byUpdatedAt;
    }
    if (a.id === b.id) {
        return 0;
    }
    return a.id < b.id ? 1 : -1;
}

function toThreadListItem(thread: ThreadListRecord): ThreadListItem {
    return {
        id: thread.id,
        isArchived: thread.archivedAt !== null,
        preview: getThreadListPreview(thread),
        title: thread.title,
        updatedAt: thread.updatedAt,
    };
}

function getThreadListPreview(thread: ThreadListRecord): ThreadListPreview {
    const firstMessage = thread.messages[0];
    if (thread.automationRun) {
        return {
            automationTitle: thread.automationRun.automation.title,
            kind: "automation",
            text: getThreadListPreviewText(firstMessage?.content ?? ""),
        };
    }

    if (firstMessage?.role === ChatMessageRole.user) {
        return {
            kind: "prompt",
            text: getThreadListPreviewText(firstMessage.content),
        };
    }

    return {
        kind: "response",
        text: getThreadListPreviewText(firstMessage?.content ?? ""),
    };
}

function getThreadListPreviewText(content: string): string {
    return truncateText(
        normalizeWhitespace(content),
        THREAD_LIST_PREVIEW_MAX_LENGTH
    );
}

export async function getThreadTitle(args: {
    threadId: string;
    userId: string;
}): Promise<{ id: string; title: string }> {
    const thread = await prisma.chat.findFirst({
        select: { id: true, title: true },
        where: { id: args.threadId, userId: args.userId },
    });

    if (!thread) {
        throw new ThreadError({
            code: "not_found",
            message: "That chat is no longer available.",
            operation: "getThreadTitle",
        });
    }

    return thread;
}

export async function getThreadForFollowup(args: {
    threadId: string;
    userId: string;
}): Promise<ThreadFollowupContext> {
    const thread = await prisma.chat.findFirst({
        select: THREAD_RUN_CONTEXT_SELECT,
        where: { id: args.threadId, userId: args.userId },
    });

    if (!thread) {
        throw new ThreadError({
            code: "not_found",
            message: "That chat is no longer available.",
            operation: "getThreadForFollowup",
        });
    }

    return toThreadFollowupContext(thread);
}

export async function getThread(args: {
    threadId: string;
    userId: string;
}): Promise<ThreadDetail> {
    const thread = await prisma.chat.findFirst({
        select: {
            ...THREAD_RUN_CONTEXT_SELECT,
            createdAt: true,
            messages: {
                orderBy: { sequence: "asc" },
                select: {
                    attachments: true,
                    content: true,
                    createdAt: true,
                    id: true,
                    role: true,
                },
            },
            title: true,
            updatedAt: true,
        },
        where: { id: args.threadId, userId: args.userId },
    });

    if (!thread) {
        throw new ThreadError({
            code: "not_found",
            message: "That chat is no longer available.",
            operation: "getThread",
        });
    }

    return {
        ...toThreadFollowupContext(thread),
        createdAt: thread.createdAt,
        messages: thread.messages.map(parseThreadMessage),
        title: thread.title,
        updatedAt: thread.updatedAt,
    };
}

function toThreadFollowupContext(
    thread: ThreadRunContextRecord
): ThreadFollowupContext {
    const run = thread.automationRun;

    return {
        automationRunId: run?.id ?? null,
        id: thread.id,
        run: run
            ? {
                  automationId: run.automation.id,
                  automationTitle: run.automation.title,
                  createdAt: run.createdAt,
                  errorMessage: run.errorMessage,
                  promptSnapshot: run.promptSnapshot,
                  runId: run.id,
                  scheduledForUtc: run.scheduledForUtc,
                  sources: parseSources(run.sources, run.id),
                  status: run.status,
                  summaryMarkdown: run.summaryMarkdown,
              }
            : null,
    };
}

export async function setThreadArchived(args: {
    isArchived: boolean;
    threadId: string;
    userId: string;
}): Promise<void> {
    const result = await prisma.chat.updateMany({
        data: { archivedAt: args.isArchived ? new Date() : null },
        where: {
            id: args.threadId,
            userId: args.userId,
        },
    });

    if (result.count === 1) {
        return;
    }

    throw new ThreadError({
        code: "not_found",
        message: "That chat is no longer available.",
        operation: "setThreadArchived",
    });
}

export async function deleteThread(args: {
    threadId: string;
    userId: string;
}): Promise<void> {
    const result = await prisma.chat.deleteMany({
        where: {
            id: args.threadId,
            userId: args.userId,
        },
    });

    if (result.count === 1) {
        return;
    }

    throw new ThreadError({
        code: "not_found",
        message: "That chat is no longer available.",
        operation: "deleteThread",
    });
}

export async function createThreadForAutomationRun(args: {
    runId: string;
    tx: Pick<Prisma.TransactionClient, "automationRun" | "chat">;
    userId: string;
}): Promise<{ id: string }> {
    const run = await args.tx.automationRun.findFirst({
        include: {
            automation: {
                select: { title: true },
            },
        },
        where: { id: args.runId, userId: args.userId },
    });

    if (!run) {
        throw new ThreadError({
            code: "not_found",
            message: "That automation run is no longer available.",
            operation: "createThreadForAutomationRun",
        });
    }

    const openingMessage = getRunOpeningMessage(run);
    if (!openingMessage) {
        throw new ThreadError({
            code: "invalid_run_state",
            message: "Wait until the run finishes before opening its chat.",
            operation: "createThreadForAutomationRun",
        });
    }

    return await args.tx.chat.upsert({
        create: {
            automationRunId: run.id,
            messages: {
                create: {
                    content: openingMessage,
                    role: ChatMessageRole.assistant,
                },
            },
            title: run.automation.title,
            userId: args.userId,
        },
        select: { id: true },
        update: {},
        where: { automationRunId: run.id },
    });
}

export async function createStandaloneThread(args: {
    markdown: string;
    prompt: string;
    userId: string;
}): Promise<{ id: string }> {
    const prompt = args.prompt.trim();
    if (prompt.length === 0) {
        throw new ThreadError({
            code: "invalid_input",
            message: "Enter a valid prompt to continue in chat.",
            operation: "createStandaloneThread",
        });
    }
    if (prompt.length > THREAD_STANDALONE_PROMPT_MAX_LENGTH) {
        throw new ThreadError({
            code: "invalid_input",
            message: "This prompt is too long to continue in chat.",
            operation: "createStandaloneThread",
        });
    }

    const markdown = args.markdown.trim();
    if (markdown.length === 0) {
        throw new ThreadError({
            code: "invalid_input",
            message: "There is no assistant answer to continue.",
            operation: "createStandaloneThread",
        });
    }
    if (markdown.length > THREAD_STANDALONE_MARKDOWN_MAX_LENGTH) {
        throw new ThreadError({
            code: "invalid_input",
            message: "This answer is too long to continue in chat.",
            operation: "createStandaloneThread",
        });
    }

    const thread = await prisma.chat.create({
        data: {
            messages: {
                create: [
                    { content: prompt, role: ChatMessageRole.user },
                    { content: markdown, role: ChatMessageRole.assistant },
                ],
            },
            title: buildThreadTitle(prompt),
            userId: args.userId,
        },
        select: { id: true },
    });

    return thread;
}

function buildThreadTitle(prompt: string): string {
    const title = truncateText(
        normalizeWhitespace(prompt),
        THREAD_TITLE_MAX_LENGTH
    );
    return title.length > 0 ? title : "Assistant chat";
}

async function findThreadForMessage(
    client: Pick<Prisma.TransactionClient, "chatMessage">,
    args: { messageId: string; userId: string }
) {
    const existingMessage = await client.chatMessage.findFirst({
        select: {
            chat: {
                select: { id: true, pendingMessageId: true },
            },
        },
        where: {
            chat: { is: { automationRunId: null, userId: args.userId } },
            id: args.messageId,
        },
    });

    return existingMessage?.chat ?? null;
}

export async function getThreadIdForMessage(args: {
    messageId: string;
    userId: string;
}): Promise<string | null> {
    const thread = await findThreadForMessage(prisma, args);
    return thread?.id ?? null;
}

export async function startThreadTurn(
    args: {
        message: {
            attachments: ThreadAttachment[];
            content: string;
            id: string;
        };
        now?: Date;
        userId: string;
    } & ({ threadId: string } | { title: string })
): Promise<
    | {
          assistantMessage: ThreadMessageItem;
          status: "completed";
          threadId: string;
      }
    | { messages: ThreadMessageItem[]; status: "started"; threadId: string }
> {
    const now = args.now ?? new Date();
    const leaseExpiresAt = new Date(
        now.getTime() + THREAD_TURN_LEASE_DURATION_MS
    );

    return await prisma.$transaction(async (tx) => {
        let thread =
            "threadId" in args
                ? await tx.chat.findFirst({
                      select: { id: true, pendingMessageId: true },
                      where: { id: args.threadId, userId: args.userId },
                  })
                : null;
        if (!("threadId" in args)) {
            const existingThread = await findThreadForMessage(tx, {
                messageId: args.message.id,
                userId: args.userId,
            });
            thread =
                existingThread ??
                (await tx.chat.create({
                    data: {
                        title: buildThreadTitle(args.title),
                        userId: args.userId,
                    },
                    select: { id: true, pendingMessageId: true },
                }));
        }

        if (!thread) {
            throw new ThreadError({
                code: "not_found",
                message: "That chat is no longer available.",
                operation: "startThreadTurn",
            });
        }

        const previousPendingId = thread.pendingMessageId;

        const claimed = await tx.chat.updateMany({
            data: {
                pendingExpiresAt: leaseExpiresAt,
                pendingMessageId: args.message.id,
            },
            where: {
                id: thread.id,
                OR: [
                    { pendingMessageId: null },
                    { pendingExpiresAt: null },
                    { pendingExpiresAt: { lte: now } },
                ],
                userId: args.userId,
            },
        });
        if (claimed.count !== 1) {
            const stillExists = await tx.chat.findFirst({
                select: { id: true },
                where: { id: thread.id, userId: args.userId },
            });
            if (!stillExists) {
                throw new ThreadError({
                    code: "not_found",
                    message: "That chat is no longer available.",
                    operation: "startThreadTurn",
                });
            }
            throw new ThreadError({
                code: "turn_in_progress",
                message:
                    "Wait for the current answer before sending another message.",
                operation: "startThreadTurn",
                threadId: thread.id,
            });
        }

        const history = await tx.chatMessage.findMany({
            orderBy: { sequence: "asc" },
            select: {
                attachments: true,
                content: true,
                createdAt: true,
                id: true,
                role: true,
            },
            where: { chatId: thread.id },
        });

        const messages = history.map(parseThreadMessage);
        const trailing = messages.at(-1);
        const orphaned =
            previousPendingId &&
            previousPendingId !== args.message.id &&
            trailing?.role === ChatMessageRole.user &&
            trailing.id === previousPendingId
                ? trailing
                : null;
        if (orphaned) {
            await tx.chatMessage.deleteMany({
                where: { chatId: thread.id, id: orphaned.id },
            });
        }

        const saved = orphaned
            ? messages.filter((message) => message.id !== orphaned.id)
            : messages;
        const retriedIndex = saved.findIndex(
            (message) => message.id === args.message.id
        );
        if (retriedIndex !== -1) {
            const retried = saved[retriedIndex];
            if (retried.role !== ChatMessageRole.user) {
                throw new ThreadError({
                    code: "invalid_input",
                    message: "This message has already been answered.",
                    operation: "startThreadTurn",
                    threadId: thread.id,
                });
            }
            if (
                retried.content !== args.message.content ||
                retried.attachments.length !==
                    args.message.attachments.length ||
                retried.attachments.some((attachment, index) => {
                    const incoming = args.message.attachments[index];
                    return (
                        attachment.filename !== incoming.filename ||
                        attachment.mediaType !== incoming.mediaType ||
                        attachment.url !== incoming.url
                    );
                })
            ) {
                throw new ThreadError({
                    code: "invalid_input",
                    message:
                        "This message differs from the saved version. Send it as a new message.",
                    operation: "startThreadTurn",
                    threadId: thread.id,
                });
            }
            if (retriedIndex !== saved.length - 1) {
                const assistantMessage = saved[retriedIndex + 1];
                if (assistantMessage?.role !== ChatMessageRole.assistant) {
                    throw new ThreadError({
                        code: "invalid_input",
                        message: "This message has already been answered.",
                        operation: "startThreadTurn",
                        threadId: thread.id,
                    });
                }
                await tx.chat.update({
                    data: {
                        pendingExpiresAt: null,
                        pendingMessageId: null,
                    },
                    where: { id: thread.id, userId: args.userId },
                });
                return {
                    assistantMessage,
                    status: "completed",
                    threadId: thread.id,
                };
            }
            // Idempotent retry: the turn is already saved (e.g. after a
            // mid-stream failure released the claim). Reuse the trailing
            // user row instead of creating a duplicate.
            return {
                messages: saved.slice(0, retriedIndex + 1),
                status: "started",
                threadId: thread.id,
            };
        }

        await tx.chatMessage.create({
            data: {
                attachments: args.message.attachments,
                chatId: thread.id,
                content: args.message.content,
                id: args.message.id,
                role: ChatMessageRole.user,
            },
        });

        return {
            messages: [
                ...saved,
                {
                    attachments: args.message.attachments,
                    content: args.message.content,
                    createdAt: now,
                    id: args.message.id,
                    role: ChatMessageRole.user,
                },
            ],
            status: "started",
            threadId: thread.id,
        };
    });
}

export async function completeThreadTurn(args: {
    assistantMessage: { content: string; id: string };
    now?: Date;
    threadId: string;
    userId: string;
    userMessageId: string;
}): Promise<boolean> {
    const now = args.now ?? new Date();

    return await prisma.$transaction(async (tx) => {
        const released = await tx.chat.updateMany({
            data: {
                pendingExpiresAt: null,
                pendingMessageId: null,
                updatedAt: now,
            },
            where: {
                id: args.threadId,
                pendingMessageId: args.userMessageId,
                userId: args.userId,
            },
        });
        if (released.count !== 1) {
            return false;
        }

        await tx.chatMessage.create({
            data: {
                chatId: args.threadId,
                content: args.assistantMessage.content,
                id: args.assistantMessage.id,
                role: ChatMessageRole.assistant,
            },
        });
        return true;
    });
}

export async function releaseThreadTurn(args: {
    deleteMessage?: boolean;
    threadId: string;
    userId: string;
    userMessageId: string;
}): Promise<void> {
    await prisma.$transaction(async (tx) => {
        const released = await tx.chat.updateMany({
            data: { pendingExpiresAt: null, pendingMessageId: null },
            where: {
                id: args.threadId,
                pendingMessageId: args.userMessageId,
                userId: args.userId,
            },
        });
        if (released.count === 1 && args.deleteMessage) {
            await tx.chatMessage.deleteMany({
                where: { chatId: args.threadId, id: args.userMessageId },
            });
        }
    });
}

function parseThreadMessage(
    message: Omit<ThreadMessageItem, "attachments"> & {
        attachments: Prisma.JsonValue;
    }
): ThreadMessageItem {
    return {
        ...message,
        attachments: ThreadAttachmentsSchema.parse(message.attachments ?? []),
    };
}

export function toUIMessages(messages: ThreadMessageItem[]): UIMessage[] {
    return messages.map((message) => {
        const parts: UIMessage["parts"] = [...message.attachments];
        if (message.content) {
            parts.unshift({ text: message.content, type: "text" });
        }
        return {
            id: message.id,
            metadata: { createdAt: message.createdAt.toISOString() },
            parts,
            role:
                message.role === ChatMessageRole.assistant
                    ? "assistant"
                    : "user",
        };
    });
}

function getRunOpeningMessage(run: {
    errorMessage: string | null;
    status: AutomationRunStatus;
    summaryMarkdown: string | null;
}): string | null {
    if (run.status === AutomationRunStatus.succeeded) {
        return (
            run.summaryMarkdown ||
            "The automation finished without a text summary."
        );
    }
    if (run.status === AutomationRunStatus.failed) {
        return (
            run.errorMessage ||
            run.summaryMarkdown ||
            "The automation failed without details."
        );
    }
    if (run.status === AutomationRunStatus.skipped) {
        return "This run was skipped before producing output.";
    }
    if (run.status === AutomationRunStatus.canceled) {
        return "This run was canceled before producing output.";
    }
    return null;
}

function parseSources(value: unknown, runId: string): ThreadSource[] {
    const parsed = parseThreadSources(value);
    if (!parsed.isValid && value !== null && value !== undefined) {
        log.warn("Ignoring malformed automation run sources", { runId });
    }
    return parsed.sources;
}
