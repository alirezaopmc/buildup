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
| `OQ-arch.1` | Open | Which database/ORM (e.g. Postgres + Prisma/Drizzle), OpenAPI contract, deployment topology, and Caddy routing (`/api` proxy) should back the NestJS API (`apps/api`)? Also confirm whether NestJS stays permanent versus Manova's default Go backend (ADR-072). | `docs/product/prd.md`, `apps/api/package.json`, `docs/infra/buildup.caddy`, `docs/decisions/002-monorepo-with-nestjs.md` |
| `OQ-auth.1` | Open | Does Buildup require user authentication (`orbit-auth` / SSO), tenant subdomains (ADR-060), or public access? | `docs/product/prd.md`, `docs/product/information-architecture.md` |
| `OQ-brand.1` | Open | What are Buildup's brand seed color (`apps/web/public/brand.tokens.json`), favicon/logo assets, and final Persian/English copy? | `apps/web/public/brand.tokens.json`, `apps/web/messages/{fa,en}.json` |
| `OQ-infra.1` | Open | For the public repo `alirezaopmc/buildup`, should `LICENSE` switch to MIT, `CODEOWNERS` / CI workflow be updated for the personal account, and ports `10075`/`10076` + `buildup.caddy` be registered permanently? | `LICENSE`, `CODEOWNERS`, `.github/workflows/ci.yml`, `docs/infra/buildup.caddy` |
