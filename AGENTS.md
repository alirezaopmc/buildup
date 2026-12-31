---
read_with:
  - PRODUCT.md
  - docs/product/prd.md
  - docs/ui/rules.md
  - docs/ui/decisions.md
---

# buildup — Agent Guide

Bilingual (`fa` default RTL, `en` LTR) Next.js 16 web application built on Manova conventions and `@manovaspace/*` packages.

## Commands

```bash
bun install          # install deps (keep bun.lock; never use npm/pnpm/yarn)
bun run dev          # http://172.18.0.1:10075 -> https://buildup.demo.manova.space
bun run dev:local    # http://127.0.0.1:10075 (loopback only)
bun run lint         # Biome check
bun run typecheck    # tsc --noEmit
bun run build        # next build (standalone)
```

Dev server runs on **port `10075`** (proposed slot in `manova` block, `10050-10099`; register in `handbook/agents/workspace/ports.yaml` per ADR-058).
Public dev domain: **`https://buildup.demo.manova.space`** via Caddy (`docs/infra/buildup.caddy`).

## Stack

- Next.js `16.4.6` (App Router, `output: "standalone"`), React `19.3.1`
- `next-intl` with `[locale]` routes (`fa` default RTL, `en` LTR)
- Tailwind CSS v4 + `@manovaspace/tokens` (DTCG `public/brand.tokens.json`) + `@manovaspace/ui`
- Bun `1.4.5`, TypeScript, Biome

## Docs

| Topic | Path |
| --- | --- |
| Product summary | `PRODUCT.md` |
| PRD (narrative) | `docs/product/prd.md` |
| PRD (printable/machine JSON) | `docs/product/prd.json` |
| Milestones | `docs/product/milestones.md` |
| Features | `docs/product/features/` |
| Information architecture | `docs/product/information-architecture.md` |
| State machines | `docs/product/state-machines.md` |
| Glossary | `docs/product/glossary.md` |
| Open questions | `docs/product/open-questions.md` |
| Decisions | `docs/product/decisions.md` |
| QA traceability | `docs/product/qa-traceability.md` |
| User flow specs | `docs/flows/` |
| UI product rules (deltas) | `docs/ui/rules.md` |
| UI owner decisions | `docs/ui/decisions.md` |
| Repo ADRs | `docs/decisions/` |
| Caddy dev route | `docs/infra/buildup.caddy` |

## Structure

| Path | Role |
| --- | --- |
| `src/app/` | Root layout, global CSS, error boundary, `[locale]/` routes |
| `src/components/` | Domain/product UI components (compose `@manovaspace/ui`) |
| `src/i18n/` | `next-intl` routing, request config, navigation helpers |
| `messages/` | Translation catalogs (`fa.json`, `en.json`) |
| `public/brand.tokens.json` | DTCG theme seed tokens (ADR-078) |
| `docs/` | Product specs, flow specs, UI rules/decisions, ADRs, infra |

## Provider order

`OrbitTokensHead` (first child of `<body>`) → `TokenProvider` → `ThemeProvider` → `ThemeColorSync` → `Toaster` → `NextIntlClientProvider` → `DirectionProvider` → pages.

## Do / don't

- Before writing UI, read `node_modules/@manovaspace/ui/dist/agents/index.md`.
- Import UI and icons from `@manovaspace/ui` only (never Radix, primitives, `lucide-react`, or `react-icons` directly).
- Product `className` on `@manovaspace/ui` controls may set layout only — never color, radius, border, height, font size/weight, or shadow (ADR-078).
- Define loading, empty, error, and success states for every data-dependent surface.
- Require an owner-approved flow spec under `docs/flows/<module>/<flow>.md` before building new UI.
- Record owner product/UI answers in `docs/ui/decisions.md` or the flow spec.
- Use Bun only; commit `bun.lock` and never commit npm/pnpm/yarn lockfiles.
- Never commit secrets or `.env*` files (except `.env.example`).
- Never push directly to `main` or `release`; use topic branches + PRs + Conventional Commits (ADR-065).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
