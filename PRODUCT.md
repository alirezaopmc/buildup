# Buildup

> Status: **Active — hackathon MVP architecture finalized** (see [docs/architecture.md](docs/architecture.md)).

## Summary

Buildup is a **read-only business insight and generative UI platform** for business managers. It connects to external business web applications through pluggable **Domain Packs** (sitemap, compact domain context docs, and deterministic read-only adapters), enforces strictly non-mutating access, and lets managers build and customize multi-page visual dashboards using natural-language prompts via CopilotKit and declarative widget specs.

The first target integration (1-day hackathon MVP) is **Fryto (Falak)** at `https://fryto.falak.demo.manova.space/` (restaurant logistics and transactions), demonstrated primarily in **Persian (`fa`, RTL)** while retaining bilingual **English (`en`, LTR)** support.

## Target users

- **Business Manager (Primary):** Non-technical owner or operations manager who wants fast, trustworthy insights, comparisons, and customizable KPI/chart pages without writing SQL or navigating complex back-office screens.
- **Integrator / Domain Author (Secondary):** Developer or analyst who adopts a new external web application by authoring or reviewing its Domain Pack (`manifest.json`, `context/*.md`, and read-only `adapter.ts`).

## Environments & services

| Service | Environment | URL | Purpose |
| --- | --- | --- | --- |
| Web (`@buildup/web`) | Local loopback | `http://127.0.0.1:10075` | Local development (`bun run dev:web:local`) |
| Web (`@buildup/web`) | Shared dev server | `https://buildup.demo.manova.space` | Live development hosted on VPS (`bun run dev` / `dev:web`) |
| API (`@buildup/api`) | Local / dev VPS | `http://127.0.0.1:10076/api` | NestJS backend API (`GET /api`, `GET /api/health`, `/api/*`) |
| Database | Local / dev VPS | _Configured via `DATABASE_URL`_ | Postgres persistence for auth, sources, snapshots, pages/widgets, chat |
| Target source (MVP) | External demo | `https://fryto.falak.demo.manova.space/` | First read-only Domain Pack (`fryto`) with snapshot fallback |
| Production | _TBD_ | _TBD_ | Production deployment |

## Traceability ID scheme

See [docs/README.md](docs/README.md) for the full docs-first lifecycle and sync rules:

- `F-buildup.<module>.<number>` — feature or capability
- `UF-F-buildup.<module>.<number>` — user flow derived from a feature
- `OQ-<area>.<number>` — unresolved product question
- `DEC-<area>.<number>` — resolved product or technical decision
- `ADR-NNN` — architecture decision record in `docs/decisions/`

Never renumber an ID after it appears in code, tests, release notes, or QA records.

## Documentation map

| Layer | File |
| --- | --- |
| System architecture | [docs/architecture.md](docs/architecture.md) |
| Docs & spec lifecycle | [docs/README.md](docs/README.md) |
| Contributing guide | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Changelog | [CHANGELOG.md](CHANGELOG.md) |
| PRD (narrative) | [docs/product/prd.md](docs/product/prd.md) |
| PRD (printable / machine JSON) | [docs/product/prd.json](docs/product/prd.json) |
| Features | [docs/product/features/README.md](docs/product/features/README.md) |
| User flows | [docs/flows/README.md](docs/flows/README.md) |
| Milestones | [docs/product/milestones.md](docs/product/milestones.md) |
| Information architecture | [docs/product/information-architecture.md](docs/product/information-architecture.md) |
| State machines | [docs/product/state-machines.md](docs/product/state-machines.md) |
| Glossary | [docs/product/glossary.md](docs/product/glossary.md) |
| Open questions | [docs/product/open-questions.md](docs/product/open-questions.md) |
| Decisions | [docs/product/decisions.md](docs/product/decisions.md) |
| QA traceability | [docs/product/qa-traceability.md](docs/product/qa-traceability.md) |
| UI rules (product deltas) | [docs/ui/rules.md](docs/ui/rules.md) |
| UI owner decisions | [docs/ui/decisions.md](docs/ui/decisions.md) |
| Repo ADRs | [docs/decisions/README.md](docs/decisions/README.md) |
| Dev Caddy route | [docs/infra/buildup.caddy](docs/infra/buildup.caddy) |
