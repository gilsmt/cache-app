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
    truncated: boolean;
}> {
    const { accessToken, userId } = args;
    const span = log.time("import-boards", { userId });

    try {
        const { boards, truncated: boardsTruncated } =
            await listPinterestBoards(accessToken);

        const results = await mapConcurrent(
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
                    return { boardId: board.id, error };
                }
            },
            4
        );

        const errors = results.flatMap((board) =>
            "boardId" in board ? [{ boardId: board.boardId }] : []
        );
        const [firstBoard] = results;
        if (
            firstBoard &&
            "error" in firstBoard &&
            errors.length === results.length
        ) {
            const accessFailure = results.find(
                (board) =>
                    "error" in board &&
                    IntegrationApiError.isInstance(board.error) &&
                    (board.error.data.status === 401 ||
                        board.error.data.status === 403)
            );
            throw accessFailure && "error" in accessFailure
                ? accessFailure.error
                : firstBoard.error;
        }

        const truncated =
            boardsTruncated ||
            results.some((board) => "truncated" in board && board.truncated);
        const result = await importArtifactLinks({
            items: results.flatMap((board) =>
                "pins" in board ? board.pins : []
            ),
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
            truncated,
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
