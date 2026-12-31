---
title: ADR-002 — Bun workspaces monorepo with NestJS API
description: Transition from standalone Next.js app to a Bun workspaces monorepo containing apps/web (Next.js 16), apps/api (NestJS 12 ESM), and packages/shared.
status: accepted
date: 2026-12-31
---

# ADR-002: Bun workspaces monorepo with NestJS API

## Context

Buildup started as a single standalone Next.js 16 web application ([ADR-001](001-bootstrap-stack-and-conventions.md)). The project now requires a backend API built with NestJS inside a monorepo layout while keeping Bun as the sole package manager, preserving the existing Next.js 16 localization/design-token setup, and keeping the `https://buildup.demo.manova.space` dev server route on port `10075`.

## Decision

1. **Workspace manager:** Use **Bun workspaces** (`"workspaces": ["apps/*", "packages/*"]`) with a single root `bun.lock` and existing `bunfig.toml` (`globalStore = false`, `minimumReleaseAge = 259200`).
2. **Layout:**
   - `apps/web` (`@buildup/web`) — existing Next.js 16 App Router application (`fa` default RTL, `en` LTR, `@manovaspace/ui`, `@manovaspace/tokens`). Sets `outputFileTracingRoot` and `turbopack.root` to the monorepo root (`../..`).
   - `apps/api` (`@buildup/api`) — NestJS 12 ESM (`"type": "module"`) API using `@nestjs/platform-express`, compiled with `@nestjs/cli` and TypeScript `NodeNext` (`experimentalDecorators: true`, `emitDecoratorMetadata: true`, `verbatimModuleSyntax: false`, `types: ["node"]`). Uses global prefix `/api` and exposes `GET /api` and `GET /api/health`.
   - `packages/shared` (`@buildup/shared`) — shared TypeScript types and constants compiled to ESM (`dist/index.js` + `dist/index.d.ts`) and consumed via `workspace:*` by both `apps/web` and `apps/api`.
3. **Ports & dev hosting:**
   - Web keeps `172.18.0.1:10075` (`bun run dev:web`) / `127.0.0.1:10075` (`bun run dev:web:local`), preserving `docs/infra/buildup.caddy`.
   - API defaults to `127.0.0.1:10076` (`API_HOST` / `API_PORT`) with configurable `CORS_ORIGINS`. It stays loopback-bound until auth and public proxy routing are approved.
4. **Root scripts:** Provide `bun run dev` (starts web + api), `dev:web`, `dev:web:local`, `dev:api`, `build` (builds `shared` → `api` → `web`), `typecheck`, `lint`, `format`, `start:web`, and `start:api`.

## Consequences

- `packages/shared` must be built before running `apps/api` or `apps/web` typecheck/build; root scripts enforce this ordering automatically.
- Node 24+ runs `apps/api/dist/main.js` directly as native ESM with zero bundler overhead.
- Database/ORM choice, authentication, and reverse-proxying `/api` in Caddy remain open in [open-questions.md](../product/open-questions.md).
