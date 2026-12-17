import { randomUUID } from "node:crypto";
import { getRun } from "workflow/api";
import { userHasProAccess } from "@/lib/billing/service";
import { createLogger } from "@/lib/common/logs/console/logger";
import type { GenerationUsage } from "@/lib/session/ai/generate";
import { createThreadForAutomationRun } from "@/lib/session/threads/service";
import { prisma } from "@/prisma";
import type { AutomationRun, Prisma } from "@/prisma/client/client";
import type {
    AutomationCadence,
    AutomationTemplateKey,
} from "@/prisma/client/enums";
import {
    AutomationPayloadScope,
    AutomationRunStatus,
    AutomationStatus,
    AutomationTrigger,
} from "@/prisma/client/enums";
import type { AutomationTemplate } from "./constants";
import {
    AUTOMATION_DUE_BATCH_LIMIT,
    AUTOMATION_LEASE_DURATION_MS,
    AUTOMATION_RUNNING_TIMEOUT_MS,
    AUTOMATION_TEMPLATES,
    getMatchingAutomationTemplate,
} from "./constants";
import { notifyAutomationCronWakeAt } from "./cron";
import { createAutomationError } from "./error";
import type { AutomationScheduleInput } from "./schedule";
import { AutomationScheduleSchema, computeNextRunAtUtc } from "./schedule";

const log = createLogger("automations:service");

type AutomationTransaction = Prisma.TransactionClient;
type AutomationRunClaimResult =
    { leaseId: string; status: "claimed" } | { status: "skipped" } | null;

interface AutomationRunOutcome {
    errorCode?: string;
    errorMessage?: string;
    sources?: Prisma.InputJsonValue;
    status:
        | typeof AutomationRunStatus.succeeded
        | typeof AutomationRunStatus.failed;
    summaryMarkdown?: string;
    usage?: GenerationUsage;
}

type AutomationRunCompletion =
    | {
          expectedStatus: typeof AutomationRunStatus.starting;
          leaseId: string;
          runId: string;
      }
    | {
          expectedStatus: typeof AutomationRunStatus.running;
          outcome: AutomationRunOutcome;
          runId: string;
      };

const LATEST_RUN_ORDER: Prisma.AutomationRunOrderByWithRelationInput[] = [
    { createdAt: "desc" },
    { id: "desc" },
];

const AUTOMATION_SELECT = {
    activatedAtUtc: true,
    cadence: true,
    collection: {
        select: {
            id: true,
            name: true,
        },
    },
    collectionId: true,
    collectionNameSnapshot: true,
    createdAt: true,
    id: true,
    lastFailureCode: true,
    lastRunAtUtc: true,
    lastSucceededAtUtc: true,
    monthDay: true,
    nextRunAtUtc: true,
    payloadScope: true,
    prompt: true,
    runs: {
        orderBy: LATEST_RUN_ORDER,
        select: {
            id: true,
            createdAt: true,
            status: true,
        },
        take: 3,
    },
    status: true,
    templateKey: true,
    timeOfDayMinutes: true,
    timezone: true,
    title: true,
    updatedAt: true,
    userId: true,
    weekDay: true,
} satisfies Prisma.AutomationSelect;

export interface AutomationInput {
    collectionId?: string | null;
    payloadScope: AutomationPayloadScope;
    prompt: string;
    schedule: AutomationScheduleInput;
    templateKey?: AutomationTemplateKey | null;
    title: string;
}

export type AutomationListItem = ReturnType<typeof toAutomationListItem>;

export interface AutomationListResult {
    automations: AutomationListItem[];
    suggestions: readonly AutomationTemplate[];
}

export async function listAutomations(args: {
    userId: string;
}): Promise<AutomationListResult> {
    const automations = await prisma.automation.findMany({
        orderBy: [{ templateKey: "asc" }, { createdAt: "desc" }],
        select: AUTOMATION_SELECT,
        where: {
            userId: args.userId,
        },
    });

    const existingTemplateKeys = new Set<AutomationTemplateKey>();
    for (const automation of automations) {
        if (automation.templateKey !== null) {
            existingTemplateKeys.add(automation.templateKey);
        }
    }

    return {
        automations: automations.map(toAutomationListItem),
        suggestions: AUTOMATION_TEMPLATES.filter(
            (template) => !existingTemplateKeys.has(template.templateKey)
        ),
    };
}

export function countEnabledAutomations({
    userId,
}: {
    userId: string;
}): Promise<number> {
    return prisma.automation.count({
        where: {
            status: AutomationStatus.active,
            userId,
        },
    });
}

export async function listAutomationRuns(args: {
    automationId: string;
    limit?: number;
    userId: string;
}) {
    const automation = await requireAutomationOwned(prisma, {
        automationId: args.automationId,
        operation: "listAutomationRuns",
        userId: args.userId,
    });

    const runs = await prisma.automationRun.findMany({
        orderBy: {
            createdAt: "desc",
        },
        select: {
            createdAt: true,
            errorCode: true,
            errorMessage: true,
            finishedAt: true,
            id: true,
            scheduledForUtc: true,
            sources: true,
            startedAt: true,
            status: true,
            summaryMarkdown: true,
            usage: true,
            trigger: true,
        },
        take: Math.min(args.limit ?? 20, 50),
        where: {
            automationId: automation.id,
            userId: args.userId,
        },
    });

    return runs;
}

