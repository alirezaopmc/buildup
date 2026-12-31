# UI & Product Decisions Log

Append-only log of owner product and UI answers. Never delete prior entries; add a superseding row if a decision changes.

| Date | Area | Decision | Source |
| --- | --- | --- | --- |
| 2026-12-31 | Workspace | Project lives at `/home/dev/Manova/buildup`. | Owner Q&A |
| 2026-12-31 | Domain & access | Host dev server publicly at `https://buildup.demo.manova.space` over HTTPS via Caddy with no IP/SSO gate while developing. | Owner Q&A |
| 2026-12-31 | Locale | Bilingual `fa` + `en` via `next-intl`, with `fa` (RTL) as the main/default locale. | Owner Q&A |
| 2026-12-31 | Stack | Standalone Next.js 16 + React 19 + `@manovaspace/ui` + `@manovaspace/tokens` (published npm versions; no `devtools`, `orbit-data`, or `pwa` yet). | Owner Q&A |
| 2026-12-31 | Specs | Scaffold PRD and user-flow documentation structure now with explicit placeholders pending product brief (`OQ-product.1`). | Owner Q&A |
