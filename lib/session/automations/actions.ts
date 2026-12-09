"use server";

import * as z from "zod";
import { isUnauthenticated, requireActionUserId } from "@/lib/auth/session";
import {
    getValidationErrorMessage,
    handleActionError,
} from "@/lib/common/action";
import { createLogger } from "@/lib/common/logs/console/logger";
import { AutomationTemplateKey } from "@/prisma/client/enums";
import { AutomationError } from "./error";
import * as service from "./service";

const log = createLogger("automations:actions");

const STATUS_MAP = {
    forbidden: "FORBIDDEN",
    invalid_schedule: "INVALID",
    missing_collection: "NOT_FOUND",
    not_found: "NOT_FOUND",
    quota_unavailable: "FORBIDDEN",
    run_busy: "INVALID",
    start_failed: "ERROR",
    unauthorized: "UNAUTHORIZED",
} as const;

const AutomationScheduleInputSchema = z.object({
    cadence: z.enum(["daily", "weekly", "monthly"]),
    monthDay: z.int().min(1).max(31).nullable().optional(),
    timeOfDayMinutes: z.int().min(0).max(1439),
    timezone: z.string().trim().min(1),
    weekDay: z.int().min(0).max(6).nullable().optional(),
});

const AutomationInputSchema = z.object({
    collectionId: z.string().trim().min(1).nullable().optional(),
    payloadScope: z.enum(["all_library_items", "collection"]),
    prompt: z.string().trim().min(1).max(5000),
    schedule: AutomationScheduleInputSchema,
    templateKey: z.enum(AutomationTemplateKey).nullable().optional(),
    title: z.string().trim().min(1).max(120),
});

const AutomationIdInputSchema = z.object({
    automationId: z.string().trim().min(1),
});

const AutomationResumeInputSchema = AutomationIdInputSchema.extend({
    schedule: AutomationScheduleInputSchema,
});

export type AutomationActionResult =
    | {
          automation: service.AutomationListItem;
          status: "SUCCESS";
      }
    | {
          message: string;
          status:
              | "ERROR"
              | "FORBIDDEN"
              | "INVALID"
              | "NOT_FOUND"
              | "UNAUTHORIZED";
      };

export async function listAutomations() {
    const actor = await requireActionUserId(
        "Sign in again to view automations."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    const { automations, suggestions } = await service.listAutomations({
        userId: actor.userId,
    });

    return {
        automations,
        status: "SUCCESS" as const,
        suggestions,
    };
}

export async function listAutomationRuns(input: {
    automationId: string;
    limit?: number;
}) {
    const parsed = AutomationIdInputSchema.extend({
        limit: z.int().min(1).max(50).optional(),
    }).safeParse(input);
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(parsed, "Choose an automation."),
            status: "INVALID" as const,
        };
    }

    const actor = await requireActionUserId(
        "Sign in again to view run history."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        return {
            runs: await service.listAutomationRuns({
                automationId: parsed.data.automationId,
                limit: parsed.data.limit,
                userId: actor.userId,
            }),
            status: "SUCCESS" as const,
        };
    } catch (error) {
        return handleAutomationActionError(
            error,
            "We couldn't load automation runs."
        );
    }
}

export async function createAutomation(
    input: z.input<typeof AutomationInputSchema>
): Promise<AutomationActionResult> {
    const parsed = AutomationInputSchema.safeParse(input);
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                "Enter valid automation details."
            ),
            status: "INVALID",
        };
    }

    const actor = await requireActionUserId(
        "Sign in again to create automations."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        return {
            automation: await service.createAutomation({
                input: parsed.data,
                userId: actor.userId,
            }),
            status: "SUCCESS",
        };
    } catch (error) {
        return handleAutomationActionError(
            error,
            "We couldn't create this automation."
        );
    }
}

export async function updateAutomation(input: {
    automationId: string;
    automation: z.input<typeof AutomationInputSchema>;
}): Promise<AutomationActionResult> {
    const parsed = z
        .object({
            automation: AutomationInputSchema,
            automationId: z.string().trim().min(1),
        })
        .safeParse(input);
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                "Enter valid automation details."
            ),
            status: "INVALID",
        };
    }

    const actor = await requireActionUserId(
        "Sign in again to update automations."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        return {
            automation: await service.updateAutomation({
                automationId: parsed.data.automationId,
                input: parsed.data.automation,
                userId: actor.userId,
            }),
            status: "SUCCESS",
        };
    } catch (error) {
        return handleAutomationActionError(
            error,
            "We couldn't update this automation."
        );
    }
}

