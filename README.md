# Buildup

Web application built with Next.js 16, React 19, `next-intl` (`fa` default RTL, `en` LTR), Tailwind CSS v4, `@manovaspace/tokens`, and `@manovaspace/ui`, following Manova engineering and documentation conventions.

> Status: **Scaffolded — awaiting product brief** (see [open questions](docs/product/open-questions.md)).

## Quick start

```bash
bun install
bun run dev          # binds 172.18.0.1:10075 (served at https://buildup.demo.manova.space)
bun run dev:local    # binds 127.0.0.1:10075 (local loopback only)
```

## Scripts

| Command | Purpose |
| --- | --- |
| `bun run dev` | Start dev server for `https://buildup.demo.manova.space` (`172.18.0.1:10075`) |
| `bun run dev:local` | Start dev server on loopback (`127.0.0.1:10075`) |
| `bun run lint` | Run Biome check (lint + format + import sorting) |
| `bun run format` | Auto-format with Biome |
| `bun run typecheck` | Run `tsc --noEmit` |
| `bun run build` | Production standalone build (`next build`) |
| `bun run start` | Serve production build on `127.0.0.1:10075` |

## Documentation

- Product overview: [PRODUCT.md](PRODUCT.md)
- PRD (narrative & JSON): [docs/product/prd.md](docs/product/prd.md) · [docs/product/prd.json](docs/product/prd.json)
- User flows: [docs/flows/README.md](docs/flows/README.md)
- Milestones: [docs/product/milestones.md](docs/product/milestones.md)
- Information architecture & states: [docs/product/information-architecture.md](docs/product/information-architecture.md) · [docs/product/state-machines.md](docs/product/state-machines.md)
- Open questions & decisions: [docs/product/open-questions.md](docs/product/open-questions.md) · [docs/product/decisions.md](docs/product/decisions.md)
- UI rules & owner decisions: [docs/ui/rules.md](docs/ui/rules.md) · [docs/ui/decisions.md](docs/ui/decisions.md)
- Dev domain Caddy config: [docs/infra/buildup.caddy](docs/infra/buildup.caddy)
- Repository ADR: [docs/decisions/001-bootstrap-stack-and-conventions.md](docs/decisions/001-bootstrap-stack-and-conventions.md)
- Agent guide: [AGENTS.md](AGENTS.md)

## Hosting during development

- Public dev URL: `https://buildup.demo.manova.space` (no IP/SSO gate while developing).
- Wildcard DNS `*.demo.manova.space` resolves to the Manova dev VPS.
- Live Caddy route proxies HTTPS to `host.docker.internal:10075` (`172.18.0.1:10075`).
- See [docs/infra/buildup.caddy](docs/infra/buildup.caddy) for the Caddy block and permanent PR follow-ups (`ports.yaml` + `manova-infra`).
