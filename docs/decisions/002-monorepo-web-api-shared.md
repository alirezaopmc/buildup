---
title: ADR-002 — Monorepo structure (apps/web, apps/api, packages/shared)
description: Evolve Buildup into a Bun workspace monorepo with Next.js web, NestJS API, and shared types.
status: accepted
date: 2026-12-31
---

# ADR-002: Monorepo structure (`apps/web`, `apps/api`, `packages/shared`)

## Context

ADR-001 bootstrapped Buildup as a single Next.js 16 application at the repository root. As product work starts, the project needs a dedicated backend API alongside the web frontend and a shared TypeScript package for contracts/types without drifting across separate repositories.

## Decision

1. **Package manager & workspaces:** Use Bun workspaces declared in root `package.json` (`"workspaces": ["apps/*", "packages/*"]`) with a single root `bun.lock`.
2. **Applications:**
   - `apps/web` (`@buildup/web`) — Next.js `16.4.6` App Router frontend (`fa` default RTL, `en` LTR), dev server on `172.18.0.1:10075` (proxied at `https://buildup.demo.manova.space`), loopback mode on `127.0.0.1:10075`.
   - `apps/api` (`@buildup/api`) — NestJS `12` backend API (`type: "module"`), bound to `127.0.0.1:10076` with global prefix `/api` and endpoints `GET /api` and `GET /api/health`.
3. **Shared packages:**
   - `packages/shared` (`@buildup/shared`) — shared constants (`DEFAULT_API_PREFIX`) and TypeScript response contracts (`ServiceStatus`, `ApiInfoResponse`, `HealthResponse`) built with `tsc` before `apps/web` and `apps/api`.
4. **CORS & env contract:** Configure allowed CORS origins via `CORS_ORIGINS` (defaulting to `http://127.0.0.1:10075`, `http://172.18.0.1:10075`, and `https://buildup.demo.manova.space`), and web API base URL via `NEXT_PUBLIC_API_URL`.
5. **Ports:** Keep web on `10075` and allocate API on `10076` (next adjacent slot in the `manova` block, pending formal registration in `ports.yaml`).

## Consequences

- **Positive:** One repo, one lockfile, shared typed contracts between frontend and backend, and clean separation of build/lint/typecheck scripts per workspace.
- **Trade-offs:** `apps/web/next.config.ts` sets `outputFileTracingRoot` and `turbopack.root` to the workspace root. `@buildup/shared` must build before `api` and `web` scripts run (handled by root `package.json` scripts).
- **Deviation note:** Choosing NestJS (`apps/api`) departs from Manova's default Go backend standard (ADR-072). Revisit if Buildup needs tight Orbit platform/gRPC integration (`OQ-arch.1`).
