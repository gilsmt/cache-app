import { serverEnv } from "@/env/server";

function requireGoogleEnv(
    name: "GOOGLE_CLIENT_ID" | "GOOGLE_CLIENT_SECRET"
): string {
    const value = serverEnv[name];
    if (!value) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value;
}

export function getGoogleSocialProvider() {
    return {
        clientId: requireGoogleEnv("GOOGLE_CLIENT_ID"),
        clientSecret: requireGoogleEnv("GOOGLE_CLIENT_SECRET"),
        prompt: "select_account" as const,
    };
}
