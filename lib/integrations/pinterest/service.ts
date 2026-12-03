import "server-only";

import { mapConcurrent } from "@/lib/common/array";
import { createLogger } from "@/lib/common/logs/console/logger";
import { importArtifactLinks } from "@/lib/integrations/import";
import { listPinterestBoardPins, listPinterestBoards } from "./api";

const log = createLogger("integrations:pinterest");

export async function importPinterestBoards(args: {
    accessToken: string;
    userId: string;
}): Promise<{
    boardsCount: number;
    importedCount: number;
    skippedCount: number;
    smartCollectionItemIds: string[];
}> {
    const { accessToken, userId } = args;
    const span = log.time("import-boards", { userId });

    try {
        const boards = await listPinterestBoards(accessToken);

        const boardsWithPins = await mapConcurrent(
            boards,
            async (board) => {
                try {
                    return await listPinterestBoardPins(accessToken, board);
                } catch (error) {
                    log.error("Failed to fetch pins for board", {
                        boardId: board.id,
                        boardName: board.name,
                        error,
                    });
                    return [];
                }
            },
            4
        );

        const result = await importArtifactLinks({
            items: boardsWithPins.flat(),
            userId,
        });

        log.info("Successfully imported Pinterest pins from boards", {
            boardsCount: boards.length,
            importedCount: result.importedCount,
            userId,
        });

        return {
            boardsCount: boards.length,
            importedCount: result.importedCount,
            skippedCount: result.skippedCount,
            smartCollectionItemIds: result.smartCollectionItemIds,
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
