---
title: Buildup Architecture — Read-Only Insight & Generative UI Platform
description: End-to-end architecture covering source/auth adapters, Domain Packs, deterministic read-only context, CopilotKit generative UI, Postgres persistence, and the Fryto hackathon MVP plan.
type: architecture
status: active
last_updated: 2026-12-31
---

# Buildup Architecture

Buildup is a **read-only business insight and generative dashboard platform** that connects to external business web applications, models each application's pages, data capabilities, and domain rules inside a deterministic **Domain Pack**, and lets managers customize multi-page visual dashboards through natural-language prompts (primary demo locale: Persian `fa`, RTL; secondary locale: English `en`, LTR).

> **Action policy update (ADR-004):** The original hard read-only boundary below is superseded for interactive agentic workflows by a **tiered action policy** (safe read/navigation/login by default, server-verified explicit user approval for sensitive/side-effecting actions, and SSRF/egress isolation). See [Section 10](#10-agentic-platform-expansion-adr-004--adr-007) for the current multi-worker architecture.

Related specs: [PRODUCT.md](../PRODUCT.md) · [PRD](product/prd.md) · [ADR-002](decisions/002-monorepo-with-nestjs.md) · [ADR-003](decisions/003-domain-pack-and-generative-ui-architecture.md) · [ADR-004](decisions/004-agentic-orchestration-and-tiered-action-policy.md) · [ADR-005](decisions/005-browser-isolation-control-leases-and-streaming-gateway.md) · [ADR-006](decisions/006-ag-ui-event-streaming-and-replay.md) · [ADR-007](decisions/007-zero-llm-secret-handling-and-interrupt-protocol.md) · [Information Architecture](product/information-architecture.md) · [State Machines](product/state-machines.md)

---

## 1. Guiding Principles

1. **Domain-Agnostic Core + Swappable Domain Packs:** The core engine (`apps/web` + `apps/api`) never hardcodes business-specific nouns such as *restaurant*, *provider*, or *audit log*. Business knowledge, sitemap, metric rules, and read-only tools live inside self-contained Domain Packs.
2. **Deterministic Math, Probabilistic Orchestration:** The LLM interprets manager intent, reads relevant context docs, selects declared read-only capabilities, and chooses visual widget types. Backend TypeScript adapters execute queries and compute every aggregate, total, percentage, and delta.
3. **Declarative Generative UI (Never Arbitrary JSX):** The agent emits strict Zod-validated `WidgetSpec` JSON persisted in Postgres and rendered by a curated registry of `@manovaspace/ui` + Recharts components themed strictly via `@manovaspace/tokens` CSS variables (ADR-078).
4. **Defense-in-Depth Read-Only:** Enforced at the HTTP adapter layer, browser automation layer (if used), agent tool registry, and frontend widget layer.
5. **Demo-Resilient MVP, Production-Clean Seams:** Built for a 1-day hackathon integration with **Fryto (Falak)** (`https://fryto.falak.demo.manova.space/`) using live authenticated HTTP API calls plus a cached snapshot fallback, backed by Postgres so work survives beyond the hackathon.

---

## 2. High-Level System Architecture

```mermaid
flowchart LR
    M["Business Manager (fa RTL / en LTR)"] --> W["apps/web (Next.js 16 + CopilotKit)"]

    subgraph Web["Presentation & Widget Layer (apps/web)"]
        W --> UI["Adaptive Shell + Multi-Page Canvas"]
        UI --> REG["Widget Registry (@manovaspace/ui + Recharts)"]
        UI --> DC["Domain Context Inspector"]
    end

    W <-->|"HTTP / SSE (JSON)"| API["apps/api (NestJS 12 ESM)"]

    subgraph Core["Orchestration & Data Layer (apps/api)"]
        API --> AUTH["Demo Manager Auth"]
        API --> ORCH["Agent Orchestrator (OpenAI-compatible API)"]
        API --> REG_P["Domain Pack Loader & Tool Router"]
        API --> DASH["Dashboard / Widget Service"]
        ORCH -->|"Read-only tool calls"| REG_P
    end

    REG_P -->|"Live read-only HTTP"| FRY["Fryto (Falak) Target App API"]
    REG_P -.->|"Demo fallback"| SNAP["Cached Snapshot Store"]

    DASH --> PG["Postgres + Drizzle ORM"]
    REG_P --> PG
    AUTH --> PG
    ORCH --> PG

    SH["packages/shared (Zod Schemas & Types)"] -.-> Web
    SH -.-> Core
```

### Monorepo responsibility split

| Workspace | Package | Role |
| --- | --- | --- |
| `packages/shared` | `@buildup/shared` | Single source of truth for Zod schemas and TypeScript contracts: `SourceManifest`, `CapabilityDefinition`, `WidgetSpec`, `DashboardPage`, API DTOs, auth/session states. |
| `apps/api` | `@buildup/api` | NestJS 12 ESM backend: manager auth, Postgres persistence, Domain Pack registry, source/auth adapters (starting with Fryto), OpenAI-compatible agent orchestrator, read-only guardrails, cached snapshot fallback. |
| `apps/web` | `@buildup/web` | Next.js 16 App Router app: demo login, multi-page manager workspace, CopilotKit assistant UI, declarative `WidgetRegistry` (`@manovaspace/ui` + Recharts), Domain Context inspector, `fa` RTL / `en` LTR switching. |

---

## 3. Source Connection & Auth Adapter Layer

Every external business application connects through a uniform **Source Adapter** interface in `apps/api`. Adapters choose the highest-reliability transport tier available:

1. **Tier 1 — Native / Internal JSON API (Preferred):** Official REST/GraphQL endpoints or the JSON APIs consumed by the target SPA. Fast, deterministic, typed.
2. **Tier 2 — Authenticated HTTP Session (Fryto MVP):** Programmatic login returning cookies or Bearer/JWT tokens, replayed on allowlisted read-only HTTP requests with refresh handling.
3. **Tier 3 — Headless Browser Automation (Future Fallback):** Playwright/Chromium only when a target lacks callable APIs or depends on client-side session flows.

### Pluggable Auth Strategies

| Strategy | Mechanism | Status |
| --- | --- | --- |
| **`user_pass`** | Form or JSON API login with cookie/JWT capture and CSRF handling | **MVP (Fryto)** |
| **`api_key` / `oauth2`** | Scoped read-only token injected in headers | Roadmap |
| **`phone_otp` / `email_otp`** | Async human-in-the-loop state machine (`pending_challenge → waiting_for_code → verified`) with TTL and resend | Roadmap |
| **`interactive_session`** | Manual login handoff in a visible browser session or imported scoped session jar | Roadmap |

### Real-World Connector Challenges (MVP vs. Post-Hackathon)

| Challenge | 1-Day Hackathon MVP | Post-Hackathon Production |
| --- | --- | --- |
| **Credentials & secrets** | Read from runtime env vars (`.env`, gitignored); never commit secrets or demo passwords | Encrypted per-tenant secret vault (KMS / envelope encryption) |
| **Session expiry / single-session eviction** | Lazy login + retry once on `401`; fallback to cached snapshot on failure | Distributed lock per `(tenantId, sourceId)`, proactive health checks, re-auth alerts |
| **OTP / 2FA** | Out of scope for Fryto demo (uses `user_pass`) | Full async OTP challenge UI + expiry/resend state machine |
| **CAPTCHA / anti-bot gates** | Hard stop — never bypass; switch to cached snapshot for demo safety | Pause connector and prompt manager to complete verification manually |
| **Schema / DOM drift** | Typed adapter validation; surface clear `degraded` warning if response shape mismatches | Automated canary checks + manifest version diffing |
| **Localization & units** | Normalize Jalali dates, Persian/Arabic digits, `Asia/Tehran` timezone, and Rial/Toman inside `adapter.ts` | Shared normalization helpers reusable across all packs |

### Fryto MVP Strategy (Live + Cached Snapshot Fallback)

For `https://fryto.falak.demo.manova.space/`:

- The Fryto adapter performs **direct authenticated HTTP requests** to Fryto's read-only JSON endpoints using runtime env configuration (`FRYTO_BASE_URL`, `FRYTO_LOGIN_IDENTIFIER`, `FRYTO_LOGIN_PASSWORD` — never stored in repo or client bundle).
- Successful normalized responses are recorded into the snapshot store (Postgres / pack snapshot fixture).
- If live login or upstream API fails (network hiccup, rate limit, session error, timeout), the adapter falls back gracefully to the latest cached snapshot and stamps every response/widget with `dataMode: "snapshot"` and `asOf` so the demo remains honest and never breaks.

---

## 4. Handling Diverse Business Domains (Domain Packs)

Different businesses have completely different workflows and data models — for example, **restaurant logistics & supplier settlements (Fryto)** versus **append-only transaction auditing (Audit System)**.

Buildup solves this without hardcoding business rules into the core engine by modeling every adopted website as a swappable **Domain Pack**.

### Domain Pack Directory Layout

```text
apps/api/src/sources/packs/<packId>/
├── manifest.json            # Sitemap, route labels (fa/en), capability metadata, auth type
├── context/
│   ├── glossary.md          # Short canonical terms (Provider, Order, Invoice, AuditLog...)
│   ├── metrics.md           # Units (Toman/Rial), timezone, inclusions/exclusions, caveats
│   ├── pages/               # Compact 10-20 line cheat-sheet per target page
│   │   ├── providers.md
│   │   └── transactions.md
│   └── examples.md          # 4-5 "manager question -> capability -> widget" few-shot guides
├── adapter.ts               # Typed read-only HTTP client + deterministic aggregations
└── snapshots/               # Optional demo-safety fallback snapshots (scrubbed of real PII)
```

*(Shared Zod schemas for `manifest.json` and capability I/O live in `packages/shared`.)*

### Three-Layer Deterministic Manifest

Every `manifest.json` + `context/` bundle describes three distinct layers so downstream agents stay accurate and predictable:

| Layer | Contents | Why it matters |
| --- | --- | --- |
| **1. Sitemap & Navigation Graph** | `routeId`, URL pattern, path/query params, parent breadcrumb, `fa`/`en` label, auth requirement, backing API endpoint(s) | Gives the agent a deterministic map of the target app and enables deep-link drill-downs back to source pages. |
| **2. Read-Only Capability Catalog** | `capabilityId`, Zod input schema (filters, enums, date window, pagination), Zod output schema, latency/cache TTL, explicit `mutating: false` | Turns each site's features into strictly typed, non-mutating agent tools. Unlisted requests are explicitly refused instead of hallucinated. |
| **3. Semantic & Domain Model** | Entities & relations, **state vs. append-only history** distinction, metric formulas, soft-delete/reversal caveats, currency & timezone rules | Prevents misreading business semantics (e.g., summing canceled orders or mixing Rial with Toman). |

### How Requirement A vs. Requirement B Works

| Dimension | Example A: Fryto (Restaurant Logistics) | Example B: Transaction Audit System |
| --- | --- | --- |
| **Pack capabilities** | `providers.compare`, `orders.summary`, `invoices.list`, `items.price_trend` | `auditLogs.search`, `actors.activity_summary`, `reversals.list`, `entries.diff` |
| **Semantic caveats** | Exclude canceled/draft orders in net spend; convert Rial ↔ Toman consistently | Separate mutable current state from append-only audit rows (`before`/`after`, actor, reason) |
| **Core engine changes needed** | None | None |
| **Shared visual primitives used** | `kpi_card`, `bar_chart`, `line_chart`, `bar_list`, `data_table` | `kpi_card`, `bar_chart`, `timeline`, `data_table`, `callout` |

### Taming Complex Domain Understanding (Progressive Disclosure)

Dumping an entire application's documentation into every LLM call wastes tokens and degrades tool selection. Instead:

1. **Always-on compact index:** System prompt injects only the pack's `glossary.md`, 1-line page index, and capability signatures.
2. **On-demand context loading:** Agent gets a built-in read-only meta-tool `read_domain_doc(topic)` to fetch a specific `context/pages/<page>.md` or `context/metrics.md` only when relevant to the prompt — zero vector DB required for MVP.
3. **Math lives in `adapter.ts`, not in prompts:** Complex business rules (taxes, discounts, reversals, date grouping, Jalali boundaries) are computed deterministically in TypeScript; the capability description only states the contract in one crisp sentence.
4. **Transparency in UI:** The **Domain Context Inspector** drawer shows the active pack's sitemap, read-only capabilities, and markdown cheat-sheets so managers (and hackathon judges) can inspect exactly what the agent knows.

### Target-Site Adoption Lifecycle

- **Phase 1 (Hackathon MVP — Hardcoded Pack):** Inspect Fryto's pages and XHR/JSON responses, write `packs/fryto/` manually, validate with live + snapshot calls.
- **Phase 2 (Assisted Discovery — Post-Hackathon):** Read-only authenticated crawl + network request capture + LLM-drafted manifest & page cards → **mandatory human review** (confirm metrics, units, PII exclusions) → publish immutable manifest version (`v1.0.0`, `v1.1.0`) with drift alerts.

---

## 5. Strictly Read-Only Enforcement (Defense in Depth)

Read-only safety is enforced at four independent layers:

1. **Adapter / HTTP layer:** Allowlist `GET` and `HEAD`, plus explicitly registered read-only `POST` query/search endpoints in the manifest (no wildcard `POST`, and never `PUT`, `PATCH`, or `DELETE`). All URLs must resolve to the source's allowlisted origin.
2. **Browser layer (when Tier 3 is added):** Intercept and abort any non-allowlisted or mutating network request; never expose click/type actions targeting form submissions or mutation buttons.
3. **Agent / Tool layer:** The tool router only registers capabilities where `mutating === false` (validated by Zod literal `z.literal(false)` in `packages/shared`).
4. **UI layer:** Generated widgets support read-only exploration only (date range filter, sort, pagination, drill-down, pin/unpin inside Buildup) — never write-back actions to target apps.

---

## 6. Generative UI & Manager Workspace

### Framework & Orchestration Choice

- **`apps/web`:** **CopilotKit** provides the docked/slide-over conversational assistant panel, streaming status/progress, and tool-result rendering hooks (`useRenderToolCall` / frontend canvas actions).
- **`apps/api`:** NestJS agent orchestrator calls an **OpenAI / OpenAI-compatible API** (`OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL`), routes tool calls to the active Domain Pack's read-only adapter, validates the resulting `WidgetSpec` with Zod, and returns grounded data + UI spec.
- **Charts & UI:** **Recharts** wrapped in lightweight theme adapters reading `@manovaspace/tokens` CSS variables, paired with existing `@manovaspace/ui` components (`Stat`, `BarList`, `Card`, `EntityDataTable`, `SummaryPage`, `EmptyState`, `Skeleton`, `Alert`, `Badge`, `formatToman`, `formatPersianDate`, `persianizeDigits`).

> **Design-system compliance (ADR-078):** All controls and icons come exclusively from `@manovaspace/ui` (never Radix, `lucide-react`, or `react-icons` directly). Product `className` on `@manovaspace/ui` controls is layout-only. All widgets must support `fa` (RTL) and `en` (LTR), light/dark themes, `Vazirmatn` typography, and explicit `loading`, `empty`, `error`, and `success` states.

### End-to-End Prompt Flow

Example manager prompt (Persian default): *«دو تامین‌کننده الف و ب را در ماه گذشته مقایسه کن»* ("Compare providers A and B over the last month.")

```mermaid
sequenceDiagram
    participant M as Manager
    participant Web as apps/web (CopilotKit + Registry)
    participant API as apps/api (Orchestrator)
    participant LLM as OpenAI-Compatible LLM
    participant Pack as Fryto Adapter + Snapshot
    participant DB as Postgres

    M->>Web: Submit comparison prompt
    Web->>API: POST /api/agent/run (pageId, sourceId, prompt)
    API->>LLM: Messages + compact pack index + read-only tool defs
    LLM-->>API: Tool call: read_domain_doc("pages/providers")
    API-->>LLM: Short provider page card & caveats
    LLM-->>API: Tool call: fryto.providers.compare({ providers: ["a", "b"], range })
    API->>Pack: Execute allowlisted read-only query
    Pack-->>API: Deterministic totals, delta, asOf, dataMode (live/snapshot)
    API-->>LLM: Verified numeric payload
    LLM-->>API: Emit WidgetSpec (bar_chart) + short Persian insight
    API->>API: Validate WidgetSpec via Zod (packages/shared)
    API-->>Web: Stream assistant insight + validated WidgetSpec + data
    Web->>Web: Render Recharts BarChart (2 bars) + delta + drill-down link
    M->>Web: Click "Pin to page"
    Web->>API: POST /api/pages/:pageId/widgets
    API->>DB: Persist WidgetSpec + query binding
    DB-->>Web: Saved widget confirmation
```

### Generic Widget Catalog

| `widgetType` | Best for | Renderer |
| --- | --- | --- |
| `kpi_card` | Single metric, period delta, status badge | `@manovaspace/ui` `Stat` / `CardNumber` |
| `bar_chart` | Side-by-side comparison of 2–N entities (e.g., two providers) | Recharts `BarChart` (tokenized) |
| `line_chart` | Trends over time (daily/weekly/monthly spend, volume) | Recharts `LineChart` / `AreaChart` (tokenized) |
| `bar_list` | Ranked breakdown / top-N items or categories | `@manovaspace/ui` `BarList` |
| `donut_chart` | Proportional share across a small set of buckets | Recharts `PieChart` (inner radius, tokenized) |
| `data_table` | Detailed rows, invoices, transactions, filter/sort/export | `@manovaspace/ui` `EntityDataTable` |
| `timeline` | Chronological audit trail, status transitions, actor diffs | `@manovaspace/ui` `RowList` / `Card` |
| `callout` | Key insight, anomaly alert, data caveat, snapshot notice | `@manovaspace/ui` `Alert` |

### Declarative `WidgetSpec` Example

```json
{
  "id": "w_cmp_providers_01",
  "type": "bar_chart",
  "title": "مقایسه خالص خرید دو تامین‌کننده",
  "subtitle": "۳۰ روز گذشته (سفارش‌های لغو شده حذف شده‌اند)",
  "locale": "fa",
  "unit": "TOMAN",
  "sourceRef": {
    "sourceId": "fryto",
    "capabilityId": "providers.compare",
    "manifestVersion": "1.0.0",
    "dataMode": "live",
    "asOf": "2026-12-31T07:30:00Z"
  },
  "data": {
    "xKey": "label",
    "series": [{ "key": "netSpend", "label": "خالص خرید (تومان)" }],
    "rows": [
      { "id": "prov-a", "label": "تامین‌کننده الف", "netSpend": 420000000 },
      { "id": "prov-b", "label": "تامین‌کننده ب", "netSpend": 315000000 }
    ],
    "delta": { "abs": 105000000, "pct": 33.3, "direction": "up" }
  },
  "drilldown": {
    "routeId": "fryto.transactions",
    "label": "مشاهده تراکنش‌های مرتبط",
    "params": { "providers": ["prov-a", "prov-b"] }
  }
}
```

### Manager Workspace & Auth UX

- **Buildup Auth (MVP):** Simple manager login backed by Postgres (`users` + server-side session cookie with HTTP-only flag, seeded demo manager role via env vars).
- **Adaptive Shell:** Uses Manova navigation (`NavRail` + `ShellHeader` on desktop, `NavMobileSheet` on mobile) with:
  - **Pre-built Overview page** (seeded default KPIs/charts for Fryto)
  - **Custom Manager pages** (create page, prompt CopilotKit to add/modify widgets, pin/remove/reorder widgets, persisted in Postgres)
  - **Source & Domain Context Inspector** (active source status: `live` / `snapshot` / `degraded`, sitemap viewer, read-only capabilities list, markdown context docs)
  - **Locale (`fa`/`en`) & Theme (light/dark) switchers** retained in the header.

---

## 7. Data Model & API Surface

### Postgres Persistence Schema (High-Level)

*ORM decision:* **Drizzle ORM** is selected for Postgres + NestJS ESM + Bun (lightweight runtime, explicit SQL control, type-safe schema).

| Table | Purpose |
| --- | --- |
| `users` | Buildup manager accounts (`id`, `email`, `password_hash`, `role`, `locale`, `created_at`) |
| `user_sessions` | Server-side opaque session tokens with expiration |
| `sources` | Registered external sources (`id`, `pack_id`, `name`, `base_url`, `auth_type`, `status`, `last_synced_at`) |
| `source_manifest_versions` | Versioned manifest JSON + hash (`id`, `source_id`, `version`, `manifest_json`, `is_active`, `created_at`) |
| `source_snapshots` | Cached normalized read-only payloads for demo fallback (`id`, `source_id`, `capability_id`, `params_hash`, `payload_json`, `captured_at`) |
| `dashboard_pages` | Pre-built and manager-created pages (`id`, `owner_id`, `source_id`, `slug`, `title`, `layout_order`, `is_default`) |
| `dashboard_widgets` | Persisted `WidgetSpec` + query binding + grid placement (`id`, `page_id`, `spec_json`, `query_params_json`, `position`, `updated_at`) |
| `chat_threads` / `chat_messages` | Manager prompt history, tool traces, and emitted widget references |
| `read_audit_log` | Immutable log of every capability invocation (`actor_id`, `source_id`, `capability_id`, `data_mode`, `duration_ms`, `status`, `created_at`) |

### Backend API Surface (`apps/api`, prefix `/api`)

| Method & Path | Purpose | Auth |
| --- | --- | --- |
| `GET /api` · `GET /api/health` | Service metadata & health check (incl. Postgres ping once wired) | Public |
| `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` | Simple manager login, logout, current session | Public / Session |
| `GET /api/sources` · `GET /api/sources/:id` | List sources and live/snapshot health status | Session |
| `GET /api/sources/:id/manifest` | Return active deterministic `SourceManifest` | Session |
| `GET /api/sources/:id/docs/:topic` | Return markdown Domain Pack context doc (for inspector UI) | Session |
| `POST /api/sources/:id/capabilities/:capId/query` | Execute a read-only capability deterministically (live or snapshot fallback) | Session |
| `POST /api/agent/run` | Orchestrate CopilotKit / OpenAI-compatible turn → tool calls → validated `WidgetSpec` (SSE/JSON) | Session |
| `GET /api/pages` · `POST /api/pages` · `GET /api/pages/:id` · `DELETE /api/pages/:id` | Manage custom manager dashboard pages | Session |
| `POST /api/pages/:id/widgets` · `PATCH /api/pages/:id/widgets/:wid` · `DELETE /api/pages/:id/widgets/:wid` | Pin, reposition/update, or remove declarative widgets | Session |

### Runtime Environment Variables (Names Only — Never Commit Values)

| Group | Variables |
| --- | --- |
| **Core / Database** | `API_HOST`, `API_PORT`, `CORS_ORIGINS`, `DATABASE_URL`, `SESSION_SECRET` |
| **Demo Manager Auth** | `DEMO_MANAGER_EMAIL`, `DEMO_MANAGER_PASSWORD_HASH` (or seed script env) |
| **LLM (OpenAI-compatible)** | `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL` |
| **Fryto Source Adapter** | `FRYTO_BASE_URL`, `FRYTO_LOGIN_IDENTIFIER`, `FRYTO_LOGIN_PASSWORD`, `FRYTO_SNAPSHOT_FALLBACK=true` |
| **Web (`apps/web`)** | `NEXT_PUBLIC_API_BASE_URL` (or Next.js rewrite / Caddy `/api` proxy) |

---

## 8. 1-Day Hackathon MVP vs. Post-Hackathon Roadmap

| Area | Build in 1-Day Hackathon | Defer Post-Hackathon |
| --- | --- | --- |
| **Source integration** | 1 hardcoded Domain Pack (`fryto`) with 4–6 read-only capabilities + cached snapshot fallback | Generalized auto-crawler, multi-source onboarding UI, manifest drift alerts |
| **Auth adapters** | `user_pass` HTTP session adapter for Fryto (env-configured) | Encrypted multi-tenant vault, `phone_otp` async challenge UI, OAuth2/SSO, Playwright Tier 3 |
| **Context system** | Compact markdown cards + `read_domain_doc` progressive disclosure | Vector RAG for huge enterprise docs, collaborative spec editor |
| **Generative UI** | CopilotKit + OpenAI-compatible API + 5–6 core widgets (`kpi_card`, `bar_chart`, `line_chart`, `bar_list`, `data_table`, `callout`) | Drag-and-drop freeform layout editor, scheduled report exports, sharing/RBAC |
| **Persistence** | Postgres with `users`, `sources`, `source_snapshots`, `dashboard_pages`, `dashboard_widgets`, `chat_messages` | Multi-tenant isolation, billing, retention policies |
| **Language** | Persian (`fa`, RTL) primary demo + English (`en`, LTR) shell preserved | Additional locales |

### Recommended Build Order (Docs-First per `AGENTS.md`)

1. **Inspect Fryto & write `docs/flows/` specs:** Map Fryto's read-only pages + JSON APIs and define the 5 hero demo prompts (`OQ-sources.1`); approve minimal flow specs under `docs/flows/`.
2. **Contracts (`packages/shared`):** Add Zod schemas for `SourceManifest`, `CapabilityDefinition`, `WidgetSpec`, `DashboardPage`, and auth/source DTOs.
3. **Database & Demo Auth (`apps/api`):** Configure Drizzle ORM + Postgres, add migrations + seeded demo manager login.
4. **Fryto Domain Pack & Snapshot Fallback (`apps/api`):** Implement `packs/fryto/` (`manifest.json`, `context/*.md`, `adapter.ts`, snapshot caching, read-only guardrails).
5. **Agent Orchestrator (`apps/api`):** Wire OpenAI-compatible tool-calling loop with `read_domain_doc` + Fryto capability tools + Zod `WidgetSpec` validator.
6. **Workspace & Widget Registry (`apps/web`):** Add login, adaptive shell, pre-built Overview + custom pages, Recharts + `@manovaspace/ui` widgets, Domain Context inspector, and CopilotKit panel.
7. **Verify Demo:** Test every hero prompt in Persian (`fa`, RTL) in both `live` and `snapshot` modes, light/dark, and `390` / `768` / `1440` px viewports; run `bun run lint`, `bun run typecheck`, `bun run build`, and `bun scripts/check-docs.mjs`.

---

## 9. Remaining Open Items

| ID | Item | Next action |
| --- | --- | --- |
| `OQ-arch.1` | Post-hackathon Go vs NestJS alignment (ADR-072). *(Drizzle ORM and Caddy `/api/*` proxy decided: `DEC-data.1`, `DEC-arch.3`.)* | Revisit post-hackathon |
| `OQ-sources.1` | Fryto has no dedicated read-only API (`DEC-sources.2`); wire live SPA endpoints alongside snapshot-backed adapter | Capture Fetch/XHR when ready |
| `OQ-llm.1` | **Resolved** (`DEC-llm.2`): default `gpt-6-luna` on AvalAI (`gpt-5.4-mini` upgrade swap); support `OPENAI_*` with fallback to `API_KEY`/`BASE_URL`/`MODEL` | Override via `.env` as needed |
| `OQ-brand.1` | Final brand seed color & logo/copy polish | Optional for hackathon |

---

## 10. Agentic Platform Expansion (ADR-004 – ADR-007)

Buildup extends the Domain Pack / `WidgetSpec` foundation into an interruptible agentic platform with MCP/tool access and persistent browser sessions supporting autonomous control and live user takeover.

```mermaid
flowchart LR
    U["User (apps/web)"] <-->|"HTTP + AG-UI SSE (replay)"| API["apps/api (NestJS 12)"]
    U <-->|"WebSocket ticket + leaseVersion"| GW["apps/browser-gateway"]
    API --> PG["PostgreSQL 17 (source of truth + LangGraph checkpoints)"]
    API --> Q["Redis 7 + BullMQ"]
    API --> S3["S3 / MinIO (artifacts)"]
    Q --> AW["apps/agent-worker (LangGraph.js + MCP)"]
    AW --> PG
    AW -->|"Internal service auth"| API
    Q --> BW["apps/browser-worker (Playwright / Chromium)"]
    BW --> S3
    GW <-->|"Internal control/frames"| BW
```

### Target Process Topology

| Process | Role | Hard Boundary |
| --- | --- | --- |
| `apps/api` | Auth, conversations, runs, interrupts, outbox, SSE replay, viewer tickets, internal worker APIs | Never launches Playwright |
| `apps/agent-worker` | LangGraph.js execution, PostgreSQL checkpointer, tool registry, MCP client, run execution leases | Never owns browser processes |
| `apps/browser-worker` | Isolated Playwright/Chromium contexts, serialized commands, SSRF guardrails, artifacts, heartbeat/recovery | Never makes LLM decisions |
| `apps/browser-gateway` | Authenticated WebSocket frame + input streaming (WebRTC-ready interface) | Never exposes raw CDP or worker credentials |

### Supporting Infrastructure (Local Dev via Docker Compose)

- **PostgreSQL 17:** Primary source of truth (`users`, `refresh_tokens`, `conversations`, `messages`, `agent_runs`, `agent_interrupts`, `tool_executions`, `browser_*`, `agent_events`, `outbox_events`, `mcp_*`, plus LangGraph checkpointer tables).
- **Redis 7 + BullMQ:** Background run/resume and browser job scheduling paired with PostgreSQL `outbox_events`.
- **MinIO (S3-compatible):** Local artifact storage for screenshots, downloads, and recordings via signed expiring URLs (`S3_*` env vars).
- **Secret Handling (`SecretCipher`):** Dedicated `POST /api/interrupts/:id/secret-response` with AES-256-GCM envelope encryption (`SECRETS_ENCRYPTION_KEY`) and direct delivery to `apps/browser-worker`. Secrets never enter LLM prompts, checkpoints, events, or logs.

### Implementation Phases

1. **Phase 0:** ADRs 004–007, architecture update, Redis 7 + MinIO Docker Compose and `.env` setup.
2. **Phase 1:** Agent foundation (LangGraph.js + Postgres checkpointer, `agent_runs`, `tool_executions`, `agent_events`, `outbox_events`, `apps/agent-worker`, AG-UI-compatible SSE replay).
3. **Phase 2:** Browser worker foundation (`apps/browser-worker`, Playwright contexts, command serialization, SSRF checks, S3/MinIO artifacts, heartbeat/recovery).
4. **Phase 3:** Interrupt foundation (`agent_interrupts`, normal question/form/choice/approval pause/resume, transactional outbox scheduling).
5. **Phase 4:** Secure credential/OTP flow (dedicated zero-logging endpoint, `SecretCipher`, authenticated worker delivery, security tests).
6. **Phase 5:** Live browser viewing, control takeover (`apps/browser-gateway`, `leaseVersion`), and `apps/web` UI.
7. **Phase 6:** MCP (`@modelcontextprotocol/sdk`), OpenTelemetry/redaction, worker draining, and full E2E/security verification.
