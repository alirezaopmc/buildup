# Buildup

Bun workspaces monorepo containing:

- **`apps/web`** (`@buildup/web`) — Next.js 16, React 19, `next-intl` (`fa` default RTL, `en` LTR), Tailwind CSS v4, `@manovaspace/tokens`, and `@manovaspace/ui`
- **`apps/api`** (`@buildup/api`) — NestJS 12 (ESM) backend API with Express adapter
- **`packages/shared`** (`@buildup/shared`) — shared TypeScript types and constants

> Status: **Scaffolded monorepo — awaiting product brief** (see [open questions](docs/product/open-questions.md)).

## Quick start

```bash
bun install
bun run dev            # builds shared, starts web (172.18.0.1:10075) + api (127.0.0.1:10076)
bun run dev:web        # web only -> https://buildup.demo.manova.space
bun run dev:web:local  # web only (127.0.0.1:10075 loopback)
bun run dev:api        # NestJS API only (127.0.0.1:10076, watch mode)
```

## Scripts

| Command | Purpose |
| --- | --- |
| `bun run dev` | Build shared package and start web + api in dev mode |
| `bun run dev:web` | Start Next.js dev server for `https://buildup.demo.manova.space` (`172.18.0.1:10075`) |
| `bun run dev:web:local` | Start Next.js dev server on loopback (`127.0.0.1:10075`) |
| `bun run dev:api` | Start NestJS API dev server in watch mode (`127.0.0.1:10076`) |
| `bun run lint` | Run Biome check (lint + format + import sorting) |
| `bun run format` | Auto-format with Biome |
| `bun run typecheck` | Build `@buildup/shared` and run `tsc --noEmit` across all workspaces |
| `bun run build` | Build `@buildup/shared`, `@buildup/api`, and `@buildup/web` |
| `bun run start:web` | Serve built Next.js app on `127.0.0.1:10075` |
| `bun run start:api` | Serve built NestJS API (`node apps/api/dist/main.js`) |
| `bun run clean` | Remove build caches and outputs across workspaces |

## API endpoints (`apps/api`)

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api` | API service metadata (`name`, `version`, `status`) |
| `GET` | `/api/health` | Liveness/health status (`status`, `service`, `timestamp`, `uptimeSeconds`) |

## Documentation

- Product overview: [PRODUCT.md](PRODUCT.md)
- PRD (narrative & JSON): [docs/product/prd.md](docs/product/prd.md) · [docs/product/prd.json](docs/product/prd.json)
- User flows: [docs/flows/README.md](docs/flows/README.md)
- Milestones: [docs/product/milestones.md](docs/product/milestones.md)
- Information architecture & states: [docs/product/information-architecture.md](docs/product/information-architecture.md) · [docs/product/state-machines.md](docs/product/state-machines.md)
- Open questions & decisions: [docs/product/open-questions.md](docs/product/open-questions.md) · [docs/product/decisions.md](docs/product/decisions.md)
- UI rules & owner decisions: [docs/ui/rules.md](docs/ui/rules.md) · [docs/ui/decisions.md](docs/ui/decisions.md)
- Dev domain Caddy config: [docs/infra/buildup.caddy](docs/infra/buildup.caddy)
- Repository ADRs: [ADR-001](docs/decisions/001-bootstrap-stack-and-conventions.md) · [ADR-002](docs/decisions/002-monorepo-with-nestjs.md)
- Agent guide: [AGENTS.md](AGENTS.md)

## Hosting during development

- Public dev URL (web): `https://buildup.demo.manova.space` (no IP/SSO gate while developing).
- Wildcard DNS `*.demo.manova.space` resolves to the Manova dev VPS.
- Live Caddy route proxies HTTPS to `host.docker.internal:10075` (`172.18.0.1:10075`).
- NestJS API defaults to loopback (`http://127.0.0.1:10076/api`).
- See [docs/infra/buildup.caddy](docs/infra/buildup.caddy) for the Caddy block and permanent PR follow-ups (`ports.yaml` + `manova-infra`).
