---
title: Information Architecture
description: Surfaces, routes, navigation, and visibility rules for Buildup.
type: architecture
status: draft
---

# Information Architecture

Routes follow `next-intl` `[locale]` routing with `localePrefix: "as-needed"` and **`fa` (RTL) as the default locale** (`/` serves `fa`, `/en` serves `en`).

## Web surfaces & routes (`apps/web`)

| Surface | Route (`fa` / `en`) | Visibility | Feature ID | Flow spec |
| --- | --- | --- | --- | --- |
| Landing | `/` · `/en` | Public | `F-buildup.shell.001` | [UF-F-buildup.shell.001](../flows/shell/landing.md) |
| Not found | fallback | Public | `F-buildup.shell.001` | [UF-F-buildup.shell.001](../flows/shell/landing.md) |
| _TBD — core route_ | _TBD_ | _TBD_ | `F-buildup.<module>.001` | _TBD_ |

## API surfaces (`apps/api`, `127.0.0.1:10076`)

| Method & Path | Response contract | Visibility | Feature ID |
| --- | --- | --- | --- |
| `GET /api` | `ApiInfoResponse` (`@buildup/shared`) | Local / internal dev | `F-buildup.api.001` |
| `GET /api/health` | `HealthResponse` (`@buildup/shared`) | Local / internal dev | `F-buildup.api.001` |

## Navigation chrome

- **Header:** Brand mark/link (`/`), `LocaleSwitcher` (`fa` ↔ `en`), `ThemeSwitcher` (`variant="toggle"`).
- **Primary navigation:** _TBD — expand to Manova Adaptive Shell (`NavRail` + `ShellHeader` on desktop, `NavMobileSheet` on mobile) once product modules are defined (`OQ-product.1`)._
- **Footer:** Attribution and current dev host label.
