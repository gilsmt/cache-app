import type { UIMessage } from "ai";
import { compareCodeUnitStrings } from "@/lib/common/array";
import { createLogger } from "@/lib/common/logs/console/logger";
import { normalizeWhitespace, truncateText } from "@/lib/common/string";
import { prisma } from "@/prisma";
import type { Prisma } from "@/prisma/client/client";
import {
    AutomationRunStatus,
    AutomationStatus,
    AutomationTrigger,
    ChatEventRole,
} from "@/prisma/client/enums";
import type { ThreadAttachment } from "./attachments";
import { ThreadAttachmentsSchema } from "./attachments";
import {
    THREAD_FOLLOWUP_HISTORY_MESSAGE_LIMIT,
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
// Bounds the SQL transfer only; JS normalization and truncation make the final preview.
const THREAD_LIST_PREVIEW_SQL_CHARS = 512;

const THREAD_LIST_SELECT = {
    archivedAt: true,
    automationRun: {
        select: { automation: { select: { title: true } }, id: true },
    },
    id: true,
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

const THREAD_EVENT_SELECT = {
    attachments: true,
    content: true,
    createdAt: true,
    id: true,
    role: true,
    sequence: true,
} satisfies Prisma.ChatEventSelect;

type ThreadListRecord = Prisma.ChatGetPayload<{
    select: typeof THREAD_LIST_SELECT;
}>;

type ThreadRunContextRecord = Prisma.ChatGetPayload<{
    select: typeof THREAD_RUN_CONTEXT_SELECT;
}>;

export interface ThreadListItem {
    automationRunId: string | null;
    id: string;
    isArchived: boolean;
    liveRunStatus: "pending" | "running" | null;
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
    role: ChatEventRole;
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

export interface ThreadListSnapshot {
    nextScheduledRunAtUtc: Date | null;
    threads: ThreadListItem[];
}

export async function listThreads(args: {
    userId: string;
}): Promise<ThreadListSnapshot> {
    const nextScheduledRun = await prisma.automation.findFirst({
        orderBy: { nextRunAtUtc: "asc" },
        select: { nextRunAtUtc: true },
        where: {
            nextRunAtUtc: { gt: new Date() },
            status: AutomationStatus.active,
            userId: args.userId,
        },
    });

    const now = new Date();
    const liveRuns = await prisma.automationRun.findMany({
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        select: {
            automation: { select: { title: true } },
            id: true,
            scheduledForUtc: true,
            status: true,
            trigger: true,
            updatedAt: true,
        },
        take: THREAD_LIST_MAX_ITEMS,
        where: {
            chat: null,
            userId: args.userId,
            OR: [
                {
                    status: {
                        in: [
                            AutomationRunStatus.starting,
                            AutomationRunStatus.running,
                        ],
                    },
                },
                {
                    status: AutomationRunStatus.pending,
                    OR: [
                        { trigger: AutomationTrigger.event },
                        {
                            scheduledForUtc: { lte: now },
                            trigger: AutomationTrigger.schedule,
                        },
                    ],
                },
            ],
        },
    });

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

    const listedChats = [...active, ...archived];
    const firstMessageByChatId = await findThreadFirstEventPreviews(
        listedChats.map((chat) => chat.id)
    );
    const threads = listedChats.map((chat) =>
        toThreadListItem(chat, firstMessageByChatId.get(chat.id))
    );
    const threadRunIds = new Set(threads.map((chat) => chat.automationRunId));
    const pendingThreads: ThreadListItem[] = liveRuns
        .filter((run) => !threadRunIds.has(run.id))
        .map((run) => ({
            automationRunId: run.id,
            id: `run:${run.id}`,
            isArchived: false,
            liveRunStatus:
                run.status === AutomationRunStatus.running
                    ? "running"
                    : "pending",
            preview: {
                automationTitle: run.automation.title,
                kind: "automation",
                text: "",
            },
            title: run.automation.title,
            updatedAt:
                run.trigger === AutomationTrigger.schedule &&
                run.scheduledForUtc <= now &&
                run.scheduledForUtc > run.updatedAt
                    ? run.scheduledForUtc
                    : run.updatedAt,
        }));

    return {
        nextScheduledRunAtUtc: nextScheduledRun?.nextRunAtUtc ?? null,
        threads: [...threads, ...pendingThreads].sort(compareThreadRecords),
    };
}

// Convert at the server-to-client handoff, after any sibling queries finish.
export function getNextScheduledRunDelay(deadline: Date | null): number | null {
    return deadline === null
        ? null
        : Math.max(0, deadline.getTime() - Date.now());
}

export async function haveLiveThreadRunsChanged(args: {
    pendingIds: string[];
    runningIds: string[];
    userId: string;
}): Promise<boolean> {
    const unchanged = await prisma.automationRun.count({
        where: {
            userId: args.userId,
            OR: [
                {
                    id: { in: args.pendingIds },
                    status: {
                        in: [
                            AutomationRunStatus.pending,
                            AutomationRunStatus.starting,
                        ],
                    },
                },
                {
                    id: { in: args.runningIds },
                    status: AutomationRunStatus.running,
                },
            ],
        },
    });

    return unchanged !== args.pendingIds.length + args.runningIds.length;
}

function compareThreadRecords(
    first: ThreadListItem,
    second: ThreadListItem
): number {
    const byUpdatedAt = second.updatedAt.getTime() - first.updatedAt.getTime();
    if (byUpdatedAt !== 0) {
        return byUpdatedAt;
    }
    return -compareCodeUnitStrings(first.id, second.id);
}

interface ThreadFirstEventPreview {
    chatId: string;
    content: string;
    role: ChatEventRole;
}

async function findThreadFirstEventPreviews(
    chatIds: readonly string[]
): Promise<Map<string, ThreadFirstEventPreview>> {
    if (chatIds.length === 0) {
        return new Map();
    }
    const rows = await prisma.$queryRaw<ThreadFirstEventPreview[]>`
        SELECT DISTINCT ON ("chatId")
            "chatId" AS "chatId",
            "role" AS "role",
            LEFT(
                btrim(regexp_replace("content", '[[:space:]]+', ' ', 'g')),
                ${THREAD_LIST_PREVIEW_SQL_CHARS}
            ) AS "content"
        FROM "chat_event"
        WHERE "chatId" = ANY(${[...chatIds]})
        ORDER BY "chatId", "sequence" ASC
    `;
    return new Map(rows.map((row) => [row.chatId, row]));
}

function toThreadListItem(
    thread: ThreadListRecord,
    firstMessage: ThreadFirstEventPreview | undefined
): ThreadListItem {
    return {
        automationRunId: thread.automationRun?.id ?? null,
        id: thread.id,
        isArchived: thread.archivedAt !== null,
        liveRunStatus: null,
        preview: getThreadListPreview(thread, firstMessage),
        title: thread.title,
        updatedAt: thread.updatedAt,
    };
}

function getThreadListPreview(
    thread: ThreadListRecord,
    firstMessage: ThreadFirstEventPreview | undefined
): ThreadListPreview {
    if (thread.automationRun) {
        return {
            automationTitle: thread.automationRun.automation.title,
            kind: "automation",
            text: getThreadListPreviewText(firstMessage?.content ?? ""),
        };
    }

    if (firstMessage?.role === ChatEventRole.user) {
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
            events: {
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
        messages: thread.events.map(parseThreadMessage),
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
            events: {
                create: {
                    content: openingMessage,
                    role: ChatEventRole.assistant,
                },
            },
            title: run.automation.title,
            userId: args.userId,
        },
        select: { id: true },
        update: {},
        where: {
            userId_automationRunId: {
                userId: args.userId,
                automationRunId: run.id,
            },
        },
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
            events: {
                create: [
                    { content: prompt, role: ChatEventRole.user },
                    { content: markdown, role: ChatEventRole.assistant },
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
    client: Pick<Prisma.TransactionClient, "chatEvent">,
    args: { messageId: string; userId: string }
) {
    const existingMessage = await client.chatEvent.findFirst({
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

/**
 * Resolves the thread a turn belongs to, creating it when the turn opens a new
 * chat. Throws when an existing thread id no longer points at a live chat.
 */
async function resolveTurnThread(
    tx: Prisma.TransactionClient,
    args: {
        message: { id: string };
        userId: string;
    } & ({ threadId: string } | { title: string })
): Promise<{ id: string; pendingMessageId: string | null }> {
    if ("threadId" in args) {
        const thread = await tx.chat.findFirst({
            select: { id: true, pendingMessageId: true },
            where: { id: args.threadId, userId: args.userId },
        });
        if (thread) {
            return thread;
        }
    } else {
        const existingThread = await findThreadForMessage(tx, {
            messageId: args.message.id,
            userId: args.userId,
        });
        if (existingThread) {
            return existingThread;
        }
        return await tx.chat.create({
            data: {
                title: buildThreadTitle(args.title),
                userId: args.userId,
            },
            select: { id: true, pendingMessageId: true },
        });
    }

    throw new ThreadError({
        code: "not_found",
        message: "That chat is no longer available.",
        operation: "startThreadTurn",
    });
}

function isSameThreadMessage(
    saved: ThreadMessageItem,
    incoming: { attachments: ThreadAttachment[]; content: string }
): boolean {
    if (
        saved.content !== incoming.content ||
        saved.attachments.length !== incoming.attachments.length
    ) {
        return false;
    }
    return saved.attachments.every((attachment, index) => {
        const next = incoming.attachments[index];
        return (
            attachment.filename === next.filename &&
            attachment.mediaType === next.mediaType &&
            attachment.url === next.url
        );
    });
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
        const thread = await resolveTurnThread(tx, args);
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

        const history = await tx.chatEvent.findMany({
            orderBy: { sequence: "desc" },
            select: THREAD_EVENT_SELECT,
            take: THREAD_FOLLOWUP_HISTORY_MESSAGE_LIMIT + 1,
            where: { chatId: thread.id },
        });
        const canHaveOlderEvents =
            history.length > THREAD_FOLLOWUP_HISTORY_MESSAGE_LIMIT;

        history.reverse();
        const trailing = history.at(-1);
        const orphaned =
            previousPendingId &&
            previousPendingId !== args.message.id &&
            trailing?.role === ChatEventRole.user &&
            trailing.id === previousPendingId
                ? trailing
                : null;
        if (orphaned) {
            await tx.chatEvent.deleteMany({
                where: { chatId: thread.id, id: orphaned.id },
            });
            history.pop();
        }

        const retriedIndex = history.findIndex(
            (message) => message.id === args.message.id
        );
        const retried =
            history[retriedIndex] ??
            (canHaveOlderEvents
                ? await tx.chatEvent.findFirst({
                      select: THREAD_EVENT_SELECT,
                      where: { chatId: thread.id, id: args.message.id },
                  })
                : null);
        if (!retried) {
            const { attachments, content, id } = args.message;
            await tx.chatEvent.create({
                data: {
                    attachments,
                    chatId: thread.id,
                    content,
                    id,
                    role: ChatEventRole.user,
                },
                select: { id: true },
            });
            const messages = history
                .slice(-THREAD_FOLLOWUP_HISTORY_MESSAGE_LIMIT)
                .map(parseThreadMessage);
            messages.push({
                attachments,
                content,
                createdAt: now,
                id,
                role: ChatEventRole.user,
            });
            return { messages, status: "started", threadId: thread.id };
        }

        if (retried.role !== ChatEventRole.user) {
            throw new ThreadError({
                code: "invalid_input",
                message: "This message has already been answered.",
                operation: "startThreadTurn",
                threadId: thread.id,
            });
        }

        if (!isSameThreadMessage(parseThreadMessage(retried), args.message)) {
            throw new ThreadError({
                code: "invalid_input",
                message:
                    "This message differs from the saved version. Send it as a new message.",
                operation: "startThreadTurn",
                threadId: thread.id,
            });
        }

        if (retried.id === history.at(-1)?.id) {
            // Idempotent retry: the turn is already saved (e.g. after a
            // mid-stream failure released the claim). Reuse the trailing
            // user row instead of creating a duplicate.
            return {
                messages: history.map(parseThreadMessage),
                status: "started",
                threadId: thread.id,
            };
        }

        const assistantMessage =
            retriedIndex >= 0
                ? history[retriedIndex + 1]
                : await tx.chatEvent.findFirst({
                      orderBy: { sequence: "asc" },
                      select: THREAD_EVENT_SELECT,
                      where: {
                          chatId: thread.id,
                          sequence: { gt: retried.sequence },
                      },
                  });
        if (assistantMessage?.role !== ChatEventRole.assistant) {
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
            select: { id: true },
            where: { id: thread.id, userId: args.userId },
        });
        return {
            assistantMessage: parseThreadMessage(assistantMessage),
            status: "completed",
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

        await tx.chatEvent.create({
            data: {
                chatId: args.threadId,
                content: args.assistantMessage.content,
                id: args.assistantMessage.id,
                role: ChatEventRole.assistant,
            },
            select: { id: true },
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
            await tx.chatEvent.deleteMany({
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
                message.role === ChatEventRole.assistant ? "assistant" : "user",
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
