---
title: ADR-005 — Browser Isolation, Control Leases, Streaming Gateway, and S3 Artifact Storage
description: Run Playwright/Chromium in isolated apps/browser-worker processes with per-session command serialization, leaseVersion takeover, WebSocket MVP gateway (apps/browser-gateway) behind a WebRTC-ready interface, and S3/MinIO artifact storage.
status: accepted
date: 2026-12-31
---

# ADR-005: Browser Isolation, Control Leases, Streaming Gateway, and S3 Artifact Storage

## Context

Buildup requires persistent multi-tab browser sessions that survive across agent runs and pauses, support both autonomous agent control and live human takeover, prevent concurrent mutation by user and agent, and keep high-bandwidth video/frame streaming and Playwright processes out of `apps/api` and `apps/agent-worker`.

## Decision

1. **Isolated Workspace Apps:** Split background execution into dedicated Bun workspace apps alongside `apps/api` and `apps/web`:
   - `apps/agent-worker`: LangGraph orchestration and tool execution (never launches browsers).
   - `apps/browser-worker`: Playwright + self-hosted Chromium contexts, command serialization, artifact capture, heartbeat/recovery (never makes LLM decisions).
   - `apps/browser-gateway`: Authenticated viewer/input gateway validating short-lived viewer tickets and enforcing `leaseVersion` (never exposes raw CDP ports or worker credentials).
2. **Independent Session Lifecycle & Control Ownership:** Separate browser liveness (`starting`, `active`, `paused`, `waiting_for_user`, `closing`, `closed`, `error`, `recovering`) from control ownership (`agent`, `user`, `none`). A viewer disconnect or completed run does not close a reusable session.
3. **Serialized Command Contract & `leaseVersion`:** All browser actions use a typed Zod-validated command contract (`sessionId`, `commandId`, `actor`, `action`, `payload`, `idempotencyKey`, `leaseVersion`). Each session enforces one command mutex/queue. Every takeover or return-control handoff increments `leaseVersion` after cooperative agent pause; stale commands are rejected.
4. **Live Viewer Transport:** Use authenticated **WebSocket frame + input streaming** in `apps/browser-gateway` for the MVP behind a **WebRTC-ready transport interface** so WebRTC media transport can be substituted later without changing API contracts or frontend state management.
5. **SSRF & Network Isolation:** Block localhost, private IP ranges, link-local addresses, cloud metadata endpoints, and internal control planes at application validation (DNS + redirect checks) and container egress layers. Never expose arbitrary JavaScript evaluation or raw CDP to the LLM or public frontend.
6. **S3-Compatible Artifact Storage:** Store screenshots, downloads, and recordings behind an S3-compatible interface (`@aws-sdk/client-s3` with signed, expiring URLs). Local development uses **MinIO** in `docker-compose.yml` configured via `S3_*` environment variables.
7. **Service-to-Service Auth:** Internal worker endpoints use a dedicated service secret (`INTERNAL_WORKER_SECRET`) distinct from user JWTs.

## Consequences

- **Positive:**
  - Fault and resource isolation between API, agent execution, browser runtime, and streaming gateway.
  - Strict single-writer control prevents user/agent race conditions on live pages.
  - Zero raw CDP or worker credential exposure to the browser client.
  - Production-parity S3 APIs in local development via MinIO.
- **Trade-offs:**
  - Higher local/deployment topology complexity (3 worker/gateway apps plus MinIO and Redis).
  - WebSocket JPEG/PNG frame streaming has higher bandwidth/latency than WebRTC; accepted for MVP behind a WebRTC-ready interface.
  - Encrypted `storageState` recovers cookies/storage on crashes, not arbitrary in-memory JS state or open tab internals.

## Alternatives considered

- **Running Playwright inside `apps/api`:** Rejected due to crash blast radius, memory pressure, and security risk.
- **Combining browser worker and streaming gateway into one app:** Rejected so the public-facing streaming gateway can scale and enforce ticket boundaries independently from privileged browser worker processes.
- **WebRTC from day one:** Deferred due to STUN/TURN media-server operational overhead during MVP; kept as an adapter target behind the gateway interface.
- **Local disk artifact storage:** Rejected in favor of S3-compatible storage (MinIO locally) to match production deployment and signed URL semantics immediately.
