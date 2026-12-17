import type {
    CallToolResult,
    McpServer,
    ServerContext,
} from "@modelcontextprotocol/server";
import type { McpHandlerOptions } from "mcp-handler";
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import * as z from "zod";
import { ArtifactError } from "@/lib/artifacts/error";
import { findArtifactById } from "@/lib/artifacts/service";
import { trashArtifact } from "@/lib/artifacts/trash";
import { listCollectionCounts } from "@/lib/collections/service";
import { createLogger } from "@/lib/common/logs/console/logger";
import { isTrustedCacheWebOrigin } from "@/lib/common/security/origins";
import type { McpScope } from "@/lib/mcp/auth";
import { isMcpScope } from "@/lib/mcp/auth";
import { getMcpArtifactErrorMessage } from "@/lib/mcp/error";
import {
    McpAddArtifactInputSchema,
    McpArtifactListInputSchema,
    McpArtifactListOutputSchema,
    McpArtifactSchema,
    McpArtifactSummarySchema,
    McpCollectionListOutputSchema,
    McpDeleteArtifactInputSchema,
    McpDeleteArtifactOutputSchema,
    McpGetArtifactInputSchema,
    McpUpdateArtifactInputSchema,
} from "@/lib/mcp/protocol";
import { checkMcpRateLimit, MCP_RATE_BUCKETS } from "@/lib/mcp/rate-limit";
import {
    addArtifact,
    listMcpArtifacts,
    toMcpArtifact,
    toMcpArtifactSummary,
    updateArtifact,
    verifyMcpAuthToken,
} from "@/lib/mcp/service";

const log = createLogger("mcp.route");

function resolveAuth(extra: ServerContext): {
    scopes: McpScope[];
    userId: string;
} | null {
    const authInfo = extra.http?.authInfo;
    let userId: string | null = null;
    if (typeof authInfo?.extra?.userId === "string") {
        userId = authInfo.extra.userId;
    } else if (typeof authInfo?.clientId === "string") {
        userId = authInfo.clientId;
    }
    if (!userId) {
        return null;
    }
    const scopes = (authInfo?.scopes ?? []).filter(isMcpScope);
    return { scopes, userId };
}

function textErrorResult(message: string): CallToolResult {
    return {
        content: [{ text: message, type: "text" }],
        isError: true,
    };
}

function okResult<T extends Record<string, unknown>>(
    payload: T,
    text?: string
): CallToolResult {
    return {
        content: [{ text: text ?? JSON.stringify(payload), type: "text" }],
        structuredContent: payload,
    };
}

/**
 * Return tool errors so MCP clients can switch tokens or retry after a rate limit.
 */
async function authorizeToolCall(
    extra: ServerContext,
    ...requiredScopes: [McpScope, ...McpScope[]]
): Promise<
    { scopes: McpScope[]; userId: string } | { result: CallToolResult }
> {
    const auth = resolveAuth(extra);
    if (!auth) {
        return {
            result: textErrorResult("Unauthorized: missing or invalid token."),
        };
    }
    const missingScope = requiredScopes.find(
        (scope) => !auth.scopes.includes(scope)
    );
    if (missingScope) {
        return {
            result: textErrorResult(
                `Forbidden: token grants fewer scopes than required for this tool (need \`${missingScope}\`).`
            ),
        };
    }
    const bucket = requiredScopes.includes("library:write")
        ? MCP_RATE_BUCKETS.write
        : MCP_RATE_BUCKETS.read;
    const gate = await checkMcpRateLimit(auth.userId, bucket);
    if (gate.limited) {
        return {
            result: rateLimitResult(
                bucket,
                gate.retryAfterSeconds,
                auth.userId
            ),
        };
    }
    return auth;
}

function rateLimitResult(
    bucket: { limit: number; name: string },
    retryAfterSeconds: number,
    userId: string
): CallToolResult {
    log.warn(`rate limit hit (${bucket.name})`, {
        retryAfterSeconds,
        userId,
    });
    return {
        content: [
            {
                text: `Rate limit reached for \`${bucket.name}\` operations. Retry in about ${retryAfterSeconds} seconds.`,
                type: "text",
            },
        ],
        isError: true,
    };
}

/**
 * Logs the underlying error with full context and returns a stable,
 * machine-readable message to the MCP client. We never echo
 * `error.message` because it can carry DB schema names, stack paths, or
 * third-party API hints that aid an attacker probing the integration.
 */
function handleToolError(
    toolName: string,
    fallbackMessage: string,
    userId: string,
    error: unknown
): CallToolResult {
    log.error(`${toolName} failed`, { error, userId });
    return textErrorResult(fallbackMessage);
}

// Tool handlers. The MCP SDK validates input against `inputSchema` before
// invoking the callback, so the typed `args` are already safe.

