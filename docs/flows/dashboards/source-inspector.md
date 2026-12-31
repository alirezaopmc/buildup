---
id: UF-F-buildup.dashboards.002
module: dashboards
personas: [business-manager]
devices: [phone, desktop]
routes: ["/workspace/sources/[sourceId]", "/en/workspace/sources/[sourceId]"]
permissions: []
entitlement: none
status: approved
---

# Source & Domain Context Inspector

## Job

As a business manager or evaluator, I want to inspect the active source's live/snapshot health, mapped pages (sitemap), strictly read-only capabilities (`mutating: false`), and compact Domain Pack docs so I trust what the assistant knows and can verify it cannot modify my target business system.

## Entry points

- **Mobile (`390px`):** Tapping the **`منبع`** tab in `MobileBottomTabBar` navigates to the dedicated full page `/workspace/sources/[sourceId]` (or `/en/workspace/sources/[sourceId]`).
- **Desktop (`1440px`):** Clicking the active source status badge in `ShellHeader` opens the **quick slide-over `Sheet`** on the end edge; selecting the full-page link or `Sources` item in `NavRail` opens `/workspace/sources/[sourceId]`.

## Steps

1. User opens the Source Inspector (dedicated full page on mobile or direct route, quick slide-over `Sheet` on desktop).
2. The header summary displays source name, base URL (`dir="ltr"`), auth strategy label, `Read-Only` badge, manifest version (`dir="ltr"`), and current `live` / `snapshot_fallback` / `degraded` status badge.
3. User switches across the **4 `Tabs`**:
   - **Health:** Current `SourceStatus`, `dataMode` (`live` vs `snapshot`), last `asOf` timestamp, upstream probe summary, and a read-only refresh/reconnect action when allowed.
   - **Sitemap:** Structured list of mapped read-only target pages (`SiteMapGraph`), route patterns (`dir="ltr"`), labels, and backing endpoint families.
   - **Capabilities:** Every allowlisted query tool with explicit **`mutating: false` badge**, `capabilityId` (`dir="ltr"`), parameter summary, recommended widget type, and one-tap starter prompt handoff to CopilotKit ([`UF-F-buildup.dashboards.003`](custom-page-and-copilot.md)).
   - **Context Docs:** Topic selector listing Domain Pack markdown docs (`glossary`, `metrics`, page cheat-sheets) loaded lazily via `GET /api/sources/:id/docs/:topic` (progressive disclosure).
4. On mobile, switching tabs works cleanly with scrollable/compact `TabsList` and full-width stacked `RowList` cards with zero horizontal overflow.

## States

- Loading: Each tab panel renders `@manovaspace/ui` `Skeleton` rows while fetching `/api/sources/:id`, `/api/sources/:id/manifest`, or `/api/sources/:id/docs/:topic`.
- Empty: A Domain Pack with zero entries in Sitemap, Capabilities, or Context Docs renders `@manovaspace/ui` `EmptyState` for that tab.
- Error: Failed source/manifest/doc requests show an `@manovaspace/ui` `Alert` with a retry action inside the affected tab panel (never breaking the shell or other tabs).
- Success: Renders structured read-only metadata, sitemap entries, capability rows with `mutating: false` badges, and clean localized markdown docs.

## Rules

- **Dual presentation:** Dedicated full page on mobile (`منبع` tab → `/workspace/sources/[sourceId]`) and quick slide-over `Sheet` on desktop triggered from the `ShellHeader` source status badge (with direct URL support on desktop too).
- Exactly 4 `Tabs`: **Health**, **Sitemap**, **Capabilities**, and **Context Docs**.
- Every capability row must display a visible **`mutating: false`** read-only badge.
- Never expose secrets, passwords, API keys, tokens, or raw session cookies in API responses or UI.
- Technical identifiers (base URL, route patterns, `capabilityId`, `manifestVersion`, `mutating: false`) render with `dir="ltr"` per [docs/ui/rules.md](../../ui/rules.md).
- Mobile-first (`390px` baseline) scaling cleanly to `768px` and `1440px` with zero horizontal overflow; layout-only `className` on `@manovaspace/ui` (ADR-078).
- Covers `F-buildup.dashboards.002` and surfaces `F-buildup.sources.001` metadata.

## Acceptance

- Given a manager on mobile (`390px`) taps the `منبع` tab in `MobileBottomTabBar`, When navigation completes, Then `/workspace/sources/[sourceId]` opens as a dedicated full page with all 4 tabs (`Health`, `Sitemap`, `Capabilities`, `Context Docs`) and zero horizontal overflow.
- Given a manager on desktop (`1440px`) clicks the source status badge in `ShellHeader`, When the badge action fires, Then a slide-over `Sheet` opens with the same 4 tabs without losing their active workspace page state.
- Given the `Capabilities` tab is active, When the manifest loads, Then every listed capability explicitly renders a `mutating: false` badge and `capabilityId` in `dir="ltr"`, with zero secrets present anywhere in the DOM/payload.
- Given the `Context Docs` tab is active and a topic is selected, When `GET /api/sources/:id/docs/:topic` responds, Then the markdown doc renders cleanly in the active locale/direction.

## Screens

- Target: Dedicated full page (`DetailPage` / `Card` layout) on mobile (`390px`) and slide-over `Sheet` on desktop (`1440px`), composed with `@manovaspace/ui` `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent`, `Badge`, `RowList`, `Alert`, `Skeleton`, and `EmptyState`. Approved 2026-12-31 in [docs/ui/decisions.md](../../ui/decisions.md).

## Open questions

- None for MVP (live Fryto endpoint details tracked in `OQ-sources.1`).
