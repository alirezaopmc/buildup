# User Flow Specs

Every user-visible journey has a flow spec at `docs/flows/<module>/<flow>.md`, copied from [`_template.md`](_template.md) (based on Manova's `handbook/agents/templates/flow-spec.md`).

Per Manova UI delivery rules, the owner approves a flow spec before feature UI code starts; record approvals in [`../ui/decisions.md`](../ui/decisions.md).

## Index

| ID | Module | Flow | Routes | Status |
| --- | --- | --- | --- | --- |
| [`UF-F-buildup.shell.001`](shell/landing.md) | `shell` | App shell & landing | `/`, `/en` | Approved |
| [`UF-F-buildup.shell.002`](shell/locale-and-theme.md) | `shell` | Locale & theme switching | `/`, `/en` | Scaffolded |
| [`UF-F-buildup.auth.001`](auth/login.md) | `auth` | Manager login & session | `/login`, `/en/login` | Approved |
| [`UF-F-buildup.dashboards.001`](dashboards/workspace-overview.md) | `dashboards` | Workspace overview & adaptive shell | `/workspace`, `/en/workspace` | Approved |
| [`UF-F-buildup.dashboards.002`](dashboards/source-inspector.md) | `dashboards` | Source & Domain Context inspector | `/workspace/sources/[sourceId]`, `/en/workspace/sources/[sourceId]` | Approved |
| [`UF-F-buildup.dashboards.003`](dashboards/custom-page-and-copilot.md) | `dashboards` | Custom pages & CopilotKit assistant | `/workspace/pages/[slug]`, `/en/workspace/pages/[slug]` | Approved |
| [`UF-F-buildup.settings.001`](settings/llm-provider.md) | `settings` | Per-user LLM provider settings | `/workspace/settings`, `/en/workspace/settings`, `/workspace` | Approved |
| [`UF-F-buildup.assistant.001`](assistant/agentic-chat-and-browser.md) | `assistant` | Agentic assistant chat & interrupts (legacy `/workspace/assistant` redirects here) | `/workspace/agent`, `/en/workspace/agent` | Approved |
| [`UF-F-buildup.assistant.002`](assistant/mcp-connections.md) | `assistant` | MCP servers & per-user connections dialog | `/workspace`, `/workspace/agent` | Approved |

_Note: Earlier combined draft specs ([`workspace-and-copilot.md`](dashboards/workspace-and-copilot.md) and [`domain-context-inspector.md`](dashboards/domain-context-inspector.md)) are superseded by the approved split specs above (`workspace-overview.md`, `custom-page-and-copilot.md`, `source-inspector.md`)._
