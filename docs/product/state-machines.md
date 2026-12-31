---
title: State Machines
description: Lifecycle statuses, allowed transitions, actors, and terminal states for Buildup connectors, OTP challenges, read queries, and widgets.
type: spec
status: active
---

# State Machines

Canonical entity lifecycles referenced by [docs/architecture.md](../architecture.md) and `packages/shared` contracts.

## 1. Source Connection (`SourceStatus`)

- **States:** `configured` → `authenticating` → `live` / `snapshot_fallback` / `needs_reauth` / `degraded`
- **Terminal states:** none (recoverable via reconnect or manual verification)

| From | Action | To | Actor | Guard / rule |
| --- | --- | --- | --- | --- |
| `configured` | Connect / first query | `authenticating` | System | Runtime env vars or credentials present |
| `authenticating` | Auth succeeds & probe OK | `live` | Adapter | Read-only health check passes |
| `authenticating` | Auth/upstream fails & snapshot exists | `snapshot_fallback` | Adapter | Fallback enabled (`FRYTO_SNAPSHOT_FALLBACK=true`) |
| `authenticating` | CAPTCHA / expired OTP / invalid creds | `needs_reauth` | Adapter | Never bypass anti-bot gates |
| `live` | Schema mismatch or repeated upstream errors | `degraded` | Adapter | Surface warning banner; fallback if cached |
| `live` | `401` received | `authenticating` | Adapter | Retry login once (serialized lock post-MVP) |
| `snapshot_fallback` / `degraded` / `needs_reauth` | Manual reconnect succeeds | `live` | Manager / System | Fresh probe validates response schema |

## 2. Auth OTP Challenge (`OtpChallengeStatus` — Post-Hackathon Roadmap)

- **States:** `pending_challenge` → `waiting_for_code` → `verified` / `expired` / `blocked`
- **Terminal states:** `verified`, `expired`, `blocked`

| From | Action | To | Actor | Guard / rule |
| --- | --- | --- | --- | --- |
| `pending_challenge` | Target app sends OTP | `waiting_for_code` | Target site | Challenge TTL started |
| `waiting_for_code` | Manager submits valid code | `verified` | Manager | Code accepted before TTL expires |
| `waiting_for_code` | TTL elapses | `expired` | System | Prompt resend to start new challenge |
| `waiting_for_code` | Max attempts or CAPTCHA encountered | `blocked` | Target site | Hard stop; require manual interactive handoff |

## 3. Read-Only Query Execution (`QueryExecutionStatus`)

- **States:** `idle` → `validating` → `running_live` → `succeeded_live` / `falling_back` → `succeeded_snapshot` / `failed`
- **Terminal states:** `succeeded_live`, `succeeded_snapshot`, `failed`

| From | Action | To | Actor | Guard / rule |
| --- | --- | --- | --- | --- |
| `idle` | Invoke capability | `validating` | API / Agent | Capability exists in manifest and `mutating === false` |
| `validating` | Input fails Zod or mutating rejected | `failed` | API | Logged in `read_audit_log` |
| `validating` | Valid read-only request | `running_live` | Adapter | HTTP method allowlisted |
| `running_live` | Response passes output Zod schema | `succeeded_live` | Adapter | Update cached snapshot asynchronously; `dataMode: "live"` |
| `running_live` | Timeout / error / auth failure | `falling_back` | Adapter | Snapshot exists & fallback enabled |
| `falling_back` | Snapshot returned | `succeeded_snapshot` | Adapter | Stamp `dataMode: "snapshot"` + `asOf` |
| `falling_back` | No snapshot available | `failed` | Adapter | Return structured error for widget error state |

## 4. Widget Render Lifecycle (`WidgetState` in `apps/web`)

- **States:** `loading` → `success` / `empty` / `error` (with optional `dataMode: "snapshot"` badge overlay in `success`).

| From | Action | To | Actor | Guard / rule |
| --- | --- | --- | --- | --- |
| `loading` | Valid `WidgetSpec` with non-empty rows | `success` | Web | Renders chart/KPI/table + `asOf` provenance |
| `loading` | Valid `WidgetSpec` with zero rows | `empty` | Web | Renders `@manovaspace/ui` `EmptyState` |
| `loading` | Validation, network, or capability error | `error` | Web | Renders `@manovaspace/ui` `Alert` with retry action |
