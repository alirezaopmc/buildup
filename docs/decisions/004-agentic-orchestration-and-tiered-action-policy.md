---
title: ADR-004 — Agentic Orchestration, Background Queues, and Tiered Action Policy
description: Adopt LangGraph.js with PostgreSQL checkpointer, Redis 7 + BullMQ + transactional outbox, OpenAI-compatible/mock LLM providers, and supersede ADR-003's hard read-only rule with a tiered action policy.
status: accepted
date: 2026-12-31
---

# ADR-004: Agentic Orchestration, Background Queues, and Tiered Action Policy

## Context

Buildup is evolving from a strictly read-only dashboard copilot into an interruptible agentic platform with MCP/tool access and persistent interactive browser sessions. The system requires durable multi-step execution, human-in-the-loop pause/resume across restarts, background job scheduling, and safe execution of interactive browser actions (navigation, login, clicks, form fills) alongside read-only insights.

[ADR-003](003-domain-pack-and-generative-ui-architecture.md) enforced a hard read-only boundary across all adapters, tools, and UI. That rule conflicts with interactive browser workflows requested for the platform.

## Decision

1. **Orchestration Runtime:** Use **LangGraph.js** (`@langchain/langgraph`, Zod v4 compatible) in TypeScript inside a dedicated `apps/agent-worker` workspace app. Do not introduce a Python runtime.
2. **Durable Checkpointing:** Persist graph checkpoints with `@langchain/langgraph-checkpoint-postgres` using PostgreSQL as the source of truth. Do not manually replicate LangGraph's internal checkpoint schema. Keep graph state small and serializable; store large payloads/screenshots externally and pass references only.
3. **LLM Provider Abstraction:** Preserve the existing OpenAI-compatible configuration (`OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL`, e.g. AvalAI `gpt-6-luna`) via `@langchain/openai`. Provide a deterministic mock LLM adapter for local/CI tests without live provider credentials.
4. **Single Main Agent First:** Run one main agent graph per conversation/run initially with an extension point for specialized sub-agents later.
5. **Queues & Transactional Outbox:** Add **Redis 7 + BullMQ** for background run/resume scheduling and browser job dispatch alongside a PostgreSQL `outbox_events` table. Critical events and job scheduling are written transactionally to PostgreSQL; Redis Pub/Sub alone is never the sole durable delivery mechanism.
6. **Tiered Action Policy (Partially Supersedes ADR-003):** Replace ADR-003's global hard read-only rule with server-enforced tiered action policies:
   - **Safe / Default:** Read-only queries, Domain Pack capabilities, page inspection, and safe browser navigation.
   - **Interactive / Credentialed:** Browser authentication, form entry, and navigation inside isolated user sessions under SSRF/egress guardrails.
   - **Sensitive / Side-Effecting:** Payments, deletions, publications, purchases, and irreversible mutations require server-verified explicit user approval tied to the exact action and arguments. LLM-generated approval flags are never trusted.
7. **Domain Pack & `WidgetSpec` Reuse:** Retain existing Domain Pack capabilities and declarative `WidgetSpec` contracts as optional internal tools within the centralized tool registry.

## Consequences

- **Positive:**
  - Durable pause/resume and crash recovery backed by PostgreSQL checkpoints and run execution leases.
  - Shared TypeScript/Zod v4 contracts across `packages/shared`, `apps/api`, and workers.
  - Enables interactive browser tasks and MCP tools safely without eliminating Domain Pack/Fryto analytics capabilities.
  - Reliable at-least-once job delivery via transactional outbox + BullMQ with deduplication.
- **Trade-offs:**
  - Adds operational dependencies (`redis:7-alpine` and a separate `apps/agent-worker` process).
  - LangGraph `interrupt()` restarts the interrupted node on resume; external side effects must live in separate nodes or behind idempotency keys (`tool_executions`).
  - Partially supersedes ADR-003's defense-in-depth read-only guarantee; safety now depends on explicit tool tier classification, server-side approval verification, and network/SSRF isolation.

## Alternatives considered

- **Custom hand-rolled agent loop (`openai` SDK only):** Rejected as the final decision selected LangGraph.js for turnkey durable checkpointing and `interrupt()`/`Command({ resume })`.
- **Python LangGraph / PydanticAI microservice:** Rejected to avoid maintaining a second runtime and duplicating shared Zod schemas/auth.
- **Postgres-only polling without Redis/BullMQ:** Rejected in favor of Redis 7 + BullMQ for lower latency, retries, backoff, and dead-letter handling while keeping PostgreSQL as the source of truth.
- **Keeping a universal hard read-only boundary:** Rejected because target workflows require interactive browser sessions, login/OTP entry, and approval-gated actions.