export async function createAutomation(args: {
    input: AutomationInput;
    userId: string;
}): Promise<AutomationListItem> {
    await requireCanUseAutomations(args.userId, "createAutomation");

    const created = await prisma.$transaction(async (tx) => {
        if (args.input.templateKey) {
            // A stale suggestion can outlive the row it represents, for
            // example when the user has the page open in a second tab.
            // Return that automation instead of failing on the unique
            // constraint.
            const existing = await tx.automation.findUnique({
                select: AUTOMATION_SELECT,
                where: {
                    userId_templateKey: {
                        templateKey: args.input.templateKey,
                        userId: args.userId,
                    },
                },
            });
            if (existing) {
                return toAutomationListItem(existing);
            }
        }

        const now = new Date();
        const normalized = await normalizeAutomationInput(tx, {
            input: args.input,
            operation: "createAutomation",
            templateKey: args.input.templateKey,
            userId: args.userId,
        });
        const nextRunAtUtc = computeNextRunAtUtc({
            afterUtc: now,
            schedule: normalized.schedule,
        });

        const automation = await tx.automation.create({
            data: {
                activatedAtUtc: now,
                cadence: normalized.schedule.cadence,
                collectionId: normalized.collectionId,
                collectionNameSnapshot: normalized.collectionNameSnapshot,
                monthDay: normalized.schedule.monthDay,
                nextRunAtUtc,
                payloadScope: normalized.payloadScope,
                prompt: normalized.prompt,
                status: AutomationStatus.active,
                templateKey: args.input.templateKey ?? null,
                timeOfDayMinutes: normalized.schedule.timeOfDayMinutes,
                timezone: normalized.schedule.timezone,
                title: normalized.title,
                userId: args.userId,
                weekDay: normalized.schedule.weekDay,
            },
            select: AUTOMATION_SELECT,
        });

        await createPendingRun(tx, automation, nextRunAtUtc);

        return toAutomationListItem(automation);
    });
    await notifyAutomationCronWakeAt(created.nextRunAtUtc);
    return created;
}

export async function updateAutomation(args: {
    automationId: string;
    input: AutomationInput;
    userId: string;
}): Promise<AutomationListItem> {
    const automation = await prisma.$transaction(async (tx) => {
        await lockOwnedAutomation(tx, args);
        const current = await requireAutomationOwned(tx, {
            automationId: args.automationId,
            operation: "updateAutomation",
            userId: args.userId,
        });
        if (current.status === AutomationStatus.active) {
            await requireCanUseAutomations(args.userId, "updateAutomation");
        }

        const normalized = await normalizeAutomationInput(tx, {
            input: args.input,
            operation: "updateAutomation",
            templateKey: current.templateKey,
            userId: args.userId,
        });
        const nextRunAtUtc =
            current.status === AutomationStatus.active
                ? computeNextRunAtUtc({
                      afterUtc: new Date(),
                      schedule: normalized.schedule,
                  })
                : null;

        const updated = await tx.automation.update({
            data: {
                cadence: normalized.schedule.cadence,
                collectionId: normalized.collectionId,
                collectionNameSnapshot: normalized.collectionNameSnapshot,
                monthDay: normalized.schedule.monthDay,
                nextRunAtUtc,
                payloadScope: normalized.payloadScope,
                prompt: normalized.prompt,
                timeOfDayMinutes: normalized.schedule.timeOfDayMinutes,
                timezone: normalized.schedule.timezone,
                title: normalized.title,
                weekDay: normalized.schedule.weekDay,
            },
            select: AUTOMATION_SELECT,
            where: {
                id: current.id,
            },
        });

        await tx.automationRun.deleteMany({
            where: {
                automationId: updated.id,
                trigger: AutomationTrigger.schedule,
                status: AutomationRunStatus.pending,
            },
        });
        if (updated.status === AutomationStatus.active && nextRunAtUtc) {
            await createPendingRun(tx, updated, nextRunAtUtc);
        }

        return toAutomationListItem(updated);
    });
    await notifyAutomationCronWakeAt(automation.nextRunAtUtc);
    return automation;
}

export async function resumeAutomation(args: {
    automationId: string;
    schedule: AutomationScheduleInput;
    userId: string;
}): Promise<AutomationListItem> {
    await requireCanUseAutomations(args.userId, "resumeAutomation");
    const resumed = await prisma.$transaction(async (tx) => {
        await lockOwnedAutomation(tx, args);
        const current = await requireAutomationOwned(tx, {
            automationId: args.automationId,
            operation: "resumeAutomation",
            userId: args.userId,
        });
        if (current.payloadScope === AutomationPayloadScope.collection) {
            const template = getMatchingAutomationTemplate(
                current.templateKey,
                current.prompt
            );
            if (template?.requiresAllLibrary) {
                throw createAutomationError({
                    code: "invalid_scope",
                    message:
                        "Choose All Library to find saves without a collection, or change the instructions.",
                    operation: "resumeAutomation",
                });
            }
            if (current.collectionId === null) {
                throw createAutomationError({
                    code: "missing_collection",
                    message: "Choose a valid collection for this automation.",
                    operation: "resumeAutomation",
                });
            }
        }
        const now = new Date();
        const nextRunAtUtc = computeNextRunAtUtc({
            afterUtc: now,
            schedule: args.schedule,
        });

        const automation = await tx.automation.update({
            data: {
                activatedAtUtc: now,
                cadence: args.schedule.cadence,
                lastFailureCode: null,
                monthDay: args.schedule.monthDay,
                nextRunAtUtc,
                status: AutomationStatus.active,
                timeOfDayMinutes: args.schedule.timeOfDayMinutes,
                timezone: args.schedule.timezone,
                weekDay: args.schedule.weekDay,
            },
            select: AUTOMATION_SELECT,
            where: {
                id: current.id,
            },
        });

        await tx.automationRun.deleteMany({
            where: {
                automationId: automation.id,
                status: AutomationRunStatus.pending,
            },
        });
        await createPendingRun(tx, automation, nextRunAtUtc);

        return toAutomationListItem(automation);
    });
    await notifyAutomationCronWakeAt(resumed.nextRunAtUtc);
    return resumed;
}

