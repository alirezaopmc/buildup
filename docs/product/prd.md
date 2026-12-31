---
title: Buildup PRD — v1 MVP (Hackathon Edition)
description: Product Requirements Document for Buildup's read-only business insight, Domain Pack, and CopilotKit generative UI platform.
type: prd
status: active
version: v0.2.0
---

# Buildup — Product Requirements Document (v1 MVP)

> [!IMPORTANT]
> **Architecture finalized** — see [docs/architecture.md](../architecture.md) and [ADR-003](../decisions/003-domain-pack-and-generative-ui-architecture.md). Before implementing new feature UI, author and approve its flow spec under `docs/flows/` per [docs/README.md](../README.md). Keep this file and [prd.json](prd.json) in sync.

## 1. Summary

Buildup is a **read-only business insight and generative dashboard platform** that connects to external business web applications, encodes each application's pages, capabilities, and domain semantics in a deterministic **Domain Pack**, and lets managers build and customize multi-page visual dashboards through natural-language prompts via **CopilotKit** and declarative `WidgetSpec` JSON (primary demo locale: Persian `fa`, RTL; secondary locale: English `en`, LTR).

The 1-day hackathon MVP integrates **Fryto (Falak)** (`https://fryto.falak.demo.manova.space/`), a restaurant logistics and transactions app, while keeping the core engine completely domain-agnostic so other domains (such as transaction audit systems) plug in as separate Domain Packs.

## 2. Problem & definition

- **Problem statement:** Business managers rely on operational web applications (logistics, invoicing, transaction/audit systems) whose back-office UIs make cross-entity comparisons, ad-hoc reporting, and trend visualization slow and rigid. Giving an LLM raw HTML or write access creates hallucinated numbers and unacceptable operational risk.
- **Personas:**
  - **Business Manager (Primary):** Non-technical owner/manager using desktop or tablet/mobile in Persian (`fa`, RTL) or English (`en`, LTR) to ask questions, inspect reliable comparisons/trends, and pin custom widgets across multiple pages.
  - **Integrator / Domain Author (Secondary):** Developer or analyst adopting a target web app by authoring/verifying its Domain Pack (`manifest.json`, `context/*.md`, read-only `adapter.ts`).
- **Success KPIs (Hackathon MVP):**
  - **Zero mutating calls:** `100%` of upstream requests pass the read-only adapter allowlist (`mutating: false`).
  - **Deterministic accuracy:** `100%` of displayed totals, percentages, and deltas originate from adapter TypeScript functions (never LLM arithmetic).
  - **Demo resilience:** Every hero prompt completes cleanly in both `live` and `snapshot` modes with explicit `dataMode` and `asOf` provenance.
  - **Visual clarity:** Generated comparison/trend/table prompts render appropriate tokenized widgets (`@manovaspace/ui` + Recharts) cleanly in Persian RTL and English LTR.

## 3. Scope

### In scope (v1 MVP — 1-day hackathon)

- Foundation web shell (`apps/web`): bilingual Next.js 16 app (`fa` default RTL, `en` LTR), light/dark theme toggle, Manova design system (`@manovaspace/ui`, `@manovaspace/tokens`). (`F-buildup.shell.001`, `F-buildup.shell.002`)
- Foundation API (`apps/api`) & shared contracts (`packages/shared`): NestJS 12 backend with `/api` prefix, health endpoint, and shared Zod/TypeScript contracts. (`F-buildup.api.001`)
- Simple demo manager login backed by Postgres (`users` + opaque HTTP-only sessions, seeded demo role). (`F-buildup.auth.001`)
- Pluggable Domain Pack loader, progressive disclosure doc reader (`read_domain_doc`), and strictly read-only **Fryto** HTTP adapter with cached snapshot fallback (`dataMode: live | snapshot`). (`F-buildup.sources.001`, `F-buildup.sources.002`)
- OpenAI / OpenAI-compatible agent orchestrator emitting Zod-validated declarative `WidgetSpec` JSON (never arbitrary JSX). (`F-buildup.agent.001`)
- Multi-page manager workspace (pre-built Overview + custom pinned pages) with CopilotKit assistant panel, Recharts + `@manovaspace/ui` widget registry (`kpi_card`, `bar_chart`, `line_chart`, `bar_list`, `donut_chart`, `data_table`, `timeline`, `callout`), and Domain Context inspector drawer. (`F-buildup.dashboards.001`, `F-buildup.dashboards.002`)

### Out of scope (v1 MVP — post-hackathon roadmap)

