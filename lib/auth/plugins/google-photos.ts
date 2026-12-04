import type { BetterAuthPlugin } from "@better-auth/core";
import { APIError, getOAuthState } from "better-auth/api";

export function googlePhotosPlugin() {
    return {
        id: "google-photos",
        init: () => ({
            options: {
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
            },
        }),
    } satisfies BetterAuthPlugin;
}
