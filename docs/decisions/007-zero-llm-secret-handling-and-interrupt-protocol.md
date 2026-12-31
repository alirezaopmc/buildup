---
title: ADR-007 — Zero-LLM Secret Handling and Durable Interrupt Protocol
description: Persist interrupts as first-class domain objects and route credentials/OTPs through a dedicated zero-logging secret endpoint with AES-256-GCM encryption directly to the assigned browser worker.
status: accepted
date: 2026-12-31
---

# ADR-007: Zero-LLM Secret Handling and Durable Interrupt Protocol

## Context

Autonomous browser tasks frequently encounter login forms, passwords, and one-time passwords (OTPs). Passing credentials or OTPs through normal chat endpoints, LLM messages, LangGraph checkpoints, SSE streams, JSONB response columns, or application logs creates severe exposure risks.

## Decision

1. **First-Class Interrupt Entity:** Model every wait point in PostgreSQL `agent_interrupts` with typed kinds (`question`, `form`, `credential`, `otp`, `approval`, `choice`, `browser_takeover`, `browser_resume`), explicit lifecycle states (`pending`, `validating`, `resolved`, `resuming`, `completed`, `rejected`, `cancelled`, `expired`, `failed`), expiry timestamps, and single-use semantics.
2. **Normal vs. Secret Response Separation:**
   - Normal structured responses (`question`, `form`, `choice`, `approval`) submit to `POST /api/interrupts/:id/respond`, validate schema/ownership/expiry, resolve transactionally, and schedule a resume job in `outbox_events`.
   - Secret responses (`credential`, `otp`) submit exclusively over HTTPS to `POST /api/interrupts/:id/secret-response` with an isolated DTO, strict content-type/size limits, and **zero request-body logging**.
3. **Zero-LLM-Secret Invariant:** Secret values must NEVER enter:
   - normal chat messages or endpoints,
   - LLM prompts or transcripts,
   - LangGraph `Command({ resume })` payloads or checkpoints,
   - ordinary JSONB DB columns (`agent_interrupts`, `tool_executions`, `browser_actions`),
   - SSE/AG-UI events, application logs, traces, or error reports.
4. **Encryption & Direct Delivery (`SecretCipher`):** Encrypt secrets at rest/in transit using **AES-256-GCM** envelope encryption via `SECRETS_ENCRYPTION_KEY` behind a KMS-ready `SecretCipher` interface. Deliver secrets over an authenticated internal channel (`INTERNAL_WORKER_SECRET`) only to the assigned `apps/browser-worker` for the matching pending interrupt. Expire/delete encrypted secret material immediately after consumption.
5. **Non-Secret Resume Outcome:** After filling the target field, `apps/browser-worker` returns only a non-secret status (`authentication_success`, `authentication_failed`, `needs_another_input`). The agent resumes with that non-secret outcome only.
6. **UI Masking:** Render credential/OTP fields with masked inputs in `apps/web` and mask password/OTP fields in screenshots/recordings where feasible.

## Consequences

- **Positive:**
  - Strong defense against credential leakage via LLM context, checkpoint dumps, logs, or telemetry.
  - Single-use transactional resolution prevents duplicate resumes and stale submissions.
  - `SecretCipher` interface allows seamless swap from env-key AES-256-GCM to cloud KMS/Vault in production.
- **Trade-offs:**
  - Requires separate controller validation, logging exclusions, and internal worker delivery endpoints for secret interrupts.
  - Browser workers must handle transient secret decryption and explicit in-memory buffer cleanup on error or timeout.

## Alternatives considered

- **Passing OTP/passwords through `POST /api/interrupts/:id/respond` and LangGraph `Command({ resume })`:** Rejected because resume payloads are persisted directly into LangGraph checkpoints and frequently surfaced in traces/LLM context.
- **Asking users to type credentials into the chat box:** Rejected because chat messages are stored in `messages` and forwarded to the LLM provider.
- **External KMS required for local dev:** Deferred behind `SecretCipher` so local development works cleanly with a random 32-byte `SECRETS_ENCRYPTION_KEY`.
