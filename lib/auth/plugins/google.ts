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

export const GOOGLE_CLIENT_ID = requireGoogleEnv("GOOGLE_CLIENT_ID");

export const GOOGLE_CLIENT_SECRET = requireGoogleEnv("GOOGLE_CLIENT_SECRET");

export const GOOGLE_SOCIAL_PROVIDER = {
    clientId: GOOGLE_CLIENT_ID,
    clientSecret: GOOGLE_CLIENT_SECRET,
    prompt: "select_account" as const,
};