- Any non-read-only / write-back action against target applications.
- Automated generic site crawler / LLM-driven onboarding pipeline (v1 uses hardcoded Fryto Domain Pack).
- Multi-tenant secret vault, KMS rotation, `phone_otp` async challenge UI, OAuth2/SSO, and Playwright Tier 3 browser automation.
- Arbitrary LLM-generated React/JSX code execution.
- Native mobile apps (responsive web first, 390 / 768 / 1440 px).
- Freeform drag-and-drop grid builder, scheduled email/PDF report exports, RBAC sharing.
- Optional platform layers not yet needed (`@manovaspace/orbit-data`, `@manovaspace/pwa`, `@manovaspace/devtools`).

## 4. Modules & features

Each feature uses a stable ID (`F-buildup.<module>.<number>`) linked across flow specs, PRDs, and QA traceability.

| Module | ID | Feature | Priority | Status | Spec |
| --- | --- | --- | --- | --- | --- |
| `shell` | `F-buildup.shell.001` | Bilingual app shell & landing | P0 | Scaffolded | [UF-F-buildup.shell.001](../flows/shell/landing.md) |
| `shell` | `F-buildup.shell.002` | Locale (`fa`/`en`) & theme switching | P0 | Scaffolded | [UF-F-buildup.shell.002](../flows/shell/locale-and-theme.md) |
| `api` | `F-buildup.api.001` | NestJS API skeleton & health endpoint | P0 | Scaffolded | [IA](information-architecture.md) · [ADR-002](../decisions/002-monorepo-with-nestjs.md) |
| `auth` | `F-buildup.auth.001` | Demo manager login & Postgres sessions | P0 | Specified | [Architecture](../architecture.md#6-generative-ui--manager-workspace) · Flow TBD |
| `sources` | `F-buildup.sources.001` | Domain Pack loader, deterministic manifest & `read_domain_doc` | P0 | Specified | [Architecture](../architecture.md#4-handling-diverse-business-domains-domain-packs) · [ADR-003](../decisions/003-domain-pack-and-generative-ui-architecture.md) |
| `sources` | `F-buildup.sources.002` | Fryto read-only HTTP adapter with cached snapshot fallback | P0 | Specified | [Architecture](../architecture.md#3-source-connection--auth-adapter-layer) · Flow TBD |
| `agent` | `F-buildup.agent.001` | OpenAI-compatible agent orchestrator & Zod `WidgetSpec` validator | P0 | Specified | [Architecture](../architecture.md#6-generative-ui--manager-workspace) · Flow TBD |
| `dashboards` | `F-buildup.dashboards.001` | Multi-page workspace, CopilotKit assistant & tokenized widget registry | P0 | Specified | [Architecture](../architecture.md#6-generative-ui--manager-workspace) · Flow TBD |
| `dashboards` | `F-buildup.dashboards.002` | Domain Context inspector drawer (sitemap, capabilities, pack docs) | P1 | Specified | [Architecture](../architecture.md#4-handling-diverse-business-domains-domain-packs) · Flow TBD |

## 5. User stories

### Business Manager

- As a **manager**, I can view the app in Persian (RTL) by default and switch to English (LTR) and light/dark appearance cleanly.
- As a **manager**, I can sign in with my manager demo account and land on a pre-built Overview page for my connected source (Fryto).
- As a **manager**, I can ask natural-language questions in Persian (e.g., comparing two providers or viewing spend over time) via the CopilotKit panel and immediately receive a clear, visually appropriate chart or table with verified numbers and provenance (`live` or `snapshot`, `asOf`).
- As a **manager**, I can pin generated widgets onto custom dashboard pages, remove or update them, and return after reload without losing layout or data bindings.
- As a **manager**, I can inspect the active Domain Context (pages, read-only capabilities, metric caveats) so I trust what the assistant knows and verify nothing is mutating.
- As a **manager**, if I ask for a capability not present in the active source's Domain Pack, the assistant clearly tells me it is unavailable instead of hallucinating numbers.

### Integrator / Domain Author

- As a **domain author**, I can add a new business domain (such as a transaction audit system) by creating a self-contained Domain Pack (`manifest.json`, `context/*.md`, read-only `adapter.ts`) without changing core orchestration or widget rendering code.

## 6. UX & design requirements

- Visual truth: `@manovaspace/ui` + Storybook (`https://ui.manova.space`), Material 3 baseline (ADR-078).
- Charting: **Recharts** wrapped strictly in `@manovaspace/tokens` CSS variables paired with `@manovaspace/ui` (`Stat`, `BarList`, `Card`, `EntityDataTable`, `SummaryPage`, `EmptyState`, `Skeleton`, `Alert`, `Badge`).
- Primary locale: Persian (`fa`, RTL, `Vazirmatn` font) — primary hackathon demo language. Secondary locale: English (`en`, LTR).
- Product `className` on `@manovaspace/ui` controls is layout-only (ADR-078).
- Responsive breakpoints verified at `390`, `768`, and `1440` px.
- Product UI deltas live in [docs/ui/rules.md](../ui/rules.md); owner answers live in [docs/ui/decisions.md](../ui/decisions.md).
- Every data-dependent widget and page defines `loading`, `empty`, `error`, and `success` states (plus explicit `snapshot` provenance banner when fallback data is shown).

## 7. Technical requirements

- Monorepo: Bun workspaces (`apps/web`, `apps/api`, `packages/shared`) with single root `bun.lock` ([ADR-002](../decisions/002-monorepo-with-nestjs.md)).
- Web (`apps/web`, `@buildup/web`): Next.js `16.4.6` (App Router, standalone output), React `19.3.1`, TypeScript, `next-intl`, CopilotKit, Recharts.
- API (`apps/api`, `@buildup/api`): NestJS `12` (`type: "module"`), Express, global prefix `/api`, `CORS_ORIGINS`, bound to `127.0.0.1:10076`.
- Shared (`packages/shared`, `@buildup/shared`): Zod schemas and TypeScript contracts for `SourceManifest`, `CapabilityDefinition`, `WidgetSpec`, `DashboardPage`, and API DTOs.
- Persistence: Postgres (`DATABASE_URL`) with **Drizzle ORM** (`DEC-data.1`).
- LLM orchestration: OpenAI / OpenAI-compatible API (`OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL`).
- Read-only enforcement: HTTP method allowlist (`GET`/`HEAD` + explicitly allowlisted read-only query `POST`s), `mutating: z.literal(false)` tool filter, read-only UI.
- Package manager: Bun `1.4.5` (`bun.lock` committed; no npm/pnpm/yarn lockfiles).
- Quality gates: Biome (`bun run lint`), TypeScript (`bun run typecheck`), workspace builds (`bun run build`), docs check (`bun scripts/check-docs.mjs`).
- Hosting (development): `https://buildup.demo.manova.space` proxied by Caddy to `172.18.0.1:10075` (ADR-058).

## 8. Dependencies

- `@manovaspace/ui` (`^1.26.0`) and `@manovaspace/tokens` (`^2.2.0`)
- `next-intl` (`^4.17.5`)
- `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express` (`^12.0.0`)
- `@buildup/shared` (`workspace:*`)
- Planned MVP additions: `zod`, CopilotKit packages (`apps/web`), `recharts` (`apps/web`), OpenAI SDK (`apps/api`), `drizzle-orm` + `drizzle-kit` + Postgres driver (`apps/api`)
- External runtime services: Postgres instance, OpenAI-compatible LLM endpoint (`OQ-llm.1`), Fryto target app (`https://fryto.falak.demo.manova.space/`, env-configured)
- Caddy TLS edge on Manova dev VPS for `buildup.demo.manova.space`

## 9. Timeline / Milestones

See [milestones.md](milestones.md) for delivery phases. (No task checkboxes in Markdown.)

## 10. Risks & mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Live Fryto login/API fails or expires during hackathon demo | Broken live query | Cached snapshot fallback (`dataMode: "snapshot"` + `asOf` badge) built into `F-buildup.sources.002` |
| LLM hallucinates numbers or emits invalid widget config | Untrustworthy business insight / UI crash | Deterministic math inside `adapter.ts`; strict Zod validation of `WidgetSpec` before rendering |
| Recharts RTL axis/tooltip glitches in Persian (`fa`) | Broken chart readability | Wrap Recharts in tested RTL/LTR theme adapters with CSS variable tokens and verify at 390/768/1440 px |
| Demo credentials accidentally committed to public repo | Credential exposure | Store all credentials strictly in gitignored runtime `.env`; audit diffs before push |
| Public dev URL (`buildup.demo.manova.space`) has no SSO gate | External probes before login UI ships | Keep `X-Robots-Tag: noindex, nofollow` in Caddy (`docs/infra/buildup.caddy`) and ship `F-buildup.auth.001` before exposing live Fryto data |
| NestJS API (`apps/api`) departs from Manova default Go backend (ADR-072) | Integration overhead if Orbit gRPC services are required later | Revisit in `OQ-arch.1` post-hackathon |

## 11. Open questions

Tracked in [open-questions.md](open-questions.md).

## Related

- System architecture: [../architecture.md](../architecture.md)
- Docs & spec management: [../README.md](../README.md)
- Printable/machine JSON: [prd.json](prd.json)
- Feature specs: [features/README.md](features/README.md)
- User flows: [../flows/README.md](../flows/README.md)
- Decisions: [decisions.md](decisions.md)
- ADRs: [../decisions/README.md](../decisions/README.md)
- QA traceability: [qa-traceability.md](qa-traceability.md)
