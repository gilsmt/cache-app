import "server-only";

import { importArtifactLinks } from "@/lib/artifacts/import";
import { createLogger } from "@/lib/common/logs/console/logger";
import { getXAuthenticatedUser, listXBookmarks } from "./api";

const log = createLogger("integrations:x");

export async function importXBookmarks(args: {
    accessToken: string;
    userId: string;
}) {
    const { accessToken, userId } = args;
    const span = log.time("import-bookmarks", { userId });

    try {
        const xUser = await getXAuthenticatedUser(accessToken);
        const { bookmarks, truncated } = await listXBookmarks(
            accessToken,
            xUser.id
        );
        const { createdItemIds, importedCount, skippedCount } =
            await importArtifactLinks({
                items: bookmarks,
                userId,
            });
        const metadata = {
            xUserId: xUser.id,
            totalFetched: bookmarks.length,
            truncated,
        };

        log.info("Successfully imported X bookmarks", {
            importedCount,
            truncated: metadata.truncated,
            userId,
            xUserId: metadata.xUserId,
        });

        return {
            ...metadata,
            importedCount,
            skippedCount,
            smartCollectionItemIds: createdItemIds,
        };
    } catch (error) {
        log.error("Failed to import X bookmarks", {
            error,
            userId,
        });
        throw error;
    } finally {
        span.stop();
    }
}
