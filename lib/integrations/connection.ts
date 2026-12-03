import "server-only";

import { prisma } from "@/prisma";
import { accountHasOAuthScope } from "./provider";
import type { IntegrationConnectionContext } from "./registry";
import { listIntegrationAccountProviderIds } from "./registry";
import { GOOGLE_PHOTOS_PICKER_SCOPE } from "./sources/google-photos/shared";

interface IntegrationConnectionState extends IntegrationConnectionContext {
    hasImportedArtifacts: boolean;
}

/**
 * Reads the records that own a connection.
 *
 * A linked provider account proves an OAuth grant, and an `RssFeed` row proves
 * a subscription. A live import is separate evidence for onboarding.
 */
export async function loadIntegrationConnectionState(args: {
    userId: string;
}): Promise<IntegrationConnectionState> {
    const [linkedAccounts, rssFeed, [{ exists: hasImportedArtifacts }]] =
        await Promise.all([
            prisma.account.findMany({
                select: { providerId: true, scope: true },
                where: {
                    OR: [
                        { accessToken: { not: null } },
                        { refreshToken: { not: null } },
                    ],
                    providerId: { in: listIntegrationAccountProviderIds() },
                    userId: args.userId,
                },
            }),
            prisma.rssFeed.findFirst({
                select: { id: true },
                where: { userId: args.userId },
            }),
            prisma.$queryRaw<[{ exists: boolean }]>`
            SELECT EXISTS (
                SELECT 1
                FROM "library_item" AS item
                WHERE item."userId" = ${args.userId}
                  AND item."deletedAt" IS NULL
                  AND item."sourceMetadata" @> '{"integrationImported": true}'::jsonb
                UNION ALL
                SELECT 1
                FROM "library_item" AS item
                WHERE item."userId" = ${args.userId}
                  AND item."deletedAt" IS NULL
                  AND item."kind" = 'document'
                  AND jsonb_typeof(item."sourceMetadata" -> 'originalPath') = 'string'
            )
        `,
        ]);

    return {
        hasImportedArtifacts,
        hasRssSubscriptions: rssFeed !== null,
        authorizedProviderIds: getAuthorizedProviderIds(linkedAccounts),
    };
}

function getAuthorizedProviderIds(
    accounts: readonly { providerId: string; scope: string | null }[]
): Set<string> {
    const providers = new Set<string>();
    for (const account of accounts) {
        if (
            account.providerId !== "google" ||
            accountHasOAuthScope(account.scope, GOOGLE_PHOTOS_PICKER_SCOPE)
        ) {
            providers.add(account.providerId);
        }
    }

    return providers;
}
