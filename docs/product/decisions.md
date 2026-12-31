---
title: Product & Technical Decisions
description: Resolved product and setup decisions for Buildup.
type: decisions
status: active
---

# Decisions

| ID | Date | Decision | Rationale / evidence |
| --- | --- | --- | --- |
| `DEC-repo.1` | 2026-12-31 | Keep project files in `/home/dev/Manova/buildup` (current workspace). | Owner confirmed during project bootstrap. |
| `DEC-stack.1` | 2026-12-31 | Standalone Next.js `16.4.6` + React `19.3.1` + Bun `1.4.5` + Biome + Tailwind v4 + published `@manovaspace/ui` & `@manovaspace/tokens`. | Matches Manova conventions without unused optional layers (`orbit-data`, `pwa`, `devtools`). See [ADR-001](../decisions/001-bootstrap-stack-and-conventions.md). |
| `DEC-i18n.1` | 2026-12-31 | Bilingual `fa` + `en` via `next-intl` with `fa` (RTL) as default locale (`localePrefix: "as-needed"`). | Owner requested both languages with Persian as primary; aligns with ADR-007. |
| `DEC-infra.1` | 2026-12-31 | Host dev server on `https://buildup.demo.manova.space` publicly over HTTPS via Caddy (no IP/SSO gate while developing), bound to `172.18.0.1:10075`. | Owner confirmed public HTTPS dev access; `*.demo.manova.space` wildcard DNS already points to the dev VPS. Slot `10075` is free in the `manova` ADR-058 block (`10050-10099`). |
| `DEC-docs.1` | 2026-12-31 | Scaffold complete PRD (`prd.md` + `prd.json`), feature templates, user flows, IA, state machines, glossary, decisions, open questions, and QA traceability with explicit `_TBD_` placeholders. | Owner chose to scaffold structure first and supply the product brief next (`OQ-product.1`). |
| `DEC-arch.1` | 2026-12-31 | Adopt a Bun workspaces monorepo with `apps/web` (Next.js 16, port `10075`), `apps/api` (NestJS 12 ESM, port `10076`), and `packages/shared`. | Owner requested converting the repository to a NestJS monorepo. See [ADR-002](../decisions/002-monorepo-with-nestjs.md). |
| `DEC-repo.2` | 2026-12-31 | Host repository publicly at `https://github.com/alirezaopmc/buildup` with internal VPS IP and host paths scrubbed from docs. | Owner requested public GitHub repo. License/CODEOWNERS/CI adjustments tracked in `OQ-infra.1`. |
| `DEC-docs.2` | 2026-12-31 | Centralize documentation governance in [docs/README.md](../README.md), add `CONTRIBUTING.md`, `CHANGELOG.md`, ADR index/template, and `scripts/check-docs.mjs`. | Closes documentation lifecycle and validation gaps identified during review. |
