# Contributing to Buildup

Thanks for contributing. This repository follows a docs-first workflow and Bun workspace monorepo conventions.

## Workspace layout

```text
apps/
  web/        @buildup/web    — Next.js 16 frontend (fa RTL default, en LTR, port 10075)
  api/        @buildup/api    — NestJS 12 backend API (port 10076, prefix /api)
packages/
  shared/     @buildup/shared — Shared TypeScript types and constants
docs/                         — Product specs, PRD, user flows, UI rules, ADRs, infra notes
scripts/                      — Repository verification scripts (check-docs.mjs)
```

## Prerequisites

- **Bun** `1.4.5` (use Bun only — keep `bun.lock`; never commit `package-lock.json`, `pnpm-lock.yaml`, or `yarn.lock`).
- **Node.js** `>= 24`.

## Local setup

```bash
bun install
cp .env.example .env.local   # optional local overrides; never commit .env* files
bun run dev                  # starts @buildup/shared build, @buildup/web (10075), and @buildup/api (10076)
```

Single-app scripts:

```bash
bun run dev:web:local        # web on loopback 127.0.0.1:10075
bun run dev:api              # API on 127.0.0.1:10076 (/api, /api/health)
```

## Branch & PR workflow

1. Do not push directly to `main` (except initial repository bootstrap).
2. Create a topic branch: `feat/<name>`, `fix/<name>`, `docs/<name>`, `refactor/<name>`, `chore/<name>`, or `test/<name>`.
3. Keep each PR focused on one logical change.
4. Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages and PR titles (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`, `test:`; `!` for breaking changes).
5. Open a pull request against `main` and merge with squash once checks pass.

## Docs-first rule

Before implementing a new feature or UI surface:

1. Update or add the relevant PRD entry (`docs/product/prd.md` and `docs/product/prd.json`).
2. Add a feature spec under `docs/product/features/` when scope needs detailed acceptance criteria.
3. Add and approve a user flow spec under `docs/flows/<module>/<flow>.md` before writing new UI.
4. Record product/tech decisions in `docs/product/decisions.md`, UI/flow approvals in `docs/ui/decisions.md`, and architectural choices in `docs/decisions/`.

See [docs/README.md](docs/README.md) for the full lifecycle, ID rules, and sync requirements.

## Quality checks

Run before opening a PR:

```bash
bun run lint                 # Biome check (lint + format + import sorting)
bun run typecheck            # TypeScript checks across shared, api, and web
bun run build                # Build shared, api, and web
bun scripts/check-docs.mjs   # Validate prd.json and relative Markdown links
```

## UI & design-system rules

- Compose UI and icons from `@manovaspace/ui` only (do not import Radix, `lucide-react`, or `react-icons` directly).
- Product `className` props on `@manovaspace/ui` controls may set layout only — never color, radius, border, height, font size/weight, or shadow.
- Define `loading`, `empty`, `error`, and `success` states for every async surface.
- Verify Persian (`fa`, RTL) and English (`en`, LTR), light/dark modes, and `390` / `768` / `1440` px viewports.

## Security & secrets

- Never commit `.env`, `.env.local`, tokens, API keys, private keys, or host-specific IPs/credentials.
- Commit `.env.example` with safe placeholders only.