async function handleListArtifacts(
    args: z.infer<typeof McpArtifactListInputSchema>,
    extra: ServerContext
): Promise<CallToolResult> {
    const auth = await authorizeToolCall(extra, "library:read");
    if ("result" in auth) {
        return auth.result;
    }
    const { userId } = auth;

    try {
        const { items, total } = await listMcpArtifacts({
            collectionId: args.collectionId,
            limit: args.limit,
            offset: args.offset,
            search: args.search,
            userId,
        });
        const nextOffset = args.offset + args.limit;
        const hasMore = total > nextOffset;
        const payload = {
            hasMore,
            items,
            ...(hasMore ? { nextOffset } : {}),
            offset: args.offset,
            total,
        };
        return okResult(payload);
    } catch (error) {
        return handleToolError(
            "list_library_items",
            "Could not list library items.",
            userId,
            error
        );
    }
}

async function handleGetArtifact(
    args: z.infer<typeof McpGetArtifactInputSchema>,
    extra: ServerContext
): Promise<CallToolResult> {
    const auth = await authorizeToolCall(extra, "library:read");
    if ("result" in auth) {
        return auth.result;
    }
    const { userId } = auth;

    try {
        const item = await findArtifactById({
            itemId: args.itemId,
            userId,
        });
        if (!item) {
            return textErrorResult("Library item not found.");
        }
        const payload = toMcpArtifact(item);
        return okResult(payload);
    } catch (error) {
        return handleToolError(
            "get_library_item",
            "Could not retrieve the library item.",
            userId,
            error
        );
    }
}

async function handleAddArtifact(
    args: z.infer<typeof McpAddArtifactInputSchema>,
    extra: ServerContext
): Promise<CallToolResult> {
    const auth = await authorizeToolCall(extra, "library:write");
    if ("result" in auth) {
        return auth.result;
    }
    const { userId } = auth;

    try {
        const item = await addArtifact({ ...args, userId });
        const payload = auth.scopes.includes("library:read")
            ? toMcpArtifactSummary(item)
            : { id: item.id };
        return okResult(payload, `Saved. ${JSON.stringify(payload)}`);
    } catch (error) {
        const message = getMcpArtifactErrorMessage(error);
        if (message) {
            return textErrorResult(message);
        }
        return handleToolError(
            "add_library_item",
            "Could not save the library item.",
            userId,
            error
        );
    }
}

async function handleUpdateArtifact(
    args: z.infer<typeof McpUpdateArtifactInputSchema>,
    extra: ServerContext
): Promise<CallToolResult> {
    const auth = await authorizeToolCall(
        extra,
        "library:write",
        "library:read"
    );
    if ("result" in auth) {
        return auth.result;
    }
    try {
        const item = await updateArtifact({ ...args, userId: auth.userId });
        return okResult(toMcpArtifact(item));
    } catch (error) {
        const message = getMcpArtifactErrorMessage(error);
        if (message) {
            return textErrorResult(message);
        }
        return handleToolError(
            "update_library_item",
            "Could not update the note.",
            auth.userId,
            error
        );
    }
}

async function handleDeleteArtifact(
    args: z.infer<typeof McpDeleteArtifactInputSchema>,
    extra: ServerContext
): Promise<CallToolResult> {
    const auth = await authorizeToolCall(extra, "library:write");
    if ("result" in auth) {
        return auth.result;
    }
    const { userId } = auth;

    try {
        await trashArtifact({ itemId: args.itemId, userId });
        const payload = McpDeleteArtifactOutputSchema.parse({
            alreadyDeleted: false,
            ok: true,
        });
        return okResult(payload, "Library item deleted.");
    } catch (error) {
        if (
            ArtifactError.isInstance(error) &&
            error.data.code === "not_found"
        ) {
            // Treat already-trashed or never-existed as a successful no-op
            // so MCP clients can retry safely after a network blip. The
            // `alreadyDeleted` flag keeps the typed result truthful so
            // callers that rely on `structuredContent` can distinguish the
            // no-op without parsing human-readable text.
            const payload = McpDeleteArtifactOutputSchema.parse({
                alreadyDeleted: true,
                ok: true,
            });
            return okResult(payload, "Library item was already removed.");
        }
        return handleToolError(
            "delete_library_item",
            "Could not delete the library item.",
            userId,
            error
        );
    }
}

async function handleListCollections(
    _args: object,
    extra: ServerContext
): Promise<CallToolResult> {
    const auth = await authorizeToolCall(extra, "library:read");
    if ("result" in auth) {
        return auth.result;
    }
    const { userId } = auth;

    try {
        const collections = await listCollectionCounts({ userId });
        const payload = {
            collections: collections.map((collection) => ({
                id: collection.id,
                itemCount: collection.itemCount,
                name: collection.name,
            })),
            total: collections.length,
        };
        return okResult(payload);
    } catch (error) {
        return handleToolError(
            "list_collections",
            "Could not list collections.",
            userId,
            error
        );
    }
}

