# Docker Setup for Cache

Self-host Cache with Docker for total control over your data. Cache has zero telemetry by default.

> Run all commands from the **repo root**.

## Quickstart

### Production (app + PostgreSQL + Redis)

If you're starting fresh, copy `.env.example` to `.env`. If you're upgrading, edit your existing `.env` rather than replacing it.

Configure [Google sign-in](../README.md#google-sign-in), including `BETTER_AUTH_URL` for your public origin, and the [AI provider variables](../README.md#ai-provider). Set `SELF_HOSTED=true` only if every signed-in user should have full access without Stripe.

```bash
# Build and start
# --env-file .env makes Compose read the repo-root .env for interpolation;
# the compose files' own env_file entries load it as the container env.
docker compose --env-file .env -f docker/production/docker-compose.yml up --build
```

Open [http://localhost:3000](http://localhost:3000).

By default the compose stack brings up its own PostgreSQL and Redis. For external PostgreSQL, set `DATABASE_URL` for the app and `DIRECT_DATABASE_URL` for migrations against the same database. For Neon, use the pooled URL for the former and the direct URL for the latter. Set `REDIS_URL` separately to use external Redis.

### Development (hot reload)

```bash
docker compose --env-file .env -f docker/development/docker-compose.yml up --build
```

Source changes on the host reload inside the container. `node_modules` and `.next` are kept in anonymous volumes so they aren't shadowed by the host's.

## Files

- `Dockerfile` — Production multi-stage build (`next build --output standalone`)
- `Dockerfile.dev` — Development image
- `start.sh` runs Prisma migrations before starting the standalone server.
- `build.sh` — Build the image without compose
- `production/docker-compose.yml` — App + Postgres + Redis
- `development/docker-compose.yml` — Dev setup with bind mount + polling

## Notes for self-hosters

- **SELF_HOSTED=true** disables Stripe subscription endpoints and grants full application access. Stripe keys are not needed in this mode.
- **Database credentials:** the compose defaults (`postgres:postgres`) are fine for local testing. For anything internet-facing, set `POSTGRES_PASSWORD` (and optionally `POSTGRES_USER` / `POSTGRES_DB`) in `.env` before first initialization. Set `DATABASE_URL` to match those credentials at `db:5432`; Compose does not derive it from the `POSTGRES_*` variables. For this unpooled database, leave `DIRECT_DATABASE_URL` blank to reuse the same URL. The DB/Redis ports are not published to the host — the `app` service reaches them over the compose network. To use host tools (`psql`, `redis-cli`) against the stack, add `ports: ["127.0.0.1:5432:5432"]` / `["127.0.0.1:6379:6379"]` to the `db` / `redis` services (loopback-only, never `"5432:5432"`).
- **i18n:** the Docker build intentionally skips `gt translate` (General Translation), which calls their API at build time and requires `GT_API_KEY`. If you want translated strings baked into the image, run `bunx gt translate` locally before building and commit the generated message files.
- **Prisma migrations** run automatically on container start via `start.sh`. The image does not include the full `node_modules` at runtime — `prisma` is invoked via `bunx` for migrations only.

See `.env.example` for the full environment variable reference.
