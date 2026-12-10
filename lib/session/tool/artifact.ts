import { tool } from "ai";
import * as z from "zod";
import { ArtifactError } from "@/lib/artifacts/error";
import type { ArtifactWithCollections } from "@/lib/artifacts/record";

const ARTIFACT_CONTENT_LENGTH_MAX = 100_000;

const ReadArtifactInputSchema = z.strictObject({
    itemId: z.string().trim().min(1).max(64),
});

const CreateArtifactNoteInputSchema = z.strictObject({
    collectionIds: z
        .array(z.string().trim().min(1).max(64))
        .max(100)
        .optional(),
    contentMarkdown: z
        .string()
        .trim()
        .min(1)
        .max(ARTIFACT_CONTENT_LENGTH_MAX)
        .describe(
            "Complete note as Markdown, including headings, paragraphs, lists, and citation links. Unsupported markup is removed."
        ),
    idempotencyKey: z
        .string()
        .trim()
        .min(1)
        .max(128)
        .describe(
            "Stable key for this document within the request. Reuse it and the original content when retrying. Use different keys for separate documents."
        ),
});

const UpdateArtifactNoteInputSchema = z.strictObject({
    contentMarkdown: z
        .string()
        .trim()
        .min(1)
        .max(ARTIFACT_CONTENT_LENGTH_MAX)
        .describe(
            "Complete replacement document as Markdown. Preserve existing content unless the requested edit changes it."
        ),
    expectedUpdatedAt: z.iso
        .datetime()
        .describe(
            "Copy updatedAt from get_artifact. A stale value returns a conflict; read again before adapting the edit."
        ),
    itemId: z.string().trim().min(1).max(64),
});

const SaveArtifactBookmarkInputSchema = z.strictObject({
    caption: z.string().trim().max(500).optional(),
    url: z.url({ protocol: /^https?$/u }).max(2048),
});

interface ArtifactToolState {
    changedArtifactIds: Set<string>;
    operationSummaries: string[];
}

export function buildArtifactTools(args: {
    context: { operationScope: string; userId: string };
    onCreated?: (itemId: string) => void;
    state?: ArtifactToolState;
}) {
    return {
        get_artifact: tool({
            description:
                "Read a saved bookmark or the complete Markdown and text of a note by itemId. Use search_library to find IDs. Read a note before editing it; retain its updatedAt value. IDs are tool control data and must not be shown to the user.",
            execute: (input) =>
                runArtifactTool(async () => {
                    const { findArtifactById } = await import(
                        "@/lib/artifacts/service"
                    );
                    const item = await findArtifactById({
                        itemId: input.itemId,
                        userId: args.context.userId,
                    });
                    return item
                        ? artifactToolResult(item)
                        : {
                              error: "not_found",
                              message:
                                  "This saved item is no longer available.",
                          };
                }),
            inputSchema: ReadArtifactInputSchema,
        }),
        create_note: tool({
            description:
                "Save a new editable note, memo, summary, or learning plan to the user's library when the user requests a lasting document. Ordinary conversational answers stay in chat. Use update_note to edit an identified target. Use Markdown to preserve formatting and citation links.",
            execute: (input) =>
                runArtifactTool(async () => {
                    const { createArtifactNote } = await import(
                        "@/lib/artifacts/service"
                    );
                    const { created, item } = await createArtifactNote(
                        args.context.userId,
                        input.contentMarkdown,
                        input.collectionIds ?? [],
                        `${args.context.operationScope}:note:${input.idempotencyKey}`
                    );
                    recordArtifactMutation(
                        args.state,
                        item.id,
                        "Saved a note to your library."
                    );
                    if (created) {
                        args.onCreated?.(item.id);
                    }
                    return artifactToolResult(item);
                }),
            inputSchema: CreateArtifactNoteInputSchema,
        }),
        save_bookmark: tool({
            description:
                "Save an HTTP or HTTPS bookmark when the user asks to save a link. Re-saving the same URL is safe. Save authored analysis in a separate note.",
            execute: (input) =>
                runArtifactTool(async () => {
                    const { saveArtifactLink } = await import(
                        "@/lib/artifacts/service"
                    );
                    const { created, item } = await saveArtifactLink({
                        ...input,
                        userId: args.context.userId,
                    });
                    recordArtifactMutation(
                        args.state,
                        item.id,
                        "Saved a bookmark to your library."
                    );
                    if (created) {
                        args.onCreated?.(item.id);
                    }
                    return artifactToolResult(item);
                }),
            inputSchema: SaveArtifactBookmarkInputSchema,
        }),
        update_note: tool({
            description:
                "Update an existing note in place when the user's request identifies that note as the target. First read the full note with get_artifact and copy its updatedAt into expectedUpdatedAt. Leave ambiguous targets unchanged. On conflict, read again and preserve intervening edits.",
            execute: (input) =>
                runArtifactTool(async () => {
                    const { updateArtifactNote } = await import(
                        "@/lib/artifacts/service"
                    );
                    const item = await updateArtifactNote(
                        args.context.userId,
                        input.itemId,
                        input.contentMarkdown,
                        new Date(input.expectedUpdatedAt)
                    );
                    recordArtifactMutation(
                        args.state,
                        item.id,
                        "Updated your note."
                    );
                    return artifactToolResult(item);
                }),
            inputSchema: UpdateArtifactNoteInputSchema,
        }),
    };
}

function recordArtifactMutation(
    state: ArtifactToolState | undefined,
    itemId: string,
    summary: string
): void {
    if (!state) {
        return;
    }
    state.changedArtifactIds.add(itemId);
    state.operationSummaries.push(summary);
}

function artifactToolResult(item: ArtifactWithCollections) {
    return {
        caption: item.caption,
        collectionIds: item.collections.map((collection) => collection.id),
        contentMarkdown: item.contentMarkdown,
        contentText: item.contentText,
        id: item.id,
        kind: item.kind,
        updatedAt: item.updatedAt.toISOString(),
        url: item.url,
    };
}

async function runArtifactTool<T>(
    operation: () => Promise<T>
): Promise<T | { error: string; message: string }> {
    try {
        return await operation();
    } catch (error) {
        if (ArtifactError.isInstance(error)) {
            return { error: error.data.code, message: error.data.message };
        }
        throw error;
    }
}
