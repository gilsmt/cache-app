import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth/server";

// NOTE: This catch-all route also mounts the @better-auth/stripe webhook
// handler at POST /api/auth/stripe/webhook. Ensure the Stripe Dashboard
// webhook endpoint is configured to exactly: {baseURL}/api/auth/stripe/webhook
export const { GET, POST, PATCH, PUT, DELETE } = toNextJsHandler((request) =>
    getAuth().handler(request)
);
