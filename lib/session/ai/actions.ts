"use server";

import { request as getArcjetRequest } from "@arcjet/next";
import { revalidatePath } from "next/cache";
import { isUnauthenticated, requireActionAuth } from "@/lib/auth/session";
import { getValidationErrorMessage } from "@/lib/common/action";
import { createLogger } from "@/lib/common/logs/console/logger";
import type { GenerationActionStatus } from "@/lib/session/ai/error";
import { mapGenerationFailure } from "@/lib/session/ai/error";
import { resolveAgentViewPage } from "../tool/agent-view";
import type {
    AgentViewPage,
    AgentViewPageRequest,
    AssistantComposerPatch,
    AssistantRequest,
} from "../tool/composer";
import {
    AgentViewPageRequestSchema,
    AssistantRequestSchema,
} from "../tool/composer";
import { assistantAgent } from "./agents";
import { createAgentRunState, runAgent } from "./runner";

const log = createLogger("intelligence:assistant");

export type AssistantResult =
    | {
          changedArtifactIds: string[];
          createdArtifactIds: string[];
          markdown: string;
          operations: AssistantComposerPatch[];
          status: "SUCCESS";
          view?: AgentViewPage | null;
      }
    | {
          changedArtifactIds: string[];
          createdArtifactIds: string[];
          markdown?: string;
          message: string;
          status: GenerationActionStatus;
      };

export async function runAssistant(
    input: AssistantRequest
): Promise<AssistantResult> {
    const parsed = AssistantRequestSchema.safeParse(input);
    if (!parsed.success) {
        return {
            changedArtifactIds: [],
            createdArtifactIds: [],
            message: getValidationErrorMessage(
                parsed,
                "Enter a valid assistant request."
            ),
            status: "INVALID",
        };
    }

    const actor = await requireActionAuth(
        "Sign in again to use the assistant."
    );
    if (isUnauthenticated(actor)) {
        return {
            ...actor,
            changedArtifactIds: [],
            createdArtifactIds: [],
        };
    }

    const state = createAgentRunState();
    try {
        const result = await runAgent({
            agent: assistantAgent,
            input: parsed.data,
            state,
            request: await getArcjetRequest(),
            userId: actor.userId,
        });

        return {
            changedArtifactIds: [...state.changedArtifactIds],
            createdArtifactIds: [...state.createdArtifactIds],
            markdown: result.markdown,
            operations: result.state.operations,
            status: "SUCCESS",
            view: result.state.view ?? null,
        };
    } catch (error) {
        const failure = mapGenerationFailure(error, {
            fallbackMessage: "We couldn't ask the assistant right now.",
            logLabel: "run the assistant",
        });

        return {
            ...failure,
            changedArtifactIds: [...state.changedArtifactIds],
            createdArtifactIds: [...state.createdArtifactIds],
            ...(failure.status === "ERROR" && {
                markdown:
                    "The assistant could not complete that request. Please try again.",
            }),
        };
    } finally {
        if (state.changedArtifactIds.size > 0) {
            revalidatePath("/library");
        }
    }
}

export type AgentViewPageActionResult =
    | {
          itemIds: string[];
          nextOffset: number | null;
          status: "SUCCESS";
          truncated: boolean;
      }
    | {
          message: string;
          status: "ERROR" | "INVALID" | "UNAUTHORIZED";
      };

export async function getAgentViewPage(
    input: AgentViewPageRequest
): Promise<AgentViewPageActionResult> {
    const parsed = AgentViewPageRequestSchema.safeParse(input);
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                "Enter a valid view page request."
            ),
            status: "INVALID",
        };
    }

    const actor = await requireActionAuth(
        "Sign in again to use the assistant."
    );
    if (isUnauthenticated(actor)) {
        return actor;
    }

    try {
        const page = await resolveAgentViewPage({
            offset: parsed.data.offset,
            query: parsed.data.query,
            userId: actor.userId,
        });

        return {
            itemIds: page.itemIds,
            nextOffset: page.nextOffset,
            status: "SUCCESS",
            truncated: page.truncated,
        };
    } catch (error) {
        log.error("Failed to resolve agent view page", error);
        return {
            message: "We couldn't load more results right now.",
            status: "ERROR",
        };
    }
}
