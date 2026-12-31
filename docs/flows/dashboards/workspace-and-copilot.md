---
id: UF-F-buildup.dashboards.001
module: dashboards
personas: [business-manager]
devices: [phone, desktop]
routes: [/workspace, /en/workspace, /workspace/pages/[slug], /en/workspace/pages/[slug]]
permissions: []
entitlement: none
status: draft
---

# Multi-Page Workspace & CopilotKit Generative UI

## Job

As a business manager, I want to inspect a pre-built overview of my business data, ask questions in Persian (or English) via the AI assistant, receive appropriate visual charts/tables with verified numbers, and pin widgets onto custom pages that persist across reloads.

## Entry points

- Post-login redirect to `/workspace`.
- Selecting a custom page or "+ New Page" in the left navigation rail (`NavRail` / `NavMobileSheet`).
- Toggling the docked/slide-over CopilotKit assistant panel from the header.

## Steps

1. User opens `/workspace` and sees the active source badge (`live` or `snapshot`), pre-built Overview widgets, and the navigation rail listing default + custom pages.
2. User opens the CopilotKit assistant and enters a prompt (e.g., comparing two providers over the last month).
3. `apps/api` invokes the OpenAI-compatible model (`gpt-6-luna` default) with the compact Domain Pack index and strictly read-only tools (`mutating: false`).
4. Assistant fetches optional context via `read_domain_doc`, runs deterministic capability adapters (falling back to cached snapshots if upstream fails), and emits a concise Persian/English insight plus Zod-validated `WidgetSpec` JSON.
5. `apps/web` renders the widget via the curated `WidgetRegistry` (Recharts themed with `@manovaspace/tokens` + `@manovaspace/ui` `Stat`, `BarList`, `EntityDataTable`, `Alert`).
6. User clicks **Pin to page** (`POST /api/pages/:id/widgets`) to save the widget to the active or newly created page in Postgres. Reloading renders the pinned widget deterministically.
7. User can remove or reorder pinned widgets (`PATCH` / `DELETE /api/pages/:id/widgets/:wid`).

## States

- Loading: Skeleton cards (`Skeleton`) fill widget slots; CopilotKit panel shows live tool-call status while querying.
- Empty: A new custom page with no pinned widgets displays `@manovaspace/ui` `EmptyState` with suggested example prompts from the active Domain Pack. Zero-row query results show an empty-data state inside the widget card.
- Error: Failed widget queries or invalid specs show an `@manovaspace/ui` `Alert` with retry; refused/unsupported prompts clearly list available read-only capabilities instead of hallucinating.
- Snapshot provenance: When `dataMode === "snapshot"`, the widget displays a clear badge showing the `asOf` timestamp.

## Rules

- Strictly read-only: no widget or prompt may trigger mutating actions against target apps.
- Every number rendered comes from deterministic backend adapters (never LLM math).
- Only declarative `WidgetSpec` JSON is emitted and rendered (never arbitrary JSX).
- Follow [docs/ui/rules.md](../../ui/rules.md) and ADR-078 (`@manovaspace/ui` + tokenized Recharts, `fa` RTL / `en` LTR, light/dark, `390` / `768` / `1440` px).

## Acceptance

- Given a manager submits a two-provider comparison prompt, When the agent completes, Then a `bar_chart` widget with two bars, delta, and `sourceRef` provenance renders cleanly in RTL.
- Given the live Fryto upstream fails with a cached snapshot available, When a query executes, Then data renders with `dataMode: "snapshot"` and its `asOf` timestamp visible.
- Given a manager pins a generated widget and refreshes the page, When `/workspace` reloads, Then the widget appears from Postgres without re-running the LLM.
- Given a manager asks for an undeclared capability (e.g., payroll), When the agent responds, Then it refuses clearly and lists supported capabilities.

## Screens

- Target: Manova Adaptive Shell (`NavRail` + `ShellHeader` + `NavMobileSheet`), widget grid of `@manovaspace/ui` `Card` slots, and slide-over/docked CopilotKit panel.

## Open questions

- Final Fryto endpoint mappings once SPA network inspection is captured (`OQ-sources.1`).
