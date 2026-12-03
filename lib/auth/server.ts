import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, getOAuthState } from "better-auth/api";
import { betterAuth } from "better-auth/minimal";
import { nextCookies } from "better-auth/next-js";
import { genericOAuth, multiSession, oneTap } from "better-auth/plugins";
import { serverEnv } from "@/env/server";
import { APP_NAME } from "@/lib/common/constants";
import { listIntegrationAccountProviderIds } from "@/lib/integrations/registry";
import { prisma } from "@/prisma";
import { GOOGLE_CLIENT_ID, GOOGLE_SOCIAL_PROVIDER } from "./plugins/google";
import { i18nPlugin } from "./plugins/i18n";
import {
    genericOAuthConfig,
    INTEGRATION_OAUTH_PROVIDER_IDS,
} from "./plugins/integrations";
import { BASE_AUTH_URL, trustedOrigins } from "./plugins/origins";
import { stripePlugin } from "./plugins/stripe";

const trustedProviders = [
    "google",
    ...genericOAuthConfig.map((c) => c.providerId),
];

const knownProviderIds = new Set<string>([
    "google",
    ...Object.values(INTEGRATION_OAUTH_PROVIDER_IDS),
]);

for (const providerId of listIntegrationAccountProviderIds()) {
    if (!knownProviderIds.has(providerId)) {
        throw new Error(
            `Integration provider is unknown to the auth layer: ${providerId}`
        );
    }
}

const stripeAuthPlugin = stripePlugin();

export const auth = betterAuth({
    account: {
        updateAccountOnSignIn: false,
        accountLinking: {
            allowDifferentEmails: true,
            disableImplicitLinking: true,
            enabled: true,
            trustedProviders,
        },
    },
    appName: APP_NAME,
    baseURL: BASE_AUTH_URL,
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    databaseHooks: {
        account: {
            create: {
                before: async (account, ctx) => {
                    if (account.providerId !== "google") {
                        return;
                    }
                    if (ctx?.path === "/link-social") {
                        throw new APIError("FORBIDDEN", {
                            message:
                                "Use the Google account you signed in with.",
                        });
                    }
                    if ((await getOAuthState())?.link) {
                        return false;
                    }
                },
            },
        },
    },
    plugins: [
        i18nPlugin(),
        multiSession(),
        oneTap({ clientId: GOOGLE_CLIENT_ID }),
        genericOAuth({ config: genericOAuthConfig }),
        ...(stripeAuthPlugin ? [stripeAuthPlugin] : []),
        nextCookies(),
    ],
    secret: serverEnv.BETTER_AUTH_SECRET,
    session: {
        cookieCache: { enabled: true, maxAge: 5 * 60 },
        expiresIn: 60 * 60 * 24 * 30,
        freshAge: 60 * 60,
        updateAge: 60 * 60 * 24,
    },
    socialProviders: {
        google: GOOGLE_SOCIAL_PROVIDER,
    },
    trustedOrigins,
    user: {
        /**
         * Hard-delete the user row, sessions, and cascading library data
         * when the user explicitly confirms account deletion. OAuth-only
         * sign-in means we rely on `session.freshAge` and the in-product
         * confirmation dialog for authorization instead of a password.
         */
        deleteUser: {
            beforeDelete: async (user) => {
                const { prepareBillingForAccountDeletion } = await import(
                    "@/lib/billing/service"
                );
                await prepareBillingForAccountDeletion(user.id);
            },
            enabled: true,
        },
        validateUserInfo: ({ source }) => {
            if (
                source.method === "oauth" &&
                source.action === "sign-in" &&
                source.oauth?.providerId !== "google"
            ) {
                return { error: "integration_sign_in_disabled" };
            }
        },
    },
});
