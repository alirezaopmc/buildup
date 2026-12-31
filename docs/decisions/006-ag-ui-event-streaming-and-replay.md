---
title: ADR-006 — AG-UI-Compatible SSE Event Streaming and Durable Replay
description: Emit AG-UI-compatible events plus typed buildup.* events over SSE from apps/api with durable (runId, sequence) persistence and client reconnect replay, keeping live browser media separate.
status: accepted
date: 2026-12-31
---

# ADR-006: AG-UI-Compatible SSE Event Streaming and Durable Replay

## Context

Buildup needs real-time streaming of run lifecycle changes, assistant deltas, tool activity, interrupts, and browser control transitions to `apps/web`, with full recovery after page refreshes or network drops. Earlier docs mentioned CopilotKit/AG-UI conceptually, but no chat/streaming protocol was installed in the repository yet.

## Decision

1. **AG-UI-Compatible SSE Stream:** Expose `GET /api/runs/:id/events` using Server-Sent Events (SSE) emitting **AG-UI-compatible event envelopes** alongside typed `buildup.*` custom events (`run.*`, `message.*`, `tool.*`, `interrupt.*`, `browser.session.*`, `browser.url.changed`, `browser.screenshot.updated`, `browser.control.*`).
2. **Durable Event Log & Replay:** Persist every critical event in PostgreSQL `agent_events` with a unique `(runId, sequence)` constraint before/with publication via `outbox_events`. Each SSE message carries a stable event `id` (`sequence`). Clients reconnect with `Last-Event-ID` or `?afterSequence=` to replay missed events and deduplicate by `(runId, sequence)`.
3. **Separate Media/Input Channel:** High-bandwidth browser frames and live mouse/keyboard input flow exclusively through `apps/browser-gateway` (ADR-005), never through the API SSE event stream.
4. **No Secrets in Events:** Redact all event payloads before persistence and emission. Secret inputs never enter SSE or AG-UI streams.
5. **Single Protocol:** Do not introduce a second competing chat streaming protocol alongside the AG-UI-compatible SSE stream.

## Consequences

- **Positive:**
  - Seamless reconnect and deterministic UI state reconstruction from durable PostgreSQL events.
  - Compatible with AG-UI tooling and clients without locking into a single heavy frontend SDK.
  - Clean separation of low-bandwidth control/chat events from high-bandwidth browser media.
- **Trade-offs:**
  - Persisting events adds DB write load for high-frequency token deltas (mitigated by batching or persisting finalized messages alongside lightweight delta streams if needed).
  - Clients must implement sequence deduplication and handle state reconciliation against `GET /api/runs/:id`.

## Alternatives considered

- **Redis Pub/Sub-only streaming:** Rejected because messages are lost on disconnect or restart with no replay guarantee.
- **WebSockets for both chat events and browser video:** Rejected to keep chat streaming simple over HTTP/SSE (friendly to Caddy reverse proxies) and isolate video/input traffic in `apps/browser-gateway`.
- **Two parallel chat protocols (custom JSON + CopilotKit/AG-UI):** Rejected to avoid divergent state models and maintenance overhead.
