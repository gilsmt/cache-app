import "server-only";

import type Stripe from "stripe";
import { serverEnv } from "@/env/server";
import { withStripe } from "@/lib/billing/client";
import type { PriceType } from "@/lib/billing/types";
import { prisma } from "@/prisma";
import type { Prisma } from "@/prisma/client/client";
import {
    ACTIVE_SUBSCRIPTION_STATUSES,
    isActiveSubscriptionStatus,
    isTerminalSubscriptionStatus,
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
        select: { id: true },
    });
    return !!user;
}

export async function hasPastDueSubscription(userId: string): Promise<boolean> {
    const subscription = await prisma.subscription.findFirst({
        select: { id: true },
        where: { referenceId: userId, status: "past_due" },
    });
    return !!subscription;
}

export async function closeUserBilling(userId: string): Promise<void> {
    const [user, records] = await Promise.all([
        prisma.user.findUnique({
            where: { id: userId },
            select: { stripeCustomerId: true },
        }),
        prisma.subscription.findMany({
            where: { referenceId: userId },
            select: {
                stripeCustomerId: true,
                stripeSubscriptionId: true,
                status: true,
            },
        }),
    ]);
    const customers = new Set<string>();
    const subscriptions = new Set<string>();
    if (user?.stripeCustomerId) {
        customers.add(user.stripeCustomerId);
    }
    for (const record of records) {
        if (record.stripeCustomerId) {
            customers.add(record.stripeCustomerId);
        }
        if (
            record.stripeSubscriptionId &&
            !isTerminalSubscriptionStatus(record.status)
        ) {
            subscriptions.add(record.stripeSubscriptionId);
        }
    }
    if (customers.size === 0 && subscriptions.size === 0) {
        return;
    }
    await withStripe(async (stripe) => {
        for (const customer of customers) {
            await expireUserCheckoutSessions(stripe, customer, userId);
            for await (const subscription of stripe.subscriptions.list({
                customer,
                status: "all",
                limit: 100,
            })) {
                if (
                    subscription.metadata.referenceId === userId &&
                    !isTerminalSubscriptionStatus(subscription.status)
                ) {
                    subscriptions.add(subscription.id);
                }
            }
        }
        for (const id of subscriptions) {
            const subscription = await stripe.subscriptions.retrieve(id);
            if (!isTerminalSubscriptionStatus(subscription.status)) {
                await stripe.subscriptions.cancel(id);
            }
        }
    });
}

async function expireUserCheckoutSessions(
    stripe: Stripe,
    customerId: string,
    userId: string
): Promise<void> {
    for await (const session of stripe.checkout.sessions.list({
        customer: customerId,
        status: "open",
        limit: 100,
    })) {
        if (
            session.mode !== "subscription" ||
            session.client_reference_id !== userId
        ) {
            continue;
        }

        try {
            await stripe.checkout.sessions.expire(session.id);
        } catch (error) {
            const current = await stripe.checkout.sessions.retrieve(session.id);
            if (current.status === "open") {
                throw error;
            }
        }
    }
}
