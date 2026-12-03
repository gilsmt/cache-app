import "server-only";

/**
 * Shared HTTP adapter for the extension ingest endpoints. This module is
 * not a Next.js route; only `app/api/.../route.ts` files define routes.
 * It centralizes CORS, Bearer auth, and validation so the ingest routes
 * share one behavior.
 */

import * as z from "zod";
import { createLogger } from "@/lib/common/logs/console/logger";
import {
    isChromeExtensionOrigin,
    isTrustedCacheWebOrigin,
} from "@/lib/common/security/origins";
import { resolveExtensionIngestUserId } from "./service";

const log = createLogger("extension:ingest");

const INGEST_CORS_HEADERS = {
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
} as const;

const TOKEN_CORS_HEADERS = {
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
} as const;

function trustedOriginForRequest(
    request: Request,
    config: { allowChromeExtensionOrigin: boolean }
): string | null {
    const origin = request.headers.get("origin")?.trim();
    if (!origin) {
        return null;
    }
    if (isTrustedCacheWebOrigin(origin)) {
        return origin;
    }
    if (config.allowChromeExtensionOrigin && isChromeExtensionOrigin(origin)) {
        return origin;
    }
    return null;
}

function corsHeadersForOrigin(
    headers: Record<string, string>,
    allowOrigin: string | null,
    config: { allowCredentials: boolean }
): HeadersInit {
    return {
        ...headers,
        ...(allowOrigin ? { "Access-Control-Allow-Origin": allowOrigin } : {}),
        ...(allowOrigin && config.allowCredentials
            ? { "Access-Control-Allow-Credentials": "true" }
            : {}),
        Vary: "Origin",
    };
}

/**
 * The extension posts saved items with an `Authorization: Bearer` header,
 * so the ingest endpoints are not credentialed.
 */
function extensionIngestCorsHeaders(request: Request): HeadersInit {
    return corsHeadersForOrigin(
        INGEST_CORS_HEADERS,
        trustedOriginForRequest(request, { allowChromeExtensionOrigin: true }),
        { allowCredentials: false }
    );
}

export function extensionIngestPreflight(request: Request): Response {
    return new Response(null, {
        headers: extensionIngestCorsHeaders(request),
        status: 204,
    });
}

/**
 * Credentialed CORS cannot use a wildcard origin, so untrusted origins
 * receive no allow-origin header.
 */
export function extensionTokenCorsHeaders(request: Request): HeadersInit {
    return corsHeadersForOrigin(
        TOKEN_CORS_HEADERS,
        trustedOriginForRequest(request, { allowChromeExtensionOrigin: false }),
        { allowCredentials: true }
    );
}

function parseBearerToken(request: Request): string | null {
    const raw = request.headers.get("authorization");
    if (!raw?.startsWith("Bearer ")) {
        return null;
    }
    const token = raw.slice("Bearer ".length).trim();
    return token.length > 0 ? token : null;
}

/**
 * The CORS headers attach to every response, including the failure paths,
 * so the browser can read the error body.
 */
export async function authenticateExtensionIngest(
    request: Request
): Promise<{ cors: HeadersInit; userId: string } | Response> {
    const cors = extensionIngestCorsHeaders(request);
    const bearer = parseBearerToken(request);
    if (!bearer) {
        return Response.json(
            { error: "Missing Authorization: Bearer <extension ingest token>" },
            { headers: cors, status: 401 }
        );
    }

    const userId = await resolveExtensionIngestUserId(bearer);
    if (!userId) {
        return Response.json(
            { error: "Unauthorized" },
            { headers: cors, status: 401 }
        );
    }

    return { cors, userId };
}

export async function parseExtensionIngestRequest<TBody>(
    request: Request,
    bodySchema: z.ZodType<TBody>
): Promise<{ body: TBody; cors: HeadersInit; userId: string } | Response> {
    const authResult = await authenticateExtensionIngest(request);
    if (authResult instanceof Response) {
        return authResult;
    }
    const { cors, userId } = authResult;

    let json: unknown;
    try {
        json = await request.json();
    } catch {
        return Response.json(
            { error: "Invalid JSON" },
            { headers: cors, status: 400 }
        );
    }

    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
        return Response.json(
            { error: z.treeifyError(parsed.error) },
            { headers: cors, status: 400 }
        );
    }

    return { body: parsed.data, cors, userId };
}

interface ExtensionIngestImportResult {
    smartCollectionItemIds: string[];
}

interface ExtensionIngestImportConfig<
    TBody,
    TImportResult extends ExtensionIngestImportResult,
> {
    bodySchema: z.ZodType<TBody>;
    genericError: string;
    importFn: (args: { body: TBody; userId: string }) => Promise<TImportResult>;
    onSmartCollectionItemIds: (userId: string, itemIds: string[]) => void;
    response?: (args: {
        body: TBody;
        result: Omit<TImportResult, "smartCollectionItemIds">;
    }) => Record<string, unknown>;
}

/**
 * The provider-specific `importFn` is a pure service (e.g.
 * `importTiktokSaved`) and has no knowledge of HTTP.
 */
export async function runExtensionIngestImport<
    TBody,
    TImportResult extends ExtensionIngestImportResult,
>(
    request: Request,
    config: ExtensionIngestImportConfig<TBody, TImportResult>
): Promise<Response> {
    const parsed = await parseExtensionIngestRequest(
        request,
        config.bodySchema
    );
    if (parsed instanceof Response) {
        return parsed;
    }
    const { body, cors, userId } = parsed;

    try {
        const result = await config.importFn({ body, userId });
        const { smartCollectionItemIds, ...response } = result;
        config.onSmartCollectionItemIds(userId, smartCollectionItemIds);

        return Response.json(
            {
                ok: true,
                ...(config.response
                    ? config.response({ body, result: response })
                    : response),
            },
            { headers: cors }
        );
    } catch (error) {
        log.error("Extension ingest import failed", {
            error,
            userId,
        });
        return Response.json(
            {
                error:
                    error instanceof Error
                        ? error.message
                        : config.genericError,
            },
            { headers: cors, status: 500 }
        );
    }
}
