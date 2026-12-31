---
title: Product & Technical Decisions
description: Resolved product and setup decisions for Buildup.
type: decisions
status: active
---

# Decisions

| ID | Date | Decision | Rationale / evidence |
| --- | --- | --- | --- |
| `DEC-repo.1` | 2026-12-31 | Keep project files in `/home/dev/Manova/buildup` (current workspace). | Owner confirmed during project bootstrap. |
| `DEC-stack.1` | 2026-12-31 | Standalone Next.js `16.4.6` + React `19.3.1` + Bun `1.4.5` + Biome + Tailwind v4 + published `@manovaspace/ui` & `@manovaspace/tokens`. | Matches Manova conventions without unused optional layers (`orbit-data`, `pwa`, `devtools`). See [ADR-001](../decisions/001-bootstrap-stack-and-conventions.md). |
| `DEC-i18n.1` | 2026-12-31 | Bilingual `fa` + `en` via `next-intl` with `fa` (RTL) as default locale (`localePrefix: "as-needed"`). | Owner requested both languages with Persian as primary; aligns with ADR-007. |
| `DEC-infra.1` | 2026-12-31 | Host dev server on `https://buildup.demo.manova.space` publicly over HTTPS via Caddy (no IP/SSO gate while developing), bound to `172.18.0.1:10075`. | Owner confirmed public HTTPS dev access; `*.demo.manova.space` wildcard DNS already points to the dev VPS. Slot `10075` is free in the `manova` ADR-058 block (`10050-10099`). |
| `DEC-docs.1` | 2026-12-31 | Scaffold complete PRD (`prd.md` + `prd.json`), feature templates, user flows, IA, state machines, glossary, decisions, open questions, and QA traceability with explicit `_TBD_` placeholders. | Owner chose to scaffold structure first and supply the product brief next (`OQ-product.1`). |
| `DEC-arch.1` | 2026-12-31 | Adopt a Bun workspaces monorepo with `apps/web` (Next.js 16, port `10075`), `apps/api` (NestJS 12 ESM, port `10076`), and `packages/shared`. | Owner requested converting the repository to a NestJS monorepo. See [ADR-002](../decisions/002-monorepo-with-nestjs.md). |
| `DEC-repo.2` | 2026-12-31 | Host repository publicly at `https://github.com/alirezaopmc/buildup` with internal VPS IP and host paths scrubbed from docs. | Owner requested public GitHub repo. License/CODEOWNERS/CI adjustments tracked in `OQ-infra.1`. |
| `DEC-docs.2` | 2026-12-31 | Centralize documentation governance in [docs/README.md](../README.md), add `CONTRIBUTING.md`, `CHANGELOG.md`, ADR index/template, and `scripts/check-docs.mjs`. | Closes documentation lifecycle and validation gaps identified during review. |
| `DEC-product.1` | 2026-12-31 | Define Buildup as a strictly read-only business insight and generative UI platform; target Fryto (Falak) at `https://fryto.falak.demo.manova.space/` as the 1-day hackathon MVP Domain Pack. | Closes `OQ-product.1`. Full architecture in [docs/architecture.md](../architecture.md). |
| `DEC-arch.2` | 2026-12-31 | Adopt Domain-Agnostic Core + swappable Domain Packs (`manifest.json`, compact `context/*.md`, read-only `adapter.ts`) with progressive disclosure (`read_domain_doc`). | Solves diverging business requirements (e.g., logistics vs. transaction auditing) and avoids prompt bloat. See [ADR-003](../decisions/003-domain-pack-and-generative-ui-architecture.md). |
| `DEC-sources.1` | 2026-12-31 | Connect to Fryto via direct authenticated HTTP calls to its JSON APIs with a cached snapshot fallback (`dataMode: live \| snapshot`). Credentials strictly via runtime env vars. | Faster and cleaner than browser scraping while protecting the live hackathon demo. See [ADR-003](../decisions/003-domain-pack-and-generative-ui-architecture.md). |
| `DEC-genui.1` | 2026-12-31 | Use CopilotKit in `apps/web` paired with Zod-validated declarative `WidgetSpec` JSON orchestrated by NestJS `apps/api` (never free-form JSX). | Ensures safe, persistent, theme-aware, RTL/LTR-consistent generative UI. See [ADR-003](../decisions/003-domain-pack-and-generative-ui-architecture.md). |
| `DEC-charts.1` | 2026-12-31 | Standardize on Recharts wrapped in `@manovaspace/tokens` CSS variables alongside existing `@manovaspace/ui` components (`Stat`, `BarList`, `EntityDataTable`). | Fills chart primitive gap in `@manovaspace/ui` while complying with ADR-078. |
| `DEC-auth.1` | 2026-12-31 | Gate MVP workspace behind simple demo manager login with Postgres server-side sessions (SSO/multi-tenant deferred post-hackathon). | Partially resolves `OQ-auth.1` for MVP demo scope. |
| `DEC-llm.1` | 2026-12-31 | Target OpenAI / OpenAI-compatible API (`https://api.avalai.ir/v1` verified live with tool calling) and Persian (`fa`, RTL) as primary hackathon demo language (preserving `en` LTR). | Owner confirmed during architecture alignment; default model selection tracked in `OQ-llm.1`. |
| `DEC-data.1` | 2026-12-31 | Use Postgres + **Drizzle ORM** from Day 1 to persist auth, sources, manifests, snapshots, pages/widgets, chat history, and read audit logs. | Owner confirmed Drizzle ORM for production-aligned persistence surviving beyond the hackathon. |
| `DEC-arch.3` | 2026-12-31 | Proxy `/api/*` directly from Caddy (`docs/infra/buildup.caddy`) to NestJS `host.docker.internal:10076` with `flush_interval -1`. | Enables unbuffered SSE streaming for CopilotKit/agent responses, same-origin HTTP-only cookies, and avoids extra Next.js proxy hop. |
| `DEC-llm.2` | 2026-12-31 | Default agent model to **`gpt-6-luna`** (`$0.10`/`$0.50` per 1M, `922K` ctx, non-deprecated), with **`gpt-5.4-mini`** (`$0.75`/`$4.50`, `693ms`) as upgrade swap via env var; support `OPENAI_*` env vars with fallback to `API_KEY`/`BASE_URL`/`MODEL`. | Owner selected `gpt-6-luna` after live AvalAI `/models` + Persian tool-calling benchmark confirmed `gpt-4o-mini`/`gpt-4.1` deprecate `2027-01-14`. Closes `OQ-llm.1`. |
| `DEC-sources.2` | 2026-12-31 | Fryto has no dedicated read-only API; enforce read-only strictly inside Buildup's adapter allowlist (`GET`/`HEAD` + explicitly declared query `POST`) and keep scrubbed snapshot fallback fixtures so MVP build proceeds unblocked. | Owner confirmed Fryto lacks a separate read-only API and asked to proceed without blocking. |
