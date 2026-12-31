---
title: ADR-001 — Bootstrap stack and conventions
description: Initial technology stack, localization, token pipeline, and dev hosting decisions for Buildup.
status: accepted
date: 2026-12-31
---

# ADR-001: Bootstrap stack and conventions

> **Note:** The single-app layout described below is expanded into a Bun workspace monorepo (`apps/web`, `apps/api`, `packages/shared`) in [ADR-002](002-monorepo-web-api-shared.md).

## Context

Buildup starts as a fresh web application following Manova engineering, UI, and documentation conventions, with Persian (`fa`) as the primary locale, English (`en`) as secondary, and live development hosted at `https://buildup.demo.manova.space`.

## Decision

1. **Runtime & framework:** Standalone Next.js `16.4.6` (App Router, `output: "standalone"`), React `19.3.1`, TypeScript, Tailwind CSS v4, Biome, and Bun `1.4.5` (aligned with `manovaspace/ci/ci/versions.env` and ADR-023).
2. **UI & tokens:** Consume published npm packages `@manovaspace/ui` (`^1.26.0`) and `@manovaspace/tokens` (`^2.2.0`) with DTCG `public/brand.tokens.json` and SSR injection via `OrbitTokensHead` (ADR-078). Keep optional packages (`@manovaspace/devtools`, `@manovaspace/orbit-data`, `@manovaspace/pwa`) out until required.
3. **Localization:** Use `next-intl` with `[locale]` routes, `locales: ["fa", "en"]`, `defaultLocale: "fa"`, and `localePrefix: "as-needed"` (ADR-007).
4. **Dev server hosting:** Bind the dev server to `172.18.0.1:10075` (next free dynamic slot in the `manova` ADR-058 block) and proxy `https://buildup.demo.manova.space` publicly through the VPS Caddy edge with `X-Robots-Tag: noindex, nofollow`. Provide `bun run dev:local` for loopback-only (`127.0.0.1:10075`) development.
5. **Documentation:** Keep narrative PRD (`docs/product/prd.md`), printable/machine PRD (`docs/product/prd.json`), feature specs, flow specs (`docs/flows/`), IA, state machines, glossary, decisions, open questions, and QA traceability inside this repository until formal registration in `handbook/` (`OQ-infra.1`).

## Consequences

- `bun install` uses `globalStore = false` in `bunfig.toml` so Turbopack works reliably with Next.js 16.
- Port `10075` and `buildup.caddy` are live on the VPS runtime; follow-up PRs should register them permanently in `handbook/agents/workspace/ports.yaml` and `clients/manova/manova-infra/caddy/`.
- Public dev access exposes no auth gate; avoid placing sensitive data or secrets on the dev server without enabling `dev_ip` / Keycloak gating first.
