# UI & Product Decisions Log

Append-only log of owner product and UI answers. Never delete prior entries; add a superseding row if a decision changes.

| Date | Area | Decision | Source |
| --- | --- | --- | --- |
| 2026-12-31 | Workspace | Project lives at `/home/dev/Manova/buildup`. | Owner Q&A |
| 2026-12-31 | Domain & access | Host dev server publicly at `https://buildup.demo.manova.space` over HTTPS via Caddy with no IP/SSO gate while developing. | Owner Q&A |
| 2026-12-31 | Locale | Bilingual `fa` + `en` via `next-intl`, with `fa` (RTL) as the main/default locale. | Owner Q&A |
| 2026-12-31 | Stack | Standalone Next.js 16 + React 19 + `@manovaspace/ui` + `@manovaspace/tokens` (published npm versions; no `devtools`, `orbit-data`, or `pwa` yet). | Owner Q&A |
| 2026-12-31 | Specs | Scaffold PRD and user-flow documentation structure now with explicit placeholders pending product brief (`OQ-product.1`). | Owner Q&A |
| 2026-12-31 | Layout & responsiveness | Mobile-first (`390px` baseline) responsive design scaling cleanly to `768px` and `1440px` with no horizontal overflow. | Owner Q&A |
| 2026-12-31 | Landing (`/` · `/en`) | Keep `/` (`/en`) as a real product landing page with trust badge, headline, full-width primary CTA above the fold, compact read-only sample preview card, and 3 concise trust cards. Approves `UF-F-buildup.shell.001`. | Owner Q&A |
| 2026-12-31 | Brand seed | Keep default `#2563eb` brand seed in `apps/web/public/brand.tokens.json` for now (owner may revise later; final assets tracked in `OQ-brand.1`). | Owner Q&A |
| 2026-12-31 | Login (`/login`) | Centered single card (`max-w-sm`), `dir="ltr"` inputs inside RTL labels, show/hide password toggle, read-only trust line, and env-gated demo login helper (`NEXT_PUBLIC_DEMO_LOGIN_HINT`). Approves `UF-F-buildup.auth.001`. | Owner Q&A |
| 2026-12-31 | Workspace shell | Adaptive workspace shell: 4-tab `MobileBottomTabBar` (`نمای کلی`, `صفحات`, `دستیار`, `منبع`) on mobile (`390px`) scaling to `NavRail` + `ShellHeader` + toggleable `380px` docked Copilot side panel on desktop (`1440px`). | Owner Q&A |
| 2026-12-31 | Overview (`/workspace`) | Quiet provenance strip (expanded `Alert` when `snapshot`/`degraded`), 2×2 KPI grid on phone (4-col desktop), `240px` primary chart, ranked `BarList`, mobile row cards (`RowList` / `EntityMobileListBody`) switching to `EntityDataTable` on desktop. Uniform `WidgetCard` contract with `loading`/`empty`/`error`/`success` states and quiet `live`/`snapshot` + `asOf` provenance. Approves `UF-F-buildup.dashboards.001`. | Owner Q&A |
| 2026-12-31 | Custom pages & CopilotKit | `/workspace/pages/[slug]` + CopilotKit: `SelectablePill` page switcher strip on mobile, `90dvh` bottom `Sheet` on mobile / `380px` docked panel on desktop, preview `WidgetCard` inside chat with explicit "Pin to page" action, Domain Pack starter prompt chips, step-by-step tool status chips, and read-only refusal callout. Approves `UF-F-buildup.dashboards.003`. | Owner Q&A |
| 2026-12-31 | Source inspector | `/workspace/sources/[sourceId]`: dedicated full page on mobile (`منبع` tab) and quick slide-over `Sheet` on desktop via header status badge; 4 `Tabs`: Health, Sitemap, Capabilities (`mutating: false` badges), and Context Docs. Approves `UF-F-buildup.dashboards.002`. | Owner Q&A |
| 2026-12-31 | Copilot mobile sheet | Supersedes the `90dvh` mobile bottom sheet height in `UF-F-buildup.dashboards.003`: open the mobile assistant full-screen (`h-dvh`, `inset-0`, `gap-0`) with a single header close button (`showCloseButton={false}` on `SheetContent`). | Owner feedback |
