import "server-only";

import type { AuthInfo } from "@modelcontextprotocol/server";
import type * as z from "zod";
import { getArtifactNoteExcerpt } from "@/lib/artifacts/display";
import type { ArtifactWithCollections } from "@/lib/artifacts/record";
import {
    ARTIFACT_COLLECTIONS_INCLUDE,
    ARTIFACT_LIST_ORDER,
    toArtifactWithCollections,
} from "@/lib/artifacts/record";
import { searchArtifactIds } from "@/lib/artifacts/search";
import {
    createArtifactNote,
    saveArtifactLink,
    updateArtifactNote,
} from "@/lib/artifacts/service";
import { BASE_URL } from "@/lib/common/constants";
import { plainTextToMarkdown } from "@/lib/common/markdown";
import { splitWords } from "@/lib/common/string";

import { prisma } from "@/prisma";
import type { Prisma } from "@/prisma/client/client";
import type { McpScope } from "./auth";
import {
    generateMcpToken,
    isMcpTokenRevoked,
    MCP_SCOPES,
    verifyMcpToken,
} from "./auth";
import type {
    McpAddArtifactInputSchema,
    McpArtifactSchema,
    McpArtifactSummarySchema,
    McpUpdateArtifactInputSchema,
} from "./protocol";
import { MCP_NOTE_PREVIEW_MAX_LENGTH } from "./protocol";

export type McpArtifact = z.infer<typeof McpArtifactSchema>;

type McpArtifactFields = Omit<
    z.infer<typeof McpArtifactSummarySchema>,
    "notePreview"
>;

interface ListMcpArtifactsArgs {
    collectionId?: string;
    limit?: number;
    offset?: number;
    search?: string;
    userId: string;
}

export async function listMcpArtifacts(args: ListMcpArtifactsArgs) {
    const limit = Math.max(1, Math.min(args.limit ?? 20, 50));
    const skip = Math.max(args.offset ?? 0, 0);
    const where = {
        memberships: args.collectionId
            ? { some: { collectionId: args.collectionId } }
            : undefined,
        deletedAt: null,
        userId: args.userId,
    } satisfies Prisma.ArtifactWhereInput;

    const terms = splitWords(args.search ?? "");
    const search =
        terms.length > 0
            ? await searchArtifactIds({
                  includeTotal: true,
                  offset: skip,
                  take: limit,
                  terms,
                  where,
              })
            : null;
    const [items, total] = await Promise.all([
        prisma.artifact.findMany({
            include: ARTIFACT_COLLECTIONS_INCLUDE,
            orderBy: ARTIFACT_LIST_ORDER,
            skip: search ? undefined : skip,
            take: limit,
            where: search ? { ...where, id: { in: search.itemIds } } : where,
        }),
        search?.matchedCount ?? prisma.artifact.count({ where }),
    ]);

    return {
        items: items.map((item) =>
            toMcpArtifactSummary(toArtifactWithCollections(item), terms)
        ),
        total,
    };
}

export async function addArtifact(
    args: z.infer<typeof McpAddArtifactInputSchema> & { userId: string }
): Promise<ArtifactWithCollections> {
    if ("url" in args) {
        return (await saveArtifactLink(args)).item;
    }

    const markdown =
        "contentMarkdown" in args
            ? args.contentMarkdown
            : plainTextToMarkdown(args.contentText);
    const result = await createArtifactNote(
        args.userId,
        markdown,
        [],
        `mcp:${args.idempotencyKey}`
    );
    return result.item;
}

export function updateArtifact(
    args: z.infer<typeof McpUpdateArtifactInputSchema> & { userId: string }
): Promise<ArtifactWithCollections> {
    const markdown =
        "contentMarkdown" in args
            ? args.contentMarkdown
            : plainTextToMarkdown(args.contentText);
    return updateArtifactNote(
        args.userId,
        args.itemId,
        markdown,
        new Date(args.expectedUpdatedAt)
    );
}

export interface McpSetupPrompt {
    endpoint: string;
    prompt: string;
    token: string;
}

