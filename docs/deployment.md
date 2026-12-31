# Deployment & Operations

This guide covers local development startup, environment configuration, production container topology, Playwright egress isolation, secret management, and operational endpoints for `buildup`.

See also [AGENTS.md](../AGENTS.md) for monorepo commands, [`.env.example`](../.env.example) for template variables, [`docker-compose.yml`](../docker-compose.yml) for local infrastructure services, and [`infra/buildup.caddy`](infra/buildup.caddy) for the dev edge proxy configuration.

## 1. Local Development Startup

### 1.1 Start Backing Services (Docker Compose)

Start PostgreSQL 17, Redis 7, and MinIO (S3-compatible object storage):

```bash
docker compose up -d postgres redis minio
```

Default loopback bindings from [`docker-compose.yml`](../docker-compose.yml):

| Service | Image | Default Endpoint | Purpose |
| --- | --- | --- | --- |
| `postgres` | `postgres:17-alpine` | `127.0.0.1:5432` | Primary relational DB, LangGraph checkpoints, outbox, MCP & browser state |
| `redis` | `redis:7-alpine` | `127.0.0.1:6379` | BullMQ queues, run cancellation pub/sub, live browser gateway fan-out |
| `minio` | `cgr.dev/chainguard/minio:latest` | `127.0.0.1:9000` (API) / `127.0.0.1:9001` (console) | S3-compatible artifact storage (screenshots, exports, attachments) |

### 1.2 Prepare Environment & Database

1. Copy [`.env.example`](../.env.example) to `.env` (and/or `apps/api/.env`) and replace placeholder values with local dev values. Never commit `.env*` files.
2. Install dependencies and build the shared contracts package first:

```bash
bun install
bun run build:shared
```

3. Build and migrate/seed the API database:

```bash
bun run build:api
bun run --filter @buildup/api db:migrate
bun run --filter @buildup/api db:seed
```

### 1.3 Run All 6 Workspace Processes

All workspace packages and runtime services live under `packages/*` and `apps/*`. Always build `@buildup/shared` before starting or typechecking downstream services:

| Workspace | Package | Dev Command | Default Bind / Port | Role |
| --- | --- | --- | --- | --- |
| `packages/shared` | `@buildup/shared` | `bun run build:shared` | Library (no port) | Shared Zod schemas, API contracts, queue names, redaction utilities |
| `apps/api` | `@buildup/api` | `bun run dev:api` | `127.0.0.1:10076` (`/api`) | NestJS 12 REST API, auth, outbox relay, internal worker & MCP control plane |
| `apps/agent-worker` | `@buildup/agent-worker` | `bun run dev:agent-worker` | Queue worker (no port) | BullMQ + LangGraph agent runtime, tool & run-scoped MCP execution |
| `apps/browser-worker` | `@buildup/browser-worker` | `bun run dev:browser-worker` | `127.0.0.1:10078` | Isolated Playwright worker pool managing browser sessions and commands |
| `apps/browser-gateway` | `@buildup/browser-gateway` | `bun run dev:browser-gateway` | `127.0.0.1:10079` (`/ws`) | Authenticated WebSocket gateway streaming live browser views via viewer tickets |
| `apps/web` | `@buildup/web` | `bun run dev:web` (or `dev:web:local`) | `172.18.0.1:10075` (or `127.0.0.1:10075`) | Next.js 16 bilingual (`fa` RTL / `en` LTR) web UI |

To run production builds locally after `bun run build`:

```bash
bun run start:api
bun run start:agent-worker
bun run start:browser-worker
bun run start:browser-gateway
bun run start:web
```

## 2. Environment Variable Reference

Names and descriptions only — never place real credentials or keys in documentation or version control.

### 2.1 Core Infrastructure & API (`apps/api`)

| Variable | Required | Description |
| --- | --- | --- |
| `NODE_ENV` | No | Runtime mode (`development`, `production`, `test`). |
| `API_HOST` / `API_PORT` | No | Bind host and port for NestJS API (defaults: `127.0.0.1` / `10076`). |
| `CORS_ORIGINS` | No | Comma-separated list of allowed browser origins for the API. |
| `DATABASE_URL` | Yes | PostgreSQL connection string used by API, migrations, and agent-worker checkpoints. |
| `REDIS_URL` | Yes | Redis connection URL used for BullMQ queues and pub/sub. |
| `S3_ENDPOINT` | No | Custom S3 endpoint URL (for example MinIO in local dev). |
| `S3_REGION` | No | S3 region identifier (default: `us-east-1`). |
| `S3_BUCKET` | No | Bucket name for artifact storage (default: `buildup-artifacts`). |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | Conditional | Credentials for S3-compatible object storage when not using IAM workload identity. |
| `S3_FORCE_PATH_STYLE` | No | Set `true` for MinIO or path-style S3 endpoints. |
| `OUTBOX_POLL_INTERVAL_MS` | No | Transactional outbox polling interval in milliseconds (default: `500`). |
| `OUTBOX_DISABLED` | No | Set `true` only to disable outbox polling in isolated test runs. |

