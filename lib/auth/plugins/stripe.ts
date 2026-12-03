import { stripe } from "@better-auth/stripe";
import { createAuthMiddleware } from "better-auth/api";
import * as z from "zod";
import { serverEnv } from "@/env/server";
import { getStripeClient, getStripeWebhookSecret } from "@/lib/billing/client";
import { getPlanPriceIds } from "@/lib/billing/prices";
import { canStartCheckout } from "@/lib/billing/service";

const CheckoutSessionSchema = z.object({
    object: z.literal("checkout.session"),
    id: z.string(),
    client_reference_id: z.string(),
});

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
            getCheckoutSessionParams: async ({ user }, _request, ctx) => {
                if (!(await canStartCheckout(user.id))) {
                    throw ctx.error("CONFLICT", {
                        message:
                            "Finish deleting your account before starting checkout.",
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
    return {
        ...plugin,
        hooks: {
            after: [
                {
                    matcher: (ctx: { path?: string }) =>
                        ctx.path === "/subscription/upgrade",
                    handler: createAuthMiddleware(async (ctx) => {
                        const result = CheckoutSessionSchema.safeParse(
                            ctx.context.returned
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
                        throw ctx.error("CONFLICT", {
                            message:
                                "Finish deleting your account before starting checkout.",
                        });
                    }),
                },
            ],
        },
    };
}
