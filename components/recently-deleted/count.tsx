import "server-only";

import { countRecentlyDeletedItems } from "@/lib/artifacts/service";
import { getSessionUserId } from "@/lib/auth/session";

export async function RecentlyDeletedCount() {
    const userId = await getSessionUserId();

    if (!userId) {
        return null;
    }

    const count = await countRecentlyDeletedItems({ userId });

    if (count === 0) {
        return null;
    }

    return <span className="text-xs opacity-80">{count}</span>;
}
