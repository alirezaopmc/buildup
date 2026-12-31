# Documentation & Spec Management

This guide defines how product specs, user flows, UI decisions, and architecture decisions are organized, kept in sync, and reviewed in `buildup`.

## Docs-first lifecycle

Every feature moves through these stages in order:

```text
Open question (OQ-*)
  → PRD scope update (docs/product/prd.md + docs/product/prd.json)
  → Feature spec (docs/product/features/<module>-<slug>.md)
  → User flow spec (docs/flows/<module>/<flow>.md) — owner-approved before UI code
  → Technical decision / ADR (docs/decisions/NNN-*.md) if irreversible or architectural
  → Implementation (apps/web, apps/api, packages/shared)
  → QA traceability update (docs/product/qa-traceability.md)
  → Decision log update (docs/product/decisions.md or docs/ui/decisions.md)
```

Do not build new feature UI before its PRD entry and flow spec are approved. Bug fixes restoring already-specified behavior and copy-only edits are exempt.

## Source-of-truth map

Each fact lives in **one** canonical home. Link across documents instead of duplicating rules or specs.

| Artifact | Path | Kind | Update policy |
| --- | --- | --- | --- |
| Agent routing guide | `../AGENTS.md` | Binding repo rules | Update when commands, paths, or conventions change |
| Product summary & ID scheme | `../PRODUCT.md` | Overview | Update when vision, personas, or environments change |
| PRD (narrative) | `product/prd.md` | Spec (source) | Update with every scope, module, or requirement change |
| PRD (machine / printable JSON) | `product/prd.json` | Spec (structured) | Keep in sync with `product/prd.md` in the same PR |
| Feature specs | `product/features/` | Spec | One file per capability, copied from `_template.md` |
| User flow specs | `flows/` | Spec | One file per journey, copied from `_template.md` |
| Milestones | `product/milestones.md` | Phase plan | Delivery phases only — never task checkboxes |
| Information architecture | `product/information-architecture.md` | Spec | Routes, API surfaces, visibility, navigation chrome |
| State machines | `product/state-machines.md` | Spec | Entity lifecycles, allowed transitions, guards |
| Glossary | `product/glossary.md` | Vocabulary | Canonical Persian (`fa`) and English (`en`) terms |
| Open questions | `product/open-questions.md` | Mutable tracker | Move answered rows to a decision log; keep IDs stable |
| Product & tech decisions | `product/decisions.md` | Append-only log | Short decision records (`DEC-*`) with rationale |
| UI rules (deltas only) | `ui/rules.md` | Rules | Product-specific UI deltas only (do not copy kit rules) |
| UI owner decisions | `ui/decisions.md` | Append-only log | Record owner UI/flow approvals the same day |
| QA traceability | `product/qa-traceability.md` | Evidence table | Map `F-*` / `UF-F-*` IDs to verification evidence |
| Architecture decisions (ADRs) | `decisions/` | Numbered records | Copy from `_template.md`; statuses `proposed \| accepted \| deprecated \| superseded` |
| Deployment & operations | [deployment.md](deployment.md) | Operations guide | Local startup, env vars, container topology, Playwright egress isolation, secrets, operational endpoints |
| Dev edge config | `infra/buildup.caddy` | Reference config | Caddy route snippet for `buildup.demo.manova.space` |

## Traceability ID rules

Use stable IDs across PRD, feature specs, flow specs, PRs, tests, and QA traceability:

- `F-buildup.<module>.<number>` — feature or capability (for example `F-buildup.shell.001`)
- `UF-F-buildup.<module>.<number>` — user flow derived from a feature
- `OQ-<area>.<number>` — unresolved question
- `DEC-<area>.<number>` — resolved product or technical decision
- `ADR-NNN` — architecture decision record in `docs/decisions/NNN-<slug>.md`

Never renumber an ID after it appears in code, specs, tests, or release notes. Mark obsolete items as deprecated or superseded and allocate a new ID when scope changes.

## Where decisions go

| Question | Put it here |
| --- | --- |
| Product scope, stack choice, or answered `OQ-*` | `product/decisions.md` |
| Owner approval of a screen, layout, copy, or flow spec | `ui/decisions.md` |
| Irreversible architecture, repo structure, security, or data-model decision | `decisions/NNN-<slug>.md` |

## Keeping `prd.md` and `prd.json` in sync

When changing modules, features, user flows, risks, or open questions:

1. Edit `product/prd.md` and `product/prd.json` in the **same PR**.
2. Every `features[].module_id` in `prd.json` must match an existing `modules[].id`.
3. Every `features[].user_flows[].spec` path must point to an existing file under `docs/flows/`.
4. Run the docs check before opening or merging the PR:

```bash
bun scripts/check-docs.mjs
```

## Editing templates

- New feature spec: copy `product/features/_template.md` → `product/features/<module>-<slug>.md` and add a row to `product/features/README.md`.
- New user flow spec: copy `flows/_template.md` → `flows/<module>/<flow>.md` and add a row to `flows/README.md`.
- New ADR: copy `decisions/_template.md` → `decisions/NNN-<slug>.md` and add a row to `decisions/README.md`.

## Validation

Run `bun scripts/check-docs.mjs` to validate:

- Required top-level sections and schema integrity of `docs/product/prd.json`.
- `features[].module_id` references match declared `modules[].id`.
- `features[].user_flows[].spec` paths exist on disk.
- Relative Markdown links in repo docs resolve to existing files (template placeholders skipped).
