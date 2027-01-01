// Shadow-DOM stylesheet shared by the element and standalone renderIR containers.

export const CSS = `
:host { display: block; }
/* Dark theme: opt-in through the "theme" attribute — light (default) keeps
   today's palette, "dark" swaps the palette below, "auto" follows the OS
   preference. Values defined here stay *defaults*: a business layer that sets
   the same custom properties on the element (inline) or an ancestor still
   overrides them, exactly like in the light theme. */
:host([theme='dark']) {
  color-scheme: dark;
  --owl-text-color: #e8eaed;
  --owl-page-bg: #1b1d20;
  --owl-page-border: #34383d;
  --owl-sheet-bg: #1b1d20;
  --owl-border-color: #3a3f45;
  --owl-header-bg: rgba(255, 255, 255, 0.09);
  --owl-ruler-color: #9aa3ad;
  --owl-muted-color: rgba(200, 206, 214, 0.9);
  --owl-code-bg: rgba(255, 255, 255, 0.08);
  --owl-accent-color: #4fa08a;
}
@media (prefers-color-scheme: dark) {
  :host([theme='auto']) {
    color-scheme: dark;
    --owl-text-color: #e8eaed;
    --owl-page-bg: #1b1d20;
    --owl-page-border: #34383d;
    --owl-sheet-bg: #1b1d20;
    --owl-border-color: #3a3f45;
    --owl-header-bg: rgba(255, 255, 255, 0.09);
    --owl-ruler-color: #9aa3ad;
    --owl-muted-color: rgba(200, 206, 214, 0.9);
    --owl-code-bg: rgba(255, 255, 255, 0.08);
    --owl-accent-color: #4fa08a;
  }
}
.owl-doc {
  line-height: 1.55;
  font-family: var(--owl-font, system-ui, sans-serif);
  color: var(--owl-text-color, inherit);
  outline: none;
  box-sizing: border-box;
  padding: var(--owl-pad, 0.7rem 1rem);
  /* Flex column: toolbar/nav pinned, page area takes the rest. When the
     host element is height-constrained (dialog embedding) the page area
     scrolls internally; unconstrained, height:100% resolves against an
     auto-height host and the whole document grows naturally. */
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.owl-doc:fullscreen { background: var(--owl-page-bg, #fff); }
.owl-doc h1, .owl-doc h2, .owl-doc h3, .owl-doc h4, .owl-doc h5, .owl-doc h6 { line-height: 1.25; margin: 0.8em 0 0.4em; }
.owl-doc p { margin: 0.4em 0; }
.owl-doc table { border-collapse: collapse; margin: 0.6em 0; }
.owl-doc th, .owl-doc td { border: 1px solid var(--owl-border-color, #bbb); padding: 4px 8px; vertical-align: top; }
.owl-doc th { background: var(--owl-header-bg, rgba(128,128,128,0.12)); }
.owl-doc pre { background: var(--owl-code-bg, rgba(128,128,128,0.1)); padding: 8px 10px; overflow-x: auto; border-radius: 4px; }
.owl-doc img { max-width: 100%; }
.owl-doc .owl-extra-links { font-size: 0.85em; margin: 0.2em 0 0.4em; }
.owl-doc .owl-formula-cell { color: var(--owl-muted-color, rgba(128,128,128,0.95)); font-family: var(--owl-code-font, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 0.92em; }
.owl-loading { opacity: 0.6; padding: 1rem; font-size: 0.9em; }
/* Toolbar: format badge, document name, zoom controls, fullscreen */
.owl-toolbar { display: flex; align-items: center; gap: 0.55rem; margin: 0 0 0.5rem; }
.owl-toolbar button { font-size: 0.88em; white-space: nowrap; }
.owl-toolbar slot[name='actions'] { display: contents; }
.owl-toolbar .owl-badge {
  font-size: 0.7em; font-weight: 700; letter-spacing: 0.06em;
  padding: 0.2em 0.6em; border-radius: 4px;
  background: var(--owl-header-bg, rgba(128,128,128,0.12)); color: var(--owl-ruler-color, #667);
}
.owl-toolbar .owl-doc-name { font-size: 0.82em; opacity: 0.75; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.owl-toolbar-space { flex: 1; }
.owl-toolbar .owl-nav-group { display: inline-flex; flex: none; }
.owl-toolbar .owl-nav-group .owl-nav-btn {
  padding: 0.3rem 0.5rem; margin-left: -1px; border-radius: 0;
}
.owl-toolbar .owl-nav-group .owl-nav-btn:first-child { margin-left: 0; border-radius: 6px 0 0 6px; }
.owl-toolbar .owl-nav-group .owl-nav-btn:last-child { border-radius: 0 6px 6px 0; }
.owl-toolbar button, .owl-pager button {
  font: inherit; line-height: 1; padding: 0.3rem 0.75rem; cursor: pointer;
  border: 1px solid var(--owl-border-color, #bbb); border-radius: 6px;
  background: var(--owl-page-bg, transparent); color: inherit;
}
.owl-toolbar button:disabled, .owl-pager button:disabled { opacity: 0.4; cursor: default; }
.owl-zoom-slider { width: 110px; accent-color: var(--owl-accent-color, #40806c); }
.owl-toolbar button, .owl-zoom-input { height: 1.9em; box-sizing: border-box; }
.owl-zoom-input {
  font: inherit; line-height: 1; width: 3.6em; text-align: center;
  padding: 0 0.3rem; border: 1px solid var(--owl-border-color, #bbb); border-radius: 6px;
  background: var(--owl-page-bg, transparent); color: inherit; font-variant-numeric: tabular-nums;
}
/* Paged mode: a fixed-height preview viewport. Toolbar and navigation pin
   to the top/bottom edges; the page area takes the remaining space and
   scrolls on its own, so zooming or switching sheets never moves the chrome.
   Default height 70vh, overridable with --owl-height. */
.owl-doc.owl-paged {
  display: flex; flex-direction: column;
  height: var(--owl-height, 70vh);
}
.owl-doc.owl-paged .owl-toolbar,
.owl-doc.owl-paged .owl-tabs,
.owl-doc.owl-paged .owl-pager { flex: none; }
/* Content stage: relative box around the scrollable page area so floating
   chrome (the preview-mode switch) pins to the content area's top-right
   corner and stays visible while the area scrolls. */
.owl-stage { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.owl-page-area {
  flex: 1 1 auto; min-height: 0; overflow: auto;
  display: grid; align-content: start;
  /* minmax pins both tracks to the viewport: zoomed page bodies overflow
     into scrollbars instead of stretching the frame. Slide pages carry an
     explicit fit size and overflow the row when zoomed (area scrolls). */
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}
/* Flow and worksheet frames keep their size on zoom: the zoomed body
   scrolls inside the fixed frame border (Word/Excel zoom semantics). */
.owl-page-sheet, .owl-page-flow { overflow: auto; }
/* Pages: all pages stack in one grid cell, so sheet switching keeps the
   scroll position instead of reflowing. Off-screen pages stay laid out
   (visibility only) instead of display:none. */
.owl-page-area > .owl-page { grid-area: 1 / 1; margin: 0; }
.owl-page { border: 1px solid var(--owl-page-border, #ddd); border-radius: 6px; padding: 1rem; margin: 0 0 0.9rem; background: var(--owl-page-bg, transparent); }
/* Zoom scales the page body (content) only: the page frame keeps the
   viewport size, like Word/PowerPoint zooming within a fixed page. */
.owl-page-body { zoom: var(--owl-zoom, 1); }
.owl-page-slide .owl-page-body { height: 100%; }
.owl-page-area > .owl-page[hidden] { display: block; visibility: hidden; pointer-events: none; }
.owl-page-slide { overflow: auto; box-sizing: border-box; padding: 0; place-self: start center; margin: 0; }
/* Worksheet pages render as one continuous sheet surface: no card chrome,
   the area below the table is the sheet itself (Excel-like), and the page
   stretches through the whole scroll range so zoomed/short sheets look the
   same. */
.owl-page-sheet {
  border: none; border-radius: 0; padding: 0;
  background: var(--owl-sheet-bg, #fff);
}
.owl-page-sheet table { margin: 0; }
/* Canvas mode: when the slide's shapes carry provenance bounding boxes, each
   shape is absolutely positioned within the slide canvas (percentages of the
   slide canvas from the bbox / page dims). */
.owl-canvas {
  position: relative;
  /* The canvas scales with the zoom so shape coordinates keep mapping onto
     the enlarged slide; the frame clips and pans (overflow: auto). */
  width: calc(100% * var(--owl-zoom, 1));
  height: calc(100% * var(--owl-zoom, 1));
}
.owl-canvas > .owl-shape {
  position: absolute;
  display: flex; flex-direction: column;
  overflow: visible;
}
.owl-canvas > .owl-shape[data-anchor='ctr'] { justify-content: center; }
.owl-canvas > .owl-shape[data-anchor='b'] { justify-content: flex-end; }
/* 1em inside the canvas = 18pt of slide space (set proportionally by the
   fit logic), so text keeps its real relative size; browser default margins
   are reset so text starts at its shape origin. */
.owl-canvas :is(h1, h2, h3, h4, h5, h6, p, ul, ol, table, pre) { margin: 0; }
.owl-canvas ul, .owl-canvas ol { padding-left: 1.4em; }
/* Sheet pages keep overflow visible: the page area owns scrolling in both
   directions. overflow-x:auto would implicitly turn overflow-y into auto too
   and hijack the height in the zoomed grid layout. */
.owl-page-sheet { overflow: visible; }
/* Slide pager / sheet tabs sit below the page area in the flex column. */
.owl-tabs, .owl-pager { margin-top: 0.5rem; }
.owl-pager { display: flex; align-items: center; justify-content: center; gap: 0.6rem; }
.owl-pager button, .owl-pager .owl-pager-status {
  height: 1.9em; display: inline-flex; align-items: center;
}
.owl-pager button { padding: 0 0.75rem; }
.owl-pager .owl-pager-status { font-size: 0.85em; opacity: 0.75; min-width: 7em; justify-content: center; }
.owl-tabs { display: flex; gap: 2px; overflow-x: auto; scrollbar-width: thin; }
.owl-tabs button {
  font: inherit; font-size: 0.82em; padding: 0.35rem 0.9rem; cursor: pointer;
  border: 1px solid var(--owl-border-color, #bbb); border-bottom: none;
  border-radius: 6px 6px 0 0; background: transparent; color: inherit;
  white-space: nowrap; opacity: 0.65;
}
.owl-tabs button[aria-selected="true"] {
  background: var(--owl-header-bg, rgba(128,128,128,0.12));
  font-weight: 600; opacity: 1;
}
/* Spreadsheet grids */
.owl-grid { table-layout: fixed; }
.owl-grid th, .owl-grid td { padding: 3px 8px; vertical-align: middle; overflow: hidden; }
.owl-grid col.owl-col-ruler { width: 3.2em; }
.owl-grid .owl-grid-head th {
  background: var(--owl-header-bg, rgba(128,128,128,0.12));
  color: var(--owl-ruler-color, #667);
  font-size: 0.74em; font-weight: 600; text-align: center; padding: 2px 4px;
}
.owl-grid .owl-rownum {
  background: var(--owl-header-bg, rgba(128,128,128,0.12));
  color: var(--owl-ruler-color, #667);
  font-size: 0.74em; font-weight: 600; text-align: center; padding: 2px 4px;
}
.owl-grid .owl-num { text-align: right; font-variant-numeric: tabular-nums; }
.owl-grid .owl-formula-error { color: #b00020; font-size: 0.85em; }
.owl-error { color: #b00020; }
.owl-schema-warn { opacity: 0.7; font-size: 0.85em; margin-bottom: 0.5em; }
/* Mode switch: only shown when a document has both an original source and an
   IR source. Compact icon buttons (code brackets = source/original, eye =
   rendered IR) floating at the top-right corner of the content area; the
   format-specific label (Source/Preview, Original/Reading, ...) is the
   tooltip/aria-label while the mode attribute/events stay format-agnostic. */
.owl-mode-switch { display: inline-flex; flex: none; gap: 0; }
.owl-stage > .owl-mode-switch {
  position: absolute; top: 0.45rem; right: 0.45rem; z-index: 3;
}
/* The browser's native PDF viewer owns the top strip of its iframe; keep the
   floating mode switch below that toolbar so it never covers its controls. */
.owl-original-pdf-area + .owl-mode-switch { top: 3.6rem; }
.owl-mode-switch button {
  display: inline-flex; align-items: center; justify-content: center;
  width: 1.9em; height: 1.9em; padding: 0; margin-left: -1px; border-radius: 0;
  box-sizing: border-box; font: inherit; font-size: 0.88em; line-height: 1;
  cursor: pointer; color: inherit;
  border: 1px solid var(--owl-border-color, #bbb);
  background: var(--owl-page-bg, #fff);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12);
}
.owl-mode-switch button:first-child { margin-left: 0; border-radius: 6px 0 0 6px; }
.owl-mode-switch button:last-child { border-radius: 0 6px 6px 0; }
.owl-mode-switch button[aria-pressed="true"] {
  background: var(--owl-header-bg, rgba(128,128,128,0.12));
  font-weight: 600;
}
.owl-mode-switch button svg { display: block; width: 0.95em; height: 0.95em; opacity: 0.7; }
.owl-mode-switch button[aria-pressed="true"] svg { opacity: 1; }
/* Original preview: text stays plain text (never HTML), images render through
   <img>, PDF through the browser's built-in viewer in an iframe. */
.owl-original-area { display: block; }
.owl-original-body { zoom: var(--owl-zoom, 1); }
.owl-original-text {
  margin: 0; padding: 0.75rem 0.9rem; white-space: pre-wrap; overflow-wrap: anywhere;
  tab-size: 4; font-family: var(--owl-code-font, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 0.92em; line-height: 1.5; background: var(--owl-code-bg, rgba(128,128,128,0.08));
  border-radius: 6px;
}
.owl-original-area.owl-original-image { display: flex; justify-content: center; align-items: flex-start; }
.owl-original-image img { max-width: 100%; height: auto; display: block; }
.owl-original-area.owl-original-pdf-area { display: flex; overflow: hidden; }
.owl-original-pdf { flex: 1 1 auto; width: 100%; height: 100%; min-height: 0; border: 0; display: block; background: var(--owl-page-bg, #fff); }
/* Archive browser: archive bar (back/parent + breadcrumb + count) above a
   scrollable folder-first listing; entry previews reuse the document chrome
   and add a toolbar "Back" button. */
.owl-archive-bar { display: flex; align-items: center; gap: 0.5rem; flex: none; padding: 0 0 0.5rem; min-width: 0; }
.owl-archive-bar button {
  font: inherit; line-height: 1; padding: 0.3rem 0.65rem; cursor: pointer;
  border: 1px solid var(--owl-border-color, #bbb); border-radius: 6px;
  background: var(--owl-page-bg, transparent); color: inherit; white-space: nowrap;
}
.owl-archive-bar button:disabled { opacity: 0.4; cursor: default; }
.owl-breadcrumb { display: flex; align-items: center; flex-wrap: wrap; gap: 0.15rem; min-width: 0; flex: 1 1 auto; }
.owl-breadcrumb button {
  border: none; background: transparent; padding: 0.15rem 0.35rem;
  color: inherit; text-decoration: underline; text-underline-offset: 2px; opacity: 0.85;
}
.owl-breadcrumb button[aria-current="true"] { text-decoration: none; font-weight: 600; opacity: 1; cursor: default; }
.owl-breadcrumb .owl-breadcrumb-sep { opacity: 0.45; }
.owl-archive-count { flex: none; font-size: 0.8em; opacity: 0.7; white-space: nowrap; }
.owl-archive-list {
  flex: 1 1 auto; min-height: 0; overflow: auto;
  border: 1px solid var(--owl-page-border, #ddd); border-radius: 6px;
  background: var(--owl-page-bg, transparent);
}
.owl-archive-item { margin: 0; }
.owl-archive-row {
  display: flex; align-items: center; gap: 0.55rem; width: 100%;
  padding: 0.45rem 0.7rem; border: 0; border-bottom: 1px solid var(--owl-page-border, #eee);
  background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.owl-archive-row:last-child { border-bottom: none; }
.owl-archive-row:hover { background: var(--owl-header-bg, rgba(128,128,128,0.08)); }
.owl-archive-row[data-selected="true"] { background: var(--owl-header-bg, rgba(128,128,128,0.14)); font-weight: 600; }
.owl-archive-row:disabled { opacity: 0.65; cursor: default; }
.owl-archive-icon { width: 1.1em; height: 1.1em; flex: none; opacity: 0.75; }
.owl-archive-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.owl-archive-chip {
  flex: none; font-size: 0.72em; border: 1px solid var(--owl-border-color, #bbb);
  border-radius: 4px; padding: 0.05rem 0.4rem; opacity: 0.85; white-space: nowrap;
}
.owl-archive-meta { flex: none; font-size: 0.78em; opacity: 0.7; white-space: nowrap; }
.owl-archive-path { flex: 0 1 auto; min-width: 0; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.78em; opacity: 0.6; }
.owl-archive-empty { padding: 1rem; opacity: 0.7; }
.owl-entry-bar { padding-bottom: 0.5rem; }
/* Archive split layout: the folder sidebar (search, sort, collapsible tree)
   stays visible while the right pane shows the listing or an entry preview.
   Narrow elements render one page at a time (listing or tree) instead. The
   frame is either a flex child of the archive root or, during entry
   previews, a direct shadow child that hosts the preview root. */
.owl-archive-frame { flex: 1 1 auto; min-height: 0; display: flex; align-items: stretch; }
:host > .owl-archive-frame { height: 100%; box-sizing: border-box; padding: var(--owl-pad, 0.7rem 1rem); }
.owl-archive-side {
  flex: none; width: min(38%, 17rem); min-width: 10rem; min-height: 0;
  display: flex; flex-direction: column;
  padding-right: 0.6rem; margin-right: 0.6rem; border-right: 1px solid var(--owl-page-border, #ddd);
}
.owl-archive-main { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.owl-archive-page { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.owl-archive-main > .owl-doc { flex: 1 1 auto; height: auto; min-height: 0; padding: 0; }
.owl-archive-tools { flex: none; display: flex; gap: 0.35rem; margin: 0 0 0.5rem; }
.owl-archive-search, .owl-archive-sort {
  font: inherit; font-size: 0.88em; padding: 0.25rem 0.5rem; box-sizing: border-box; height: 1.9em;
  border: 1px solid var(--owl-border-color, #bbb); border-radius: 6px;
  background: var(--owl-page-bg, transparent); color: inherit;
}
.owl-archive-search { flex: 1 1 auto; min-width: 0; }
.owl-archive-sort { flex: none; }
.owl-archive-tools button {
  flex: none; font: inherit; line-height: 1; padding: 0.3rem 0.5rem; cursor: pointer;
  border: 1px solid var(--owl-border-color, #bbb); border-radius: 6px;
  background: var(--owl-page-bg, transparent); color: inherit;
}
.owl-archive-tools button:disabled { opacity: 0.4; cursor: default; }
.owl-archive-tools .owl-archive-sort-dir {
  display: inline-flex; align-items: center; justify-content: center;
  width: 1.9em; height: 1.9em; padding: 0;
}
.owl-archive-sort-dir svg { display: block; width: 0.75em; height: 1.05em; }
.owl-archive-sort-dir path { fill: currentColor; opacity: 0.3; }
.owl-archive-sort-dir[data-dir="asc"] .owl-sort-asc,
.owl-archive-sort-dir[data-dir="desc"] .owl-sort-desc { opacity: 1; }
.owl-archive-tree { flex: 1 1 auto; min-height: 0; overflow: auto; }
.owl-archive-tree-row { display: flex; align-items: center; gap: 0.1rem; padding-left: calc(var(--owl-tree-depth, 0) * 0.85rem); }
.owl-archive-caret {
  flex: none; width: 1.3em; border: none; background: transparent; color: inherit;
  cursor: pointer; padding: 0.2rem 0;
}
.owl-archive-caret:disabled { cursor: default; opacity: 0.35; }
.owl-archive-tree-btn {
  flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 0.35rem;
  text-align: left; border: none; background: transparent;
  color: inherit; font: inherit; font-size: 0.9em; cursor: pointer; padding: 0.28rem 0.35rem; border-radius: 4px;
  overflow: hidden;
}
.owl-archive-tree-btn .owl-archive-icon { flex: none; width: 1em; height: 1em; opacity: 0.6; }
.owl-archive-tree-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.owl-archive-tree-row > .owl-archive-meta { flex: none; padding-right: 0.15rem; font-size: 0.72em; opacity: 0.55; }
.owl-archive-tree-btn:hover { background: var(--owl-header-bg, rgba(128,128,128,0.08)); }
.owl-archive-tree-btn[aria-current="true"] { background: var(--owl-header-bg, rgba(128,128,128,0.14)); font-weight: 600; }
.owl-archive-tree-empty { padding: 0.5rem; font-size: 0.85em; opacity: 0.7; }
/* Attachments panel: below the body of a document that carries an
   owl-preview-manifest attachments list (mail attachments, PDF embedded
   files); rows reuse the archive entry row and the on-demand preview. */
.owl-attachments { flex: none; margin-top: 0.5rem; padding-top: 0.3rem; border-top: 1px solid var(--owl-page-border, #ddd); }
.owl-attachments-head {
  border: none; background: transparent; color: inherit; font: inherit; font-size: 0.88em; font-weight: 600;
  cursor: pointer; padding: 0.25rem 0.2rem;
}
.owl-attachments-head::before { content: '▾ '; }
.owl-attachments.owl-collapsed .owl-attachments-head::before { content: '▸ '; }
.owl-attachments-list {
  max-height: 9rem; overflow: auto;
  border: 1px solid var(--owl-page-border, #ddd); border-radius: 6px; background: var(--owl-page-bg, transparent);
}
.owl-attachments.owl-collapsed .owl-attachments-list { display: none; }
/* Recursively merged attachments (IR group kind "attachment"): a labeled
   block so embedded document content is distinct from the host body. */
.owl-attachment-group { margin-top: 0.6rem; padding: 0.3rem 0 0 0.8rem; border-left: 3px solid var(--owl-page-border, #ddd); }
.owl-attachment-label { font-size: 0.82em; font-weight: 600; opacity: 0.75; margin-bottom: 0.2rem; word-break: break-all; }
`;