export async function resumeAutomation(
    input: z.input<typeof AutomationResumeInputSchema>
): Promise<AutomationActionResult> {
    const parsed = AutomationResumeInputSchema.safeParse(input);
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                "Choose a valid schedule."
            ),
            status: "INVALID",
        };
    }

    const actor = await requireActionUserId(
        "Sign in again to resume automations."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        return {
            automation: await service.resumeAutomation({
                automationId: parsed.data.automationId,
                schedule: parsed.data.schedule,
                userId: actor.userId,
            }),
            status: "SUCCESS",
        };
    } catch (error) {
        return handleAutomationActionError(
            error,
            "We couldn't resume this automation."
        );
    }
}

export async function runAutomationNow(input: {
    automationId: string;
    observedRunId: string | null;
}) {
    const parsed = AutomationIdInputSchema.extend({
        observedRunId: z.string().min(1).max(128).nullable(),
    }).safeParse(input);
    if (!parsed.success) {
        return {
            message: "Choose a valid automation run.",
            status: "INVALID" as const,
        };
    }
    const actor = await requireActionUserId(
        "Sign in again to run automations."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }
    try {
        const run = await service.claimManualAutomationRun({
            ...parsed.data,
            userId: actor.userId,
        });
        if (run.kind === "claimed") {
            const { dispatchAutomationRun } = await import("./dispatch");
            if (!(await dispatchAutomationRun(run))) {
                return {
                    message: "This automation run could not be started.",
                    status: "INVALID" as const,
                };
            }
        } else if (
            run.status === "failed" ||
            run.status === "canceled" ||
            run.status === "skipped"
        ) {
            return {
                message: "That run did not complete. You can start a new run.",
                status: "INVALID" as const,
            };
        }
        return {
            alreadyRequested: run.kind === "existing",
            runId: run.runId,
            status: "SUCCESS" as const,
        };
    } catch (error) {
        return handleAutomationActionError(
            error,
            "We couldn't start this automation."
        );
    }
}

export async function pauseAutomation(input: {
    automationId: string;
}): Promise<AutomationActionResult> {
    return await updateStatusAction(input, service.pauseAutomation, {
        fallbackMessage: "We couldn't pause this automation.",
        unauthorizedMessage: "Sign in again to pause automations.",
    });
}

export async function deleteAutomation(input: { automationId: string }) {
    const parsed = AutomationIdInputSchema.safeParse(input);
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(parsed, "Choose an automation."),
            status: "INVALID" as const,
        };
    }

    const actor = await requireActionUserId(
        "Sign in again to delete automations."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        return {
            deletedAutomation: await service.deleteAutomation({
                automationId: parsed.data.automationId,
                userId: actor.userId,
            }),
            status: "SUCCESS" as const,
        };
    } catch (error) {
        return handleAutomationActionError(
            error,
            "We couldn't delete this automation."
        );
    }
}

async function updateStatusAction(
    input: { automationId: string },
    action: (args: {
        automationId: string;
        userId: string;
    }) => Promise<service.AutomationListItem>,
    copy: {
        fallbackMessage: string;
        unauthorizedMessage: string;
    }
): Promise<AutomationActionResult> {
    const parsed = AutomationIdInputSchema.safeParse(input);
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(parsed, "Choose an automation."),
            status: "INVALID",
        };
    }

    const actor = await requireActionUserId(copy.unauthorizedMessage);
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        return {
            automation: await action({
                automationId: parsed.data.automationId,
                userId: actor.userId,
            }),
            status: "SUCCESS",
        };
    } catch (error) {
        return handleAutomationActionError(error, copy.fallbackMessage);
    }
}

function handleAutomationActionError(error: unknown, fallbackMessage: string) {
    return handleActionError({
        codeToStatus: STATUS_MAP,
        error,
        errorFactory: AutomationError,
        fallbackMessage,
        log,
    });
}
