import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

if (existsSync(".env")) {
    process.loadEnvFile(".env");
}

export default defineConfig({
    datasource: { url: process.env.DIRECT_DATABASE_URL },
    // @workflow/world-postgres manages these types outside Prisma.
    enums: {
        external: ["public.status", "public.step_status", "public.wait_status"],
    },
    migrations: { path: "prisma/migrations" },
    schema: "prisma/schema.prisma",
});
