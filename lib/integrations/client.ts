import copy from "copy-to-clipboard";
import type { useMessages } from "gt-next";
import type { useLocalizeHref } from "gt-next/link";
import * as z from "zod";
import { authClient } from "@/lib/auth/client";
import { CACHE_SITE_OPEN_AND_SYNC_EVENT } from "@/lib/common/constants";
import { getErrorMessage } from "@/lib/common/error";
import { asRecord } from "@/lib/common/object";
import { openExternalUrl } from "@/lib/common/url";
import {
    IntegrationApiError,
    IntegrationConnectionError,
} from "@/lib/integrations/error";
import type {
    CopyPromptBehavior,
    ExtensionOpenBehavior,
    GooglePhotosPickerSyncBehavior,
    OAuthLinkConnectBehavior,
    RouteSyncBehavior,
} from "@/lib/integrations/registry";
import { SYNC_NOTICE_MESSAGES } from "@/lib/integrations/registry";
import { executeGooglePhotosPickerFlow } from "@/lib/integrations/sources/google-photos/client";
import { GOOGLE_PHOTOS_PICKER_SCOPE } from "./sources/google-photos/shared";

const CONNECTION_FLOW_ERROR_MESSAGE = "Failed to start the connection";

const RedirectUrlSchema = z.object({ url: z.string().min(1) });

const RouteSyncResponseSchema = z.object({
    errors: z.array(z.unknown()).optional(),
    importedCount: z.number(),
    truncated: z.boolean().optional(),
});
type RouteSyncResponse = z.infer<typeof RouteSyncResponseSchema>;

const CopyPromptResponseSchema = z.object({ prompt: z.string().min(1) });

export type TranslateMessage = ReturnType<typeof useMessages>;

function navigateTo(url: string) {
    window.location.assign(url);
}

function extractRedirectUrl(payload: unknown): string | null {
    const root = asRecord(payload);
    const data = asRecord(root?.data) ?? root;
    const parsed = RedirectUrlSchema.safeParse(data);

    return parsed.success ? parsed.data.url : null;
}

// The extension opens its own tab for auto-sync. Opening one here too would duplicate it.
export function executeOpenBehavior(
    behavior: ExtensionOpenBehavior,
    extensionInstalled: boolean
) {
    if (
        extensionInstalled &&
        behavior.autoSync &&
        typeof window !== "undefined"
    ) {
        window.postMessage(
            {
                openURL: behavior.openURL,
                type: CACHE_SITE_OPEN_AND_SYNC_EVENT,
            },
            window.location.origin
        );
        return;
    }

    const targetUrl =
        extensionInstalled || !behavior.installURL
            ? behavior.openURL
            : behavior.installURL;

    openExternalUrl(targetUrl);
}

export async function executeConnectBehavior(
    behavior: OAuthLinkConnectBehavior,
    localizeHref: ReturnType<typeof useLocalizeHref>
) {
    const linkSocialResponse = await authClient.linkSocial({
        callbackURL: localizeHref(behavior.callbackURL),
        disableRedirect: true,
        errorCallbackURL: localizeHref(behavior.errorCallbackURL),
        provider: behavior.providerId,
        ...(behavior.providerId === "google" && {
            scopes: [GOOGLE_PHOTOS_PICKER_SCOPE],
            additionalParams: {
                access_type: "offline",
                prompt: "select_account consent",
            },
        }),
    });

    if (linkSocialResponse.error) {
        throw new IntegrationConnectionError(
            {
                cause: linkSocialResponse.error,
                message:
                    linkSocialResponse.error.message ??
                    CONNECTION_FLOW_ERROR_MESSAGE,
                operation: "executeConnectBehavior.oauthLink",
            },
            { cause: linkSocialResponse.error }
        );
    }

    const url =
        linkSocialResponse.data?.url ?? extractRedirectUrl(linkSocialResponse);
    if (!url) {
        throw new IntegrationConnectionError(
            {
                cause: linkSocialResponse,
                message: CONNECTION_FLOW_ERROR_MESSAGE,
                operation: "executeConnectBehavior.oauthLink",
            },
            { cause: linkSocialResponse }
        );
    }

    navigateTo(url);
}

/**
 * Renders the result of a sync: the imported count plus the notices the
 * import pipeline reports about the run.
 */
function formatSyncSuccessMessage(
    behavior: GooglePhotosPickerSyncBehavior | RouteSyncBehavior,
    importedCount: number,
    payload: Pick<RouteSyncResponse, "errors" | "truncated">,
    m: TranslateMessage
): string {
    const parts = [m(behavior.successMessage, { count: importedCount })];

    if (payload.truncated) {
        parts.push(m(SYNC_NOTICE_MESSAGES.truncated));
    }
    if (
        behavior.failureMessage &&
        payload.errors !== undefined &&
        payload.errors.length > 0
    ) {
        parts.push(m(behavior.failureMessage));
    }

    return parts.join(" ");
}

export async function executeRouteSyncBehavior(
    behavior: RouteSyncBehavior,
    m: TranslateMessage
): Promise<string | null> {
    const response = await fetch(behavior.path, {
        method: behavior.method,
    });
    const payload = await response.json().catch(() => null);

    const parsedPayload = RouteSyncResponseSchema.safeParse(payload);
    if (!(response.ok && parsedPayload.success)) {
        throw new IntegrationApiError(
            {
                cause: payload,
                message: getErrorMessage(payload, m(behavior.errorMessage)),
                operation: "executeRouteSyncBehavior",
                status: response.status,
            },
            { cause: payload }
        );
    }

    return formatSyncSuccessMessage(
        behavior,
        parsedPayload.data.importedCount,
        parsedPayload.data,
        m
    );
}

export async function executeSyncBehavior(
    behavior: GooglePhotosPickerSyncBehavior | RouteSyncBehavior,
    m: TranslateMessage
): Promise<string | null> {
    switch (behavior.kind) {
        case "route":
            return executeRouteSyncBehavior(behavior, m);
        case "google-photos-picker": {
            const { importedCount } = await executeGooglePhotosPickerFlow();
            return formatSyncSuccessMessage(behavior, importedCount, {}, m);
        }
        default:
            throw new Error(
                `Unhandled sync behavior: ${behavior satisfies never}.`
            );
    }
}

/**
 * Fetches a setup prompt from an API route and copies it to the clipboard.
 */
export async function executeCopyPromptBehavior(
    behavior: CopyPromptBehavior
): Promise<void> {
    const response = await fetch(behavior.path, { method: "POST" });
    if (!response.ok) {
        throw new IntegrationConnectionError({
            message: "Could not retrieve the setup prompt.",
            operation: "executeCopyPromptBehavior",
        });
    }

    const data = await response.json().catch(() => null);
    const parsedPrompt = CopyPromptResponseSchema.safeParse(data);
    const prompt = parsedPrompt.success ? parsedPrompt.data.prompt : undefined;

    if (!prompt) {
        throw new IntegrationConnectionError({
            message: "Setup prompt is unavailable.",
            operation: "executeCopyPromptBehavior",
        });
    }

    await copy(prompt);
}
