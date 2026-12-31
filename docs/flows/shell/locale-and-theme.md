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

- Hamburger menu drawer (`SiteShell` on public routes; `WorkspaceShell` on `< lg` mobile and tablet viewports).
- Desktop `NavRail` footer (`WorkspaceShell` on `lg+` viewports).

## Steps

1. User opens the hamburger menu (`Bars3Icon`) from the header (or looks at the desktop `NavRail` footer inside `/workspace`).
2. User selects `English` or `فارسی` in the Language `SegmentedControl`. The router navigates preserving the current path and query string, switching `html[lang]`, `html[dir]`, and translated copy.
3. User selects `System`, `Light`, or `Dark` in the Appearance `SegmentedControl`. `ThemeProvider` updates `.dark` on `<html>`, persists preference in `localStorage` (`orbit-theme`), and `ThemeColorSync` updates `<meta name="theme-color">`.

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

- Hamburger menu drawer (`Sheet` with `side="start"`) and desktop `NavRail` footer containing `MenuPreferences` composed from `@manovaspace/ui` `SegmentedControl`.

## Open questions

- None.
