---
id: UF-F-buildup.shell.001
module: shell
personas: [visitor, business-manager]
devices: [phone, desktop]
routes: ["/", "/en"]
permissions: []
entitlement: none
status: approved
---

# App shell & landing

## Job

As a visitor or prospective business manager opening Buildup, I want to immediately understand what Buildup does, trust that it is strictly read-only, preview a compact sample insight card, and reach the manager sign-in in one tap from mobile or desktop in Persian (RTL) or English (LTR).

## Entry points

- Direct visit to `https://buildup.demo.manova.space/` (`fa`, RTL) or `https://buildup.demo.manova.space/en` (`en`, LTR).
- Header brand link from any public or workspace sub-route.

## Steps

1. Visitor opens `/` (or `/en`). They see the sticky minimal header (`brand` link, `LocaleSwitcher`, `ThemeSwitcher` toggle) with zero horizontal overflow starting at `390px`.
2. Above the fold on mobile (`390px`), the visitor sees a **read-only trust badge**, a concise **product headline & value proposition**, and a **full-width primary CTA** linking to `/login` (or `/en/login`, or directly to `/workspace` when an active session exists).
3. Below the hero, the visitor sees a **compact read-only sample preview card** illustrating a tokenized KPI/chart snapshot stamped as sample/read-only (static showcase data, zero live upstream calls).
4. Below the preview, the visitor sees **3 concise trust cards** highlighting Buildup's core guarantees: strictly read-only access (`mutating: false`), deterministic backend calculations with provenance (`live` / `snapshot` + `asOf`), and Domain Pack transparency.
5. Visitor taps the primary CTA to continue to [`UF-F-buildup.auth.001`](../auth/login.md) (`/login`).
6. Visitor navigates to an unknown path (e.g. `/missing`). They see the localized Not Found view with a primary action returning to `/`.

## States

- Loading: Instant SSR render; no unstyled flash thanks to `OrbitTokensHead`.
- Empty: N/A (static landing showcase and sample preview card).
- Error: Localized error boundary (`apps/web/src/app/[locale]/error.tsx`) with retry action; global fallback (`apps/web/src/app/global-error.tsx`) in Persian RTL.

## Rules

- Mobile-first (`390px` baseline) scaling cleanly to `768px` (two-column hero/preview composition as space permits) and `1440px` (balanced wide hero + side-by-side sample preview card, 3-column trust cards).
- Primary CTA is full-width on phone (`390px`) and positioned above the fold.
- Sample preview card is strictly static and clearly labeled read-only/sample; never fetch protected workspace APIs or expose live Fryto data on public routes.
- Keep default `#2563eb` brand seed in `apps/web/public/brand.tokens.json` until `OQ-brand.1` is revised by the owner.
- Follow [docs/ui/rules.md](../../ui/rules.md) (`fa` RTL default, `en` LTR, `Vazirmatn`, `dir="ltr"` for technical/host identifiers, layout-only `className` on `@manovaspace/ui`).
- Keep all copy in `apps/web/messages/fa.json` and `apps/web/messages/en.json`.

## Acceptance

- Given a visitor opens `/`, When the page loads, Then the document has `lang="fa"`, `dir="rtl"`, HTTP 200, and displays the trust badge, headline, full-width primary CTA above the fold on `390px`, compact sample preview card, and 3 trust cards.
- Given a visitor opens `/en`, When the page loads, Then the document has `lang="en"`, `dir="ltr"`, HTTP 200, and renders the full landing page in English.
- Given a visitor taps the primary CTA, When navigating from `/`, Then they land on `/login` (or `/en/login` from `/en`).
- Given a visitor opens an unknown path, When Next.js resolves the route, Then the localized Not Found screen renders with a working link back to `/`.
- Given viewports of `390`, `768`, and `1440` px, When the page renders, Then there is zero horizontal overflow in both light and dark themes.

## Screens

- Target: Real product landing page composed from `@manovaspace/ui` primitives (`Badge`, `Button`, `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `Stat`, `Alert`), approved 2026-12-31 in [docs/ui/decisions.md](../../ui/decisions.md).

## Open questions

- None for MVP (`OQ-product.1` resolved by `DEC-product.1` and owner landing decision recorded 2026-12-31 in [docs/ui/decisions.md](../../ui/decisions.md); final brand color/logo/copy polish tracked in `OQ-brand.1`).
