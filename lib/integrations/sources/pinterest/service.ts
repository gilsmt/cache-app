import "server-only";

import { importArtifactLinks } from "@/lib/artifacts/import";
import { mapConcurrent } from "@/lib/common/array";
import { createLogger } from "@/lib/common/logs/console/logger";
import { IntegrationApiError } from "@/lib/integrations/error";
import { listPinterestBoardPins, listPinterestBoards } from "./api";

const log = createLogger("integrations:pinterest");

export async function importPinterestBoards(args: {
    accessToken: string;
    userId: string;
}): Promise<{
    boardsCount: number;
    errors: { boardId: string }[];
    importedCount: number;
    skippedCount: number;
    smartCollectionItemIds: string[];
}> {
    const { accessToken, userId } = args;
    const span = log.time("import-boards", { userId });

    try {
        const boards = await listPinterestBoards(accessToken);

        const results = await mapConcurrent(
            boards,
            async (board) => {
                try {
                    return {
                        pins: await listPinterestBoardPins(accessToken, board),
                    };
                } catch (error) {
                    log.error("Failed to fetch pins for board", {
                        boardId: board.id,
                        boardName: board.name,
                        error,
                    });
                    return { boardId: board.id, error };
                }
            },
            4
        );

        const errors = results.flatMap(({ boardId }) =>
            boardId === undefined ? [] : [{ boardId }]
        );
        const [firstBoard] = results;
        if (firstBoard && errors.length === results.length) {
            const accessFailure = results.find(
                ({ error }) =>
                    IntegrationApiError.isInstance(error) &&
                    (error.data.status === 401 || error.data.status === 403)
            );
            throw (accessFailure ?? firstBoard).error;
        }

        const result = await importArtifactLinks({
            items: results.flatMap(({ pins }) => pins ?? []),
            userId,
        });

        log.info("Successfully imported Pinterest pins from boards", {
            boardsCount: boards.length,
            importedCount: result.importedCount,
            userId,
        });

        return {
            boardsCount: boards.length,
            errors,
            importedCount: result.importedCount,
            skippedCount: result.skippedCount,
            smartCollectionItemIds: result.createdItemIds,
        };
    } catch (error) {
        log.error("Failed to import Pinterest pins", {
            error,
            userId,
        });
        throw error;
    } finally {
        span.stop();
    }
}
