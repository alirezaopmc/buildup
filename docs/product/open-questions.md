---
title: Open Questions
description: Unresolved product, architecture, source, LLM, and brand questions for Buildup.
type: tracking
status: active
---

# Open Questions

Move answered questions to [decisions.md](decisions.md) (or [../ui/decisions.md](../ui/decisions.md) for UI/owner answers) and update the linked specs.

Resolved during architecture alignment (2026-12-31): `OQ-product.1` → `DEC-product.1`, and MVP auth scope of `OQ-auth.1` → `DEC-auth.1`.

| ID | Status | Question | Impacted docs |
| --- | --- | --- | --- |
| `OQ-arch.1` | Open (narrowed) | Finalize Caddy `/api` reverse-proxy routing and post-hackathon Go vs NestJS alignment (ADR-072). *(Postgres ORM decided: **Drizzle**, `DEC-data.1`.)* | `docs/architecture.md`, `apps/api/package.json`, `docs/infra/buildup.caddy`, `docs/decisions/002-monorepo-with-nestjs.md` |
| `OQ-sources.1` | Open | What are Fryto's exact read-only API endpoints, response schemas, and the 5 hero manager demo prompts? | `docs/architecture.md`, `apps/api/src/sources/packs/fryto/`, `docs/flows/` |
| `OQ-llm.1` | Open (narrowed) | Pick default `OPENAI_MODEL` for Persian (`fa`) tool calling and decide whether to rename `.env` keys (`API_KEY`/`BASE_URL`) to `OPENAI_*`. *(Endpoint `https://api.avalai.ir/v1` verified live with `gpt-4o-mini` tool calling.)* | `docs/architecture.md`, `.env.example`, `apps/api/` |
| `OQ-auth.1` | Deferred (post-MVP) | Post-hackathon, should Buildup adopt `orbit-auth` / SSO and multi-tenant subdomains (ADR-060)? (MVP uses simple demo manager login per `DEC-auth.1`.) | `docs/product/prd.md`, `docs/product/information-architecture.md` |
| `OQ-brand.1` | Open | What are Buildup's brand seed color (`apps/web/public/brand.tokens.json`), favicon/logo assets, and final Persian/English copy? | `apps/web/public/brand.tokens.json`, `apps/web/messages/{fa,en}.json` |
| `OQ-infra.1` | Open | For the public repo `alirezaopmc/buildup`, should `LICENSE` switch to MIT, `CODEOWNERS` / CI workflow be updated for the personal account, and ports `10075`/`10076` + `buildup.caddy` be registered permanently? | `LICENSE`, `CODEOWNERS`, `.github/workflows/ci.yml`, `docs/infra/buildup.caddy` |
