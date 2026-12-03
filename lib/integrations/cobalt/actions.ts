"use server";

import * as z from "zod";
import { isUnauthenticated, requireActionUserId } from "@/lib/auth/session";
import type { ActionErrorWithoutNotFound } from "@/lib/common/action";
import { getValidationErrorMessage } from "@/lib/common/action";
import { ACTION_STATUS } from "@/lib/common/constants";
import { createLogger } from "@/lib/common/logs/console/logger";
import { resolveCobaltDownloadUrl } from "./service";

const log = createLogger("integrations:cobalt:actions");

const MediaDownloadInputSchema = z.object({
    url: z.string().trim().min(1, "A valid URL is required to download media."),
});

export type MediaDownloadResult =
    | {
          downloadUrl: string;
          status: typeof ACTION_STATUS.SUCCESS;
      }
    | ActionErrorWithoutNotFound;

export async function downloadMedia(url: string): Promise<MediaDownloadResult> {
    const parsed = MediaDownloadInputSchema.safeParse({ url });
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                "A valid URL is required to download media."
            ),
            status: ACTION_STATUS.INVALID,
        };
    }

    const actor = await requireActionUserId("Sign in again to download media.");
    if (isUnauthenticated(actor)) {
        return actor;
    }

    const result = await resolveCobaltDownloadUrl(parsed.data.url);
    if (result.status === ACTION_STATUS.ERROR) {
        log.error("Failed to resolve media download", {
            message: result.message,
        });
    }
    return result;
}
