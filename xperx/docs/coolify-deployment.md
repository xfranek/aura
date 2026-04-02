# Coolify Deployment Guide — xPerx Backend + Watcher

## Overview

The stack runs as a Docker Compose project with four services:

| Service | Purpose | Port |
|---------|---------|------|
| `backend` | Elysia API server | 3000 |
| `watcher` | Blockchain event listener (Transfer events) | — |
| `postgres` | PostgreSQL 15 database | 5432 |
| `redis` | Cache & rate limiting | 6379 |

The `backend` service runs database migrations automatically on every deploy.

## Step-by-step setup

### 1. Create the project in Coolify

1. Go to **Projects > New Project**
2. Choose **Docker Compose** as the resource type
3. Connect your Git repository and select the `deployment` branch
4. Set **Docker Compose Location** to `/docker-compose.yml`

> There is only one Compose file (`docker-compose.yml`). Local dev runs infra via Compose and the app natively — see `bun run dev` in `package.json`.

### 2. Configure environment variables

In Coolify's **Environment Variables** section, set the following. These override the defaults in `.env.docker`.

#### Required (must change from defaults)

| Variable | Description |
|----------|-------------|
| `ATTESTATION_SIGNER_PRIVATE_KEY` | Private key for signing EAS attestations. **Never use the default Hardhat key in production.** |
| `JWT_SECRET` | Strong random string for JWT signing (e.g., `openssl rand -hex 32`) |
| `BACKEND_WEBHOOK_SECRET` | Shared secret for webhook signature verification |
| `RPC_URL` | JSON-RPC endpoint for INK Sepolia (or mainnet) |

#### Optional (have sensible defaults)

| Variable | Default | Description |
|----------|---------|-------------|
| `CHAIN_ID` | `763373` | INK Sepolia. Change for mainnet. |
| `JWT_EXPIRES_IN` | `24h` | JWT token lifetime |
| `ACTIVE_CACHE_TTL_SECONDS` | `30` | Redis cache TTL for active verifications |
| `INACTIVE_CACHE_TTL_SECONDS` | `300` | Redis cache TTL for inactive verifications |
| `SWAGGER_ENABLED` | `true` | Set `false` to disable Swagger docs in production |
| `NODE_ENV` | `development` | Set to `production` |

#### Do NOT set manually

These are wired via `docker-compose.yml` using container hostnames:

- `DATABASE_URL` — `postgresql://postgres:postgres@postgres:5432/xperx`
- `REDIS_URL` — `redis://redis:6379`
- `RUN_MIGRATIONS` — `true` (only on backend)
- `DISABLE_EMBEDDED_WATCHER` — `true` (only on backend)

### 3. Configure networking

In Coolify's service settings for `backend`:

- Set the **domain** (e.g., `api.xperx.your-domain.com`)
- Coolify will auto-configure the reverse proxy to forward to port `3000`
- `postgres` and `redis` do not need public exposure

### 4. Deploy

Hit **Deploy**. On first deploy the backend container will:

1. Wait for Postgres and Redis to be healthy (via `depends_on` healthchecks)
2. Run `drizzle-kit migrate` (automatic, via entrypoint)
3. Start the API server

The watcher starts after Postgres and Redis are healthy.

### 5. Seed data (first deploy only)

Seeding is not automatic. After the first deploy, run manually via Coolify's terminal or SSH:

```bash
docker compose --profile setup run --rm seed
```

This creates the initial partner account with the dev API keys from `.env.docker`.

## Subsequent deploys

Migrations run automatically on every backend container start. No manual steps needed.

## Volumes

| Volume | Mount | Purpose |
|--------|-------|---------|
| `pgdata` | `/var/lib/postgresql/data` | Postgres data — **persistent, do not delete** |

## Health checks

The backend exposes `GET /health` which returns:

```json
{"status": "ok", "timestamp": "..."}
```

Coolify will use the built-in Docker healthcheck (defined in `docker-compose.yml`) to monitor the backend. The watcher has no HTTP endpoint — Docker restart policy (`unless-stopped`) handles recovery.

## Troubleshooting

**Backend won't start:** Check `docker compose logs backend`. Common causes:
- Postgres not healthy yet (should self-resolve via `depends_on`)
- Bad `DATABASE_URL` (should not be overridden manually)
- Migration failure (check for breaking schema changes)

**Watcher not processing events:** Check `docker compose logs watcher`. Common causes:
- `RPC_URL` unreachable or rate-limited
- Postgres connection issues

**Migrations failed:** The entrypoint will exit with a non-zero code, preventing the server from starting. Check logs, fix the migration, and redeploy.
