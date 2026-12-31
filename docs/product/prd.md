---
title: Buildup PRD — v1 MVP
description: Product Requirements Document for Buildup v1 (draft scaffold awaiting product brief).
type: prd
status: draft
version: v0.1.0
---

# Buildup — Product Requirements Document (v1 MVP)

> [!IMPORTANT]
> **Draft scaffold.** Replace every `_TBD_` placeholder once the product brief is confirmed (`OQ-product.1` in [open-questions.md](open-questions.md)). Do not build feature UI until its PRD section and flow spec under `docs/flows/` are approved. Keep this file and [prd.json](prd.json) in sync ([docs/README.md](../README.md)).

## 1. Summary

_TBD — concisely state the product vision, primary user value, and why this product is being built now._

## 2. Problem & definition

- **Problem statement:** _TBD — what pain exists today and what happens if we do not solve it?_
- **Personas:**
  - _TBD — Persona 1 (role, goals, devices, language preference)_
  - _TBD — Persona 2 (role, goals, devices, language preference)_
- **Success KPIs:**
  - _TBD — measurable outcome #1 (target, timeframe)_
  - _TBD — measurable outcome #2 (target, timeframe)_

## 3. Scope

### In scope (v1 MVP)

- Foundation web shell (`apps/web`): bilingual Next.js 16 app (`fa` default RTL, `en` LTR), light/dark theme toggle, Manova design system (`@manovaspace/ui`, `@manovaspace/tokens`). (`F-buildup.shell.001`, `F-buildup.shell.002`)
- Foundation API (`apps/api`) & shared contracts (`packages/shared`): NestJS 12 backend with `/api` prefix, info and health endpoints, and shared TypeScript types. (`F-buildup.api.001`)
- _TBD — core capability #1_
- _TBD — core capability #2_

### Out of scope (v1 MVP)

- _TBD — explicitly list features deferred beyond v1 to prevent scope creep._
- Native mobile apps (responsive web first, 390 / 768 / 1440 px).
- Optional platform layers not yet needed (`@manovaspace/orbit-data`, `@manovaspace/pwa`, `@manovaspace/devtools`).

## 4. Modules & features

Each feature uses a stable ID (`F-buildup.<module>.<number>`) linked across flow specs, PRDs, and QA traceability.

| Module | ID | Feature | Priority | Status | Spec |
| --- | --- | --- | --- | --- | --- |
| `shell` | `F-buildup.shell.001` | Bilingual app shell & landing | P0 | Scaffolded | [UF-F-buildup.shell.001](../flows/shell/landing.md) |
| `shell` | `F-buildup.shell.002` | Locale (`fa`/`en`) & theme switching | P0 | Scaffolded | [UF-F-buildup.shell.002](../flows/shell/locale-and-theme.md) |
| `api` | `F-buildup.api.001` | NestJS API skeleton & health endpoint | P0 | Scaffolded | [IA](information-architecture.md) · [ADR-002](../decisions/002-monorepo-web-api-shared.md) |
| _TBD_ | `F-buildup.<module>.001` | _TBD — core feature_ | P0 | Pending brief | [template](features/_template.md) |

## 5. User stories

### Visitor / User (TBD)

- As a **user**, I can view the app in Persian (RTL) by default and switch to English (LTR) cleanly.
- As a **user**, I can switch between light and dark appearance without losing readability or contrast.
- _TBD — domain user stories._

## 6. UX & design requirements

- Visual truth: `@manovaspace/ui` + Storybook (`https://ui.manova.space`), Material 3 baseline (ADR-078).
- Primary locale: Persian (`fa`, RTL, `Vazirmatn` font). Secondary locale: English (`en`, LTR).
- Responsive breakpoints verified at `390`, `768`, and `1440` px.
- Product UI deltas live in [docs/ui/rules.md](../ui/rules.md); owner answers live in [docs/ui/decisions.md](../ui/decisions.md).
- Every data-dependent surface defines `loading`, `empty`, `error`, and `success` states.

## 7. Technical requirements

- Monorepo: Bun workspaces (`apps/web`, `apps/api`, `packages/shared`) with single root `bun.lock` ([ADR-002](../decisions/002-monorepo-web-api-shared.md)).
- Web (`apps/web`, `@buildup/web`): Next.js `16.4.6` (App Router, standalone output), React `19.3.1`, TypeScript, `next-intl`.
- API (`apps/api`, `@buildup/api`): NestJS `12` (`type: "module"`), Express, global prefix `/api`, `CORS_ORIGINS`, bound to `127.0.0.1:10076`.
- Shared (`packages/shared`, `@buildup/shared`): shared constants and TypeScript response contracts compiled via `tsc`.
- Package manager: Bun `1.4.5` (`bun.lock` committed; no npm/pnpm/yarn lockfiles).
- Quality gates: Biome (`bun run lint`), TypeScript (`bun run typecheck`), workspace builds (`bun run build`), docs check (`bun scripts/check-docs.mjs`).
- Hosting (development): `https://buildup.demo.manova.space` proxied by Caddy to `172.18.0.1:10075` (ADR-058).
- Theme tokens: DTCG `apps/web/public/brand.tokens.json` with SSR injection via `OrbitTokensHead`.
- Database & auth integration: _TBD (`OQ-arch.1`, `OQ-auth.1`)_.

## 8. Dependencies

- `@manovaspace/ui` (`^1.26.0`) and `@manovaspace/tokens` (`^2.2.0`)
- `next-intl` (`^4.17.5`)
- `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express` (`^12.0.0`)
- `@buildup/shared` (`workspace:*`)
- Caddy TLS edge on Manova dev VPS for `buildup.demo.manova.space`
- _TBD — database, external services, or auth (`OQ-arch.1`, `OQ-auth.1`)_

## 9. Timeline / Milestones

See [milestones.md](milestones.md) for delivery phases. (No task checkboxes in Markdown.)

## 10. Risks & mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Public dev URL (`buildup.demo.manova.space`) has no auth gate | Unintended external access and automated bot probes during development | Keep `X-Robots-Tag: noindex, nofollow` in Caddy (`docs/infra/buildup.caddy`); enable `dev_ip` / auth gating before exposing real data |
| Scope built before product brief approval | Rework | Gate feature implementation on approved PRD + flow spec (`docs/flows/`) |
| NestJS API (`apps/api`) departs from Manova default Go backend (ADR-072) | Integration overhead if Orbit gRPC services are required later | Revisit in `OQ-arch.1` before adding domain persistence |

## 11. Open questions

Tracked in [open-questions.md](open-questions.md).

## Related

- Docs & spec management: [../README.md](../README.md)
- Printable/machine JSON: [prd.json](prd.json)
- Feature specs: [features/README.md](features/README.md)
- User flows: [../flows/README.md](../flows/README.md)
- Decisions: [decisions.md](decisions.md)
- ADRs: [../decisions/README.md](../decisions/README.md)
- QA traceability: [qa-traceability.md](qa-traceability.md)
