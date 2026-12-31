# Buildup

Bun workspaces monorepo containing the bilingual Next.js 16 web app (`apps/web`, `fa` default RTL, `en` LTR), a NestJS 12 ESM API (`apps/api`), and shared TypeScript contracts (`packages/shared`), following Manova engineering and documentation conventions.

> Status: **Scaffolded — awaiting product brief** (see [open questions](docs/product/open-questions.md)).

## Workspace layout

| Path | Package | Role |
| --- | --- | --- |
| `apps/web` | `@buildup/web` | Next.js 16 App Router frontend (`@manovaspace/ui`, `@manovaspace/tokens`, `next-intl`, port `10075`) |
| `apps/api` | `@buildup/api` | NestJS 12 ESM API (`@nestjs/platform-express`, prefix `/api`, `GET /api`, `GET /api/health`, port `10076`) |
| `packages/shared` | `@buildup/shared` | Shared constants and TypeScript response contracts (`workspace:*`) |
| `docs/` | — | Product specs, PRD, user flows, UI rules, ADRs, dev Caddy config |
| `scripts/` | — | Docs validator (`check-docs.mjs`) |

## Quick start

```bash
bun install
bun run dev            # builds shared, then starts web (172.18.0.1:10075) + api (127.0.0.1:10076)
bun run dev:web:local  # web dev server only on loopback (127.0.0.1:10075)
bun run dev:api        # NestJS API dev server only (127.0.0.1:10076/api)
```

## Scripts

| Command | Purpose |
| --- | --- |
| `bun run dev` | Build shared, then start web (`172.18.0.1:10075`) and API (`127.0.0.1:10076`) |
| `bun run dev:web` | Start web dev server for `https://buildup.demo.manova.space` (`172.18.0.1:10075`) |
| `bun run dev:web:local` | Start web dev server on loopback (`127.0.0.1:10075`) |
| `bun run dev:api` | Start NestJS API dev server in watch mode (`127.0.0.1:10076`) |
| `bun run lint` | Run Biome check across the monorepo |
| `bun run format` | Auto-format with Biome |
| `bun run typecheck` | Build shared and run `tsc --noEmit` across `shared`, `api`, and `web` |
| `bun run build` | Build `shared` → `api` → `web` (Next.js standalone) |
| `bun run start:web` | Serve built web app on `127.0.0.1:10075` |
| `bun run start:api` | Serve built NestJS API (`node apps/api/dist/main.js`) |
| `bun scripts/check-docs.mjs` | Validate `docs/product/prd.json` and relative Markdown links |

## Documentation

- **How docs & specs are managed:** [docs/README.md](docs/README.md)
- Contributing & PR workflow: [CONTRIBUTING.md](CONTRIBUTING.md)
- Changelog: [CHANGELOG.md](CHANGELOG.md)
- Product overview & ID scheme: [PRODUCT.md](PRODUCT.md)
- PRD (narrative & JSON): [docs/product/prd.md](docs/product/prd.md) · [docs/product/prd.json](docs/product/prd.json)
- User flows: [docs/flows/README.md](docs/flows/README.md)
- Milestones: [docs/product/milestones.md](docs/product/milestones.md)
- Information architecture & states: [docs/product/information-architecture.md](docs/product/information-architecture.md) · [docs/product/state-machines.md](docs/product/state-machines.md)
- Open questions & decisions: [docs/product/open-questions.md](docs/product/open-questions.md) · [docs/product/decisions.md](docs/product/decisions.md)
- UI rules & owner decisions: [docs/ui/rules.md](docs/ui/rules.md) · [docs/ui/decisions.md](docs/ui/decisions.md)
- Architecture decisions (ADRs): [docs/decisions/README.md](docs/decisions/README.md)
- Dev domain Caddy config: [docs/infra/buildup.caddy](docs/infra/buildup.caddy)
- Agent guide: [AGENTS.md](AGENTS.md)

## Hosting during development

- Public dev web URL: `https://buildup.demo.manova.space` (no IP/SSO gate while developing).
- Wildcard DNS `*.demo.manova.space` resolves to the Manova dev VPS.
- Live Caddy route proxies HTTPS to `host.docker.internal:10075` (`172.18.0.1:10075`).
- NestJS API defaults to loopback (`http://127.0.0.1:10076/api`) until auth and public proxy routing are approved.
- See [docs/infra/buildup.caddy](docs/infra/buildup.caddy) for the Caddy block and permanent PR follow-ups (`ports.yaml` + `manova-infra`).
