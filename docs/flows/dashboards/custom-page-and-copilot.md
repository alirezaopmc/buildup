---
id: UF-F-buildup.dashboards.003
module: dashboards
personas: [business-manager]
devices: [phone, desktop]
routes: ["/workspace/pages/[slug]", "/en/workspace/pages/[slug]"]
permissions: []
entitlement: none
status: approved
---

# Custom Pages & CopilotKit Assistant

## Job

As a business manager, I want to organize saved insights across custom dashboard pages, ask natural-language questions via the CopilotKit assistant on mobile or desktop, watch step-by-step read-only tool progress, preview generated widgets inside chat, pin chosen widgets to my active page, and see clear refusals when I ask for unsupported or mutating actions.

## Entry points

- **`صفحات`** tab in `MobileBottomTabBar` (mobile `390px`) navigating to the active/first custom page or switcher.
- Custom page items or `+ New Page` action in `NavRail` (desktop `1440px`).
- **`دستیار`** tab in `MobileBottomTabBar` (mobile `390px`) opening the full-screen (`100dvh`) `Sheet`.
- Copilot toggle button in `ShellHeader` (desktop `1440px`) toggling the `380px` docked side panel.
- Clicking an example prompt from [`UF-F-buildup.dashboards.002`](source-inspector.md).

## Steps

1. User navigates to `/workspace/pages/[slug]` (or `/en/workspace/pages/[slug]`).
2. **Page switching & management:**
   - On **mobile (`390px`)**, a horizontal scrollable **`SelectablePill` page switcher strip** sits beneath the header (with a `+ New` pill/action) so switching between custom pages takes one tap without horizontal document overflow.
   - On **desktop (`1440px`)**, pages appear in `NavRail` (with rename/create/delete controls).
3. User views pinned `WidgetCard`s on the active page (1-column stack on phone, responsive multi-column grid on desktop), loaded deterministically from Postgres (`GET /api/pages/:id`).
4. User opens the **CopilotKit assistant**:
   - On **mobile (`390px`)**: opens as a **full-screen (`100dvh`) `Sheet`** with a single header close button (`showCloseButton={false}` on `SheetContent`, no duplicate close control) and safe-area top/composer padding.
   - On **desktop (`1440px`)**: opens as a toggleable **`380px` docked side panel** beside the page canvas.
5. On an empty chat or empty custom page, **Domain Pack starter prompt chips** are shown (localized in `fa`/`en`) so the user can test supported read-only insights in one tap.
6. User submits a prompt (typed or tapped chip). `apps/api` (`POST /api/agent/run`) streams step-by-step **tool status chips** inside the assistant thread (e.g., loading domain context via `read_domain_doc`, running deterministic read-only capability query, validating `WidgetSpec` with Zod).
7. On completion, the assistant displays a concise Persian/English insight summary and renders a **preview `WidgetCard` inside chat** (with `live`/`snapshot` + `asOf` provenance) alongside an explicit **"Pin to page"** (`سنجاق به صفحه`) action button.
8. User clicks **Pin to page** (`POST /api/pages/:id/widgets`). The widget persists in Postgres, appears immediately on the active custom page grid, and shows a confirmation toast. Reloading renders it deterministically without re-running the LLM.
9. User can remove or reorder pinned widgets on the page (`PATCH` / `DELETE /api/pages/:id/widgets/:wid`).
10. If the user requests a mutating action (e.g., delete/edit/create in Fryto) or an undeclared capability (e.g., payroll), the assistant renders a distinct **read-only refusal callout** (`Alert`) explaining the read-only boundary and listing supported capabilities instead of hallucinating.

## States

- Loading: Page canvas renders `Skeleton` `WidgetCard` placeholders while loading `/api/pages/:id`; inside CopilotKit, live step-by-step tool status chips pulse while the stream is active and the send button is disabled or cancelable.
- Empty: A custom page with no pinned widgets shows `@manovaspace/ui` `EmptyState` with Domain Pack starter prompt chips and a button to open the CopilotKit assistant. Zero-row query results inside a preview or pinned `WidgetCard` show an empty-data state inside that card.
- Error: Failed page loads, failed pin mutations, or invalid `WidgetSpec` payloads show localized `@manovaspace/ui` `Alert` feedback with retry. Unsupported or mutating requests show the **read-only refusal callout**.
- Success: Pinned widgets render via the uniform `WidgetCard` contract with `live`/`snapshot` + `asOf` provenance; pinned confirmation toast appears on save.

## Rules

- Strictly read-only: only `mutating: false` capabilities execute; mutating or undeclared requests must trigger the read-only refusal callout.
- All numbers come from deterministic backend adapters; only Zod-validated declarative `WidgetSpec` JSON is rendered (never arbitrary JSX).
- Pinning is explicit: chat responses render a preview `WidgetCard` inside the thread and never silently overwrite or clutter the active page until the user clicks **Pin to page**.
- Mobile-first (`390px` baseline): `SelectablePill` strip scrolls strictly within its own container (zero page-level horizontal overflow); mobile assistant `Sheet` opens full-screen (`100dvh`) with a single close button; desktop docked panel width fixed at `380px`.
- Follow [docs/ui/rules.md](../../ui/rules.md) and ADR-078 (layout-only `className` on `@manovaspace/ui`).
- Covers `F-buildup.dashboards.001` (custom pages & pinning) and `F-buildup.agent.001` (CopilotKit orchestration & `WidgetSpec` rendering).

## Acceptance

- Given a manager opens `/workspace/pages/[slug]` at `390px`, When multiple custom pages exist, Then a horizontal `SelectablePill` page switcher strip lets them switch pages with zero document horizontal overflow.
- Given a manager opens the assistant on mobile (`390px`), When they tap `دستیار`, Then CopilotKit opens full-screen (`100dvh`) with a single close button displaying Domain Pack starter prompt chips.
- Given a manager opens the assistant on desktop (`1440px`), When toggled on, Then CopilotKit renders in a `380px` docked side panel beside the page grid.
- Given a manager submits a valid analytical prompt, When the agent runs, Then step-by-step tool status chips appear, followed by a preview `WidgetCard` inside chat containing provenance and an explicit **Pin to page** button.
- Given a manager clicks **Pin to page** and refreshes the browser, When `/workspace/pages/[slug]` reloads, Then the pinned widget renders from Postgres without re-running the LLM.
- Given a manager asks for a write/mutating action or an undeclared capability, When the agent responds, Then a read-only refusal callout (`Alert`) is shown listing supported read-only capabilities with zero mutating calls issued.

## Screens

- Target: Adaptive shell (`MobileBottomTabBar` / `NavRail` + `ShellHeader`), `SelectablePill` (`@manovaspace/ui/experimental`) mobile switcher strip, `Sheet` (full-screen `100dvh` on mobile with `showCloseButton={false}`) / `380px` docked panel (desktop), uniform `WidgetCard` (`Card`, `Badge`, `Button`, `Alert`, `Skeleton`, `EmptyState`), and starter/tool status chips. Approved 2026-12-31 in [docs/ui/decisions.md](../../ui/decisions.md) (updated to full-screen on mobile 2026-12-31).

## Open questions

- Final Fryto endpoint mappings once SPA network inspection is captured (`OQ-sources.1`).