### 2.2 Authentication, Encryption & Internal Trust

| Variable | Required | Description |
| --- | --- | --- |
| `SESSION_SECRET` | No | Server-side session signing secret (32+ random bytes). |
| `JWT_SECRET` | Yes | Primary JWT access token signing secret (minimum 32 characters). |
| `JWT_REFRESH_SECRET` | Recommended | Distinct refresh token signing secret (minimum 32 characters; derived from `JWT_SECRET` if omitted). |
| `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | No | Token lifetimes (defaults: `15m` / `7d`). |
| `JWT_ISSUER` / `JWT_AUDIENCE` | No | Expected JWT `iss` and `aud` claims (defaults: `buildup-api` / `buildup-client`). |
| `AUTH_RATE_LIMIT_WINDOW_MS` / `AUTH_RATE_LIMIT_MAX` | No | Sliding-window rate limit for auth endpoints (defaults: `60000` / `20`). |
| `SECRETS_ENCRYPTION_KEY` | Yes (prod) | 32-byte hex key (64 hex chars) encrypting per-user LLM keys, MCP credentials, and transient OTP/credential envelopes. |
| `INTERNAL_WORKER_SECRET` | Yes | Shared secret sent in `x-worker-secret` for authenticated internal service-to-service calls (`/api/internal/*`). Distinct from user JWTs. |
| `VIEWER_TICKET_SECRET` | Recommended | Distinct secret signing short-lived browser viewer tickets (minimum 32 characters; derived from `JWT_SECRET` if omitted). |
| `VIEWER_TICKET_TTL_SECONDS` | No | Lifetime of WebSocket viewer tickets in seconds (default: `120`). |
| `DEMO_MANAGER_USERNAME` / `DEMO_MANAGER_EMAIL` / `DEMO_MANAGER_PASSWORD` | No | Optional seed values for the local demo manager account (never use defaults in production). |

### 2.3 Agent Worker (`apps/agent-worker`)

| Variable | Required | Description |
| --- | --- | --- |
| `WORKER_ID` | No | Unique identifier for the worker instance (auto-generated if omitted). |
| `AGENT_RUNS_QUEUE_NAME` | No | BullMQ queue name for agent runs (default: `agent-runs-live`). Must match the API; tests set isolated names so mock workers do not consume dev jobs. |
| `AGENT_LEASE_TTL_MS` | No | Run lease TTL in milliseconds (default: `30000`). |
| `AGENT_CONCURRENCY` | No | Maximum concurrent BullMQ agent run jobs per worker (default: `4`). |
| `MAX_TOOL_ITERATIONS` | No | Safety cap on reasoning/tool iterations per run (default: `40`). |
| `LLM_MODE` | No | `auto` (per-user encrypted DB settings), `openai`, or `mock` (only with `NODE_ENV=test` on the API and worker, other environments reject mock mode at startup). Live jobs use `agent-runs-live` and test doubles use `agent-runs-mock` by default. Custom test queues receive a `-mock` suffix in mock mode. Drain old jobs before upgrading the API and worker together. |
| `OPENAI_BASE_URL` / `OPENAI_API_KEY` / `OPENAI_MODEL` | Conditional | Optional fallback/default OpenAI-compatible settings (per-user keys are encrypted in DB). |
| `ALLOW_PRIVATE_LLM_ENDPOINTS` | No | Must remain `false` in production; allows private/loopback LLM URLs only for local dev. |
| `API_INTERNAL_URL` | Conditional | Base internal API URL including `/api` (for example `http://api:10076/api`). Required for run-scoped MCP tool loading and invocation. |
| `INTERNAL_WORKER_SECRET` | Conditional | Shared secret authenticating agent-worker calls to `/api/internal/mcp/*`. |

### 2.4 Browser Worker (`apps/browser-worker`) & Gateway (`apps/browser-gateway`)

| Variable | Required | Description |
| --- | --- | --- |
| `BROWSER_WORKER_ID` | No | Unique worker node identifier (auto-generated if omitted). |
| `BROWSER_WORKER_HOST` / `BROWSER_WORKER_PORT` | No | Bind host and port for worker internal HTTP API (defaults: `127.0.0.1` / `10078`). |
| `BROWSER_WORKER_ADVERTISE_URL` | No | Reachable internal URL registered with the API for this worker node. |
| `BROWSER_MAX_SESSIONS` / `BROWSER_MAX_PAGES_PER_SESSION` | No | Capacity limits per worker node (defaults: `8` / `8`). |
| `BROWSER_HEARTBEAT_INTERVAL_MS` | No | Worker heartbeat cadence in milliseconds (default: `5000`). |
| `BROWSER_WORKER_HEARTBEAT_TIMEOUT_MS` | No | API threshold before marking a worker stale/offline (default: `30000`). |
| `BROWSER_SESSION_DEFAULT_TTL_SECONDS` | No | Default browser session expiration in seconds (default: `1800`). |
| `ALLOW_PRIVATE_BROWSER_URLS` | No | Must remain `false` in production; disables private-address URL rejection only in controlled local dev. |
| `BROWSER_GATEWAY_HOST` / `BROWSER_GATEWAY_PORT` | No | Bind host and port for WebSocket gateway (defaults: `127.0.0.1` / `10079`). |
| `BROWSER_GATEWAY_PUBLIC_WS_URL` | Yes | Public `wss://` (or local `ws://`) URL returned to clients for live browser streaming. |
| `BROWSER_GATEWAY_FRAME_INTERVAL_MS` | No | Frame streaming interval in milliseconds (default: `500`). |
| `API_INTERNAL_URL` | Yes | Internal API base URL including `/api` (used by gateway and browser worker). |

### 2.5 Web App (`apps/web`)

| Variable | Required | Description |
| --- | --- | --- |
| `DEV_HOST` / `PORT` | No | Bind host and port for the Next.js server (default port: `10075`). |
| `NEXT_PUBLIC_APP_URL` | Yes | Canonical public URL of the web application. |
| `NEXT_PUBLIC_API_URL` | Yes | API base URL used by the browser (prefer same-origin `/api` behind reverse proxy). |

## 3. Production Container Topology

Run services across segmented networks so untrusted external browsing and MCP traffic cannot reach internal data stores or control-plane endpoints:

```text
Internet
  │
  ▼
Reverse Proxy / Edge TLS (Caddy / Ingress)
  ├── /       ──► web (Next.js standalone, port 10075)
  ├── /api/*  ──► api (NestJS control plane, port 10076)
  └── /ws     ──► browser-gateway (WebSocket proxy, port 10079)

Private Control-Plane Network (no direct public ingress)
  ├── api ◄────────────► postgres (5432), redis (6379), s3/minio (9000)
  ├── agent-worker ◄───► postgres, redis, api (/api/internal/mcp/*)
  └── browser-gateway ◄► redis, api (/api/internal/browser-sessions/*/gateway-target), browser-worker (10078)

