import "server-only";

import { getSessionUserId } from "@/lib/auth/session";
import { countEnabledAutomations } from "@/lib/session/automations/service";

export async function AutomationsCount() {
    const userId = await getSessionUserId();

    if (!userId) {
        return null;
    }

    const count = await countEnabledAutomations({ userId });

    if (count === 0) {
        return null;
    }

    return (
        <span className="text-xs opacity-80" data-sidebar="item-count">
            {count}
        </span>
    );
}
