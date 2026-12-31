---
title: ADR-003 — Domain Pack, Read-Only Adapter, and Declarative Generative UI Architecture
description: Standardize Buildup around swappable Domain Packs, strict read-only adapters (with snapshot fallback), CopilotKit + declarative WidgetSpec JSON, Recharts, OpenAI-compatible orchestration, and Postgres persistence.
status: accepted
date: 2026-12-31
---

# ADR-003: Domain Pack, Read-Only Adapter, and Declarative Generative UI Architecture

## Context

Buildup enables business managers to extract insights from external business web applications and customize visual dashboards using natural-language prompts (starting with a 1-day hackathon integration targeting Fryto at `https://fryto.falak.demo.manova.space/`). Different businesses have incompatible domain requirements (e.g., restaurant logistics vs. transaction auditing), and target sites must never be mutated by agents.

## Decision

1. **Domain-Agnostic Core + Swappable Domain Packs:** Keep `apps/web` and `apps/api` free of business-specific logic. Encapsulate each external source as a pack containing a deterministic `manifest.json` (sitemap + typed capabilities + semantic metadata), compact `context/*.md` cheat-sheets loaded via progressive disclosure (`read_domain_doc`), and a typed read-only `adapter.ts` that performs all math deterministically.
2. **Defense-in-Depth Read-Only:** Restrict adapters to `GET`/`HEAD` and explicitly allowlisted read-only query `POST` endpoints; register only capabilities with `mutating: false` to the LLM; never emit write-back UI controls.
3. **Fryto MVP Transport:** Connect via direct authenticated HTTP calls to Fryto's JSON APIs using runtime environment variables (no secrets in git), backed by a cached snapshot fallback stamped with `dataMode: "snapshot"` and `asOf`.
4. **Generative UI via CopilotKit + Declarative `WidgetSpec`:** Use CopilotKit in `apps/web` for the conversational prompt loop and render **Zod-validated declarative `WidgetSpec` JSON** orchestrated by NestJS `apps/api` (never free-form LLM-generated JSX).
5. **Visualization Stack:** Wrap **Recharts** with `@manovaspace/tokens` CSS variables for bar/line/area/donut charts alongside existing `@manovaspace/ui` components (`Stat`, `BarList`, `Card`, `EntityDataTable`, etc.), honoring ADR-078.
6. **LLM Provider & Demo Language:** Orchestrate through an **OpenAI / OpenAI-compatible API** (`OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL`). Target **Persian (`fa`, RTL)** as the primary demo language while retaining bilingual `en` (LTR) routing.
7. **Persistence & App Auth:** Use **Postgres + Drizzle ORM** to persist manager accounts/sessions, source registry, manifest versions, snapshot cache, custom dashboard pages/widgets, chat history, and read audit logs. Gate the MVP behind a simple demo manager login.

## Consequences

- **Positive:**
  - Adding a new business domain requires a new Domain Pack instead of rewriting the core engine or UI.
  - Zero hallucinated aggregations — deterministic TypeScript adapters compute every metric.
  - Safe, theme-aware, RTL/LTR-consistent, reload-persistent generated UI.
  - Demo resilience via cached snapshot fallback plus production-ready Postgres persistence.
- **Trade-offs:**
  - Requires authoring concise, accurate pack docs and adapters for each new site before automated discovery exists.
  - Adding Postgres, auth, and Recharts increases Day-1 setup slightly compared to in-memory mocks, mitigated by keeping the schema minimal and using Drizzle + seeded demo fixtures.
  - Recharts tooltips/axes require explicit RTL and CSS-variable theming checks in `fa` mode.

## Alternatives considered

- **LLM-generated React/JSX code:** Rejected due to security risk, brittle persistence, non-deterministic styling, and violation of `@manovaspace/ui` / ADR-078 constraints.
- **Raw DOM/HTML context dumping at query time:** Rejected due to high token cost, latency, schema fragility, and hallucinated calculations.
- **In-memory/SQLite MVP storage:** Rejected in favor of Postgres so the hackathon build survives directly into post-hackathon development.
- **Playwright-first scraping for Fryto:** Rejected as slower and more brittle than authenticated HTTP JSON API calls (kept as Tier 3 fallback only for future sites without callable APIs).
- **Hardcoded business-specific UI pages:** Rejected because it fails when adopting businesses with different requirements (e.g., logistics vs. transaction auditing).
