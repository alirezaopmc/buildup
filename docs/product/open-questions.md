---
title: Open Questions
description: Unresolved product, architecture, and brand questions for Buildup.
type: tracking
status: active
---

# Open Questions

Move answered questions to [decisions.md](decisions.md) (or [../ui/decisions.md](../ui/decisions.md) for UI/owner answers) and update the linked specs.

| ID | Status | Question | Impacted docs |
| --- | --- | --- | --- |
| `OQ-product.1` | Open | What is Buildup's product brief — problem statement, target personas, core v1 modules, and out-of-scope items? | `PRODUCT.md`, `docs/product/prd.md`, `docs/product/prd.json`, `docs/flows/` |
| `OQ-arch.1` | Open | Which database/ORM (e.g. Postgres + Prisma/Drizzle), deployment topology, and Caddy routing (`/api` proxy) should back the NestJS API (`apps/api`)? | `docs/product/prd.md`, `apps/api/package.json`, `docs/infra/buildup.caddy` |
| `OQ-auth.1` | Open | Does Buildup require user authentication (`orbit-auth` / SSO), tenant subdomains (ADR-060), or public access? | `docs/product/prd.md`, `docs/product/information-architecture.md` |
| `OQ-brand.1` | Open | What are Buildup's brand seed color (`public/brand.tokens.json`), favicon/logo assets, and final Persian/English copy? | `public/brand.tokens.json`, `messages/{fa,en}.json` |
| `OQ-infra.1` | Open | Should `buildup` be registered as its own GitHub repository (`manovaspace/buildup`), moved into `/home/dev/Dev/Manova/clients/manova/buildup`, and formally added to `handbook/agents/workspace/ports.yaml` (`10075`) and `clients/manova/manova-infra/caddy/`? | `docs/infra/buildup.caddy`, `AGENTS.md` |
