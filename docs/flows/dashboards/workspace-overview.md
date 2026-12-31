---
id: UF-F-buildup.dashboards.001
module: dashboards
personas: [business-manager]
devices: [phone, desktop]
routes: ["/workspace", "/en/workspace"]
permissions: []
entitlement: none
status: approved
---

# Workspace Overview & Adaptive Shell

## Job

As a business manager, I want a mobile-first workspace overview that immediately shows my key business KPIs, primary trend/comparison chart, ranked breakdown, and detail records—with clear data freshness provenance—inside an adaptive shell that makes switching between Overview, custom pages, the AI assistant, and the Source Inspector effortless on both phone and desktop.

## Entry points

- Post-login redirect from `/login` ([`UF-F-buildup.auth.001`](../auth/login.md)).
- `نمای کلی` (`Overview`) tab in `MobileBottomTabBar` on phone (`390px`).
- `Overview` item in `NavRail` on desktop (`1440px` / `md+`).
- Header brand link while authenticated.

## Steps

1. Authenticated manager opens `/workspace` (or `/en/workspace`).
2. **Adaptive shell renders:**
   - On **mobile (`390px` baseline)**: compact top `ShellHeader` (title, quiet active source health badge, theme/locale/account menu trigger) + fixed 4-tab `MobileBottomTabBar`: **`نمای کلی`** (Overview), **`صفحات`** (Custom pages), **`دستیار`** (CopilotKit sheet), **`منبع`** (Source inspector route).
   - On **desktop (`1440px`)**: `NavRail` (Overview, custom pages + create trigger, Sources), `ShellHeader` (source health badge triggering quick slide-over `Sheet` inspector, Copilot toggle, `LocaleSwitcher`, `ThemeSwitcher`, manager logout menu), and a **toggleable `380px` docked Copilot side panel** (defaulting open on wide desktop or toggled from the header without clipping main content).
3. **Provenance strip:**
   - When the active source status is `live`, a **quiet compact provenance strip** shows source name, `live` status badge, and `asOf` timestamp.
   - When status is `snapshot_fallback` (`snapshot`) or `degraded`, the strip expands into a clear `@manovaspace/ui` `Alert` explaining that cached snapshot data or degraded responses are being shown, with `asOf` timestamp and a retry/inspect action.
4. **Overview widget layout (strictly uniform `WidgetCard` contract):**
   - **KPI grid:** `2×2` responsive grid on phone (`390px`), scaling to `4` columns on desktop (`lg+`).
   - **Primary chart:** `240px`-tall responsive Recharts widget wrapped in `@manovaspace/tokens` CSS variables (RTL/LTR axis & tooltip safe).
   - **Ranked list:** `@manovaspace/ui` `BarList` highlighting top entities/categories.
   - **Detail records:** Mobile row cards (`RowList` / `EntityMobileListBody`) on phone (`390px`), switching to `EntityDataTable` on desktop (`md+`).
5. Tapping the `دستیار` tab (mobile) or Copilot toggle (desktop) opens the assistant flow ([`UF-F-buildup.dashboards.003`](custom-page-and-copilot.md)) with the Overview context attached.
6. Tapping the `منبع` tab (mobile) opens `/workspace/sources/[sourceId]`; clicking the header source status badge (desktop) opens the quick slide-over Source Inspector `Sheet` ([`UF-F-buildup.dashboards.002`](source-inspector.md)).

## States

Every `WidgetCard` and data-dependent region implements all four states uniformly:

- Loading: `@manovaspace/ui` `Skeleton` placeholders matching final card heights (including `240px` chart slot and row/table rows) to prevent layout shift.
- Empty: `@manovaspace/ui` `EmptyState` inside the `WidgetCard` when a valid query returns zero rows, with a contextual note or refresh action.
- Error: `@manovaspace/ui` `Alert` inside the affected `WidgetCard` (isolated failure so sibling widgets remain usable) with a retry button; page-level failure shows a retryable error `Alert`.
- Success: Renders the tokenized KPI/`Stat`, chart, `BarList`, or `RowList`/`EntityDataTable` content along with a quiet footer/header provenance indicator (`live` or `snapshot` badge + `asOf` timestamp).

## Rules

- Mobile-first (`390px` baseline) scaling cleanly to `768px` (tablet 2-col/4-col transition, horizontal scroll-free) and `1440px` (with optional `380px` docked Copilot panel). Add bottom safe-area padding on phone so `MobileBottomTabBar` never covers the last card.
- Every overview number originates from deterministic read-only backend capabilities (`GET /api/sources`, `POST /api/sources/:id/capabilities/:capId/query`) — never LLM math and zero mutating calls.
- Uniform `WidgetCard` chrome: title, subtitle/unit, quiet `live`/`snapshot` + `asOf` provenance chip, optional expand/inspect action, and isolated `loading`/`empty`/`error`/`success` states.
- `BarList` labels and `EntityDataTable` / `RowList` identifiers preserve readable RTL Persian text with `dir="ltr"` for codes, URLs, and raw IDs.
- Charts use Recharts styled strictly via `@manovaspace/tokens` CSS variables (`DEC-charts.1`).
- Follow [docs/ui/rules.md](../../ui/rules.md) and ADR-078 (layout-only `className` on `@manovaspace/ui`).
- Covers `F-buildup.dashboards.001` (Overview surface) and `F-buildup.sources.002` (snapshot provenance surfacing).

## Acceptance

- Given an authenticated manager opens `/workspace` at `390px`, When the page renders, Then the 4-tab `MobileBottomTabBar` (`نمای کلی`, `صفحات`, `دستیار`, `منبع`), `2×2` KPI grid, `240px` primary chart, ranked `BarList`, and mobile row cards (`RowList` / `EntityMobileListBody`) appear with zero horizontal overflow.
- Given an authenticated manager opens `/workspace` at `1440px`, When the page renders, Then `NavRail`, `ShellHeader`, toggleable `380px` docked Copilot panel, `4`-column KPI grid, `240px` primary chart, `BarList`, and `EntityDataTable` appear cleanly.
- Given the active source returns `dataMode: "live"`, When the overview loads, Then a quiet provenance strip displays `live` and `asOf` without visual noise.
- Given the active source returns `snapshot` fallback or `degraded` status, When the overview loads, Then the provenance strip expands into an `Alert` showing the fallback/degraded reason and `asOf` timestamp.
- Given one widget capability fails or returns zero rows, When sibling widgets succeed, Then only the affected `WidgetCard` shows `Alert` (with retry) or `EmptyState`, while healthy widgets continue rendering normally.

## Screens

- Target: Adaptive shell (`MobileBottomTabBar`, `NavRail`, `ShellHeader`), uniform `WidgetCard` (`Card`, `Badge`, `Alert`, `Skeleton`, `EmptyState`), `Stat`, Recharts (`240px`), `BarList`, `RowList` / `EntityMobileListBody` (mobile) ↔ `EntityDataTable` (desktop). Approved 2026-12-31 in [docs/ui/decisions.md](../../ui/decisions.md).

## Open questions

- Final live Fryto endpoint mappings once SPA network inspection is captured (`OQ-sources.1`; snapshot-backed pack keeps MVP unblocked per `DEC-sources.2`).
