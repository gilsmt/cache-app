import "server-only";

import { serverEnv } from "@/env/server";
import { withStripe } from "@/lib/billing/client";
import type { PriceType } from "@/lib/billing/types";
import { prisma } from "@/prisma";
import type { Prisma } from "@/prisma/client/client";
import {
    ACTIVE_SUBSCRIPTION_STATUSES,
    isActiveSubscriptionStatus,
    TERMINAL_SUBSCRIPTION_STATUSES,
} from "./subscription-status";

export async function getUserActiveSubscriptionStatus(
    userId: string,
    tx?: Prisma.TransactionClient
) {
    if (serverEnv.SELF_HOSTED) {
        return null;
    }

    const client = tx ?? prisma;
    const subscription = await client.subscription.findFirst({
        orderBy: {
            periodEnd: "desc",
        },
        select: {
            billingInterval: true,
            status: true,
        },
        where: {
            referenceId: userId,
            status: { in: [...ACTIVE_SUBSCRIPTION_STATUSES] },
        },
    });

    return subscription;
}

export async function userHasProAccess(
    userId: string,
    tx?: Prisma.TransactionClient
): Promise<boolean> {
    if (serverEnv.SELF_HOSTED) {
        return true;
    }

    const subscription = await getUserActiveSubscriptionStatus(userId, tx);

    return isActiveSubscriptionStatus(subscription?.status);
}

export async function getUserPlanType(userId: string): Promise<PriceType> {
    if (serverEnv.SELF_HOSTED) {
        return "monthly";
    }

    const subscription = await getUserActiveSubscriptionStatus(userId);
    if (!(subscription && isActiveSubscriptionStatus(subscription.status))) {
        return "free";
    }

    return subscription.billingInterval === "year" ? "yearly" : "monthly";
}

export async function canStartCheckout(userId: string): Promise<boolean> {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { billingDeletionAttempts: true },
    });
    return user?.billingDeletionAttempts === 0;
}

export async function prepareBillingForAccountDeletion(
    userId: string
): Promise<void> {
    if (serverEnv.SELF_HOSTED) {
        return;
    }

    const user = await prisma.user.update({
        data: { billingDeletionAttempts: { increment: 1 } },
        where: { id: userId },
        select: { stripeCustomerId: true },
    });
    try {
        await closeUserBilling(userId, user.stripeCustomerId);
    } catch (error) {
        await prisma.user.updateMany({
            where: { id: userId },
            data: { billingDeletionAttempts: { decrement: 1 } },
        });
        throw error;
    }
}

async function closeUserBilling(userId: string, customerId: string | null) {
    const records = await prisma.subscription.findMany({
        where: { referenceId: userId },
        select: {
            stripeCustomerId: true,
            stripeSubscriptionId: true,
            status: true,
        },
    });
    const customers = new Set<string>();
    const subscriptions = new Set<string>();
    if (customerId) {
        customers.add(customerId);
    }
    for (const record of records) {
        if (record.stripeCustomerId) {
            customers.add(record.stripeCustomerId);
        }
        if (
            record.stripeSubscriptionId &&
            !TERMINAL_SUBSCRIPTION_STATUSES.some(
                (status) => status === record.status
            )
        ) {
            subscriptions.add(record.stripeSubscriptionId);
        }
    }
    if (customers.size === 0 && subscriptions.size === 0) {
        return;
    }
    await withStripe(async (stripe) => {
        for (const customer of customers) {
            for await (const session of stripe.checkout.sessions.list({
                customer,
                status: "open",
                limit: 100,
            })) {
                if (
                    session.mode === "subscription" &&
                    session.client_reference_id === userId
                ) {
                    try {
                        await stripe.checkout.sessions.expire(session.id);
                    } catch (error) {
                        const current = await stripe.checkout.sessions.retrieve(
                            session.id
                        );
                        if (current.status === "open") {
                            throw error;
                        }
                    }
                }
            }
            for await (const subscription of stripe.subscriptions.list({
                customer,
                status: "all",
                limit: 100,
            })) {
                if (
                    subscription.metadata.referenceId === userId &&
                    !TERMINAL_SUBSCRIPTION_STATUSES.some(
                        (status) => status === subscription.status
                    )
                ) {
                    subscriptions.add(subscription.id);
                }
            }
        }
        for (const id of subscriptions) {
            const subscription = await stripe.subscriptions.retrieve(id);
            if (
                !TERMINAL_SUBSCRIPTION_STATUSES.some(
                    (status) => status === subscription.status
                )
            ) {
                await stripe.subscriptions.cancel(id);
            }
        }
    });
}