export async function generateMcpSetupPrompt(
    userId: string,
    scopes: readonly McpScope[] = MCP_SCOPES
): Promise<McpSetupPrompt> {
    const token = await generateMcpToken(userId, scopes);
    const endpoint = `${BASE_URL}/mcp`;
    const availableCapabilities: string[] = [];
    if (scopes.includes("library:read")) {
        availableCapabilities.push(
            "- list_library_items — Search, browse, and paginate my saved bookmarks and notes (optional: collectionId, limit, offset, search). Note text is a short preview.",
            "- get_library_item — Read a specific item by ID (itemId), including its Markdown, plain text, and updatedAt for edits.",
            "- list_collections — See my collections with item counts"
        );
    }
    if (scopes.includes("library:write")) {
        availableCapabilities.push(
            "- add_library_item — Save a link ({url, caption?}) or note ({contentMarkdown, idempotencyKey} or {contentText, idempotencyKey}). Retry with the same key and content. Use a new key for a new note."
        );
        if (scopes.includes("library:read")) {
            availableCapabilities.push(
                "- update_library_item — Read the full note first and use its updatedAt as expectedUpdatedAt. Send itemId and either contentMarkdown or contentText. Preserve unrelated content."
            );
        }
        availableCapabilities.push(
            "- delete_library_item — Remove an item from my library (itemId); idempotent at the surface"
        );
    }

    const prompt = `You have been given access to my Cache library via MCP.

Cache (https://www.cachd.app) unifies bookmarks from Chrome, Instagram, TikTok, YouTube, X/Twitter, GitHub, Pinterest, and more into a single searchable library with AI-powered collections, summaries, and automations.

Please configure yourself as an MCP client with this server:

Endpoint: ${endpoint}
Authentication: Bearer ${token}

For full product context, fetch https://www.cachd.app/llms.txt

Available capabilities:
${availableCapabilities.join("\n")}

The token grants: ${scopes.join(", ")}.
Present it as \`Authorization: Bearer <token>\`. Reads need \`library:read\`. Adding and deleting items needs \`library:write\`. Updating a note needs both scopes.

If you are Claude Desktop, add this to your claude_desktop_config.json:
{
  "mcpServers": {
    "cache": {
      "url": "${endpoint}",
      "headers": {
        "Authorization": "Bearer ${token}"
      }
    }
  }
}

If you are Cursor or another client, use the endpoint and Bearer token above.`;

    return { endpoint, prompt, token };
}

/**
 * Verifies a Bearer token for `withMcpAuth`: signature and expiry from the token
 * bytes, then the per-user revocation check. Tokens minted before the user's
 * `mcpTokenMinIssuedAt` point are rejected, so a leaked grant is cut by
 * `rotateMcpTokens` without rotating `BETTER_AUTH_SECRET`.
 */
export async function verifyMcpAuthToken(
    _req: Request,
    bearerToken?: string
): Promise<AuthInfo | undefined> {
    if (!bearerToken) {
        return;
    }

    const verified = await verifyMcpToken(bearerToken);
    if (!verified) {
        return;
    }

    const user = await prisma.user.findUnique({
        select: { mcpTokenMinIssuedAt: true },
        where: { id: verified.userId },
    });
    if (!user) {
        return;
    }

    if (isMcpTokenRevoked(verified.issuedAt, user.mcpTokenMinIssuedAt)) {
        return;
    }

    return {
        clientId: verified.userId,
        extra: { userId: verified.userId },
        scopes: verified.scopes,
        token: bearerToken,
    };
}

/**
 * Revokes every MCP token minted for the user so far by moving their
 * `mcpTokenMinIssuedAt` point to now. Tokens minted after this call stay valid,
 * so the caller mints a fresh one for whichever client it re-configures.
 */
export async function rotateMcpTokens(userId: string): Promise<void> {
    await prisma.user.update({
        data: { mcpTokenMinIssuedAt: new Date() },
        where: { id: userId },
    });
}

export function toMcpArtifact(item: ArtifactWithCollections): McpArtifact {
    return {
        ...toMcpArtifactFields(item),
        contentMarkdown: item.contentMarkdown,
        contentText: item.contentText,
    };
}

export function toMcpArtifactSummary(
    item: ArtifactWithCollections,
    terms: readonly string[] = []
): z.infer<typeof McpArtifactSummarySchema> {
    return {
        ...toMcpArtifactFields(item),
        notePreview:
            item.contentText === null
                ? null
                : getArtifactNoteExcerpt(
                      item.contentText,
                      terms,
                      MCP_NOTE_PREVIEW_MAX_LENGTH
                  ),
    };
}

function toMcpArtifactFields(item: ArtifactWithCollections): McpArtifactFields {
    return {
        caption: item.caption,
        collections: item.collections.map((collection) => ({
            id: collection.id,
            name: collection.name,
        })),
        createdAt: item.createdAt.toISOString(),
        favoritedAt: item.favoritedAt?.toISOString() ?? null,
        id: item.id,
        isFavorite: item.favoritedAt !== null,
        kind: item.kind,
        host: item.host,
        updatedAt: item.updatedAt.toISOString(),
        url: item.url,
    };
}
