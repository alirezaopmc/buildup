---
read_with:
  - PRODUCT.md
  - docs/README.md
  - docs/product/prd.md
  - docs/ui/rules.md
  - docs/ui/decisions.md
---

# buildup — Agent Guide

Bun workspaces monorepo containing a bilingual (`fa` default RTL, `en` LTR) Next.js 16 web app (`apps/web`), a NestJS 12 ESM API (`apps/api`), and shared TypeScript contracts (`packages/shared`), built on Manova conventions and `@manovaspace/*` packages.

## Commands

```bash
bun install                  # install workspace deps (keep root bun.lock; never use npm/pnpm/yarn)
bun run dev                  # build shared, then start web (172.18.0.1:10075) + api (127.0.0.1:10076)
bun run dev:web              # web dev server only -> https://buildup.demo.manova.space
bun run dev:web:local        # web dev server only (127.0.0.1:10075, loopback only)
bun run dev:api              # NestJS API dev server only (127.0.0.1:10076, watch mode)
bun run lint                 # Biome check (monorepo root)
bun run typecheck            # build shared + tsc --noEmit across shared, api, web
bun run build                # build shared -> api -> web (Next.js standalone)
bun run start:web            # serve built web app
bun run start:api            # serve built NestJS API (node apps/api/dist/main.js)
bun scripts/check-docs.mjs   # validate prd.json and relative Markdown links
```

Web dev server runs on **port `10075`** (proposed slot in `manova` block, `10050-10099`; register in `ports.yaml` per ADR-058).
API dev server defaults to **`127.0.0.1:10076`** (configurable via `API_HOST` / `API_PORT`).
Public web dev domain: **`https://buildup.demo.manova.space`** via Caddy (`docs/infra/buildup.caddy`).

## Stack

- **Monorepo:** Bun `1.4.5` workspaces (`apps/*`, `packages/*`), single root `bun.lock`, TypeScript `6.0.3`, Biome
- **Web (`apps/web`, `@buildup/web`):** Next.js `16.4.6` (App Router, `output: "standalone"`), React `19.3.1`, `next-intl` (`fa` default RTL, `en` LTR), Tailwind CSS v4, `@manovaspace/tokens` (DTCG `apps/web/public/brand.tokens.json`), `@manovaspace/ui`
- **API (`apps/api`, `@buildup/api`):** NestJS `12` (ESM, `@nestjs/platform-express`), global prefix `/api`, info `GET /api`, health `GET /api/health`
- **Shared (`packages/shared`, `@buildup/shared`):** Compiled ESM TypeScript types and constants shared via `workspace:*`

## Docs

| Topic | Path |
| --- | --- |
| Docs & spec lifecycle | `docs/README.md` |
| Contributing & PR workflow | `CONTRIBUTING.md` |
| Changelog | `CHANGELOG.md` |
| Product summary & ID scheme | `PRODUCT.md` |
| PRD (narrative) | `docs/product/prd.md` |
| PRD (printable/machine JSON) | `docs/product/prd.json` |
| Milestones | `docs/product/milestones.md` |
| Features | `docs/product/features/README.md` |
| Information architecture | `docs/product/information-architecture.md` |
| State machines | `docs/product/state-machines.md` |
| Glossary | `docs/product/glossary.md` |
| Open questions | `docs/product/open-questions.md` |
| Decisions | `docs/product/decisions.md` |
| QA traceability | `docs/product/qa-traceability.md` |
| User flow specs | `docs/flows/README.md` |
| UI product rules (deltas) | `docs/ui/rules.md` |
| UI owner decisions | `docs/ui/decisions.md` |
| Repo ADRs | `docs/decisions/README.md` |
| Caddy dev route | `docs/infra/buildup.caddy` |

## Structure

| Path | Role |
| --- | --- |
| `apps/web/` | Next.js 16 web application (`src/`, `messages/`, `public/brand.tokens.json`, `next.config.ts`) |
| `apps/api/` | NestJS 12 ESM backend API (`src/main.ts`, `src/app.module.ts`, `src/health/`) |
| `packages/shared/` | Shared TypeScript contracts and constants (`@buildup/shared`) |
| `scripts/` | Repository verification scripts (`check-docs.mjs`) |
| `docs/` | Product specs, flow specs, UI rules/decisions, ADRs, infra |

## Provider order (`apps/web`)

`OrbitTokensHead` (first child of `<body>`) → `TokenProvider` → `ThemeProvider` → `ThemeColorSync` → `Toaster` → `NextIntlClientProvider` → `DirectionProvider` → pages.

## Do / don't

- Read `docs/README.md` before changing specs, PRD, flows, or ADRs; keep `prd.md` and `prd.json` in sync and run `bun scripts/check-docs.mjs`.
- Before writing UI, read `apps/web/node_modules/@manovaspace/ui/dist/agents/index.md` (or `node_modules/@manovaspace/ui/dist/agents/index.md` if hoisted).
- Import UI and icons from `@manovaspace/ui` only (never Radix, primitives, `lucide-react`, or `react-icons` directly).
- Product `className` on `@manovaspace/ui` controls may set layout only — never color, radius, border, height, font size/weight, or shadow (ADR-078).
- Define loading, empty, error, and success states for every data-dependent surface.
- Require an owner-approved flow spec under `docs/flows/<module>/<flow>.md` before building new UI.
- Put shared API contracts and constants in `packages/shared`; build it before running `apps/api` or `apps/web` checks.
- Record owner product/UI answers in `docs/ui/decisions.md` or the flow spec.
- Use Bun only; commit root `bun.lock` and never commit npm/pnpm/yarn lockfiles.
- Never commit secrets or `.env*` files (except `.env.example`).
- Never push directly to `main` or `release`; use topic branches + PRs + Conventional Commits (ADR-065).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
