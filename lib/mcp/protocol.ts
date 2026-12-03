/**
 * Wire-format contracts for the MCP server.
 *
 * The zod schemas here are the single source of truth for the JSON that
 * flows into (tool args) and out of (`structuredContent`) every MCP tool.
 * Both `lib/session/mcp/service.ts` and `app/mcp/route.ts`
 * consume these — routes for `registerTool`'s `inputSchema` / `outputSchema`,
 * services via `z.infer` for their return types. There's no parallel
 * TypeScript type definition: drift between validator and consumer is
 * structurally impossible.
 */

import * as z from "zod";
import { ARTIFACT_HOSTS } from "@/lib/integrations/registry";

const ARTIFACT_ID_MAX_LENGTH = 64;
const COLLECTION_ID_MAX_LENGTH = 64;
const SEARCH_QUERY_MIN_LENGTH = 2;
const SEARCH_QUERY_MAX_LENGTH = 200;
const URL_MAX_LENGTH = 2048;
const CAPTION_MAX_LENGTH = 500;
const NOTE_TEXT_MAX_LENGTH = 100_000;
const IDEMPOTENCY_KEY_MAX_LENGTH = 128;
const ARTIFACT_LIST_LIMIT_MAX = 50;
const ARTIFACT_LIST_LIMIT_DEFAULT = 20;

export const MCP_NOTE_PREVIEW_MAX_LENGTH = 240;

export const McpCollectionItemSchema = z.object({
    id: z.string(),
    name: z.string(),
});

const McpArtifactFieldsSchema = z.object({
    caption: z.string().nullable(),
    collections: z.array(McpCollectionItemSchema),
    createdAt: z.iso.datetime(),
    favoritedAt: z.iso.datetime().nullable(),
    id: z.string(),
    isFavorite: z.boolean(),
    kind: z.enum(["link", "document"]),
    host: z.enum(ARTIFACT_HOSTS),
    updatedAt: z.iso.datetime(),
    url: z.string().nullable(),
});

export const McpArtifactSchema = McpArtifactFieldsSchema.extend({
    contentMarkdown: z
        .string()
        .nullable()
        .describe("Complete note body as Markdown. Null for links."),
    contentText: z
        .string()
        .nullable()
        .describe(
            "Full plain text for a note; null for items without note text."
        ),
});

export const McpArtifactSummarySchema = McpArtifactFieldsSchema.extend({
    notePreview: z
        .string()
        .max(MCP_NOTE_PREVIEW_MAX_LENGTH)
        .nullable()
        .describe(
            `Up to ${MCP_NOTE_PREVIEW_MAX_LENGTH} characters of note text around the first search match, or from the beginning when browsing. Null for items without note text.`
        ),
});

// Standalone collections payload includes item counts because the tool
// description promises them. `McpCollectionItemSchema` (with only id+name)
// is reused for collections nested inside a Artifact — those don't carry
// counts because the per-item payload would need a separate aggregated
// fetch for each one's collections. Keep the two schemas distinct so the
// difference stays explicit at every call site.
export const McpCollectionWithCountItemSchema = z.object({
    id: z.string(),
    itemCount: z.number().int().nonnegative(),
    name: z.string(),
});

export const McpArtifactListOutputSchema = z.object({
    hasMore: z.boolean(),
    items: z.array(McpArtifactSummarySchema),
    nextOffset: z.number().int().nonnegative().optional(),
    offset: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
});

export const McpArtifactListInputSchema = z.object({
    collectionId: z
        .string()
        .trim()
        .min(1)
        .max(COLLECTION_ID_MAX_LENGTH)
        .optional()
        .describe(
            "Filter results to a specific collection ID. Must be a non-blank, trimmed string; empty values are rejected so call sites don't silently pass an empty string as a filter."
        ),
    limit: z
        .number()
        .int()
        .min(1)
        .max(ARTIFACT_LIST_LIMIT_MAX)
        .default(ARTIFACT_LIST_LIMIT_DEFAULT)
        .describe(
            `Maximum number of items to return. Defaults to ${ARTIFACT_LIST_LIMIT_DEFAULT}. Capped at ${ARTIFACT_LIST_LIMIT_MAX}.`
        ),
    offset: z
        .number()
        .int()
        .min(0)
        .default(0)
        .describe(
            "Number of items to skip for pagination. Use alongside `limit` to page through results."
        ),
    search: z
        .string()
        .trim()
        .min(SEARCH_QUERY_MIN_LENGTH)
        .max(SEARCH_QUERY_MAX_LENGTH)
        .optional()
        .describe(
            "Every word must occur in the same item’s caption, URL, or note text, in any order and regardless of case."
        ),
});

