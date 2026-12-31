---
title: Information Architecture
description: Surfaces, routes, API endpoints, navigation, and visibility rules for Buildup.
type: architecture
status: active
---

# Information Architecture

Routes follow `next-intl` `[locale]` routing with `localePrefix: "as-needed"` and **`fa` (RTL) as the default locale** (`/` serves `fa`, `/en` serves `en`). See [docs/architecture.md](../architecture.md) for system design.

## Web surfaces & routes (`apps/web`)

| Surface | Route (`fa` / `en`) | Visibility | Feature ID | Flow spec |
| --- | --- | --- | --- | --- |
| Landing | `/` · `/en` | Public | `F-buildup.shell.001` | [UF-F-buildup.shell.001](../flows/shell/landing.md) |
| Manager login | `/login` · `/en/login` | Public | `F-buildup.auth.001` | Flow TBD |
| Workspace overview (default Fryto page) | `/workspace` · `/en/workspace` | Manager session | `F-buildup.dashboards.001` | Flow TBD |
| Custom manager page | `/workspace/pages/[slug]` · `/en/workspace/pages/[slug]` | Manager session | `F-buildup.dashboards.001` | Flow TBD |
| Sources & Domain Context view (or drawer) | `/workspace/sources/[sourceId]` · `/en/workspace/sources/[sourceId]` | Manager session | `F-buildup.dashboards.002` | Flow TBD |
| Not found | fallback | Public | `F-buildup.shell.001` | [UF-F-buildup.shell.001](../flows/shell/landing.md) |

## API surfaces (`apps/api`, `127.0.0.1:10076`)

| Method & Path | Response / Purpose | Visibility | Feature ID |
| --- | --- | --- | --- |
| `GET /api` | `ApiInfoResponse` (`@buildup/shared`) | Public / internal | `F-buildup.api.001` |
| `GET /api/health` | `HealthResponse` (`@buildup/shared`, incl. DB check once wired) | Public / internal | `F-buildup.api.001` |
| `POST /api/auth/login` | Verify demo manager credentials, issue HTTP-only session cookie | Public | `F-buildup.auth.001` |
| `POST /api/auth/logout` | Invalidate current session | Session | `F-buildup.auth.001` |
| `GET /api/auth/me` | Return current manager profile | Session | `F-buildup.auth.001` |
| `GET /api/sources` · `GET /api/sources/:id` | List sources and `live` / `snapshot` / `degraded` status | Session | `F-buildup.sources.001` |
| `GET /api/sources/:id/manifest` | Return active deterministic `SourceManifest` | Session | `F-buildup.sources.001` |
| `GET /api/sources/:id/docs/:topic` | Return Domain Pack markdown doc for inspector UI | Session | `F-buildup.sources.001` |
| `POST /api/sources/:id/capabilities/:capId/query` | Execute allowlisted read-only capability (live or snapshot fallback) | Session | `F-buildup.sources.002` |
| `POST /api/agent/run` | Run OpenAI-compatible agent turn returning insight + Zod-validated `WidgetSpec` (SSE/JSON) | Session | `F-buildup.agent.001` |
| `GET /api/pages` · `POST /api/pages` · `GET /api/pages/:id` · `DELETE /api/pages/:id` | Manage pre-built and custom dashboard pages | Session | `F-buildup.dashboards.001` |
| `POST /api/pages/:id/widgets` · `PATCH /api/pages/:id/widgets/:wid` · `DELETE /api/pages/:id/widgets/:wid` | Pin, update/reposition, or remove declarative widgets | Session | `F-buildup.dashboards.001` |

## Navigation chrome

- **Public pages:** Brand mark/link (`/`), `LocaleSwitcher` (`fa` ↔ `en`), `ThemeSwitcher` (`variant="toggle"`).
- **Authenticated workspace:** Manova Adaptive Shell (`NavRail` + `ShellHeader` on desktop, `NavMobileSheet` on mobile):
  - Navigation items: Overview, custom pinned pages (+ New Page), Sources / Domain Context.
  - Header controls: Active source health badge (`Live` / `Snapshot`), Domain Context inspector trigger, CopilotKit assistant toggle, `LocaleSwitcher`, `ThemeSwitcher`, manager menu (Logout).
- **Docked / slide-over CopilotKit panel:** Always accessible from workspace pages to generate, refine, and pin widgets onto the active page.
