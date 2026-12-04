import "server-only";

import { importArtifactLinks } from "@/lib/artifacts/import";
import { createLogger } from "@/lib/common/logs/console/logger";
import { fetchWithTimeout } from "@/lib/common/timeout";
import {
    GITHUB_API_TIMEOUT_MS,
    getGitHubAuthenticatedUser,
    listGitHubStarredRepositories,
} from "./api";

const log = createLogger("integrations:github");

export async function importGitHubStarredRepositories(args: {
    accessToken: string;
    userId: string;
}) {
    const { accessToken, userId } = args;
    const span = log.time("import-starred-repositories", { userId });

    try {
        const gitHubUser = await getGitHubAuthenticatedUser(accessToken);
        const { repositories, truncated } =
            await listGitHubStarredRepositories(accessToken);
        const { createdItemIds, importedCount, skippedCount } =
            await importArtifactLinks({
                items: repositories,
                userId,
            });
        const metadata = {
            gitHubLogin: gitHubUser.login,
            gitHubUserId: gitHubUser.id,
            totalFetched: repositories.length,
            truncated,
        };

        log.info("Successfully imported GitHub starred repositories", {
            githubLogin: metadata.gitHubLogin,
            importedCount,
            truncated: metadata.truncated,
            userId,
        });

        return {
            ...metadata,
            importedCount,
            skippedCount,
            smartCollectionItemIds: createdItemIds,
        };
    } catch (error) {
        log.error("Failed to import GitHub starred repositories", {
            error,
            userId,
        });
        throw error;
    } finally {
        span.stop();
    }
}

export async function getStarCount(repositoryId: string): Promise<string> {
    try {
        const response = await fetchWithTimeout(
            `https://api.github.com/repos/${repositoryId}`,
            {
                headers: { Accept: "application/vnd.github.v3+json" },
            },
            GITHUB_API_TIMEOUT_MS
        );
        if (!response.ok) {
            return "";
        }
        const data = await response.json();
        const count = data.stargazers_count;
        if (typeof count !== "number") {
            return "";
        }
        if (count >= 1000) {
            return `${(count / 1000).toFixed(count >= 10_000 ? 0 : 1)}k`;
        }
        return String(count);
    } catch {
        return "";
    }
}
