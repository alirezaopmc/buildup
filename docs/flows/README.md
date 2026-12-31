# User Flow Specs

Every user-visible journey has a flow spec at `docs/flows/<module>/<flow>.md`, copied from [`_template.md`](_template.md) (based on Manova's `handbook/agents/templates/flow-spec.md`).

Per Manova UI delivery rules, the owner approves a flow spec before feature UI code starts; record approvals in [`../ui/decisions.md`](../ui/decisions.md).

## Index

| ID | Module | Flow | Routes | Status |
| --- | --- | --- | --- | --- |
| [`UF-F-buildup.shell.001`](shell/landing.md) | `shell` | App shell & landing | `/`, `/en` | Scaffolded |
| [`UF-F-buildup.shell.002`](shell/locale-and-theme.md) | `shell` | Locale & theme switching | `/`, `/en` | Scaffolded |
| [`UF-F-buildup.auth.001`](auth/login.md) | `auth` | Manager login & session | `/login`, `/en/login` | Draft |
| [`UF-F-buildup.dashboards.001`](dashboards/workspace-and-copilot.md) | `dashboards` | Multi-page workspace & CopilotKit | `/workspace`, `/en/workspace`, `/workspace/pages/[slug]` | Draft |
| [`UF-F-buildup.dashboards.002`](dashboards/domain-context-inspector.md) | `dashboards` | Domain Context inspector | `/workspace/sources/[sourceId]`, `/en/workspace/sources/[sourceId]` | Draft |