const McpItemIdInputSchema = z.object({
    itemId: z
        .string()
        .trim()
        .min(1)
        .max(ARTIFACT_ID_MAX_LENGTH)
        .describe(
            "The unique ID of a library item. Shared by the get and delete tools."
        ),
});

// `_get` and `_delete` consume the same `{itemId}` shape. Each tool's
// semantic is conveyed by the tool's `description`; the schema stays
// canonical here so we don't drift.
export const McpGetArtifactInputSchema = McpItemIdInputSchema;
export const McpDeleteArtifactInputSchema = McpItemIdInputSchema;

// `add_library_item` enforces these semantic rules:
//
//   1. A save accepts exactly one of `url`, `contentText`, and `contentMarkdown`.
//   2. `url` must be http(s); `parseStandaloneUrl` (lib/common/url) also
//      rejects non-http schemes, so the validator must match.
//   3. Note creation requires an idempotency key so retries return the same
//      note instead of creating duplicates.
//
const McpNoteMarkdownSchema = z
    .string()
    .min(1)
    .max(NOTE_TEXT_MAX_LENGTH)
    .refine((value) => value.trim().length > 0, "Enter note content.")
    .describe("Complete note body as Markdown.");

const McpAddLibraryNoteSchema = z.strictObject({
    idempotencyKey: z
        .string()
        .trim()
        .min(1)
        .max(IDEMPOTENCY_KEY_MAX_LENGTH)
        .describe(
            "Unique key for this note creation. Retry with the same key and content. Use a new key for a new note."
        ),
    contentText: z
        .string()
        .trim()
        .min(1)
        .max(NOTE_TEXT_MAX_LENGTH)
        .describe("Plain text for the note to create."),
});

const McpAddLibraryBookmarkSchema = z.strictObject({
    caption: z
        .string()
        .trim()
        .max(CAPTION_MAX_LENGTH)
        .optional()
        .describe("Optional caption or title for the saved bookmark."),
    url: z
        .string()
        .trim()
        .max(URL_MAX_LENGTH)
        .refine(
            (value) =>
                value.startsWith("http://") || value.startsWith("https://"),
            { message: "URL must use the http or https scheme." }
        )
        .describe(
            "Fully qualified http(s) URL to save as a bookmark. Saving the same URL again is safe and reuses the existing item."
        ),
});

const McpAddLibraryNoteMarkdownSchema = McpAddLibraryNoteSchema.omit({
    contentText: true,
}).extend({
    contentMarkdown: McpNoteMarkdownSchema,
});

export const McpAddArtifactInputSchema = z.union([
    McpAddLibraryNoteSchema,
    McpAddLibraryNoteMarkdownSchema,
    McpAddLibraryBookmarkSchema,
]);

const McpUpdateNoteIdentitySchema = z.strictObject({
    expectedUpdatedAt: z.iso
        .datetime()
        .describe(
            "Copy updatedAt from get_library_item. A stale token returns a conflict."
        ),
    itemId: z.string().trim().min(1).max(ARTIFACT_ID_MAX_LENGTH),
});

export const McpUpdateArtifactInputSchema = z.union([
    McpUpdateNoteIdentitySchema.extend({
        contentText: z.string().trim().min(1).max(NOTE_TEXT_MAX_LENGTH),
    }),
    McpUpdateNoteIdentitySchema.extend({
        contentMarkdown: McpNoteMarkdownSchema,
    }),
]);

export const McpDeleteArtifactOutputSchema = z.object({
    alreadyDeleted: z.boolean(),
    ok: z.literal(true),
});

export const McpCollectionListOutputSchema = z.object({
    collections: z.array(McpCollectionWithCountItemSchema),
    total: z.number().int().nonnegative(),
});
