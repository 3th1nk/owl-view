# owl-view

A framework-agnostic web component that renders [owl](https://github.com/3th1nk/owl)
IR JSON — the structured document data produced by `owl -format json` or the
`owl.MarshalJSON` API — in the browser.

The rendered contract is owl's IR schema
([docs/ir-schema.md](https://github.com/3th1nk/owl/blob/v0.2.0/docs/ir-schema.md),
pinned to the owl release; see the version matrix below):
a node pool with body-layer blocks (titles, paragraphs, lists, tables, images,
code, formulas), block styles, and page facts. owl-view turns that into
readable HTML; it is a content preview, not a layout-faithful reproduction of
the source document.

## Installation

The component is zero-dependency native ES modules — no build step, no
framework peer deps. `src/owl-view.js` is the package entry: it registers the
`<owl-view>` element and re-exports the public API, and imports its sibling
modules by relative URL (all inside `src/`). Three ways to consume it:

**npm / pnpm** (published — registry and mirror):

```sh
npm install @3th1nk/owl-view
```

```js
import '@3th1nk/owl-view'; // registers the <owl-view> custom element
// named exports also available: OwlViewElement, renderIR, evalFormula, ...
```

Works with any bundler (Vite/webpack/esbuild roll it up like any other
module); importing it in Node for SSR rendering is safe — the custom element
only registers in a browser context.

**CDN** (jsdelivr/unpkg serve the npm package):

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/@3th1nk/owl-view@0.2/src/owl-view.js"></script>
```

The CDN serves the whole package, so the entry's relative imports of its
sibling modules resolve alongside it.

**Direct download**: copy the `src/` modules together — `owl-view.js` (the
entry), `owl-view-element.js`, `ir-render.js`, `formula.js`, `manifests.js`,
`styles.js`, `i18n.js` — plus `src/owl-view.d.ts` for TypeScript editors, into
one directory on any static server and reference the entry with
`<script type="module">`. Its relative imports resolve within that directory;
no build step is needed.

Publishing checklist for maintainers: the `package.json` at the repo root is
publish-ready (`files` ships `src/` only; `exports` maps the type
definitions). Release is tag-driven: bump `version`, push `v0.x.y` and
`.github/workflows/publish.yml` smoke-checks the build, publishes via npm
**trusted publishing** (OIDC — no tokens, no OTP, provenance automatic) and
creates the GitHub Release; write the release notes on the GitHub Releases
page (the workflow seeds the body with the compare link). One-time setup on
npmjs.com → package Settings → **Trusted Publisher** → GitHub Actions →
`3th1nk/owl-view` + workflow filename `publish.yml`. The very first publish
of a brand-new package cannot go through OIDC (npm/cli#8544): publish it
manually once, then bind the Trusted Publisher — the tag workflow skips
versions already on npm. Manual fallback: a
granular bypass-2FA token (`npm config set
//registry.npmjs.org/:_authToken=<token>` then
`npm publish --registry=https://registry.npmjs.org`; mirror registries do
not serve auth) — but npm sunsets bypass tokens on 2027-02-28, so prefer the
workflow. Version the package in lockstep with the IR schema matrix below
(0.2.x targets schema 1).

## Using with frameworks

The element is a standard custom element, so framework integration is
attribute- and event-level — no wrappers or adapters needed.

**React 19+** binds custom element attributes natively:

```jsx
import '@3th1nk/owl-view';

function Preview({ src, onClose }) {
  return (
    <owl-view src={src} theme="dark" hide-name=""
      onowl-slice={(e) => console.log('slice', e.detail.index)}
      style={{ height: '70vh', display: 'block' }} />
  );
}
```

(React ≤ 18 sets only string attributes through JSX; pass complex config via
`ref` and `el.setData(doc)`.)

**Vue 3** treats dash-named tags as native elements in SFCs; for in-DOM
templates register the tag:

```js
app.config.compilerOptions.isCustomElement = (tag) => tag === 'owl-view';
```

```vue
<owl-view :src="irUrl" :theme="appTheme" @owl-loaded="onReady" />
```

Events arrive as plain DOM `CustomEvent`s (`owl-loaded`, `owl-error`,
`owl-slice`, `owl-zoom`) — use the framework's native event binding
(`onowl-*` in JSX, `@owl-*` in Vue templates).

## Usage

```html
<script type="module" src="./src/owl-view.js"></script>
<owl-view src="sample.json"></owl-view>
```

Attributes:

| Attribute | Meaning |
|---|---|
| `src` | URL of the IR JSON document, slice manifest, preview manifest or archive manifest. Setting or changing it loads and renders. |
| `format` | Names the raw original file at `src` (e.g. `pdf`, `txt`, `md`, `html`, `png`, `json`). Without it, `src` is loaded as JSON and classified by structure (IR, slice manifest, preview manifest, archive manifest). |
| `mode` | `auto` (default) / `original` / `ir`. Chooses between the original file and the owl IR; an unavailable explicit mode shows an error instead of substituting another source. |
| `charset` | Optional encoding override for raw text-like originals (defaults to BOM, then the response `Content-Type` charset, then UTF-8 with GB18030 fallback). |
| `base` | Base URL for resolving media refs (defaults to the `src` directory). |
| `hide-name` | Drop the document name from the toolbar (e.g. when the business layer shows its own title). |
| `no-toolbar` | Render without the toolbar entirely (pure content; tabs/pager still work). |
| `theme` | `light` (default) / `dark` / `auto` (follow the OS preference). Only swaps the default palette — explicit custom properties still override it, and changing it never re-renders. |
| `lang` | UI language for the component chrome (`en` / `zh` built in; see Localization). Defaults to the nearest ancestor or document `lang`, else English; changing it re-renders live without refetching. |

The presentation attributes re-render live when toggled, for both `src` and
`setData` usage.

## Localization

The component chrome ships in English and Simplified Chinese. The standard HTML `lang` attribute selects the table — on the element itself or inherited from the nearest ancestor / `<html>`; missing or unsupported tags fall back to English. Changing `lang` re-renders the chrome live without refetching.

```html
<owl-view src="report.json" lang="zh-CN"></owl-view>
```

Built-in messages cover the toolbar controls and mode buttons, the archive browser (search, sort, folder tree, breadcrumbs, counts, empty states), attachments, status chips and error messages. `resolvePreviewPlan({ ..., lang })` and `renderIR(ir, container, { lang })` accept the same tag. Add or override a locale with `registerLocale(lang, messages)` — values are strings or functions; keys not supplied inherit from the closest existing table (or English):

```js
import { registerLocale } from '@3th1nk/owl-view';
registerLocale('ja', {
  searchPlaceholder: '検索',
  itemCount: (n) => `${n} 件`,
});
```

The full key set and built-in tables live in `src/i18n.js`.

Programmatic use (avoids fetch/CORS — hand the JSON over from your own
backend call):

```js
import { OwlViewElement } from '@3th1nk/owl-view';
document.querySelector('owl-view').setData(irDocument);
```

Events: `owl-loaded` carries `{ src, mode, format }` (plus `manifest: true`
for slice-manifest modes or `archive: true` for archive manifests) and
`owl-error` carries `{ src, error }` (with `index` for a failed slice and
`entry` for an archive entry or attachment failure); slice-manifest mode adds
`owl-slice` on every tab/pager activation (`{ index, entry }`), archive mode
and attachment lists add `owl-entry` when a file or attachment preview is
opened (`{ entry }`).

## Manifest protocols

owl-view recognizes three `kind`-discriminated JSON manifests (`schema: 1`),
dispatched by structure when `src` is loaded without `format`:

| kind | Producer | Purpose | Payload/link fields |
|---|---|---|---|
| `owl-preview-manifest` | host | single-file dual source (original + IR) with optional embedded-file list | `original` / `ir` URLs; optional `attachments[]` in the archive entry vocabulary |
| `owl-archive-manifest` | host | archive directory listing with on-demand entry previews | per entry: `original` / `ir` (optional) |
| `owl-slice-manifest` | owl core (`owl -format json-slices`, `owl.StreamSlices`) | sharded IR for one document (sheets/slides/pages/chapters/...) | `entries[].file` IR files |

The kinds stay separate because they answer different questions and have
different producers: a slice manifest is generated by owl core for one
document's internal sharding, while preview and archive manifests are
host-authored source manifests/listings. Merging them into one superset
schema would force every consumer to validate unrelated optional fields. They
share the same envelope (`kind` + `schema`), response-URL-relative URL
resolution, the `http(s):`/`blob:` URL allowlist, and the source-field
vocabulary (`original` / `ir`). Multiword wire fields follow owl's JSON
casing (`is_dir`, `compressed_size`); the camelCase/early-draft aliases
`isDir`, `compressedSize` and `preview` are accepted for archive entries.

Attachments stay inside the preview manifest instead of becoming a fourth kind: they describe the parts of one file, exactly like `original`/`ir` describe its sources, and they reuse the archive entry vocabulary (`id`, `name`, `size`, `modified`, `format`/`mime`, `original`, `ir`, `encrypted`, `status`, `error`), so the same row rendering, status chips and on-demand preview pipeline serve both.

## Preview modes and sources

A document can have an **original** source (raw bytes rendered natively) and
an **IR** source (owl IR or a slice manifest). `mode="auto"` picks the
format-appropriate one; when both are present, a compact icon switch floats at
the top-right corner of the content area (pinned over the scrolling content)
and flips between them — code brackets for the original / source view and an
eye for the rendered IR view, with the format-specific label (see the table
below) as the button's tooltip and accessible name. Explicit
`mode="original"` / `mode="ir"` is honored or reported with the available
options — owl-view never silently falls back to a different mode than the
one requested.

| Format | `auto` default | Toggle labels (tooltip / aria-label) | Original rendering |
|---|---|---|---|
| PDF | original | Original / Reading | browser native viewer in an `<iframe>` |
| Images (PNG/JPEG/GIF/WebP/BMP/AVIF/SVG/ICO) | original | Original / Text | `<img>` |
| TXT / plain text | original | Original / Reading | `<pre>` with decoding (BOM, charset, UTF-8 → GB18030) |
| Markdown | IR, else source text | Source / Preview | `<pre>` source text |
| HTML | IR, else source text | Source / Content | `<pre>` source text (never rendered markup) |
| CSV / TSV | IR, else source text | Source / Table | `<pre>` source text |
| JSON / XML / YAML / TOML | source text | Source / Content | `<pre>` source text |
| Archives (ZIP/TAR/GZ/BZ2/XZ/7z/RAR) | IR (the file listing) | Original / Files | not supported |
| Office / OFD / EPUB / RTF / EML / MSG | IR | — | not supported |

Three input shapes:

```html
<!-- existing IR / slice manifest: unchanged, always IR -->
<owl-view src="/documents/123/ir.json"></owl-view>
<owl-view src="/documents/124/manifest.json"></owl-view>

<!-- raw original file, no JSON probing; no extension needed -->
<owl-view src="/documents/125/original" format="txt"></owl-view>
<owl-view src="/documents/126/original" format="pdf" mode="original"></owl-view>

<!-- dual-source preview manifest, switching on demand -->
<owl-view src="/documents/123/preview.json"></owl-view>
<owl-view src="/documents/123/preview.json" mode="ir"></owl-view>
```

A minimal preview manifest (`kind: "owl-preview-manifest"`) — the host
decides which URLs to expose and validates permissions:

```json
{
  "kind": "owl-preview-manifest",
  "schema": 1,
  "name": "采购合同.pdf",
  "format": "pdf",
  "mime": "application/pdf",
  "size": 1837200,
  "original": "/files/123/original",
  "ir": "/files/123/ir.json"
}
```

`original` and `ir` resolve relative to the manifest response URL; `ir` may
point at an owl IR document or a slice manifest (relative slice/media URLs
then resolve from that response URL). Only the source needed for the active
mode is requested: opening a PDF original fetches the manifest only —
neither the PDF bytes nor the IR are requested until `original` is rendered
natively or the user switches to `ir`. Fetches are aborted when the
mode or `src` changes, and late responses are ignored. Loaded sources are
cached per document so switching back does not refetch. `src`/`format`
changes and mode switches reset the view to the selected source.

Original previews never execute document scripts: HTML originals are shown as
source text, source URLs are restricted to `http(s):`/`blob:`, and text is
assigned through `textContent`. PDF originals rely on the browser's native
viewer, so the host must ensure the `original` URL serves the declared
document type (and not untrusted HTML).

Migration note: early 0.1.x drafts named this mode `content`; the canonical
value is now `ir` (matching the manifest `ir` field). Consequently
`resolvePreviewPlan` accepts `hasIR` (not `hasContent`) and returns
`mode`/`modes` values `original`/`ir`, `labels.ir`, and `category` from
`pdf|image|markdown|html|csv|text|data|archive|ir|unknown`.

### Attachments (preview manifest `attachments`)

Mail attachments, PDF embedded files and Office embedded documents (OOXML DOCX/XLSX/XLSB/PPTX `word|xl|ppt/embeddings/` parts and ODF `Object N/` subdocuments) list below the document body when the preview manifest carries an `attachments` array; nothing is fetched for them until one is opened, and the host maps each entry to owl's attachment API (`owl.Inspect` / `owl.OpenAttachments` → `Attachments.List` / `Read` / `Parse` with the same 1-based ID):

```json
{
  "kind": "owl-preview-manifest",
  "schema": 1,
  "name": "季度邮件.eml",
  "format": "eml",
  "ir": "body.json",
  "attachments": [
    { "id": "1", "name": "报价单.pdf", "size": 1837200, "modified": "2026-12-30 09:00:00", "format": "pdf", "original": "attachments/1/raw", "ir": "attachments/1/ir.json" },
    { "id": "2", "name": "转发邮件.eml", "size": 4096, "format": "eml", "ir": "attachments/2/preview.json" },
    { "id": "3", "name": "附件包.zip", "size": 20480, "format": "zip", "ir": "attachments/3/manifest.json" },
    { "id": "4", "name": "机密.xlsx", "status": "encrypted" }
  ]
}
```

Attachment entries use the archive entry rules (`name` stands in for `path`, URLs resolve relative to the manifest response URL and only `http(s):`/`blob:` pass, entries without `ir`/`original` stay listed but disabled with their status chip). The panel header toggles it collapsed without re-rendering the body. Opening an attachment previews it through the same pipeline as an archive entry — format-appropriate auto selection, mode toggles when both sources exist, previous/next through the listed attachments — with **Back** returning to the document at the same scroll position and the row marked; loaded previews are cached per document. An attachment `ir` URL may return another preview manifest (a forwarded mail with its own attachments) or an archive manifest (a ZIP attachment), so nested paths unwind one level at a time with **Back**.

## Archive browsing (owl-archive-manifest)

Point `src` at an `owl-archive-manifest` and the element renders a
folder-first archive browser without fetching entry payloads: the first screen
requests only the manifest. The host owns archive access and generates the
manifest; entry paths are display labels, IDs are opaque identities, and
entry URLs stay under host control.

```json
{
  "kind": "owl-archive-manifest",
  "schema": 1,
  "name": "项目资料.zip",
  "format": "zip",
  "entries": [
    {
      "id": "1",
      "path": "合同文件/采购合同.pdf",
      "size": 1280000,
      "compressed_size": 512000,
      "modified": "2026-12-30 09:00:00",
      "format": "pdf",
      "original": "entries/1/original",
      "ir": "entries/1/ir.json"
    },
    { "id": "2", "path": "空目录/", "is_dir": true },
    { "id": "3", "path": "加密/合同.pdf", "status": "encrypted" },
    { "id": "4", "path": "损坏/坏文件.docx", "status": "corrupt", "error": "unexpected end of file" }
  ]
}
```

Entry fields: `id`, `path`, `is_dir` (or a trailing `/`), `size`,
`compressed_size`, `modified`, `format`/`mime`, `original`, `ir`, `encrypted`,
`status` and `error`; the early-draft aliases `isDir`, `compressedSize` and
`preview` (for `ir`) are also accepted. `status` values
`encrypted`/`unsupported`/`too_large`/`corrupt`/`error` render as status chips
(unknown strings are shown as-is; `encrypted: true` also shows Encrypted).
Entries without `ir` and `original` are listed but not clickable and get
a "No preview" chip — one broken entry never blocks browsing the rest.

How it behaves:

- **Listing**: folders render before files (manifest order within each group by default); implicit parent folders are created from paths, explicit empty folders stay visible, and duplicate file names remain separate rows keyed by entry ID. Each file row shows its name, format chip, status chip and size/modified metadata; folder rows show their child item count (immediate files + subfolders, `0 items` for an empty folder) instead of size/time — implicit parent folders carry no timestamp, so explicit directory entries drop theirs too; `archive-count` reports the current directory's item count.
- **Sort**: the sort select (`archive-sort`) orders files and folders by name, size or date, the direction button (`archive-sort-dir`) shows both arrows with the active direction highlighted and flips the direction on click, and `Default` returns to manifest order; the folder tree follows the same order.
- **Search**: the search box (`archive-search`) filters the whole archive flat — case-insensitive substring on the full path — and lists the matches with their folder path next to the name (`archive-path`), a `Search: …` breadcrumb and a match count; picking the archive-name breadcrumb clears the search. Filtering is local: nothing is fetched, and the search box is never rebuilt while typing, so IME composition is not interrupted.
- **Navigation**: breadcrumb buttons, a left-arrow button (`archive-up`) left of the breadcrumb and the collapsible folder tree (`archive-tree`, folders only, the current folder marked, ancestors kept expanded) move between folders. Tree rows show a folder icon and child item count (expandable folders show a caret, leaf folders keep the caret slot blank, `0 items` marks an empty folder). The left arrow walks up one path level at a time: the parent folder inside an archive, and at a nested archive's root back to the outer listing (same glyph as the preview Back button, placed in the same spot as the folder up button). An empty directory (or archive) shows `Empty folder` / `Empty archive`; a search without hits shows `No matches`.
- **Layout**: elements at least 720px wide render a split view — sidebar (search, sort, tree) beside the listing — and keep that sidebar while an entry preview occupies the right pane, so a folder click or a search returns to the listing directly. Narrower elements render one page at a time with a `Folders` / `Files` toggle (`archive-tree-toggle`). The layout follows the element's own width, not the viewport, so a viewer embedded in a narrow pane on a wide screen still gets the single-page form.
- **On-demand preview**: clicking a file fetches its `ir` URL or uses `original` when only raw bytes are provided. An `ir` URL may return an owl IR document, a slice manifest (slices and media resolve from that response URL), another archive manifest (a nested ZIP: its listing takes over the view and the archive bar's left arrow returns to the outer listing) or a preview manifest (a nested document with its own sources and attachments). Entries reuse the full preview-mode pipeline, including format-appropriate auto selection and mode toggles when both `original` and `ir` are present.
- **Previous/next**: entry previews show a joined `‹` / `›` stepper (`part="nav"` group with `prev` / `next` buttons, tooltip: the neighbor's name) beside the document name — kept apart from the standalone back arrow at the far left — that moves through the openable files of the listing they were opened from, in display order (search results and sort included); entries without a preview source are skipped.
- **Back and state**: the left arrow is the single back/up control — entry previews show it in the toolbar (or a fallback bar with `no-toolbar`), archive listings show it in the archive bar. It unwinds one level at a time and restores the directory, selected row, scroll position and the `mode` attribute of the view it returns to. Opened previews are cached per archive session (the `src` load) and entry ID, so going back and reopening — or stepping previous/next — never refetches; changing `src` starts a new archive and a fresh cache.
- **Cancellation**: leaving a preview or switching files aborts in-flight fetches and ignores late responses, so a slow earlier entry cannot overwrite the current view. Preview failures render an error view with the left-arrow Back button and dispatch `owl-error` with `detail.entry`.

All entry URLs resolve relative to the manifest response URL and are limited to `http(s):`/`blob:`; relative preview media/slice URLs resolve from the preview response URL. Archive paths are never mapped to the local filesystem by owl-view, and archive HTML is previewed through owl IR (or source text for `original`), never executed in the page.

## Preview chrome

The element ships the read-only preview chrome, so a business layer can
present it as-is — the typical integration is a dialog around the element:

```html
<dialog id="preview">
  <owl-view src="/ir/report.xlsx.json">
    <button slot="actions" onclick="document.getElementById('preview').close()">✕</button>
  </owl-view>
</dialog>
<style>
  dialog owl-view { display: block; width: 100%; height: 100%; --owl-height: 100%; }
</style>
```

One bar serves as both dialog header and toolbar; the slotted button is
projected to the right end of the toolbar, next to fullscreen. For pure
content embedding, add the `no-toolbar` attribute and build your own chrome.

- **Toolbar**: format badge and document name (from `source`), zoom controls
  (`−`/status/`+`/reset, `Ctrl`+wheel over the content, applied as CSS
  `zoom`; omitted in the archive listing where they do not apply), and a
  fullscreen toggle when the Fullscreen API is available.
- **Navigation**: slide decks flip one slide per page (`‹ n/N ›` pager);
  workbooks show Excel-style sheet tabs (real worksheet names) and flip one
  worksheet per page; flow documents render continuously without navigation;
  archives navigate folders with a breadcrumb bar, a folder tree and search,
  and entry previews add a left-arrow Back plus previous/next file buttons.
- **Keyboard**: when the element has focus — `←`/`→`, `PageUp`/`PageDown`,
  `Home`/`End` switch pages or worksheets.
- A loading notice is shown while the IR is being fetched.

Theming hooks: `part="toolbar"`, `badge`, `doc-name`, `mode`, `mode-btn`,
`back`, `nav`, `prev`, `next`, `tool`, `actions`, `zoom-slider`, `zoom-input`, `tabs`, `tab`, `page`,
`pager`, `pager-btn`, `pager-status`, `loading`, `error`, `original`,
`original-text`, `original-image`, `original-pdf`, `archive-bar`, `archive-tree-toggle`,
`archive-up`, `breadcrumb`, `breadcrumb-btn`, `archive-count`, `archive-frame`, `archive-side`, `archive-tools`, `archive-search`, `archive-sort`, `archive-sort-dir`, `archive-tree`, `archive-tree-btn`, `archive-caret`, `archive-main`, `archive-page`, `archive-list`, `archive-path`,
`archive-row`, `archive-name`, `archive-icon`, `archive-format`,
`archive-status`, `archive-meta`, `archive-empty`, `attachments`, `attachments-toggle`, `attachments-list`, `attachment-group`, `attachment-label`, plus the content parts
below. Paged documents
render as a fixed-height preview viewport (`height: var(--owl-height,
70vh)`, overridable): the toolbar and the navigation pin to the top and
bottom edges while the pages scroll inside, so the sheet tabs and pager
stay visible and stable regardless of zoom or content size. Flow documents
keep their natural height. The whole chrome breathes through
`padding: var(--owl-pad, 0.7rem 1rem)` on the content root.

## Lazy loading (slice manifests)

Point `src` at an owl slice manifest — the output of `owl -format json-slices`
(`manifest.json` plus one standalone IR file per worksheet, slide, PDF/OFD
page, EPUB chapter, or future flow-slice kind) — and the element switches to
on-demand loading: the chrome (toolbar, sheet tabs or pager) is built from the
manifest alone, the first slice is fetched immediately, the next entry
prefetches in the background, and every other slice loads when its tab or
page is first activated (visited slices stay cached for instant revisits).
This keeps large workbooks, decks and page documents out of one big payload:
first paint cost is the manifest plus a single slice. A manifest with a
single slice degrades to ordinary document rendering. `sheets` and `slides`
get their specialized layouts; every other non-`none` `slices` kind
(including `chapters` and future kinds) pages through flow shells with the
shared pager. The `owl-slice` event fires on each activation (`detail.index`,
`detail.entry`) so a business layer can track progress; `owl-loaded` fires
when the first view is ready. Programmatic use: `el.loadManifest(manifest, src)`.

## Serving and compression

IR JSON is dominated by repetitive cell grids and compresses extremely well —
serve it with gzip or brotli enabled (nginx: `gzip on; gzip_types
application/json;`, Caddy and most cloud load balancers do this by default).
Measured on the demo fixtures: the xlsx IR drops 35.3 KB → 3.3 KB (-91%),
the pptx IR 24.7 KB → 3.7 KB (-85%), and the seven component modules (177 KB
raw, imported as seven files) land at about 50 KB gzip / 43 KB brotli in total
(-72% / -76%); sliced payloads shrink the same way, so a worksheet slice that
decodes to a few KB crosses the network at a fraction of that. The browser
decompresses transparently — nothing changes in owl-view.

`demo/server.py` is a zero-dependency demo server that mirrors this in
production miniature: no-cache headers (safe to iterate) plus transparent
gzip negotiation. Run it with `npm run demo` (or
`python3 demo/server.py [port]`) and open http://127.0.0.1:8080/demo/; the
browser devtools network panel shows the compressed transfer sizes.

## Browser support

owl-view targets evergreen browsers; there is no IE11 or legacy Edge support
and no polyfill bundle. The binding constraints are CSS `zoom` (the zoom
controls' core mechanism, interoperable since Firefox 126, May 2024) and
`::part()` theming hooks (full since Safari 16.4):

| Browser | Baseline | Notes |
|---|---|---|
| Chrome / Edge | ≥ 88 | `aspect-ratio` is the oldest requirement |
| Firefox | ≥ 126 | CSS `zoom`; earlier versions render but zoom controls do nothing |
| Safari | ≥ 16.4 | `::part()` theming; content renders on 15+ with default theming |

Everything else used — custom elements v1, shadow DOM v1, ES modules,
`ResizeObserver`, the Fullscreen API, `fetch` — predates those floors. The
`<dialog>` element appears only in the demo page, not in the component.
Importing the module in Node (SSR) is safe; registration is guarded by
`typeof window`.

## Version matrix

owl-view targets the IR schema version (`schema` field of the JSON). The IR
evolution policy guarantees that newer schemas only add optional fields, so a
renderer keeps working across minor growth; documents from a **newer** schema
version than the component supports render with a notice.

| owl-view | owl IR schema | owl release |
|---|---|---|
| 0.2.x | schema 1 | v0.2.0 |
| 0.1.x | schema 1 | v0.1.0 |

## Rendering scope

owl-view is a content preview for business-layer embedding, not a
layout-faithful reproduction of the source document. The presentation
boundary by document kind:

- **Slides and spreadsheets** (IR group kinds `slide`/`sheet`) render as
  discrete pages with a built-in pager: one slide per page (the page frame
  keeps the deck's canvas aspect ratio from the IR page facts), one worksheet
  per page. When the slide's shapes carry provenance bounding boxes
  (`Prov[].bbox`, populated by owl for decks with explicit or inherited
  placeholder geometry), shapes are positioned on the slide canvas at their
  slide coordinates; decks without geometry fall back to flow layout.
  Worksheet pages render as spreadsheet grids: column-letter and
  row-number rulers derived from the cells' source coordinates, numeric cells
  right-aligned, and formula cells re-evaluated by the built-in evaluator
  (arithmetic, comparisons, `SUM`/`AVERAGE`/`MIN`/`MAX`/`COUNT`/`IF`/… and
  cell ranges) when the file carries no cached result — files saved by Excel
  or LibreOffice show their stored values, and the formula stays as the
  cell's tooltip either way.
- **Flow documents** (DOCX/ODT/HTML/Markdown/…) carry no page geometry in the
  IR, so they render as one continuous page. Faithful pagination is not
  possible from the data and is not faked.
- **Original previews** bypass the IR entirely: plain text (including
  Markdown/HTML/CSV source) renders in a wrapping `<pre>` with the zoom
  controls applied, images render at natural aspect ratio in `<img>`, and
  PDFs load in the browser's built-in viewer inside the preview viewport.
  The original is not parsed by owl, so OCR/IR features (search, tables,
  reading order) require switching to the IR mode.

Content model:

- Body layer only (page furniture, speaker notes, watermarks and invisible
  OCR text layers are omitted).
- Titles map to `h1`–`h6`; lists to `ol`/`ul` (ordered flag from
  `md.ordered`); tables render spans, headers, cell styles and cell links;
  images resolve through `Media` refs; code and formulas render as blocks
  (LaTeX kept as text in `data-latex`); node and cell links render as
  anchors.
- Block styles (font, size, bold/italic/underline/strike, color, highlight,
  alignment) apply inline.
- Recursively merged attachments (IR group kind `attachment`, produced by
  owl's `WithRecursion`) render as labeled sections (`part="attachment-group"` /
  `attachment-label`, the label is the source path chain) so embedded
  document content is distinct from the host body.
- Unknown node types and fields are ignored rather than dropped.

Not rendered: run-level mixed styles inside a paragraph, charts as graphics
(owl projects them as data tables), canvas-style shape placement (shape
bounding boxes are present in `Prov` for consumers that want them), printing
or export. All chrome parts listed above apply to the pager and tabs too.

## Security posture

Content is built with DOM nodes (`createElement`/`textContent`), never HTML
strings. Link targets are protocol-filtered to http/https/mailto — unfiltered
`javascript:` targets are a known risk of document preview libraries, and owl
renders untrusted documents the same way. Color and highlight values are
validated against the IR contract (`#RGB`/`#RRGGBB`/`#RRGGBBAA`) before
reaching inline styles. Theming happens through CSS custom properties
(`--owl-*`) and `::part()` selectors; the content root exposes `part="doc"`,
blocks expose their element part names.

Original previews add the same defense in depth: manifest/source URLs are
restricted to `http(s):`/`blob:` (a `javascript:` or `data:` URL in a
manifest is dropped), HTML/Markdown/CSV originals are always displayed as
plain text via `textContent`, and images use `<img>` (SVG scripts do not run
in image context). PDF originals use a plain `<iframe>` with the browser's
native viewer — this is a trust boundary: the host must serve the declared
document type at the `original` URL (validate response `Content-Type` and
access control) rather than untrusted HTML.
