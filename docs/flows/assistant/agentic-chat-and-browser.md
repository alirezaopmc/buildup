# UF-F-buildup.assistant.001 — Agentic Assistant Chat & Interrupts

- **Status:** Approved
- **Module:** `assistant`
- **Routes:** `/workspace/agent`, `/en/workspace/agent` (legacy `/workspace/assistant` and `/workspace/assistant/[threadId]` redirect to `/workspace/agent`)
- **Locales:** `fa` (default RTL), `en` (LTR)

## Goal

Provide a single, unified, distraction-free full-height chat UI backed exclusively by the real LangGraph agent (`POST /api/conversations/:id/runs` + durable SSE `GET /api/runs/:id/events`). Legacy mock Copilot routes and the live browser viewer UI have been removed.

## Layout & States

- **Two-pane full-height layout:** Collapsible conversation history rail (desktop sidebar + mobile `Sheet`) with delete confirmation (`ConfirmDialog`), plus a centered single-column chat pane with slim header (conversation title, run status badge, LLM model shortcut to `/workspace/settings`).
- **Empty / Welcome state:** Shows an inline warning `Alert` linking to `/workspace/settings` when the user's LLM provider is not yet configured, plus 4 clickable starter prompt cards.
- **Loading:** Skeleton rows for conversation history and message history; spinner indicators for active reasoning and streaming tool steps.
- **Tool activity** shows one compact row for the latest call. A new call replaces the previous one, and its status updates in place. Saved conversations show only the last recorded call and retain all message text.
- **Interrupts:** Inline `InterruptCard` renders questions, choices, forms, approvals, and zero-LLM secure credential/OTP inputs directly in the conversation stream.
- **Created Outputs:** Inline action buttons open newly registered sources (`/workspace/sources/:id`) and generated output pages (`/workspace/pages/:slug`) and refresh `WorkspaceContext`.
- **Error & Cancel:** Destructive alerts with retry actions for network/stream failures and a Stop button in the bottom composer while a run is active.
