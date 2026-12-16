export const ACTIVE_SUBSCRIPTION_STATUSES = ["active", "trialing"] as const;

const TERMINAL_SUBSCRIPTION_STATUSES = [
    "canceled",
    "incomplete_expired",
] as const;

export function isActiveSubscriptionStatus(
    status: string | null | undefined
): boolean {
    return ACTIVE_SUBSCRIPTION_STATUSES.some(
        (candidateStatus) => candidateStatus === status
    );
}

export function isTerminalSubscriptionStatus(status: string | null): boolean {
    return TERMINAL_SUBSCRIPTION_STATUSES.some(
        (candidateStatus) => candidateStatus === status
    );
}

export function findActiveSubscription<T extends { status?: string | null }>(
    subscriptions: readonly T[] | null | undefined
): T | null {
    return (
        subscriptions?.find((subscription) =>
            isActiveSubscriptionStatus(subscription.status)
        ) ?? null
    );
}
