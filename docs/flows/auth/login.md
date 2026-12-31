---
id: UF-F-buildup.auth.001
module: auth
personas: [business-manager]
devices: [phone, desktop]
routes: [/login, /en/login]
permissions: []
entitlement: none
status: draft
---

# Manager Login & Session

## Job

As a business manager, I want to sign in to Buildup with my demo manager account so I can access my read-only workspace, connected source insights, and saved custom pages.

## Entry points

- Direct visit to `/login` or `/en/login`.
- Redirect from any protected `/workspace/*` route when no valid session cookie exists.

## Steps

1. User opens `/login` (Persian RTL) or `/en/login` (English LTR) and sees the Buildup brand header, email input, password input, and sign-in button.
2. User enters credentials and submits (`POST /api/auth/login`).
3. On success, the API sets an HTTP-only server-side session cookie (persisted in Postgres `user_sessions`) and navigates the user to `/workspace` (or `/en/workspace`).
4. User can sign out from the header account menu (`POST /api/auth/logout`), which deletes the session row and redirects to `/login`.

## States

- Loading: Submit button shows loading indicator and inputs are disabled while the login request is in flight.
- Empty: Submitting empty email or password highlights inline validation errors without calling the API.
- Error: Invalid credentials display a clear inline error alert without revealing whether email or password was wrong. Network/server errors show a retryable error message.

## Rules

- Sessions are opaque random tokens stored server-side in Postgres (`user_sessions`), never JWTs in `localStorage`.
- Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` over HTTPS.
- Follow [docs/ui/rules.md](../../ui/rules.md) (`fa` RTL default, `en` LTR, `Vazirmatn`, layout-only `className` on `@manovaspace/ui`).

## Acceptance

- Given an unauthenticated visitor opens `/workspace`, When the session check fails, Then they are redirected to `/login`.
- Given valid seeded demo manager credentials are submitted, When `POST /api/auth/login` succeeds, Then the session is stored in Postgres and `/workspace` loads.
- Given invalid credentials are submitted, When `POST /api/auth/login` returns `401`, Then an inline localized error alert is shown.

## Screens

- Target: Minimal centered `@manovaspace/ui` `Card` form with `Field`, `Input`, `Button`, `Alert`, plus header `LocaleSwitcher` and `ThemeSwitcher`.

## Open questions

- None for MVP (production SSO / `orbit-auth` tracked in `OQ-auth.1`).