function collectWorkflowRunIds(
    runs: Array<{ workflowRunId: string | null }>
): string[] {
    const workflowRunIds: string[] = [];
    for (const run of runs) {
        if (run.workflowRunId) {
            workflowRunIds.push(run.workflowRunId);
        }
    }
    return workflowRunIds;
}

export async function pauseAutomation(args: {
    automationId: string;
    userId: string;
}): Promise<AutomationListItem> {
    const { automation, workflowRunIds } = await prisma.$transaction(
        async (tx) => {
            await lockOwnedAutomation(tx, args);
            const current = await requireAutomationOwned(tx, {
                automationId: args.automationId,
                operation: "pauseAutomation",
                userId: args.userId,
            });
            const now = new Date();

            const inFlightRuns = await tx.automationRun.findMany({
                select: {
                    id: true,
                    userId: true,
                    workflowRunId: true,
                },
                where: {
                    automationId: current.id,
                    status: {
                        in: [
                            AutomationRunStatus.starting,
                            AutomationRunStatus.running,
                        ],
                    },
                },
            });

            await tx.automationRun.deleteMany({
                where: {
                    automationId: current.id,
                    status: AutomationRunStatus.pending,
                },
            });

            let canceledCount = 0;
            for (const run of inFlightRuns) {
                const canceled = await tx.automationRun.updateMany({
                    data: {
                        errorCode: "automation_paused",
                        errorMessage:
                            "The automation was paused before this run finished.",
                        finishedAt: now,
                        leaseExpiresAt: null,
                        leaseId: null,
                        status: AutomationRunStatus.canceled,
                    },
                    where: {
                        id: run.id,
                        status: {
                            in: [
                                AutomationRunStatus.starting,
                                AutomationRunStatus.running,
                            ],
                        },
                    },
                });
                if (canceled.count !== 1) {
                    continue;
                }
                canceledCount += 1;
                await createThreadForAutomationRun({
                    runId: run.id,
                    tx,
                    userId: run.userId,
                });
            }

            const paused = await tx.automation.update({
                data: {
                    // Keep parent metadata aligned with canceled in-flight runs.
                    ...(canceledCount > 0 ? { lastRunAtUtc: now } : {}),
                    nextRunAtUtc: null,
                    status: AutomationStatus.paused,
                },
                select: AUTOMATION_SELECT,
                where: {
                    id: current.id,
                },
            });

            return {
                automation: toAutomationListItem(paused),
                workflowRunIds: collectWorkflowRunIds(inFlightRuns),
            };
        }
    );

    await cancelWorkflowRuns(workflowRunIds);
    return automation;
}

export async function deleteAutomation(args: {
    automationId: string;
    userId: string;
}): Promise<{ id: string }> {
    const { workflowRunIds } = await prisma.$transaction(async (tx) => {
        await lockOwnedAutomation(tx, args);
        await requireAutomationOwned(tx, {
            automationId: args.automationId,
            operation: "deleteAutomation",
            userId: args.userId,
        });

        const inFlightRuns = await tx.automationRun.findMany({
            select: {
                workflowRunId: true,
            },
            where: {
                automationId: args.automationId,
                status: {
                    in: [
                        AutomationRunStatus.starting,
                        AutomationRunStatus.running,
                    ],
                },
            },
        });

        await tx.automation.delete({
            where: {
                id: args.automationId,
            },
        });

        return {
            workflowRunIds: collectWorkflowRunIds(inFlightRuns),
        };
    });

    await cancelWorkflowRuns(workflowRunIds);
    return { id: args.automationId };
}

export async function recoverStaleAutomationRuns(now = new Date()) {
    const starting = await prisma.automationRun.updateMany({
        data: {
            leaseExpiresAt: null,
            leaseId: null,
            status: AutomationRunStatus.pending,
            workflowRunId: null,
        },
        where: {
            leaseExpiresAt: {
                lt: now,
            },
            status: AutomationRunStatus.starting,
        },
    });

    const runningStartedBefore = new Date(
        now.getTime() - AUTOMATION_RUNNING_TIMEOUT_MS
    );
    const staleRunningRuns = await prisma.automationRun.findMany({
        select: {
            automationId: true,
            id: true,
            userId: true,
            workflowRunId: true,
        },
        where: {
            startedAt: {
                lt: runningStartedBefore,
            },
            status: AutomationRunStatus.running,
        },
    });

    if (staleRunningRuns.length === 0) {
        return {
            recovered: starting.count,
            timedOut: 0,
        };
    }

    await cancelWorkflowRuns(collectWorkflowRunIds(staleRunningRuns));

    let timedOut = 0;
    for (const run of staleRunningRuns) {
        if (await finishTimedOutAutomationRun({ now, run })) {
            timedOut += 1;
        }
    }

    return { recovered: starting.count, timedOut };
}

async function finishTimedOutAutomationRun(args: {
    now: Date;
    run: { automationId: string; id: string; userId: string };
}): Promise<boolean> {
    try {
        return await prisma.$transaction(async (tx) => {
            await lockOwnedAutomation(tx, args.run);
            const timedOut = await tx.automationRun.updateMany({
                data: {
                    errorCode: "run_timeout",
                    errorMessage:
                        "The automation run exceeded its execution timeout.",
                    finishedAt: args.now,
                    leaseExpiresAt: null,
                    leaseId: null,
                    status: AutomationRunStatus.failed,
                },
                where: {
                    id: args.run.id,
                    status: AutomationRunStatus.running,
                },
            });
            if (timedOut.count !== 1) {
                return false;
            }

            await tx.automation.update({
                data: {
                    lastFailureCode: "run_timeout",
                    lastRunAtUtc: args.now,
                },
                where: { id: args.run.automationId },
            });
            await createThreadForAutomationRun({
                runId: args.run.id,
                tx,
                userId: args.run.userId,
            });
            return true;
        });
    } catch (error) {
        log.warn("Failed to finish timed-out automation run", {
            error: error instanceof Error ? error.message : String(error),
            runId: args.run.id,
        });
        return false;
    }
}

