import { prismaAdapter } from "better-auth/adapters/prisma";
import { betterAuth } from "better-auth/minimal";
import { nextCookies } from "better-auth/next-js";
import { genericOAuth, multiSession, oneTap } from "better-auth/plugins";
import { serverEnv } from "@/env/server";
import { APP_NAME } from "@/lib/common/constants";
import { listIntegrationAccountProviderIds } from "@/lib/integrations/registry";
import { prisma } from "@/prisma";
import { getGoogleSocialProvider } from "./plugins/google";
import { googlePhotosPlugin } from "./plugins/google-photos";
import { i18nPlugin } from "./plugins/i18n";
import {
    INTEGRATION_OAUTH_PROVIDER_IDS,
    integrationsOAuthConfig,
} from "./plugins/integrations";
import { BASE_AUTH_URL, trustedOrigins } from "./plugins/origins";
import { stripeAccountDeletionPlugin, stripePlugin } from "./plugins/stripe";

const trustedProviders = [
    "google",
    ...integrationsOAuthConfig.map((config) => config.providerId),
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

export type Auth = ReturnType<typeof createAuth>;

let auth: Auth | undefined;

// Next.js loads route modules during build, but credentials belong to runtime.
export function getAuth(): Auth {
    auth ??= createAuth();
    return auth;
}

function createAuth() {
    const google = getGoogleSocialProvider();
    const stripeAuthPlugin = stripePlugin();

    return betterAuth({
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
        database: prismaAdapter(prisma, {
            provider: "postgresql",
            transaction: true,
        }),
        plugins: [
            i18nPlugin(),
            multiSession(),
            oneTap({ clientId: google.clientId }),
            genericOAuth({ config: integrationsOAuthConfig }),
            googlePhotosPlugin(),
            ...(stripeAuthPlugin
                ? [stripeAuthPlugin, stripeAccountDeletionPlugin]
                : []),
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
            google,
        },
        trustedOrigins,
        user: {
            deleteUser: { enabled: true },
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
}
