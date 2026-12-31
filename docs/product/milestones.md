---
title: Milestones
description: Delivery phases for Buildup (no task checkboxes — active slices live in GitHub Issues or TASKS.yaml).
type: milestones
status: active
---

# Milestones

Milestones describe delivery phases only. Active task state belongs in GitHub Issues (`triage` → `backlog` → `in-progress`, ADR-049) or an optional `TASKS.yaml` — never as checkboxes here.

## M0 — Foundation & dev environment

- Bun workspace monorepo scaffolded (`apps/web`, `apps/api`, `packages/shared`).
- `apps/web`: Next.js 16 + React 19 + Tailwind v4 + `@manovaspace/ui` + `@manovaspace/tokens` (DTCG `brand.tokens.json`) with bilingual `next-intl` routing (`fa` default RTL, `en` LTR).
- `apps/api`: NestJS 12 skeleton (`/api`, `/api/health`) bound to `127.0.0.1:10076` consuming `@buildup/shared`.
- Web dev server exposed on `https://buildup.demo.manova.space` via Caddy (`172.18.0.1:10075`).
- Docs governance (`docs/README.md`), `CONTRIBUTING.md`, `CHANGELOG.md`, PRD, flow specs, ADRs, and `scripts/check-docs.mjs` in place.

## M1 — Architecture, Fryto discovery & contracts

- System architecture documented in [docs/architecture.md](../architecture.md) and [ADR-003](../decisions/003-domain-pack-and-generative-ui-architecture.md).
- PRD, `prd.json`, IA, state machines, and glossary aligned with Domain Pack + CopilotKit + Postgres design.
- Inspect Fryto (`https://fryto.falak.demo.manova.space/`) to record read-only endpoints and 5 hero demo prompts (`OQ-sources.1`).
- Author and owner-approve flow specs under `docs/flows/` for login, workspace/copilot, and Domain Context inspector.
- Finalize OpenAI-compatible runtime settings (`OQ-llm.1`) and Caddy `/api` proxy (`OQ-arch.1`). *(Postgres ORM decided: **Drizzle**.)*

## M2 — Hackathon MVP build (1-day target)

- Shared Zod schemas in `packages/shared` (`SourceManifest`, `CapabilityDefinition`, `WidgetSpec`, `DashboardPage`, DTOs).
- Postgres schema, migrations, and seeded demo manager login (`F-buildup.auth.001`).
- Domain Pack loader, `read_domain_doc`, and Fryto read-only HTTP adapter with cached snapshot fallback (`F-buildup.sources.001`, `F-buildup.sources.002`).
- OpenAI-compatible agent orchestrator returning validated `WidgetSpec` JSON (`F-buildup.agent.001`).
- Multi-page workspace, CopilotKit panel, tokenized Recharts + `@manovaspace/ui` widget registry, and Domain Context inspector (`F-buildup.dashboards.001`, `F-buildup.dashboards.002`).
- End-to-end verification in Persian (`fa`, RTL) and English (`en`, LTR) across `live` and `snapshot` modes and `390` / `768` / `1440` px viewports.

## M3 — Generalized connectors, discovery & production hardening

- Additional auth adapters: `api_key` / OAuth2, async `phone_otp` challenge UI, interactive session handoff, and Tier 3 Playwright fallback.
- Assisted site-discovery pipeline (read-only crawl + network capture + human-reviewed manifest versioning & drift alerts).
- Multi-tenant secret vault, `orbit-auth` / SSO evaluation (`OQ-auth.1`), RBAC sharing, and permanent port/Caddy/Compose deployment config.
- Additional Domain Packs (e.g., Transaction Audit System) proving core reusability.
