import type {
    BetterAuthPlugin,
    ValidateUserInfoResult,
    ValidateUserInfoSource,
} from "@better-auth/core";
import { APIError, createAuthMiddleware } from "better-auth/api";
import * as z from "zod";

const GOOGLE_PROVIDER_ID = "google";
const SOCIAL_SIGN_IN_PATH = "/sign-in/social";

const INTEGRATION_SIGN_IN_DISABLED_MESSAGE =
    "Connected apps can only be linked after you sign in with Google.";

const SocialSignInProviderSchema = z.object({
    provider: z.string(),
});

function validateUserInfoForGoogleAuth(
    source: ValidateUserInfoSource,
    emailVerified: unknown
): ValidateUserInfoResult | undefined {
    const isGoogle =
        source.method === "oauth" &&
        source.oauth?.providerId === GOOGLE_PROVIDER_ID;

    switch (source.action) {
        case "create-user":
            if (source.method !== "oauth") {
                return { error: "signup_disabled" };
            }
            if (!isGoogle) {
                return { error: "integration_sign_in_disabled" };
            }
            return emailVerified === true
                ? undefined
                : { error: "email_not_verified" };
        case "sign-in":
            if (!isGoogle) {
                return { error: "integration_sign_in_disabled" };
            }
            return emailVerified === true
                ? undefined
                : { error: "email_not_verified" };
        case "link-account":
            if (source.method !== "oauth") {
                return { error: "unable_to_link_account" };
            }
            if (isGoogle && emailVerified !== true) {
                return { error: "email_not_verified" };
            }
            return;
        default: {
            source.action satisfies never;
            return { error: "signup_disabled" };
        }
    }
}

export function googleOnlyAuthPlugin() {
    return {
        hooks: {
            before: [
                {
                    handler: createAuthMiddleware((context) => {
                        const parsed = SocialSignInProviderSchema.safeParse(
                            context.body
                        );
                        if (
                            !parsed.success ||
                            parsed.data.provider === GOOGLE_PROVIDER_ID
                        ) {
                            return Promise.resolve();
                        }

                        throw new APIError("FORBIDDEN", {
                            code: "integration_sign_in_disabled",
                            message: INTEGRATION_SIGN_IN_DISABLED_MESSAGE,
                        });
                    }),
                    matcher: (context) => context.path === SOCIAL_SIGN_IN_PATH,
                },
            ],
        },
        id: "google-only-auth",
        init: () => ({
            options: {
                user: {
                    validateUserInfo: ({ source, user }) =>
                        validateUserInfoForGoogleAuth(
                            source,
                            user.emailVerified
                        ),
                },
            },
        }),
    } satisfies BetterAuthPlugin;
}
