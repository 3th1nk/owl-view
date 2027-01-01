# Changelog

All notable changes to owl-view are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions align with
the IR schema matrix in the README (0.1.x targets owl IR schema 1).

## Unreleased

- Changed: the source is split into zero-dependency native ES modules under `src/` — `owl-view.js` remains the package entry (registers the element, re-exports the public API) and imports `owl-view-element.js`, `ir-render.js`, `formula.js`, `manifests.js` and `styles.js` by relative URL; no build step, npm/CDN/bundler/SSR usage unchanged, the public export set is identical. Direct download now copies the `src/` modules together instead of a single file.
- Added: attachment lists — an `owl-preview-manifest` may carry `attachments` (mail attachments, PDF embedded files) in the archive entry vocabulary (`name` stands in for `path`); they render as a collapsible panel below the document body, open through the same on-demand entry preview with Back to the document scroll position, previous/next through the list, and cached previews. An attachment `ir` URL may return a nested preview manifest (a forwarded mail with its own attachments) or an archive manifest, so nested paths unwind level by level.
- Added: archive browsing enhancements — whole-archive search (flat results with folder paths, local filtering that never rebuilds the search box while typing), sort by name/size/date with a direction toggle, a collapsible folder tree, previous/next file buttons in entry previews, a preview cache per archive session and entry ID, and nested archives (an entry `ir` URL returning another archive manifest).
- Changed: the archive layout follows the element's own width — 720px and wider renders a split view (sidebar beside the listing, kept during entry previews), narrower elements page between listing and tree with a `Folders` / `Files` toggle. Back now unwinds a navigation stack (restores the `mode` attribute of the view it returns to) instead of a single level.
- Changed: `resolvePreviewPlan` reports `category: "archive"` for archive formats (label "Files" for the `ir` mode) and maps archive MIME types (`application/x-tar`, `application/x-7z-compressed`, …); `resolvePreviewManifest` returns `attachments` (normalized entries).
- Added: `owl-archive-manifest` archive browsing — the first screen requests only the manifest; folder-first listing with breadcrumb and up navigation, explicit empty folders, per-entry format/status chips (`encrypted` / `unsupported` / `too_large` / `corrupt` / `error`, plus "No preview" for entries without a source), size and modified metadata; duplicate file names stay separate rows keyed by entry ID.
- Added: on-demand entry previews reuse the full IR/slice/preview/original pipeline (including mode toggles when both `original` and `ir` exist); entry previews get a toolbar Back button (or a fallback bar with `no-toolbar`), return restores directory, selected row and scroll position, and leaving/switching aborts in-flight requests and ignores late responses. Entry failures show a recoverable error view and `owl-error` carries `detail.entry`; `owl-entry` fires per file activation; `owl-loaded` carries `archive: true`.
- Added: exported `resolveArchiveManifest` and `buildArchiveTree`; README/SECURITY/theming hooks updated, demo adds an archive manifest card.
- Changed: archive manifest wire fields align with owl JSON casing and the preview-manifest source vocabulary — canonical `ir` (early-draft alias `preview`), `is_dir` (alias `isDir`), `compressed_size` (alias `compressedSize`); README adds a manifest-protocols overview and standardizes the "slice manifest / preview manifest / archive manifest" naming.
- Changed: slice manifests with any non-`none` `slices` kind now page lazily as flow slices — EPUB `chapters` and future slice kinds work without an owl-view update; `sheets`/`slides` keep their specialized layouts.
- Added: unified preview modes and source selection — `format` names a raw original file, `mode="auto" | "original" | "ir"` picks between the original and the owl IR (availability errors are reported with the available options instead of silently substituting), and the toolbar shows a format-specific mode switch when both sources exist. The mode name `ir` aligns with the manifest `ir` source field.
- Added: `owl-preview-manifest` support (`original` / `ir` URLs resolved relative to the manifest response URL, format inferred from `format` / `mime` / `name`); `ir` may be an IR document or a slice manifest with slices/media resolved from that response URL.
- Added: native original previews — plain text (including Markdown/HTML/CSV/JSON source, decoded from BOM or charset with GB18030 fallback) as `<pre>`, images via `<img>`, PDF via the browser viewer in an `<iframe>`. HTML originals are never rendered as markup, and source URLs are restricted to `http(s):`/`blob:`.
- Added: request cancellation and stale-response protection on `src` / `format` / `mode` / `charset` changes, plus per-document caching so switching modes back and forth does not refetch sources (slice manifests keep lazy loading and neighbor prefetch).
- Added: exported `resolvePreviewPlan`, `resolvePreviewManifest` and `decodeText`; `owl-loaded` now carries `{ src, mode, format }` (and `manifest: true` for slice-manifest modes).
- Tests: happy-dom element test harness (preview manifest auto selection, HTML source-text safety, raw format entry, unavailable modes, abort/stale responses, slice-manifest regression, chapter/future slice kinds, archive listing/status/navigation/back-restore/cancellation, archive field aliases, archive search/sort/tree/split layout/previous-next/preview cache/nested archives, attachment lists with nested paths); 97 tests total.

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
