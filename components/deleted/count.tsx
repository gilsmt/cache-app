import "server-only";

import { countRecoverableArtifacts } from "@/lib/artifacts/trash";
import { getSessionUserId } from "@/lib/auth/session";

export async function DeletedCount() {
    const userId = await getSessionUserId();

    if (!userId) {
        return null;
    }

    const count = await countRecoverableArtifacts({ userId });

    if (count === 0) {
        return null;
    }

    return (
        <span className="text-xs opacity-80" data-sidebar="item-count">
            {count}
        </span>
    );
}