async function cancelWorkflowRuns(workflowRunIds: string[]) {
    if (workflowRunIds.length === 0) {
        return;
    }

    await Promise.all(
        workflowRunIds.map(async (workflowRunId) => {
            try {
                await getRun(workflowRunId).cancel();
            } catch (error) {
                log.warn("Failed to cancel automation workflow run", {
                    error:
                        error instanceof Error ? error.message : String(error),
                    workflowRunId,
                });
            }
        })
    );
}

export async function claimDueAutomationRuns(
    args: { limit?: number; now?: Date } = {}
) {
    const now = args.now ?? new Date();
    const limit = Math.min(args.limit ?? AUTOMATION_DUE_BATCH_LIMIT, 50);
    await syncMissingPendingRunsForOverdueAutomations(now, limit);

    const dueRuns = await prisma.automationRun.findMany({
        orderBy: {
            scheduledForUtc: "asc",
        },
        select: {
            id: true,
        },
        take: limit,
        where: {
            OR: [
                { trigger: AutomationTrigger.event },
                {
                    automation: {
                        runs: {
                            none: {
                                trigger: AutomationTrigger.event,
                                status: {
                                    in: [
                                        AutomationRunStatus.starting,
                                        AutomationRunStatus.running,
                                    ],
                                },
                            },
                        },
                    },
                },
            ],
            scheduledForUtc: {
                lte: now,
            },
            status: AutomationRunStatus.pending,
        },
    });

    const claimed: Array<{ leaseId: string; runId: string }> = [];
    let skipped = 0;

    for (const dueRun of dueRuns) {
        const result = await claimAutomationRun({
            now,
            runId: dueRun.id,
        });
        if (result?.status === "claimed") {
            claimed.push({
                leaseId: result.leaseId,
                runId: dueRun.id,
            });
            continue;
        }
        if (result?.status === "skipped") {
            skipped += 1;
        }
    }

    return {
        claimed,
        skipped,
    };
}

/** Claim the one-off run under the same parent lock as the scheduler. */
export async function claimManualAutomationRun(args: {
    automationId: string;
    observedRunId: string | null;
    userId: string;
}) {
    const claimed = await prisma.$transaction(async (tx) => {
        await lockOwnedAutomation(tx, args);
        const automation = await tx.automation.findFirst({
            include: { collection: { select: { name: true } } },
            where: { id: args.automationId, userId: args.userId },
        });
        if (!automation) {
            throw createAutomationError({
                code: "not_found",
                message: "That automation is no longer available.",
                operation: "runAutomationNow",
            });
        }
        if (automation.status !== AutomationStatus.active) {
            throw createAutomationError({
                code: "forbidden",
                message: "Resume this automation before running it.",
                operation: "runAutomationNow",
            });
        }
        if (!(await userHasProAccess(args.userId, tx))) {
            throw createAutomationError({
                code: "forbidden",
                message: "Upgrade to run automations.",
                operation: "runAutomationNow",
            });
        }
        // A replay of the same view cannot launch a second event, even after
        // the first finishes. The card sends an existing database ID, not a new token.
        const [latest, previous] = await tx.automationRun.findMany({
            take: 2,
            where: { automationId: automation.id },
            orderBy: LATEST_RUN_ORDER,
            select: { id: true, trigger: true, status: true },
        });
        if ((latest?.id ?? null) !== args.observedRunId) {
            if (
                latest?.trigger === AutomationTrigger.event &&
                (previous?.id ?? null) === args.observedRunId
            ) {
                return {
                    kind: "existing",
                    runId: latest.id,
                    status: latest.status,
                } as const;
            }
            throw createAutomationError({
                code: "run_busy",
                message: "The automation changed. Refresh and try again.",
                operation: "runAutomationNow",
            });
        }
        const now = new Date();
        const active = await tx.automationRun.findFirst({
            select: { id: true },
            where: {
                automationId: automation.id,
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
                        scheduledForUtc: { lte: now },
                    },
                ],
            },
        });
        if (
            active ||
            (automation.nextRunAtUtc && automation.nextRunAtUtc <= now)
        ) {
            throw createAutomationError({
                code: "run_busy",
                message: "A run is already due or in progress.",
                operation: "runAutomationNow",
            });
        }
        const leaseId = randomUUID();
        const leaseExpiresAt = new Date(
            now.getTime() + AUTOMATION_LEASE_DURATION_MS
        );
        const run = await tx.automationRun.create({
            data: {
                ...runSnapshot(automation, now, automation.nextRunAtUtc ?? now),
                leaseExpiresAt,
                leaseId,
                trigger: AutomationTrigger.event,
                status: AutomationRunStatus.starting,
            },
            select: { id: true },
        });
        return {
            kind: "claimed",
            leaseExpiresAt,
            leaseId,
            runId: run.id,
        } as const;
    });
    if (claimed.kind === "claimed") {
        await notifyAutomationCronWakeAt(claimed.leaseExpiresAt);
        return {
            kind: "claimed" as const,
            leaseId: claimed.leaseId,
            runId: claimed.runId,
        };
    }
    return claimed;
}

async function lockAutomationForRun(tx: AutomationTransaction, runId: string) {
    await tx.$queryRaw`SELECT id FROM automation WHERE id = (SELECT "automationId" FROM automation_run WHERE id = ${runId}) FOR UPDATE`;
}

