# Buildup UI Rules (Product Deltas)

Canonical Manova UI rules live in `handbook/docs/orbit/guides/ui-rules.md` and `handbook/docs/orbit/guides/ui-delivery.md` (ADR-078). Do not copy those rules here — record **product deltas only**.

## Buildup deltas

1. **Primary locale & direction:** Persian (`fa`, `dir="rtl"`) is the default locale served at `/`; English (`en`, `dir="ltr"`) is served at `/en` (`localePrefix: "as-needed"`).
2. **Typography:** `Estedad` (with `Inter` fallback for Latin glyphs) is configured for both `font.sans` and `font.data` in `apps/web/public/brand.tokens.json` — matching the fonts bundled and preloaded by `@manovaspace/tokens` and `OrbitFontsHead`.
3. **Host labels:** Technical identifiers such as domains (`buildup.demo.manova.space`), code, and URLs must render with `dir="ltr"`.
4. **Placeholder state:** Until `OQ-brand.1` is resolved, use the default primary seed (`#2563eb`) from `apps/web/public/brand.tokens.json`.
