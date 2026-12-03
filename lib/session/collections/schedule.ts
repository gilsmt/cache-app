import "server-only";

import { after } from "next/server";
import { autoTagArtifactsByIds } from "./engine";

export function scheduleSmartCollections(
    userId: string,
    itemIds: string[]
): void {
    if (itemIds.length === 0) {
        return;
    }
    after(async () => {
        await autoTagArtifactsByIds({ itemIds, userId });
    });
}
