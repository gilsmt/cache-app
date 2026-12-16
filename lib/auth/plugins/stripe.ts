import type { BetterAuthPlugin } from "@better-auth/core";
import { stripe } from "@better-auth/stripe";
import {
    createAuthMiddleware,
    sensitiveSessionMiddleware,
} from "better-auth/api";
import * as z from "zod";
import { serverEnv } from "@/env/server";
import { getStripeClient, getStripeWebhookSecret } from "@/lib/billing/client";
import { getPlanPriceIds } from "@/lib/billing/prices";
import {
    canStartCheckout,
    closeUserBilling,
    hasPastDueSubscription,
} from "@/lib/billing/service";

const CHECKOUT_ACCOUNT_ERROR_MESSAGE = "Your account is no longer available.";

const CheckoutSessionSchema = z.object({
    object: z.literal("checkout.session"),
    id: z.string(),
    client_reference_id: z.string(),
});

export const stripeAccountDeletionPlugin = {
    id: "stripe-account-deletion",
    init: () => ({
        options: {
            user: {
                deleteUser: {
                    beforeDelete: ({ id }) => closeUserBilling(id),
                },
            },
        },
    }),
} satisfies BetterAuthPlugin;

export function stripePlugin() {
    if (serverEnv.SELF_HOSTED) {
        return null;
    }

    const prices = getPlanPriceIds();

    const plugin = stripe({
        createCustomerOnSignUp: true,
        stripeClient: getStripeClient(),
        stripeWebhookSecret: getStripeWebhookSecret(),
        // NOTE: The @better-auth/stripe plugin registers its webhook handler
        // implicitly at /api/auth/stripe/webhook via the catch-all [...all]
        // route in app/api/auth/[...all]/route.ts. Configure the Stripe
        // Dashboard endpoint to exactly: {baseURL}/api/auth/stripe/webhook
        subscription: {
            enabled: true,
            getCheckoutSessionParams: async ({ user }, _request, context) => {
                if (!(await canStartCheckout(user.id))) {
                    throw context.error("CONFLICT", {
                        message: CHECKOUT_ACCOUNT_ERROR_MESSAGE,
                    });
                }
                return {};
            },
            plans: [
                {
                    annualDiscountPriceId: prices.yearly,
                    name: "pro",
                    priceId: prices.monthly,
                },
            ],
        },
    });
    const { upgradeSubscription, createBillingPortal } = plugin.endpoints;
    const isUpgradeRequest = (context: { path?: string }) =>
        context.path === upgradeSubscription.path;

    // Better Auth inserts an incomplete subscription before getCheckoutSessionParams
    // runs. Recover the existing subscription instead of opening a second one.
    const recoverPastDueSubscription = createAuthMiddleware(
        { use: [sensitiveSessionMiddleware] },
        async (context) => {
            if (
                !(await hasPastDueSubscription(context.context.session.user.id))
            ) {
                return;
            }
            const input = upgradeSubscription.options.body.safeParse(
                context.body
            );
            if (!input.success) {
                return;
            }
            return createBillingPortal({
                body: {
                    ...input.data,
                    returnUrl: input.data.returnUrl ?? input.data.cancelUrl,
                },
                context: context.context,
                headers: context.headers,
                request: context.request,
            });
        }
    );

    return {
        ...plugin,
        hooks: {
            before: [
                {
                    matcher: isUpgradeRequest,
                    handler: recoverPastDueSubscription,
                },
            ],
            after: [
                {
                    matcher: isUpgradeRequest,
                    handler: createAuthMiddleware(async (context) => {
                        const result = CheckoutSessionSchema.safeParse(
                            context.context.returned
                        );
                        if (
                            !result.success ||
                            (await canStartCheckout(
                                result.data.client_reference_id
                            ))
                        ) {
                            return;
                        }
                        await getStripeClient().checkout.sessions.expire(
                            result.data.id
                        );
                        throw context.error("CONFLICT", {
                            message: CHECKOUT_ACCOUNT_ERROR_MESSAGE,
                        });
                    }),
                },
            ],
        },
    };
}
