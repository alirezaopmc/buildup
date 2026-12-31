---
read_with:
  - PRODUCT.md
  - docs/README.md
  - docs/product/prd.md
  - docs/ui/rules.md
  - docs/ui/decisions.md
---

# buildup — Agent Guide

Bun workspace monorepo with a bilingual (`fa` default RTL, `en` LTR) Next.js 16 web app (`apps/web`), NestJS 12 API (`apps/api`), and shared TypeScript contracts (`packages/shared`), following Manova conventions.

## Commands

```bash
bun install                  # install deps (single root bun.lock; never npm/pnpm/yarn)
bun run dev                  # build @buildup/shared, start web (172.18.0.1:10075) + api (127.0.0.1:10076)
bun run dev:web:local        # web loopback only (127.0.0.1:10075)
bun run dev:api              # API only (127.0.0.1:10076/api)
bun run lint                 # Biome check
bun run typecheck            # build shared + tsc across shared, api, web
bun run build                # build shared, api, web
bun scripts/check-docs.mjs   # validate prd.json and relative Markdown links
```

Dev ports (proposed slots in the `manova` block, `10050-10099`; register in `ports.yaml` per ADR-058):
- Web (`@buildup/web`): `10075` → **`https://buildup.demo.manova.space`** via Caddy (`docs/infra/buildup.caddy`).
- API (`@buildup/api`): `10076` → `http://127.0.0.1:10076/api` (`GET /api`, `GET /api/health`).

## Stack

- **Web (`apps/web`):** Next.js `16.4.6` (App Router, `output: "standalone"`), React `19.3.1`, `next-intl` (`fa` default RTL, `en` LTR), Tailwind CSS v4, `@manovaspace/tokens`, `@manovaspace/ui`
- **API (`apps/api`):** NestJS `12` (`type: "module"`), Express platform, global prefix `/api`
- **Shared (`packages/shared`):** Shared TypeScript types and constants (`@buildup/shared`)
- **Tooling:** Bun `1.4.5`, TypeScript `6.x`, Biome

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
| `apps/web/src/app/` | Root layout, global CSS, error boundary, `[locale]/` routes |
| `apps/web/src/components/` | Domain/product UI components (compose `@manovaspace/ui`) |
| `apps/web/src/i18n/` | `next-intl` routing, request config, navigation helpers |
| `apps/web/messages/` | Translation catalogs (`fa.json`, `en.json`) |
| `apps/web/public/brand.tokens.json` | DTCG theme seed tokens (ADR-078) |
| `apps/api/src/` | NestJS modules, controllers, services, health endpoint |
| `packages/shared/src/` | Shared constants and response contract types |
| `scripts/` | Repository verification scripts (`check-docs.mjs`) |
| `docs/` | Product specs, flow specs, UI rules/decisions, ADRs, infra |

## Provider order (`apps/web`)

`OrbitTokensHead` (first child of `<body>`) → `TokenProvider` → `ThemeProvider` → `ThemeColorSync` → `Toaster` → `NextIntlClientProvider` → `DirectionProvider` → pages.

## Do / don't

- Read `docs/README.md` before changing specs, PRD, flows, or ADRs; keep `prd.md` and `prd.json` in sync and run `bun scripts/check-docs.mjs`.
- Before writing UI, read `apps/web/node_modules/@manovaspace/ui/dist/agents/index.md`.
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