const EMPTY_INPUT_SCHEMA = z.object({});

const TOOL_ANNOTATIONS = {
    Destructive: {
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
    },
    Mutating: {
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
    },
    ReadOnly: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
    },
} as const;

type McpHandlerEvent = Parameters<NonNullable<McpHandlerOptions["onEvent"]>>[0];

function logMcpEvent(event: McpHandlerEvent): void {
    if (event.type === "ERROR") {
        const meta = {
            context: event.context,
            error: event.error,
            source: event.source,
        };
        if (event.severity === "warning") {
            log.warn("mcp handler warning", meta);
        } else {
            log.error("mcp handler error", meta);
        }
        return;
    }
    // `REQUEST_RECEIVED` carries nothing `REQUEST_COMPLETED` doesn't already
    // report (method, duration, outcome); logging both doubles the noise.
    if (event.type === "REQUEST_RECEIVED") {
        return;
    }
    const meta = { durationMs: event.duration, method: event.method };
    if (event.status === "success") {
        log.info("mcp request completed", meta);
    } else {
        log.warn("mcp request failed", meta);
    }
}

const baseHandler = createMcpHandler(
    (server: McpServer) => {
        server.registerTool(
            "list_library_items",
            {
                annotations: TOOL_ANNOTATIONS.ReadOnly,
                description:
                    "List the authenticated user's library items. Supports optional `search` (every word must occur in the same item’s caption, URL, or note text, in any order), optional `collectionId` filter, and pagination via `limit`/`offset`. Notes return a 240-character preview. Use `get_library_item` for the full note. Returns `hasMore` and `nextOffset`.",
                inputSchema: McpArtifactListInputSchema,
                outputSchema: McpArtifactListOutputSchema,
                title: "List Library Items",
            },
            handleListArtifacts
        );

        server.registerTool(
            "get_library_item",
            {
                annotations: TOOL_ANNOTATIONS.ReadOnly,
                description:
                    "Fetch one library item by ID, including its full Markdown and plain text if it is a note. Returns a not-found error if the item is unavailable to the user.",
                inputSchema: McpGetArtifactInputSchema,
                outputSchema: McpArtifactSchema,
                title: "Get Library Item",
            },
            handleGetArtifact
        );

        server.registerTool(
            "add_library_item",
            {
                annotations: TOOL_ANNOTATIONS.Mutating,
                description:
                    "Save a bookmark with `{ url, caption? }` or a note with `{ contentMarkdown, idempotencyKey }` or `{ contentText, idempotencyKey }`. A saved URL reuses the existing item. Retry a note with the same key and content. Reusing a key with different content returns a conflict. Returns the item ID and, with read access, a short summary.",
                inputSchema: McpAddArtifactInputSchema,
                outputSchema: McpArtifactSummarySchema.partial().required({
                    id: true,
                }),
                title: "Add Library Item",
            },
            handleAddArtifact
        );

        server.registerTool(
            "update_library_item",
            {
                annotations: {
                    ...TOOL_ANNOTATIONS.Mutating,
                    destructiveHint: true,
                    idempotentHint: true,
                },
                description:
                    "Update a note in place with a token that has read and write access. Read it with `get_library_item` first, preserve unrelated content, and pass its `updatedAt` as `expectedUpdatedAt`. Provide either `contentMarkdown` or `contentText`. Returns the full note after saving or a conflict if the revision changed.",
                inputSchema: McpUpdateArtifactInputSchema,
                outputSchema: McpArtifactSchema,
                title: "Update Note",
            },
            handleUpdateArtifact
        );

        server.registerTool(
            "delete_library_item",
            {
                annotations: {
                    ...TOOL_ANNOTATIONS.Destructive,
                    idempotentHint: true,
                },
                description:
                    "Delete a library item by ID. Idempotent — calling on an already-deleted item returns ok with `alreadyDeleted: true`.",
                inputSchema: McpDeleteArtifactInputSchema,
                outputSchema: McpDeleteArtifactOutputSchema,
                title: "Delete Library Item",
            },
            handleDeleteArtifact
        );

        server.registerTool(
            "list_collections",
            {
                annotations: TOOL_ANNOTATIONS.ReadOnly,
                description:
                    "List the authenticated user's collections with item counts. Read-only; idempotent.",
                inputSchema: EMPTY_INPUT_SCHEMA,
                outputSchema: McpCollectionListOutputSchema,
                title: "List Collections",
            },
            handleListCollections
        );
    },
    {
        onEvent: logMcpEvent,
        serverInfo: {
            name: "cache",
            version: "2.0.0",
        },
    }
);

