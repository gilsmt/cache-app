import { ArtifactError } from "@/lib/artifacts/error";

const MCP_ARTIFACT_ERROR_MESSAGES = {
    conflict:
        "This note changed while you were editing it. Read it again before saving.",
    deleted:
        "This note was already deleted. Use a new idempotencyKey to create another note.",
    idempotency_conflict:
        "This idempotencyKey was already used for different content. Use a new key for a new note.",
    invalid_url: "Enter a valid HTTP or HTTPS URL.",
    link_trashed:
        "This link is in Recently Deleted. Restore it to save it again.",
    not_found: "This saved item is no longer available.",
    url_too_long: "This URL is too long to save.",
} as const;

export function getMcpArtifactErrorMessage(error: unknown): string | null {
    if (!ArtifactError.isInstance(error)) {
        return null;
    }
    return MCP_ARTIFACT_ERROR_MESSAGES[error.data.code];
}