async function lockOwnedAutomation(
    tx: AutomationTransaction,
    args: { automationId: string; userId: string }
) {
    await tx.$queryRaw`SELECT id FROM automation WHERE id = ${args.automationId} AND "userId" = ${args.userId} FOR UPDATE`;
}

export async function attachWorkflowRunId(args: {
    leaseId: string;
    runId: string;
    workflowRunId: string;
}) {
    await prisma.automationRun.updateMany({
        data: {
            workflowRunId: args.workflowRunId,
        },
        where: {
            id: args.runId,
            leaseId: args.leaseId,
            status: AutomationRunStatus.starting,
        },
    });
}

export async function markAutomationRunStartFailed(args: {
    runId: string;
    leaseId: string;
}) {
    await completeAutomationRun({
        expectedStatus: AutomationRunStatus.starting,
        leaseId: args.leaseId,
        runId: args.runId,
    });
}

export async function markAutomationRunRunning(args: {
    leaseId?: string;
    runId: string;
    workflowRunId: string;
}) {
    "use step";

    const now = new Date();
    const run = await prisma.automationRun.findUnique({
        include: {
            automation: true,
        },
        where: {
            id: args.runId,
        },
    });

    if (!run || (args.leaseId && run.leaseId !== args.leaseId)) {
        return null;
    }
    const isSameWorkflow = run.workflowRunId === args.workflowRunId;
    if (run.status === AutomationRunStatus.running) {
        return isSameWorkflow ? getAutomationRunWorkflowInput(run) : null;
    }
    if (
        run.status !== AutomationRunStatus.starting ||
        (!isSameWorkflow && (!args.leaseId || run.workflowRunId !== null))
    ) {
        return null;
    }

    const startingRunWhere: Prisma.AutomationRunWhereInput = {
        id: run.id,
        leaseId: args.leaseId,
        OR: args.leaseId
            ? [{ workflowRunId: null }, { workflowRunId: args.workflowRunId }]
            : [{ workflowRunId: args.workflowRunId }],
        status: AutomationRunStatus.starting,
    };
    const { automation } = run;
    if (automation.status !== AutomationStatus.active) {
        await prisma.$transaction(async (tx) => {
            const canceled = await tx.automationRun.updateMany({
                data: {
                    errorCode: "automation_paused",
                    errorMessage:
                        "The automation was paused before this run started.",
                    finishedAt: now,
                    leaseExpiresAt: null,
                    leaseId: null,
                    status: AutomationRunStatus.canceled,
                },
                where: startingRunWhere,
            });
            if (canceled.count !== 1) {
                return;
            }
            await createThreadForAutomationRun({
                runId: run.id,
                tx,
                userId: run.userId,
            });
        });
        return null;
    }

    if (automation.payloadScope === AutomationPayloadScope.collection) {
        const collectionId =
            automation.collectionId ?? run.collectionIdSnapshot;
        if (!collectionId) {
            await pauseAutomationForMissingCollection({
                automationId: automation.id,
                runId: run.id,
                startingRunWhere,
                userId: run.userId,
            });
            return null;
        }

        const collection = await prisma.collection.findFirst({
            select: { id: true },
            where: {
                id: collectionId,
                userId: automation.userId,
            },
        });
        if (!collection) {
            await pauseAutomationForMissingCollection({
                automationId: automation.id,
                runId: run.id,
                startingRunWhere,
                userId: run.userId,
            });
            return null;
        }
    }

    const promoted = await prisma.automationRun.updateMany({
        data: {
            startedAt: now,
            status: AutomationRunStatus.running,
            workflowRunId: args.workflowRunId,
        },
        where: startingRunWhere,
    });
    if (promoted.count === 1) {
        await notifyAutomationCronWakeAt(
            new Date(now.getTime() + AUTOMATION_RUNNING_TIMEOUT_MS)
        );
        return getAutomationRunWorkflowInput(run);
    }

    const running = await prisma.automationRun.findFirst({
        where: {
            id: args.runId,
            leaseId: args.leaseId,
            status: AutomationRunStatus.running,
            workflowRunId: args.workflowRunId,
        },
    });
    return running ? getAutomationRunWorkflowInput(running) : null;
}

function getAutomationRunWorkflowInput(run: AutomationRun) {
    return {
        automationId: run.automationId,
        collectionId: run.collectionIdSnapshot,
        collectionNameSnapshot: run.collectionNameSnapshot,
        payloadScope: run.payloadScopeSnapshot,
        prompt: run.promptSnapshot,
        runId: run.id,
        scheduledForUtc: run.scheduledForUtc.toISOString(),
        templateKey: run.templateKeySnapshot,
        userId: run.userId,
    };
}

export async function finishAutomationRun(
    args: AutomationRunOutcome & { runId: string }
) {
    "use step";

    const { runId, ...outcome } = args;
    const status = await completeAutomationRun({
        expectedStatus: AutomationRunStatus.running,
        outcome,
        runId,
    });
    switch (status) {
        case AutomationRunStatus.canceled:
        case AutomationRunStatus.failed:
        case AutomationRunStatus.succeeded:
            return status;
        default:
            return "skipped";
    }
}

