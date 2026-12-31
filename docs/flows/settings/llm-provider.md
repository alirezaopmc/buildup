---
id: UF-F-buildup.settings.001
module: settings
personas: [business-manager]
devices: [phone, desktop]
routes: ["/workspace/settings", "/en/workspace/settings", "/workspace", "/en/workspace"]
permissions: []
entitlement: none
status: approved
---

# Per-User LLM Provider Settings

## Job

As a business manager, I want to configure my own OpenAI-compatible LLM provider (base URL, API key, and model) from inside the workspace so the analytics assistant uses my chosen provider and model without exposing my saved secret.

## Entry points

- Dedicated settings page: **Settings** / **تنظیمات** in the workspace navigation rail and mobile drawer (`/workspace/settings`, `/en/workspace/settings`).
- Desktop sidebar footer button → **LLM Settings** / **تنظیمات مدل زبانی (LLM)** (opens quick dialog).
- Tablet (`640px`–`1023px`) and Mobile (`< 640px`) navigation drawer → **Settings** or **LLM Settings**.

## Steps

1. User opens the **LLM Settings** dialog from the workspace navigation menu.
2. The dialog calls `GET /api/llm-settings` and displays a loading spinner while fetching the user's current configuration summary.
3. Once loaded:
   - If not configured yet, an informative empty-state notice is shown with blank Base URL, API key, and Model ID fields.
   - If configured, a status badge indicates the provider is configured, Base URL and Model ID are prefilled, and the API key field stays **blank** while showing only the masked `apiKeyHint` (never the raw saved key).
4. User enters or updates the **Base URL** (`dir="ltr"`, placeholder `https://api.openai.com/v1`) and optionally enters an **API Key** (`dir="ltr"`, password input with show/hide toggle). Leaving the API key blank when a key is already saved preserves the existing server-side key.
5. User can click **Fetch Models** (`POST /api/llm-settings/discover-models` with `baseUrl`, `apiKey` if typed, or `useSavedKey: true` if blank with a saved key):
   - If authentication fails (`authValid === false`), a destructive alert explains the error and no model list is applied.
   - If `/models` is supported and returns models, a `Select` dropdown displays the discovered model IDs alongside a button to switch to manual model entry.
   - If `/models` is unavailable or returns an empty list (`requiresManualModel === true`), the form automatically switches to a manual **Model ID** input and displays an informative alert explaining that the model must be entered manually.
6. User clicks **Save** (`PUT /api/llm-settings`). On success, local saved state updates from the server response, the raw API key input is cleared, password visibility resets to hidden, and a success alert and toast confirm the change.
7. When a configuration exists, user can click **Remove** (`DELETE /api/llm-settings`) to delete the saved provider settings and reset all form fields.

## States

- Loading: Centered `Spinner` with localized loading text inside the dialog while `GET /api/llm-settings` is running; inline `Spinner` inside **Fetch Models**, **Save**, and **Remove** buttons while requests are in flight.
- Empty: Informative `Alert` when `configured === false` indicating no custom LLM provider is configured yet; manual Model ID input remains usable before or without model discovery.
- Error: Destructive `Alert` with retry action if initial load fails; destructive `Alert` for invalid credentials (`authValid === false`), discovery failures, validation errors, save errors, or remove errors.
- Success: Status `Badge` when configured, success `Alert` and toast after saving, toast after removing, and informative count notice after model discovery succeeds.

## Rules

- Security: Never display, return, log, or store raw saved API keys in browser storage or API responses. Only the server-provided masked `apiKeyHint` may be shown when `hasApiKey === true`.
- Clearing the raw key input immediately after a successful save prevents lingering secrets in DOM state.
- Base URL, API key, and Model ID inputs always use `dir="ltr"` inside locale-aligned labels (`rtl` in `fa`, `ltr` in `en`).
- Password visibility toggle provides localized `aria-label` and `aria-pressed` attributes and defaults to `type="password"`.
- Manual model ID entry is always reachable so providers without a standard `/models` endpoint remain supported.
- Follow [docs/ui/rules.md](../../ui/rules.md) (`fa` RTL default, `en` LTR, `Vazirmatn`, layout-only `className` on `@manovaspace/ui`).

## Acceptance

- Given a signed-in manager opens the LLM Settings dialog, When `GET /api/llm-settings` returns `hasApiKey: true`, Then only the masked `apiKeyHint` is displayed and the raw API key input is blank.
- Given a user leaves the API key input blank while a key is already saved, When they click **Fetch Models**, Then `useSavedKey: true` is sent without requiring re-entry of the key.
- Given `POST /api/llm-settings/discover-models` returns `authValid: false`, When the response arrives, Then a destructive `Alert` is shown.
- Given `POST /api/llm-settings/discover-models` returns `requiresManualModel: true`, When the response arrives, Then the form switches to manual Model ID input and shows an informative `Alert`.
- Given `POST /api/llm-settings/discover-models` returns one or more models, When the response arrives, Then a `Select` dropdown lists all model IDs and offers a toggle to enter a model manually.
- Given valid settings are submitted, When `PUT /api/llm-settings` succeeds, Then local state updates, the raw API key input clears, and success feedback is shown.
- Given settings are configured, When the user clicks **Remove** and `DELETE /api/llm-settings` succeeds, Then the form resets to its unconfigured state.
- Given mobile (`< 640px`), tablet (`640px`–`1023px`), or desktop (`>= 1024px`) viewports, When the user looks for LLM Settings, Then an accessible entry point opens the same dialog cleanly.

## Screens

- Target: Controlled `@manovaspace/ui` `Dialog` composed with `Field`, `FieldMessage`, `Label`, `Input`, `Select`, `Button`, `Alert`, `Badge`, `Spinner`, and `toast`, wired into `WorkspaceShell`. Approved per user request (2026-12-31).

## Open questions

- None for MVP.
