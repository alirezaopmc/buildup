---
title: Open Questions
description: Unresolved product, architecture, source, LLM, and brand questions for Buildup.
type: tracking
status: active
---

# Open Questions

Move answered questions to [decisions.md](decisions.md) (or [../ui/decisions.md](../ui/decisions.md) for UI/owner answers) and update the linked specs.

Resolved during architecture alignment (2026-12-31): `OQ-product.1` → `DEC-product.1`, MVP auth scope of `OQ-auth.1` → `DEC-auth.1`, `OQ-llm.1` → `DEC-llm.2`, Drizzle ORM & Caddy `/api/*` → `DEC-data.1` / `DEC-arch.3`.

| ID | Status | Question | Impacted docs |
| --- | --- | --- | --- |
| `OQ-arch.1` | Deferred (post-hackathon) | Revisit Go vs NestJS alignment (ADR-072) if Orbit gRPC integration is required later. *(Drizzle ORM and Caddy `/api/*` proxy decided: `DEC-data.1`, `DEC-arch.3`.)* | `docs/architecture.md`, `docs/decisions/002-monorepo-with-nestjs.md` |
| `OQ-sources.1` | Open (non-blocking) | Fryto has no dedicated read-only API (`DEC-sources.2`). Capture live Fryto SPA `Fetch/XHR` endpoints later to wire live adapter calls alongside the snapshot-backed pack. | `docs/architecture.md`, `apps/api/src/sources/packs/fryto/` |
| `OQ-auth.1` | Deferred (post-MVP) | Post-hackathon, should Buildup adopt `orbit-auth` / SSO and multi-tenant subdomains (ADR-060)? (MVP uses simple demo manager login per `DEC-auth.1`.) | `docs/product/prd.md`, `docs/product/information-architecture.md` |
| `OQ-brand.1` | Open | What are Buildup's brand seed color (`apps/web/public/brand.tokens.json`), favicon/logo assets, and final Persian/English copy? | `apps/web/public/brand.tokens.json`, `apps/web/messages/{fa,en}.json` |
| `OQ-infra.1` | Open | For the public repo `alirezaopmc/buildup`, should `LICENSE` switch to MIT, `CODEOWNERS` / CI workflow be updated for the personal account, and ports `10075`/`10076` + `buildup.caddy` be registered permanently? | `LICENSE`, `CODEOWNERS`, `.github/workflows/ci.yml`, `docs/infra/buildup.caddy` |
