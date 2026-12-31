# UF-F-buildup.assistant.002 — MCP Servers & Connections Dialog

- **Status:** Approved
- **Module:** `assistant`
- **Routes:** `/workspace`, `/workspace/agent`, `/workspace/assistant` (opened from workspace sidebar footer)
- **Locales:** `fa` (default RTL), `en` (LTR)

## Goal

Allow each authenticated user to register, connect, inspect discovered tools on, disconnect, and delete per-user MCP servers (and view global MCP servers) directly from the workspace UI, using the existing `/api/mcp/*` endpoints.

## UI States

- **Loading:** Shows a centered spinner and label while `GET /api/mcp/servers` and `GET /api/mcp/connections` resolve.
- **Empty:** Shows an `EmptyState` prompting the user to add a streamable HTTP MCP server when no servers are visible.
- **Error:** Shows a destructive `Alert` with retry on load failure, or an inline destructive `Alert` when create/connect/disconnect/delete fails.
- **Success / Connected:** Lists visible servers with `scope` and status badges (`connected`, `disconnected`, `error`), discovered tool names, masked token hint (never raw tokens), connect form with optional Bearer token password input, disconnect button, and delete button for `scope: "user"` servers.

## Security Rules

- Bearer tokens are sent only over `POST /api/mcp/servers/:id/connect`, cleared from React state immediately after submission, and displayed only as masked hints returned by the API.
- Only `scope: "user"` servers expose the delete button.
