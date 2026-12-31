---
id: UF-F-buildup.shell.001
module: shell
personas: [visitor]
devices: [phone, desktop]
routes: ["/", "/en"]
permissions: []
entitlement: none
status: implemented
---

# App shell & landing

## Job

As a visitor opening Buildup, I want to immediately confirm the app loads cleanly in my primary language (Persian, RTL) with responsive layout and clear product status.

## Entry points

- Direct visit to `https://buildup.demo.manova.space/` (`fa`, RTL) or `https://buildup.demo.manova.space/en` (`en`, LTR).
- Header brand link from any sub-route.

## Steps

1. Visitor opens `/`. They see the sticky header (brand name, locale switcher, theme toggle), main placeholder overview cards, pending product-brief alert, and footer — rendered in Persian (`lang="fa"`, `dir="rtl"`) with `Vazirmatn`.
2. Visitor navigates to an unknown path (e.g. `/missing`). They see the localized Not Found view with a primary action returning to `/`.

## States

- Error: Localized error boundary (`apps/web/src/app/[locale]/error.tsx`) with retry action; global fallback (`apps/web/src/app/global-error.tsx`) in Persian RTL.
- Empty: N/A (static shell cards).
- Loading: Instant SSR render; no unstyled flash thanks to `OrbitTokensHead`.

## Rules

- Follow [docs/ui/rules.md](../../ui/rules.md).
- Keep all copy in `apps/web/messages/fa.json` and `apps/web/messages/en.json`.
- Zero look overrides on `@manovaspace/ui` components.

## Acceptance

- Given a visitor opens `/`, When the page loads, Then the document has `lang="fa"`, `dir="rtl"`, and returns HTTP 200.
- Given a visitor opens `/en`, When the page loads, Then the document has `lang="en"`, `dir="ltr"`, and returns HTTP 200.
- Given a visitor opens an unknown path, When Next.js resolves the route, Then the localized Not Found screen renders with a working link back to `/`.
- Given viewports of `390`, `768`, and `1440` px, When the page renders, Then there is no horizontal overflow.

## Screens

- Composed from `@manovaspace/ui` primitives (`Badge`, `Alert`, `Card`, `Button`).

## Open questions

- Replace placeholder overview content with approved landing/home screen once `OQ-product.1` is answered.