async function completeAutomationRun(completion: AutomationRunCompletion) {
    const { expectedStatus, runId } = completion;
    const now = new Date();
    const outcome: AutomationRunOutcome =
        expectedStatus === AutomationRunStatus.starting
            ? {
                  errorCode: "workflow_start_failed",
                  errorMessage: "This automation run could not be started.",
                  status: AutomationRunStatus.failed,
              }
            : completion.outcome;

    return await prisma.$transaction(async (tx) => {
        await lockAutomationForRun(tx, runId);
        const [run] = await tx.automationRun.updateManyAndReturn({
            data: {
                errorCode: outcome.errorCode,
                errorMessage: outcome.errorMessage,
                finishedAt: now,
                leaseExpiresAt: null,
                leaseId: null,
                sources: outcome.sources,
                status: outcome.status,
                summaryMarkdown: outcome.summaryMarkdown,
                usage: outcome.usage
                    ? {
                          cachedInputTokens: outcome.usage.cachedInputTokens,
                          inputTokens: outcome.usage.inputTokens,
                          outputTokens: outcome.usage.outputTokens,
                          totalTokens: outcome.usage.totalTokens,
                      }
                    : undefined,
            },
            select: { automationId: true, userId: true },
            where: {
                id: runId,
                status: expectedStatus,
                ...(completion.expectedStatus === AutomationRunStatus.starting
                    ? { leaseId: completion.leaseId }
                    : {}),
            },
        });
        if (!run) {
            const current = await tx.automationRun.findUnique({
                select: { status: true },
                where: { id: runId },
            });
            return current?.status;
        }

        await tx.automation.update({
            data: {
                lastFailureCode:
                    outcome.status === AutomationRunStatus.failed
                        ? (outcome.errorCode ?? "run_failed")
                        : null,
                lastRunAtUtc: now,
                lastSucceededAtUtc:
                    outcome.status === AutomationRunStatus.succeeded
                        ? now
                        : undefined,
            },
            where: {
                id: run.automationId,
            },
        });

        await createThreadForAutomationRun({
            runId,
            tx,
            userId: run.userId,
        });
        return outcome.status;
    });
}

async function requireAutomationOwned(
    tx: Pick<AutomationTransaction, "automation">,
    args: {
        automationId: string;
        operation: string;
        userId: string;
    }
) {
    const automation = await tx.automation.findFirst({
        where: {
            id: args.automationId,
            userId: args.userId,
        },
    });

    if (!automation) {
        throw createAutomationError({
            code: "not_found",
            message: "That automation is no longer available.",
            operation: args.operation,
        });
    }

    return automation;
}

async function requireCanUseAutomations(
    userId: string,
    operation: string
): Promise<void> {
    if (await userHasProAccess(userId)) {
        return;
    }

    throw createAutomationError({
        code: "forbidden",
        message: "Upgrade to schedule automations.",
        operation,
    });
}

async function normalizeAutomationInput(
    tx: AutomationTransaction,
    args: {
        input: AutomationInput;
        operation: string;
        templateKey?: AutomationTemplateKey | null;
        userId: string;
    }
) {
    const prompt = args.input.prompt.trim();
    const title = args.input.title.trim();

    if (args.input.payloadScope === AutomationPayloadScope.all_library_items) {
        return {
            collectionId: null,
            collectionNameSnapshot: null,
            payloadScope: args.input.payloadScope,
            prompt,
            schedule: args.input.schedule,
            title,
        };
    }

    const template = getMatchingAutomationTemplate(args.templateKey, prompt);
    if (template?.requiresAllLibrary) {
        throw createAutomationError({
            code: "invalid_scope",
            message:
                "Choose All Library to find saves without a collection, or change the instructions.",
            operation: args.operation,
        });
    }

    const collection = await tx.collection.findFirst({
        select: {
            id: true,
            name: true,
        },
        where: {
            id: args.input.collectionId ?? "",
            userId: args.userId,
        },
    });

    if (!collection) {
        throw createAutomationError({
            code: "missing_collection",
            message: "Choose a valid collection for this automation.",
            operation: args.operation,
        });
    }

    return {
        collectionId: collection.id,
        collectionNameSnapshot: collection.name,
        payloadScope: args.input.payloadScope,
        prompt,
        schedule: args.input.schedule,
        title,
    };
}

async function createPendingRun(
    tx: AutomationTransaction,
    automation: AutomationForRunSnapshot,
    scheduledForUtc: Date
) {
    await tx.automationRun.create({
        data: runSnapshot(automation, scheduledForUtc),
    });
}

function runSnapshot(
    automation: AutomationForRunSnapshot,
    scheduledForUtc: Date,
    nextRunAtUtc: Date = scheduledForUtc
) {
    const schedule = getAutomationSchedule(automation);
    return {
        automationId: automation.id,
        collectionIdSnapshot: automation.collectionId,
        collectionNameSnapshot: automation.collection
            ? automation.collection.name
            : automation.collectionNameSnapshot,
        payloadScopeSnapshot: automation.payloadScope,
        promptSnapshot: automation.prompt,
        scheduledForUtc,
        scheduleSnapshot: buildScheduleSnapshotJson({
            nextRunAtUtc,
            schedule,
        }),
        templateKeySnapshot: automation.templateKey,
        userId: automation.userId,
    };
}

interface AutomationForRunSnapshot {
    cadence: AutomationCadence | null;
    collection?: { name: string } | null;
    collectionId: string | null;
    collectionNameSnapshot: string | null;
    id: string;
    monthDay: number | null;
    payloadScope: AutomationPayloadScope;
    prompt: string;
    templateKey: AutomationTemplateKey | null;
    timeOfDayMinutes: number | null;
    timezone: string | null;
    userId: string;
    weekDay: number | null;
}

function getAutomationSchedule(
    automation: Pick<
        AutomationForRunSnapshot,
        "cadence" | "monthDay" | "timeOfDayMinutes" | "timezone" | "weekDay"
    >
): AutomationScheduleInput {
    const parsed = AutomationScheduleSchema.safeParse(automation);
    if (!parsed.success) {
        throw createAutomationError({
            code: "invalid_schedule",
            message: "Choose a valid automation schedule.",
            operation: "getAutomationSchedule",
        });
    }
    return parsed.data;
}

