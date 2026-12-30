# Changelog

All notable changes to owl-view are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions align with
the IR schema matrix in the README (0.1.x targets owl IR schema 1).

## 0.1.2

- Changed: the npm package moved to the `@3th1nk` scope — install `@3th1nk/owl-view`; the unscoped `owl-view` name was unpublished because npm's "owl*" namespace is crowded with unrelated packages (carousel clones, Odoo's OWL framework, OWL-ontology tooling). The `<owl-view>` element tag, the GitHub repository and the release flow are unchanged.

## 0.1.1

- Fixed: resolve the wire-level styles dictionary — cells carrying `style_ref` (owl's interned repeated formats) rendered without their style and number format since 0.1.0; both manifest-lazy and ordinary documents are affected.
- Added: conditional aggregates `COUNTIF` / `SUMIF` / `AVERAGEIF` in the formula engine (operator-prefixed criteria like ">15", case-insensitive text equality).
- Added: `theme` attribute (`light` / `dark` / `auto`) switching the default palette to a dark scheme without touching business-level custom properties.
- Added: unit test suite (vitest, 38 cases over the formula engine, number formatting, page partitioning and styles-dictionary resolution) plus a `test` GitHub Actions workflow; exports `partitionPages` and `resolveStyleRefs` for custom renderers.
- Fixed: `ISBLANK` returned `undefined` instead of `false` for non-blank entries lacking the `blank` flag.
- Docs: framework integration examples (React 19 / Vue 3), `theme` attribute, SECURITY.md.


## 0.1.0 — initial release

- Framework-agnostic `<owl-view>` web component rendering owl IR JSON (schema 1): single zero-dependency ES module, SSR-safe import, no build step required.
- Per-format presentation: slide decks render as 16:9 canvases with provenance-based shape positioning and a pager; spreadsheets render as grids with column-letter/row-number rulers, span-aware merges, and formula cells re-evaluated when no cached value exists; flow documents render continuously.
- Preview chrome built in: format badge, document name, zoom (slider + editable percent + Ctrl+wheel + reset), fullscreen toggle, actions slot for host controls; arrow/PageUp/PageDown/Home/End keyboard navigation; theming through `part` hooks and CSS custom properties.
- Lazy loading from owl slice manifests (`owl -format json-slices`): chrome built from the manifest, slices fetched on activation with neighbor prefetch and visit caching, `owl-slice` progress events.
- Security posture: content built with DOM nodes (no innerHTML), link protocol filtering, style/color validation, media binary stays external to the IR.
