# UF-F-buildup.assistant.002 — MCP Servers & Connections Dialog

- **Status:** Approved
- **Module:** `assistant`
- **Routes:** `/workspace`, `/workspace/agent`, `/workspace/assistant`, `/workspace/settings` (opened from workspace sidebar footer or settings card; supports `?mcp=1`, `?mcpOAuth=connected|error`, and `?connectMcp=<url>`)
- **Locales:** `fa` (default RTL), `en` (LTR)

## Goal

Allow each authenticated user to register, connect (via **OAuth 2.1 + PKCE** with RFC 9728 / Client ID Metadata Document discovery or optional static Bearer token), refresh discovered tools, disconnect (with best-effort OAuth revocation), and delete per-user MCP servers (and view global MCP servers) directly from the workspace UI. Connected MCP tools act as first-class, zero-browser data sources for the agent.

## User Flows

1. **OAuth 2.1 + PKCE (e.g. Falak MCP):**
   - User adds an MCP server URL (or arrives via `?connectMcp=<url>`) and clicks **Sign in with OAuth**.
   - API discovers RFC 9728 Protected Resource Metadata and RFC 8414 Authorization Server Metadata, stores a single-use encrypted PKCE `code_verifier` + `state` (10-minute TTL), and redirects to the authorization server using Buildup's Client ID Metadata Document (`/api/mcp/oauth/client-metadata`).
   - On callback (`/api/mcp/oauth/callback`), API atomically consumes `state`, exchanges the authorization code for tokens, encrypts access + refresh tokens in `mcp_credentials`, discovers tools, and redirects back to `/<locale>/workspace/settings?mcp=1&mcpOAuth=connected&server=<slug>`.
   - Expired access tokens are refreshed automatically before tool discovery and tool invocation.
2. **Static Bearer Token / Unauthenticated MCP:**
   - User optionally enters a Bearer token and clicks **Connect**; existing behavior is preserved.
   - If the server returns `401` and advertises OAuth metadata, the UI prompts the user to use **Sign in with OAuth**.

## UI States

- **Loading:** Shows a centered spinner and label while `GET /api/mcp/servers` and `GET /api/mcp/connections` resolve.
- **Empty:** Shows an `EmptyState` prompting the user to add a streamable HTTP MCP server when no servers are visible.
- **Error:** Shows a destructive `Alert` with retry on load failure, or an inline destructive `Alert` when create/connect/OAuth/disconnect/delete fails. Expired OAuth sessions offer a **Reconnect with OAuth** button.
- **Success / Connected:** Lists visible servers with `scope`, `authType` (`OAuth` / `Token`), and status badges (`connected`, `disconnected`, `error`), expandable discovered tools with descriptions, masked token hint (never raw tokens), **Refresh tools**, **Disconnect**, and **Delete** (for `scope: "user"` servers only).

## Security Rules

- Bearer tokens, OAuth access tokens, refresh tokens, and PKCE verifiers are encrypted at rest using `SECRETS_ENCRYPTION_KEY`, never returned to the browser or model, and redacted from error logs.
- All discovered OAuth endpoints (`resource_metadata`, `authorization_endpoint`, `token_endpoint`, `revocation_endpoint`) pass SSRF validation via `validateExternalBaseUrl`.
- OAuth `state` is 32 random bytes, single-use (`consumed_at`), and expires after 10 minutes.
- Default requested OAuth scope is read-only (`mcp:read` when supported).
- Only `scope: "user"` servers expose the delete button.
