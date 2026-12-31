---
id: UF-F-buildup.shell.002
module: shell
personas: [visitor]
devices: [phone, desktop]
routes: ["/", "/en"]
permissions: []
entitlement: none
status: implemented
---

# Locale & theme switching

## Job

As a user, I want to switch between Persian (RTL) and English (LTR) and toggle light/dark mode so the app matches my language and visual preference.

## Entry points

- `LocaleSwitcher` button in the header.
- `ThemeSwitcher` toggle button in the header.

## Steps

1. User clicks `English` on `/` (`fa`). The router navigates to `/en` preserving the current path, switching `html[lang="en"]`, `html[dir="ltr"]`, and translated copy.
2. User clicks `فارسی` on `/en`. The router navigates back to `/` preserving the current path, switching `html[lang="fa"]` and `html[dir="rtl"]`.
3. User clicks the theme toggle button. `ThemeProvider` toggles `.dark` on `<html>`, persists preference in `localStorage` (`orbit-theme`), and `ThemeColorSync` updates `<meta name="theme-color">`.

## States

- Loading: Theme button shows a neutral placeholder until client mount to prevent hydration mismatch.

## Rules

- Follow [docs/ui/rules.md](../../ui/rules.md).
- Default locale is `fa` (`localePrefix: "as-needed"`).
- Default theme is `system`.

## Acceptance

- Given the user is on `/`, When they click `English`, Then the URL updates to `/en` and `dir` becomes `ltr`.
- Given the user is on `/en`, When they click `فارسی`, Then the URL updates to `/` and `dir` becomes `rtl`.
- Given the user toggles appearance, When the page reloads, Then the chosen light/dark mode persists without a broken hydration warning.

## Screens

- Header controls using `@manovaspace/ui` `Button` (`LocaleSwitcher`) and `ThemeSwitcher` (`variant="toggle"`).

## Open questions

- None.