// `withMcpAuth` first so MCP session headers stay intact. `required: false`
// lets `initialize` / `tools/list` run without a token; tools still gate via
// `authorizeToolCall`. The default `resource_metadata` challenge URL resolves
// to `app/.well-known/oauth-protected-resource/route.ts`.
const mcpHandler = withMcpAuth(baseHandler, verifyMcpAuthToken, {
    required: false,
});

/**
 * Browser MCP clients need CORS on both the OPTIONS preflight and the real
 * GET/POST response. `mcp-handler` does not attach ACAO on streamable HTTP,
 * so we own the full CORS surface here:
 * - The app's own web origins only (never `*`) so `Authorization` can be sent
 * - Same allow-list on preflight and actual responses
 * - `mcp-protocol-version` and `mcp-method` are required on every
 *   2026-07-28 request, and `mcp-name` on `tools/call`; browsers preflight
 *   custom request headers, so all three must be allow-listed.
 * - `last-event-id` is allow-listed for legacy SSE-resume requests.
 */
const CORS_ALLOWED_HEADERS =
    "authorization,content-type,accept,mcp-session-id,mcp-protocol-version,mcp-method,mcp-name,last-event-id";
const CORS_ALLOWED_METHODS = "POST, GET, DELETE, OPTIONS";
const CORS_EXPOSED_HEADERS = "mcp-session-id, mcp-protocol-version";
const CORS_MAX_AGE = "86400";

function applyCorsHeaders(request: Request, headers: Headers): void {
    const origin = request.headers.get("origin") ?? "";
    headers.set("Vary", "Origin");
    if (!isTrustedCacheWebOrigin(origin)) {
        return;
    }
    headers.set("Access-Control-Allow-Origin", origin);
}

/**
 * The Streamable HTTP transport spec requires servers to validate the
 * `Origin` header on every request and answer 403 when it is present but
 * untrusted (DNS rebinding defense). Non-browser clients send no `Origin`
 * and pass through. CORS alone is not enough: it only tells browsers what
 * to block, while this rejects the request server-side.
 */
function invalidOriginResponse(request: Request): Response | null {
    const origin = request.headers.get("origin");
    if (!origin || isTrustedCacheWebOrigin(origin)) {
        return null;
    }
    log.warn("mcp request rejected: untrusted origin", { origin });
    return new Response(
        JSON.stringify({
            error: { code: -32_000, message: "Invalid origin." },
            id: null,
            jsonrpc: "2.0",
        }),
        {
            headers: {
                "Cache-Control": "private, no-store",
                "Content-Type": "application/json",
                Vary: "Origin",
            },
            status: 403,
        }
    );
}

function withCors(request: Request, response: Response): Response {
    const headers = new Headers(response.headers);
    // The MCP transport spec requires no-store on all HTTP responses.
    headers.set("Cache-Control", "private, no-store");
    headers.set("Access-Control-Expose-Headers", CORS_EXPOSED_HEADERS);
    applyCorsHeaders(request, headers);
    return new Response(response.body, {
        headers,
        status: response.status,
        statusText: response.statusText,
    });
}

export function OPTIONS(request: Request): Response {
    const headers = new Headers({
        "Access-Control-Allow-Headers": CORS_ALLOWED_HEADERS,
        "Access-Control-Allow-Methods": CORS_ALLOWED_METHODS,
        "Access-Control-Max-Age": CORS_MAX_AGE,
    });
    applyCorsHeaders(request, headers);
    if (headers.has("Access-Control-Allow-Origin")) {
        headers.append("Vary", "Access-Control-Request-Headers");
    }
    return new Response(null, { headers, status: 204 });
}

export async function GET(request: Request): Promise<Response> {
    const rejected = invalidOriginResponse(request);
    if (rejected) {
        return rejected;
    }
    return withCors(request, await mcpHandler(request));
}

export async function POST(request: Request): Promise<Response> {
    const rejected = invalidOriginResponse(request);
    if (rejected) {
        return rejected;
    }
    return withCors(request, await mcpHandler(request));
}

// The server runs the SDK in stateless mode and never issues session IDs, so
// there is nothing to terminate. The transport spec permits answering DELETE
// with 405 when the server does not support client-initiated termination;
// exporting it (instead of letting Next.js answer) keeps the CORS and
// no-store surface identical to GET/POST for trusted origins. `Allow: POST`
// mirrors the SDK's stateless 405: POST is the only MCP method this endpoint
// serves.
export function DELETE(request: Request): Response {
    const rejected = invalidOriginResponse(request);
    if (rejected) {
        return rejected;
    }
    return withCors(
        request,
        new Response(
            JSON.stringify({
                error: { code: -32_000, message: "Method not allowed." },
                id: null,
                jsonrpc: "2.0",
            }),
            {
                headers: {
                    Allow: "POST",
                    "Content-Type": "application/json",
                },
                status: 405,
            }
        )
    );
}