function buildScheduleSnapshotJson(args: {
    nextRunAtUtc: Date;
    schedule: AutomationScheduleInput;
}): Prisma.InputJsonObject {
    const { schedule } = args;

    return {
        cadence: schedule.cadence,
        monthDay: schedule.monthDay ?? null,
        nextRunAtUtc: args.nextRunAtUtc.toISOString(),
        timeOfDayMinutes: schedule.timeOfDayMinutes,
        timezone: schedule.timezone,
        weekDay: schedule.weekDay ?? null,
    };
}

async function syncMissingPendingRunsForOverdueAutomations(
    now: Date,
    limit: number
) {
    const where = {
        nextRunAtUtc: { lte: now },
        runs: {
            none: {
                trigger: AutomationTrigger.schedule,
                status: AutomationRunStatus.pending,
            },
        },
        status: AutomationStatus.active,
    } satisfies Prisma.AutomationWhereInput;

    try {
        const overdue = await prisma.automation.findMany({
            orderBy: { nextRunAtUtc: "asc" },
            select: { id: true, userId: true },
            take: limit,
            where,
        });

        for (const automation of overdue) {
            try {
                await prisma.$transaction(async (tx) => {
                    await lockOwnedAutomation(tx, {
                        automationId: automation.id,
                        userId: automation.userId,
                    });
                    const current = await tx.automation.findFirst({
                        include: { collection: true },
                        where: { ...where, id: automation.id },
                    });
                    if (!current?.nextRunAtUtc) {
                        return;
                    }

                    const occupiedSlot = await tx.automationRun.findFirst({
                        select: { id: true },
                        where: {
                            automationId: current.id,
                            scheduledForUtc: current.nextRunAtUtc,
                            trigger: AutomationTrigger.schedule,
                        },
                    });
                    if (!occupiedSlot) {
                        await createPendingRun(
                            tx,
                            current,
                            current.nextRunAtUtc
                        );
                        return;
                    }

                    // A previously claimed slot must not be replayed as a new run.
                    await materializeNextScheduledRun(tx, current, {
                        now,
                        previousScheduledForUtc: current.nextRunAtUtc,
                    });
                });
            } catch (error) {
                log.warn("Failed to sync overdue automation", {
                    automationId: automation.id,
                    error:
                        error instanceof Error ? error.message : String(error),
                });
            }
        }
    } catch (error) {
        log.warn("Failed to list overdue automations", {
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

async function claimAutomationRun(args: {
    now: Date;
    runId: string;
}): Promise<AutomationRunClaimResult> {
    const claim = await prisma.$transaction<AutomationRunClaimResult>(
        async (tx) => {
            // Serialize cron and manual claims before checking for another active run.
            await lockAutomationForRun(tx, args.runId);
            const run = await tx.automationRun.findUnique({
                include: {
                    automation: {
                        include: {
                            collection: true,
                        },
                    },
                },
                where: {
                    id: args.runId,
                },
            });
            if (!run || run.status !== AutomationRunStatus.pending) {
                return null;
            }
            if (run.automation.status !== AutomationStatus.active) {
                await tx.automationRun.update({
                    data: {
                        errorCode: "automation_paused",
                        errorMessage: "The automation is paused.",
                        finishedAt: args.now,
                        status: AutomationRunStatus.skipped,
                    },
                    where: { id: run.id },
                });
                await createThreadForAutomationRun({
                    runId: run.id,
                    tx,
                    userId: run.userId,
                });
                return { status: "skipped" };
            }

            if (!(await userHasProAccess(run.userId, tx))) {
                const paused = await pauseAutomationForInactiveSubscription(
                    tx,
                    {
                        automationId: run.automation.id,
                        now: args.now,
                        runId: run.id,
                        userId: run.userId,
                    }
                );
                return paused ? { status: "skipped" } : null;
            }

            const activeRun = await tx.automationRun.findFirst({
                select: { trigger: true },
                where: {
                    automationId: run.automationId,
                    id: { not: run.id },
                    status: {
                        in: [
                            AutomationRunStatus.starting,
                            AutomationRunStatus.running,
                        ],
                    },
                },
            });

            if (
                activeRun?.trigger === AutomationTrigger.event &&
                run.trigger === AutomationTrigger.schedule
            ) {
                // A one-off must not consume a scheduled occurrence. Retry next tick.
                return null;
            }
            if (activeRun) {
                await tx.automationRun.update({
                    data: {
                        errorCode: "overlapping_run",
                        errorMessage:
                            "Skipped because the previous automation run was still active.",
                        finishedAt: args.now,
                        status: AutomationRunStatus.skipped,
                    },
                    where: { id: run.id },
                });
                await createThreadForAutomationRun({
                    runId: run.id,
                    tx,
                    userId: run.userId,
                });
                if (run.trigger === AutomationTrigger.schedule) {
                    await materializeNextScheduledRun(tx, run.automation, {
                        now: args.now,
                        previousScheduledForUtc: run.scheduledForUtc,
                    });
                }
                return { status: "skipped" };
            }

            const leaseId = randomUUID();
            const updated = await tx.automationRun.updateMany({
                data: {
                    leaseExpiresAt: new Date(
                        args.now.getTime() + AUTOMATION_LEASE_DURATION_MS
                    ),
                    leaseId,
                    status: AutomationRunStatus.starting,
                },
                where: {
                    id: run.id,
                    status: AutomationRunStatus.pending,
                },
            });

            if (updated.count !== 1) {
                return null;
            }

            if (run.trigger === AutomationTrigger.schedule) {
                await materializeNextScheduledRun(tx, run.automation, {
                    now: args.now,
                    previousScheduledForUtc: run.scheduledForUtc,
                });
            }

            return { leaseId, status: "claimed" };
        }
    );
    return claim;
}

async function materializeNextScheduledRun(
    tx: AutomationTransaction,
    automation: AutomationForRunSnapshot,
    {
        now,
        previousScheduledForUtc,
    }: {
        now: Date;
        previousScheduledForUtc: Date;
    }
) {
    const nextRunAtUtc = computeNextRunAtUtc({
        afterUtc: now,
        previousScheduledForUtc,
        schedule: getAutomationSchedule(automation),
    });

    const updated = await tx.automation.update({
        data: {
            nextRunAtUtc,
        },
        include: {
            collection: true,
        },
        where: {
            id: automation.id,
        },
    });

    await tx.automationRun.createMany({
        data: [
            {
                automationId: updated.id,
                collectionIdSnapshot: updated.collectionId,
                collectionNameSnapshot:
                    updated.collection?.name ?? updated.collectionNameSnapshot,
                payloadScopeSnapshot: updated.payloadScope,
                promptSnapshot: updated.prompt,
                scheduledForUtc: nextRunAtUtc,
                scheduleSnapshot: buildScheduleSnapshotJson({
                    nextRunAtUtc,
                    schedule: getAutomationSchedule(updated),
                }),
                status: AutomationRunStatus.pending,
                templateKeySnapshot: updated.templateKey,
                userId: updated.userId,
            },
        ],
        skipDuplicates: true,
    });
}

async function pauseAutomationForMissingCollection(args: {
    automationId: string;
    runId: string;
    startingRunWhere: Prisma.AutomationRunWhereInput;
    userId: string;
}) {
    const now = new Date();
    await prisma.$transaction(async (tx) => {
        await lockOwnedAutomation(tx, args);
        const failed = await tx.automationRun.updateMany({
            data: {
                errorCode: "missing_collection",
                errorMessage:
                    "The collection targeted by this automation no longer exists.",
                finishedAt: now,
                leaseExpiresAt: null,
                leaseId: null,
                status: AutomationRunStatus.failed,
            },
            where: args.startingRunWhere,
        });
        if (failed.count !== 1) {
            return;
        }

        await tx.automation.update({
            data: {
                lastFailureCode: "missing_collection",
                nextRunAtUtc: null,
                status: AutomationStatus.paused,
            },
            where: { id: args.automationId },
        });
        await tx.automationRun.deleteMany({
            where: {
                automationId: args.automationId,
                status: AutomationRunStatus.pending,
            },
        });
        await createThreadForAutomationRun({
            runId: args.runId,
            tx,
            userId: args.userId,
        });
    });
}

/**
 * Stops an automation whose owner no longer has an active subscription. The
 * scheduled path must re-check entitlement because the paid capability is a
 * recurring obligation, not a check that runs only when the user creates or
 * resumes the automation. Pausing here ends the obligation; the user resumes
 * it through the entitlement-checked resume action once the subscription is
 * active again.
 */
async function pauseAutomationForInactiveSubscription(
    tx: AutomationTransaction,
    args: {
        automationId: string;
        now: Date;
        runId: string;
        userId: string;
    }
): Promise<boolean> {
    const canceled = await tx.automationRun.updateMany({
        data: {
            errorCode: "subscription_inactive",
            errorMessage:
                "The automation paused because the subscription is not active.",
            finishedAt: args.now,
            status: AutomationRunStatus.canceled,
        },
        where: {
            id: args.runId,
            status: AutomationRunStatus.pending,
        },
    });
    if (canceled.count !== 1) {
        return false;
    }

    await tx.automation.update({
        data: {
            lastFailureCode: "subscription_inactive",
            nextRunAtUtc: null,
            status: AutomationStatus.paused,
        },
        where: { id: args.automationId },
    });
    await tx.automationRun.deleteMany({
        where: {
            automationId: args.automationId,
            status: AutomationRunStatus.pending,
        },
    });

    await createThreadForAutomationRun({
        runId: args.runId,
        tx,
        userId: args.userId,
    });

    log.warn("Paused automation because the subscription is not active", {
        automationId: args.automationId,
        runId: args.runId,
        userId: args.userId,
    });
    return true;
}

function toAutomationListItem(automation: {
    activatedAtUtc: Date | null;
    cadence: AutomationCadence | null;
    collection: { id: string; name: string } | null;
    collectionId: string | null;
    collectionNameSnapshot: string | null;
    createdAt: Date;
    id: string;
    lastFailureCode: string | null;
    lastRunAtUtc: Date | null;
    lastSucceededAtUtc: Date | null;
    monthDay: number | null;
    nextRunAtUtc: Date | null;
    payloadScope: AutomationPayloadScope;
    prompt: string;
    runs: Array<{
        id: string;
        createdAt: Date;
        status: AutomationRunStatus;
    }>;
    status: AutomationStatus;
    templateKey: AutomationTemplateKey | null;
    timeOfDayMinutes: number | null;
    timezone: string | null;
    title: string;
    updatedAt: Date;
    weekDay: number | null;
}) {
    return {
        activatedAtUtc: automation.activatedAtUtc,
        cadence: automation.cadence,
        collectionId: automation.collectionId,
        collectionName: automation.collection
            ? automation.collection.name
            : automation.collectionNameSnapshot,
        createdAt: automation.createdAt,
        id: automation.id,
        lastFailureCode: automation.lastFailureCode,
        lastRun: automation.runs[0] ?? null,
        lastRunAtUtc: automation.lastRunAtUtc,
        lastSucceededAtUtc: automation.lastSucceededAtUtc,
        monthDay: automation.monthDay,
        nextRunAtUtc: automation.nextRunAtUtc,
        payloadScope: automation.payloadScope,
        prompt: automation.prompt,
        recentRuns: automation.runs,
        status: automation.status,
        templateKey: automation.templateKey,
        timeOfDayMinutes: automation.timeOfDayMinutes,
        timezone: automation.timezone,
        title: automation.title,
        updatedAt: automation.updatedAt,
        weekDay: automation.weekDay,
    };
}
