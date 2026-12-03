"use server";

import * as z from "zod";
import { isUnauthenticated, requireActionUserId } from "@/lib/auth/session";
import type { ActionErrorWithoutNotFound } from "@/lib/common/action";
import { getValidationErrorMessage } from "@/lib/common/action";
import { ACTION_STATUS } from "@/lib/common/constants";

const LINK_FAVICON_MAX_URL_LENGTH = 4096;
const LINK_FAVICON_MAX_URLS = 12;

const LinkFaviconsInputSchema = z.object({
    urls: z
        .array(z.string().min(1).max(LINK_FAVICON_MAX_URL_LENGTH))
        .min(1)
        .max(LINK_FAVICON_MAX_URLS),
});

export type LinkFaviconsResult =
    | {
          faviconUrls: Array<string | null>;
          status: typeof ACTION_STATUS.SUCCESS;
      }
    | ActionErrorWithoutNotFound;

export async function getLinkFavicons(input: {
    urls: string[];
}): Promise<LinkFaviconsResult> {
    const parsed = LinkFaviconsInputSchema.safeParse(input);
    if (!parsed.success) {
        return {
            message: getValidationErrorMessage(
                parsed,
                "We couldn't load the site icons."
            ),
            status: ACTION_STATUS.INVALID,
        };
    }

    const actor = await requireActionUserId("Sign in again to preview links.");
    if (isUnauthenticated(actor)) {
        return actor;
    }

    const { fetchLinkFavicons } = await import("./service");

    return {
        faviconUrls: await fetchLinkFavicons(parsed.data.urls),
        status: ACTION_STATUS.SUCCESS,
    };
}
