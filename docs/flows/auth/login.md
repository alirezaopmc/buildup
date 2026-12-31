---
id: UF-F-buildup.auth.001
module: auth
personas: [business-manager]
devices: [phone, desktop]
routes: ["/login", "/en/login"]
permissions: []
entitlement: none
status: approved
---

# Manager Login & Session

## Job

As a business manager, I want to sign in to Buildup cleanly on phone or desktop with my manager account (or demo credentials when enabled) so I can access my read-only workspace, connected source insights, and saved custom pages.

## Entry points

- Primary CTA from `/` or `/en` ([`UF-F-buildup.shell.001`](../shell/landing.md)).
- Direct visit to `/login` or `/en/login`.
- Redirect from any protected `/workspace/*` route when no valid session cookie exists.

## Steps

1. User opens `/login` (Persian RTL) or `/en/login` (English LTR). They see the minimal header (`brand` link back to `/`, `LocaleSwitcher`, `ThemeSwitcher`) and a single centered sign-in card (`max-w-sm`) with generous mobile-safe padding starting at `390px`.
2. Inside the card, the user sees the Buildup title/subtitle, email and password fields (**`dir="ltr"` inputs inside RTL-aligned labels** when locale is `fa`), a **show/hide password toggle** button inside/beside the password field, a full-width primary submit button, and a concise **read-only trust line** (reassuring the user Buildup never modifies target business apps).
3. **Demo login helper (env-gated):** When `NEXT_PUBLIC_DEMO_LOGIN_HINT` is enabled/truthy, a quiet helper block inside or immediately below the card displays the non-production demo hint and optionally fills the form via a one-tap action. When unset or disabled, no hint or shortcut renders.
4. User enters credentials and submits (`POST /api/auth/login`).
5. On success, the API sets an HTTP-only server-side session cookie (persisted in Postgres `user_sessions`) and navigates the user to `/workspace` (or `/en/workspace`).
6. User can sign out from the workspace header account menu (`POST /api/auth/logout`), which deletes the session row and redirects to `/login` (or `/en/login`).

## States

- Loading: Submit button shows loading indicator and inputs/toggle are disabled while `POST /api/auth/login` is in flight.
- Empty: Submitting empty email or password highlights inline localized field messages without calling the API.
- Error: Invalid credentials (`401`) display a clear inline `Alert` without revealing whether the email or password was wrong. Network/server errors show a retryable error `Alert`.
- Success: Smooth redirect to `/workspace` (or `/en/workspace`) with active session cookie set.

## Rules

- Mobile-first (`390px` baseline): centered single `Card` constrained to `max-w-sm`, scaling cleanly to `768px` and `1440px` without horizontal overflow.
- Email and password `<Input>` elements always use `dir="ltr"`, while their surrounding `<Field>` / `<Label>` text follows active locale direction (`rtl` in `fa`, `ltr` in `en`).
- Password visibility toggle must have localized `aria-label` and `aria-pressed` state, defaulting to hidden (`type="password"`).
- Demo login helper is strictly gated behind `NEXT_PUBLIC_DEMO_LOGIN_HINT`; never hardcode production credentials in client bundles.
- Sessions are opaque random tokens stored server-side in Postgres (`user_sessions`), never JWTs in `localStorage`.
- Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` over HTTPS.
- Follow [docs/ui/rules.md](../../ui/rules.md) (`fa` RTL default, `en` LTR, `Vazirmatn`, layout-only `className` on `@manovaspace/ui`).

## Acceptance

- Given an unauthenticated visitor opens `/workspace`, When the session check fails, Then they are redirected to `/login` (preserving locale for `/en/workspace` → `/en/login`).
- Given a Persian (`fa`) visitor opens `/login`, When the card renders, Then labels are RTL while email and password inputs use `dir="ltr"`, and the card width is capped at `max-w-sm` with zero overflow at `390`, `768`, and `1440` px.
- Given a user taps the show/hide password toggle, When toggled on/off, Then the input switches between `text` and `password` with accessible labels.
- Given `NEXT_PUBLIC_DEMO_LOGIN_HINT` is unset, When `/login` renders, Then no demo credential hint is rendered. Given it is set, When `/login` renders, Then the demo login helper is visible.
- Given valid seeded demo manager credentials are submitted, When `POST /api/auth/login` succeeds, Then the HTTP-only session is stored in Postgres and `/workspace` loads.
- Given invalid credentials are submitted, When `POST /api/auth/login` returns `401`, Then an inline localized error `Alert` is shown without leaking which field failed.

## Screens

- Target: Minimal centered `@manovaspace/ui` `Card` (`max-w-sm`) composed with `Field`, `Label`, `Input`, `FieldMessage`, `Button`, `Alert`, `Badge`/trust line, plus header `LocaleSwitcher` and `ThemeSwitcher`. Approved 2026-12-31 in [docs/ui/decisions.md](../../ui/decisions.md).

## Open questions

- None for MVP (production SSO / `orbit-auth` tracked in `OQ-auth.1`).
