---
id: UF-F-buildup.dashboards.002
module: dashboards
personas: [business-manager]
devices: [phone, desktop]
routes: [/workspace/sources/[sourceId], /en/workspace/sources/[sourceId]]
permissions: []
entitlement: none
status: draft
---

# Domain Context Inspector

## Job

As a business manager (or evaluator), I want to inspect the active source's connection status, mapped pages, read-only capabilities, and domain documentation so I know exactly what data the assistant understands and can verify it cannot modify my target system.

## Entry points

- Clicking **Sources / Domain Context** in the navigation rail or the inspector icon/badge in the workspace header.

## Steps

1. User opens the inspector drawer (or `/workspace/sources/[sourceId]`).
2. User sees connection metadata: source name, base URL (`dir="ltr"`), auth strategy, `Read-Only` badge, manifest version, and live/snapshot health status.
3. User switches tabs between **Capabilities** (list of `mutating: false` tools, parameters, recommended widgets), **Sitemap** (mapped routes and labels), and **Domain Docs** (`glossary`, `metrics`, page cheat-sheets loaded via `GET /api/sources/:id/docs/:topic`).
4. Clicking a recommended example prompt copies or sends it to the CopilotKit assistant.

## States

- Loading: Tab panels render `Skeleton` rows while fetching manifest or markdown doc content.
- Empty: A Domain Pack with zero docs or examples renders `EmptyState`.
- Error: Failed manifest/doc fetches display an `@manovaspace/ui` `Alert` with retry.

## Rules

- Never expose secrets, passwords, API keys, or raw session cookies in the inspector response or UI.
- Technical identifiers (URLs, `capabilityId`, `manifestVersion`) render with `dir="ltr"` per [docs/ui/rules.md](../../ui/rules.md).

## Acceptance

- Given an authenticated manager opens the Domain Context inspector, When the manifest loads, Then every capability explicitly displays a read-only indicator and no secrets appear.
- Given a manager selects a Domain Doc topic, When `GET /api/sources/:id/docs/:topic` returns, Then its markdown content renders cleanly in the active locale/direction.

## Screens

- Target: `@manovaspace/ui` `Sheet` drawer (or `DetailPage` view) with `Tabs`, `Badge`, `RowList`, and `EmptyState`.

## Open questions

- None.