Isolated Browser Egress Zone (strict firewall / NetworkPolicy)
  └── browser-worker (Playwright / Chromium, port 10078)
        ├── Ingress: allowed ONLY from api and browser-gateway
        └── Egress: public internet HTTP(S) ONLY (see Section 4)
```

Key deployment practices:

- Run each service as a non-root user with read-only root filesystems where possible (mount `/tmp` and Chromium shm/cache as ephemeral writable volumes for `browser-worker`).
- Keep `postgres`, `redis`, `minio`/S3, `agent-worker`, and `browser-worker` off public interfaces.
- Configure `browser-worker` with explicit CPU/memory limits and restart policies because Chromium processes are memory-heavy.
- Run database migrations (`db:migrate`) as a single pre-rollout job before scaling out `api` and `agent-worker` replicas.
- Terminate TLS at the edge proxy and serve `browser-gateway` over `wss://` (`BROWSER_GATEWAY_PUBLIC_WS_URL`).

## 4. Playwright Egress Isolation Policy

`browser-worker` navigates arbitrary user- and agent-requested URLs. Application-level SSRF checks in `apps/api` and `apps/browser-worker` validate hostnames and resolved IPs before navigation, **but defense in depth requires network-layer egress enforcement** on every `browser-worker` container/pod (iptables, nftables, Docker firewall rules, or Kubernetes `NetworkPolicy` + egress proxy).

Keep `ALLOW_PRIVATE_BROWSER_URLS=false` and `ALLOW_PRIVATE_LLM_ENDPOINTS=false` in production.

### Mandatory Blocked Egress Ranges

Block the following destinations unconditionally from `browser-worker`:

