# Changelog

All notable changes to this project will be documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and commits follow [Conventional Commits](https://www.conventionalcommits.org/).

## [Unreleased]

### Added

- Documentation governance guide (`docs/README.md`), `CONTRIBUTING.md`, ADR index/template (`docs/decisions/`), and automated docs validator (`scripts/check-docs.mjs`).
- ADR-002 documenting the Bun workspace monorepo (`apps/web`, `apps/api`, `packages/shared`).

## [0.1.0] - 2026-12-31

### Added

- Initial bilingual (`fa` default RTL, `en` LTR) Next.js 16 + React 19 application with `@manovaspace/ui` and `@manovaspace/tokens`.
- DTCG theme token setup (`brand.tokens.json`) with SSR injection via `OrbitTokensHead`.
- Initial PRD (`docs/product/prd.md`, `docs/product/prd.json`), feature and flow templates, shell flow specs, UI rules/decisions logs, and ADR-001.
- Caddy dev-domain configuration snippet (`docs/infra/buildup.caddy`) for `buildup.demo.manova.space`.
