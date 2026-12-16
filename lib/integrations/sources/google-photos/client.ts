import { isAbortError } from "@/lib/common/abort";
import { getErrorMessage } from "@/lib/common/error";
import { waitForRetry } from "@/lib/common/retry";
import { fetchWithTimeout } from "@/lib/common/timeout";
import {
    IntegrationApiError,
    IntegrationConnectionError,
} from "@/lib/integrations/error";
import type { ImportResponse, SessionCreateResponse } from "./shared";
import {
    ImportResponseSchema,
    parseGooglePhotosDuration,
    SessionCreateResponseSchema,
    SessionPollResponseSchema,
} from "./shared";

// Mirrors GOOGLE_PHOTOS_PICKER_TIMEOUT_MS on the server side.
const PICKER_REQUEST_TIMEOUT_MS = 30_000;
// Importing candidates is sequential server-side work with no server deadline,
// so the bound only prevents an indefinite hang; it is not a latency budget.
const PICKER_IMPORT_TIMEOUT_MS = 5 * 60_000;

function createGooglePhotosApiError(args: {
    cause?: unknown;
    message: string;
    operation: string;
    status: number;
}): IntegrationApiError {
    return new IntegrationApiError(
        {
            cause: args.cause,
            integrationId: "google-photos",
            message: args.message,
            operation: args.operation,
            status: args.status,
        },
        {
            cause: args.cause,
        }
    );
}

function createGooglePhotosConnectionError(args: {
    cause?: unknown;
    message: string;
    operation: string;
}): IntegrationConnectionError {
    return new IntegrationConnectionError(
        {
            cause: args.cause,
            integrationId: "google-photos",
            message: args.message,
            operation: args.operation,
        },
        {
            cause: args.cause,
        }
    );
}

async function createPickerSessionRequest(): Promise<SessionCreateResponse> {
    const response = await fetchWithTimeout(
        "/api/integrations/google-photos/picker/session",
        {
            method: "POST",
        },
        PICKER_REQUEST_TIMEOUT_MS
    );
    const raw = await response.json().catch(() => null);
    const parsed = SessionCreateResponseSchema.safeParse(raw);

    if (!(response.ok && parsed.success)) {
        throw createGooglePhotosApiError({
            cause: raw,
            message: getErrorMessage(
                raw,
                "Could not start Google Photos Picker. Reconnect Google and try again."
            ),
            operation: "createPickerSessionRequest",
            status: response.status,
        });
    }

    return parsed.data;
}

async function pollUntilMediaSelected(
    sessionId: string,
    accountId: string,
    timeoutIn: string | null
): Promise<void> {
    const startedAt = Date.now();
    const parsedSeconds = parseGooglePhotosDuration(timeoutIn);
    const timeoutMs =
        parsedSeconds === null || parsedSeconds <= 0
            ? 5 * 60_000
            : Math.round(parsedSeconds * 1000);

    const deadlineMs = startedAt + timeoutMs;

    while (Date.now() < deadlineMs) {
        const response = await fetchWithTimeout(
            `/api/integrations/google-photos/picker/session?id=${encodeURIComponent(sessionId)}&accountId=${encodeURIComponent(accountId)}`,
            { method: "GET" },
            Math.max(0, deadlineMs - Date.now())
        ).catch((error: unknown) => {
            // A deadline abort falls through to the timeout error below.
            if (isAbortError(error)) {
                return null;
            }
            throw error;
        });

        if (response === null) {
            break;
        }
        const raw = await response.json().catch(() => null);
        const parsed = SessionPollResponseSchema.safeParse(raw);

        if (!(response.ok && parsed.success)) {
            throw createGooglePhotosApiError({
                cause: raw,
                message: getErrorMessage(
                    raw,
                    "Could not read picker status. Try again."
                ),
                operation: "pollUntilMediaSelected",
                status: response.status,
            });
        }

        if (parsed.data.mediaItemsSet) {
            return;
        }

        const remainingMs = Math.max(0, deadlineMs - Date.now());
        await waitForRetry(
            Math.min(Math.max(1000, parsed.data.pollIntervalMs), remainingMs)
        );
    }

    throw createGooglePhotosConnectionError({
        message:
            "Selection timed out. Open the picker again and confirm your media.",
        operation: "pollUntilMediaSelected",
    });
}

async function importSelectedMedia(
    sessionId: string,
    accountId: string
): Promise<ImportResponse> {
    const response = await fetchWithTimeout(
        "/api/integrations/google-photos/picker/import",
        {
            body: JSON.stringify({ accountId, sessionId }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
        },
        PICKER_IMPORT_TIMEOUT_MS
    );
    const raw = await response.json().catch(() => null);
    const parsed = ImportResponseSchema.safeParse(raw);

    if (!(response.ok && parsed.success)) {
        throw createGooglePhotosApiError({
            cause: raw,
            message: getErrorMessage(
                raw,
                "Import failed. Ensure Photos permission is granted, then try again."
            ),
            operation: "importSelectedMedia",
            status: response.status,
        });
    }

    return parsed.data;
}

export async function executeGooglePhotosPickerFlow(): Promise<{
    importedCount: number;
}> {
    const createPayload = await createPickerSessionRequest();

    if (!createPayload.pickerUri) {
        throw createGooglePhotosApiError({
            cause: createPayload,
            message: "Picker URL is missing. Try again.",
            operation: "executeGooglePhotosPickerFlow",
            status: 502,
        });
    }

    window.open(createPayload.pickerUri, "_blank", "noopener,noreferrer");
    await pollUntilMediaSelected(
        createPayload.sessionId,
        createPayload.accountId,
        createPayload.timeoutIn
    );
    const importPayload = await importSelectedMedia(
        createPayload.sessionId,
        createPayload.accountId
    );

    return { importedCount: importPayload.importedCount };
}