| Category | CIDR / Target | Reason |
| --- | --- | --- |
| Loopback | `127.0.0.0/8`, `::1/128` | Prevent access to local sidecars or host loopback services |
| Unspecified / current network | `0.0.0.0/8`, `::/128` | Prevent kernel loopback bypasses |
| RFC1918 private networks | `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` | Block access to VPC, container bridge, and office LANs |
| IPv6 Unique Local | `fc00::/7` | Block private IPv6 networks |
| Carrier-Grade NAT | `100.64.0.0/10` | Block shared internal/mesh networks |
| Link-local & Cloud Metadata | `169.254.0.0/16` (notably `169.254.169.254/32`), `fe80::/10` | Block AWS/GCP/Azure instance metadata and IAM credential endpoints |
| Internal control plane | `api`, `postgres`, `redis`, `minio`/S3, `agent-worker`, `browser-gateway` service IPs/subnets | Prevent SSRF pivoting into control plane or data stores |
| Non-web ports | Block all outbound ports except TCP `80`, `443`, and approved DNS (`53` to designated resolver only) | Limit protocol smuggling and port scanning |

Notes:

- `browser-worker` still needs to accept inbound control-plane requests from `api` and `browser-gateway` on `BROWSER_WORKER_PORT` (`10078`) and send heartbeats **only** to the configured `API_INTERNAL_URL` host:port if heartbeat push is used. Isolate Chromium traffic through a dedicated egress proxy (or separate network namespace/UID rule) when feasible so the browser process itself has zero route to `API_INTERNAL_URL`.
- Re-resolve DNS at the egress proxy or firewall to guard against DNS rebinding attacks where a domain flips from a public IP to a private or metadata IP between validation and navigation.

## 5. Secret Management Checklist

Generate every secret independently using a CSPRNG (for example `openssl rand -hex 32`) and store it in your runtime secret manager (never in Git, container images, client bundles, or logs):

- [ ] `JWT_SECRET`: Unique 32+ character signing key for access tokens.
- [ ] `JWT_REFRESH_SECRET`: Distinct 32+ character signing key for refresh tokens (do not rely on fallback derivation in production).
- [ ] `SECRETS_ENCRYPTION_KEY`: Exact 32-byte hex key (64 hex characters) used for AES-256-GCM envelope encryption. Back up securely and plan key rotation; losing this key makes stored encrypted credentials unreadable.
- [ ] `INTERNAL_WORKER_SECRET`: Distinct 32+ character shared secret protecting all `/api/internal/*` routes (`x-worker-secret` header). Never expose to `apps/web` or end users.
- [ ] `VIEWER_TICKET_SECRET`: Distinct 32+ character secret shared **only** between `api` and `browser-gateway` for short-lived live-browser WebSocket tickets.
- [ ] Per-user encrypted LLM credentials: Stored encrypted at rest in PostgreSQL using `SECRETS_ENCRYPTION_KEY`. Never log decrypted API keys, never return raw keys in API responses, and redact keys from upstream LLM error messages.
- [ ] Per-user encrypted MCP credentials: Auth headers/tokens for user-connected MCP servers are encrypted at rest with `SECRETS_ENCRYPTION_KEY`, exposed only inside the API's MCP invocation boundary, and never passed raw to `agent-worker` or persisted in `tool_executions` / event logs.
- [ ] Object storage & database credentials: Use least-privilege credentials for `DATABASE_URL`, `REDIS_URL`, and `S3_*`.
- [ ] Demo credentials: Do not seed `DEMO_MANAGER_PASSWORD` with default values in production.

## 6. Operational Endpoints

All API routes are mounted under the `/api` global prefix.

| Endpoint | Method | Auth | Purpose |
| --- | --- | --- | --- |
| `/api/health` | `GET` | Public | Liveness/readiness check reporting service status (`ok` or `degraded` based on PostgreSQL ping), timestamp, and uptime. |
| `/api/internal/metrics` | `GET` | `x-worker-secret` (`INTERNAL_WORKER_SECRET`) | Internal operational metrics snapshot for monitoring run queues, browser sessions, and service health. |
| `/api/internal/maintenance/sweep` | `POST` | `x-worker-secret` (`INTERNAL_WORKER_SECRET`) | Triggers a periodic maintenance sweep (expired sessions, stale transient artifacts/records cleanup). Schedule via cron/orchestrator. |
| `/api/internal/browser-workers/reconcile` | `POST` | `x-worker-secret` (`INTERNAL_WORKER_SECRET`) | Marks browser workers past `BROWSER_WORKER_HEARTBEAT_TIMEOUT_MS` offline and recovers or fails their active sessions. |

Note: Never expose `/api/internal/*` endpoints on the public edge proxy. Route them strictly over the private control-plane network and verify `x-worker-secret` on every request.
