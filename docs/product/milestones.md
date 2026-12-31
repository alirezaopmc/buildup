---
title: Milestones
description: Delivery phases for Buildup (no task checkboxes — active slices live in GitHub Issues or TASKS.yaml).
type: milestones
status: draft
---

# Milestones

Milestones describe delivery phases only. Active task state belongs in GitHub Issues (`triage` → `backlog` → `in-progress`, ADR-049) or an optional `TASKS.yaml` — never as checkboxes here.

## M0 — Foundation & dev environment

- Bun workspace monorepo scaffolded (`apps/web`, `apps/api`, `packages/shared`).
- `apps/web`: Next.js 16 + React 19 + Tailwind v4 + `@manovaspace/ui` + `@manovaspace/tokens` (DTCG `brand.tokens.json`) with bilingual `next-intl` routing (`fa` default RTL, `en` LTR).
- `apps/api`: NestJS 12 skeleton (`/api`, `/api/health`) bound to `127.0.0.1:10076` consuming `@buildup/shared`.
- Web dev server exposed on `https://buildup.demo.manova.space` via Caddy (`172.18.0.1:10075`).
- Docs governance (`docs/README.md`), `CONTRIBUTING.md`, `CHANGELOG.md`, PRD, flow specs, ADRs, and `scripts/check-docs.mjs` in place.

## M1 — Product definition & specs

- Complete [PRD](prd.md) and [prd.json](prd.json) from owner product brief (`OQ-product.1`).
- Define domain modules, entities, state machines, and glossary.
- Author and owner-approve flow specs under `docs/flows/<module>/<flow>.md`.
- Decide backend/auth architecture (`OQ-arch.1`) and brand identity (`OQ-brand.1`).

## M2 — Core MVP implementation

- Implement approved P0 feature slices one branch/PR at a time.
- Add tests, visual verification at `390` / `768` / `1440` px, and QA traceability entries.
- Wire CI (`manovaspace/ci@v1`) and release config once the GitHub repository is created.

## M3 — Hardening & production readiness

- Accessibility, RTL/LTR, light/dark, and performance verification.
- Register permanent port and Caddy/Compose deployment config in Manova infra repos.
- Configure production environment and release tagging (ADR-075 / ADR-090).
