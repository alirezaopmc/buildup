---
id: UF-F-buildup.assistant.001
module: assistant
personas: [business-manager]
devices: [phone, desktop]
routes: ["/workspace/assistant", "/en/workspace/assistant"]
permissions: []
entitlement: none
status: approved
---

# Agentic Chat, Human Interrupts & Live Browser Viewer

## Job

As a business manager, I want to hold durable, streaming conversations with the autonomous analytics assistant, respond safely to approval or secret credential/OTP prompts, and watch or temporarily take over a live browser session when an external site needs my intervention.

## Entry points

- Desktop sidebar navigation → **Agentic Assistant** / **دستیار هوشمند** (`/workspace/assistant`).
- Mobile bottom tab bar → **Assistant** / **دستیار** (`/workspace/assistant`).
- Mobile pages switcher sheet → **Agentic Assistant** / **دستیار هوشمند** (`/workspace/assistant`).

## Steps

1. User opens `/workspace/assistant`. The app loads existing conversations via `GET /api/conversations` and selects the most recent conversation (or presents an empty state to start a new one).
2. Selecting a conversation loads durable messages via `GET /api/conversations/:id/messages`. If `activeRunId` is present, the view fetches `GET /api/runs/:id`, loads interrupts via `GET /api/runs/:id/interrupts`, and opens the SSE stream.
3. User clicks **New conversation** (`POST /api/conversations`) or sends a prompt directly (`POST /api/conversations/:id/runs`). The UI connects to `GET /api/runs/:id/events?afterSequence=<lastSequence>` using cookie authentication (`credentials: "include"`), deduplicating events by `sequence` and reconnecting with the last seen sequence if the stream drops while the run is active.
4. While the run executes, the UI displays live streamed assistant text deltas, tool call activity badges, run status badge, and a **Cancel run** button (`POST /api/runs/:id/cancel`).
5. When the run pauses for human input (`interrupt.created` / `run.paused`), pending interrupt cards appear inline:
   - `question`, `approval` (Approve / Reject), `choice`, `form`, `browser_takeover`, and `browser_resume` submit via `POST /api/interrupts/:id/respond`.
   - `credential` and `otp` render masked password inputs (`type="password"`, `dir="ltr"`) and submit **exclusively** via `POST /api/interrupts/:id/secret-response` so secrets never enter chat messages, LLM context, or AG-UI events.
   - Any pending interrupt can be cancelled via `POST /api/interrupts/:id/cancel`.
6. User toggles the **Live Browser Viewer** panel:
   - If no session exists, user can optionally enter a start URL (`dir="ltr"`) and click **Open Browser Session** (`POST /api/conversations/:id/browser-sessions`).
   - With an active session, the viewer requests a short-lived ticket (`POST /api/browser-sessions/:id/viewer-ticket`) and connects via WebSocket to `${gatewayWsUrl}?sessionId=...&ticket=...`.
   - Live base64 frames render with the current URL, page title, connection status badge, and control-owner badge (`Agent controlling` vs `You have control — Agent paused`).
   - Clicking **Take control** (`POST /api/browser-sessions/:id/control/acquire`) pauses agent commands, lets the user click directly on the scaled frame (`mouse_click`), type text (`key_type`), and press Enter (`key_press`).
   - Clicking **Return control** (`POST /api/browser-sessions/:id/control/release`) hands the lease back to the agent and displays a re-inspection notice.
   - Disconnecting or hiding the viewer only closes the WebSocket; **Close session** (`POST /api/browser-sessions/:id/close`) explicitly terminates the remote browser session.

## States

- Loading: Skeletons/spinners while loading conversations, message history, run details, interrupts, viewer ticket, or waiting for the first browser frame.
- Empty: Friendly empty state when there are no conversations yet, when a conversation has no messages yet, or when no browser session is open.
- Error: Destructive `Alert` with retry or reconnect actions for failed API requests, SSE stream interruptions, interrupt submission errors, secret validation failures, or viewer WebSocket errors.
- Success: Streaming message completion, tool completion badges, resolved interrupt confirmation, `authentication_success` secret outcome alert, and active connected browser frame with lease transfer feedback.

## Rules

- Security: `credential` and `otp` values MUST use `type="password"` with `dir="ltr"`, MUST submit exclusively to `POST /api/interrupts/:id/secret-response`, MUST clear from local state immediately after submit, and MUST never be sent in chat messages or logged.
- Stream durability: All SSE events use `credentials: "include"`, deduplicate by `sequence`, and resume from `afterSequence` on reconnect.
- Browser viewer isolation: Closing or hiding the viewer panel disconnects only the WebSocket and never auto-closes the browser session.
- Lease safety: Mouse and keyboard input controls are enabled only when `controlOwner === "user"`, and every forwarded input carries the latest `leaseVersion`.
- Follow [docs/ui/rules.md](../../ui/rules.md) (`fa` RTL default, `en` LTR, `Vazirmatn`, layout-only `className` on `@manovaspace/ui`).

## Acceptance

- Given a signed-in user opens `/workspace/assistant`, When the page reloads during or after a run, Then durable conversations and message history are restored from the API.
- Given an active run emits AG-UI events, When the SSE connection drops and reconnects, Then it passes the last seen `sequence` as `afterSequence` and does not duplicate already-rendered events.
- Given a `credential` or `otp` interrupt is pending, When the user submits the masked form, Then the request hits `POST /api/interrupts/:id/secret-response`, clears local input state, and never appends the secret to chat messages.
- Given a browser session is active, When the viewer opens, Then it requests a ticket, connects to the WebSocket gateway, and renders live base64 frames with URL, title, connection status, and control-owner badges.
- Given the user clicks **Take control**, When `controlOwner` becomes `"user"`, Then clicking the frame sends scaled `mouse_click` messages and the input bar sends `key_type` and `key_press` messages with the current `leaseVersion`.
- Given the user clicks **Return control**, When control returns to the agent, Then the UI displays a re-inspection notice.
- Given the user hides or leaves the viewer, When the WebSocket closes, Then the backend browser session stays open until the user explicitly clicks **Close session**.

## Screens

- Target: Dedicated route `/workspace/assistant` (`apps/web/src/app/[locale]/workspace/assistant/page.tsx`) rendering `AgenticChatView`, `InterruptCard`, and `LiveBrowserViewer` composed from `@manovaspace/ui` primitives and icons. Approved per task spec (2026-12-31).

## Open questions

- None for Phase 5 MVP.
