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
| Pages index | `/workspace/pages` · `/en/workspace/pages` | Manager session | `F-buildup.dashboards.001` | [UF-F-buildup.dashboards.003](../flows/dashboards/custom-page-and-copilot.md) |
| Custom manager page | `/workspace/pages/[slug]` · `/en/workspace/pages/[slug]` | Manager session | `F-buildup.dashboards.001` | [UF-F-buildup.dashboards.003](../flows/dashboards/custom-page-and-copilot.md) |
| Assistant (new conversation) | `/workspace/assistant` · `/en/workspace/assistant` | Manager session | `F-buildup.agent.001` | [UF-F-buildup.dashboards.003](../flows/dashboards/custom-page-and-copilot.md) |
| Assistant conversation thread | `/workspace/assistant/[threadId]` · `/en/workspace/assistant/[threadId]` | Manager session | `F-buildup.agent.001` | [UF-F-buildup.dashboards.003](../flows/dashboards/custom-page-and-copilot.md) |
| Sources & Domain Context view (or drawer) | `/workspace/sources/[sourceId]` · `/en/workspace/sources/[sourceId]` | Manager session | `F-buildup.dashboards.002` | [UF-F-buildup.dashboards.002](../flows/dashboards/source-inspector.md) |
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
| `POST /api/agent/run` | Run OpenAI-compatible agent turn returning insight + Zod-validated `WidgetSpec`, persisted to thread | Session | `F-buildup.agent.001` |
| `GET /api/agent/threads` · `GET /api/agent/threads/:threadId` · `DELETE /api/agent/threads/:threadId` | List, retrieve, and delete persisted conversation threads scoped to the signed-in manager | Session | `F-buildup.agent.001` |
| `GET /api/pages` · `POST /api/pages` · `GET /api/pages/:id` · `DELETE /api/pages/:id` | Manage pre-built and custom dashboard pages | Session | `F-buildup.dashboards.001` |
| `POST /api/pages/:id/widgets` · `PATCH /api/pages/:id/widgets/:wid` · `DELETE /api/pages/:id/widgets/:wid` | Pin, update/reposition, or remove declarative widgets | Session | `F-buildup.dashboards.001` |

## Navigation chrome

- **Public pages:** Minimal sticky header with logical-start hamburger menu trigger and brand link (`/`). The slide-in menu drawer (`Sheet side="start"`) includes Home, a collapsible Manager Panel section (Sign in, Workspace), and footer Appearance + Language controls (`MenuPreferences`).
- **Authenticated workspace:** Adaptive shell with `@manovaspace/ui` `NavRail` on desktop (`lg+`), logical-start hamburger menu drawer (`Sheet side="start"`) on mobile & tablet (`< lg`), and `MobileBottomTabBar` on `< lg`:
  - Navigation items (shared across drawer and rail): Overview, collapsible Pages section (`All pages` at `/workspace/pages` + default/custom pinned pages with widget counts + New page action), collapsible Data Source section (Health, Sitemap, Capabilities, Docs subpages via `?tab=`), and collapsible Assistant section (`New conversation` at `/workspace/assistant` + recent persisted threads at `/workspace/assistant/[threadId]`).
  - Bottom tabs (`< lg`): all real routes — Overview (`/workspace`), Pages (`/workspace/pages`), Assistant (`/workspace/assistant`), and Source (`/workspace/sources/[sourceId]`).
  - Header controls: Hamburger trigger (`< lg`), page title, active source health badge (opens quick slide-over inspector with full-page link), and Copilot assistant toggle (`lg+`, hidden on `/workspace/assistant*`).
  - Footer (inside drawer and desktop rail): Appearance (`System` / `Light` / `Dark`), Language (`فارسی` / `English`), signed-in user summary, and Sign out.
- **Docked Copilot side panel (`lg+`):** Optional `380px` companion synced to `?thread=<id>` with a link to open the full conversation at `/workspace/assistant/[threadId]`.
- The [Pages routes](../flows/dashboards/custom-page-and-copilot.md) keep global workspace navigation chrome consistent (sidebar items, `+ New page`, mobile bottom tabs, and header assistant button), while opening the page canvas itself in viewing mode without inline starter prompts or a docked panel (page/widget management on the canvas requires Edit).
