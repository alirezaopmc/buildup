# Architecture Decision Records (ADRs)

ADRs record durable, high-impact architectural decisions for `buildup` — repository structure, runtime stack, API contracts, security, auth, persistence, and deployment topology.

## Lifecycle

- `proposed` — under discussion, not yet binding
- `accepted` — active decision; follow it in new code and reviews
- `deprecated` — no longer recommended, retained for history
- `superseded` — replaced by a newer ADR (link the replacement)

## Creating an ADR

1. Copy [`_template.md`](_template.md) to `NNN-<short-slug>.md` using the next 3-digit number.
2. Fill in context, decision, and consequences concisely.
3. Add a row to the index table below in the same PR.

Never delete an accepted ADR; supersede it with a new record instead.

## Index

| ADR | Date | Status | Title |
| --- | --- | --- | --- |
| [ADR-001](001-bootstrap-stack-and-conventions.md) | 2026-12-31 | Accepted | Bootstrap stack and conventions |
| [ADR-002](002-monorepo-with-nestjs.md) | 2026-12-31 | Accepted | Bun workspaces monorepo with NestJS API (`apps/web`, `apps/api`, `packages/shared`) |
| [ADR-003](003-domain-pack-and-generative-ui-architecture.md) | 2026-12-31 | Accepted *(read-only rule partially superseded by ADR-004)* | Domain Pack, read-only adapter, and declarative generative UI architecture |
| [ADR-004](004-agentic-orchestration-and-tiered-action-policy.md) | 2026-12-31 | Accepted | Agentic orchestration (LangGraph.js), Redis/BullMQ + outbox, and tiered action policy |
| [ADR-005](005-browser-isolation-control-leases-and-streaming-gateway.md) | 2026-12-31 | Accepted | Browser isolation, control leases, streaming gateway, and S3/MinIO artifact storage |
| [ADR-006](006-ag-ui-event-streaming-and-replay.md) | 2026-12-31 | Accepted | AG-UI-compatible SSE event streaming and durable replay |
| [ADR-007](007-zero-llm-secret-handling-and-interrupt-protocol.md) | 2026-12-31 | Accepted | Zero-LLM secret handling and durable interrupt protocol |
