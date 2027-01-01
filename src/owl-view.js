// owl-view: renders owl IR JSON in the browser. The data contract is owl's IR
// schema: https://github.com/3th1nk/owl/blob/main/docs/ir-schema.md
//
// Two entry points, following the function-first convention of mainstream
// document renderers (cf. docx-preview's renderAsync):
//
//   renderIR(ir, container, opts)  -- core: renders an IR document into a
//                                     container element (sync, returns it).
//   <owl-view src="..." base="">   -- custom element wrapper (fetch + render);
//   el.setData(ir)                   programmatic use without fetch.
//
// Rendering model follows mammoth's documented risks as a checklist: content
// is built with createElement/textContent (never innerHTML), link targets are
// protocol-filtered (http/https/mailto; mammoth explicitly does NOT filter
// javascript: and names it as a risk), and color values are validated against
// the IR contract (#RGB/#RRGGBB/#RRGGBBAA) before touching cssText.
//
// Preview chrome: the element renders its own toolbar (format badge,
// document name, zoom controls, fullscreen toggle), slide pager / worksheet
// tabs, keyboard navigation and Ctrl+wheel zoom, so a business layer can
// embed it as-is (e.g. inside a dialog) without building its own controls.
//
// Presentation boundary (what "preview" means here):
//   - Slide / spreadsheet documents (group kinds "slide"/"sheet") render as
//     discrete pages with a pager: one slide per page, one worksheet per page.
//     Slide pages keep the deck's canvas aspect ratio from the IR page facts.
//   - Flow documents (DOCX/ODT/HTML/Markdown/...) carry no page geometry in
//     the IR, so they render as one continuous page - faithful pagination is
//     not possible from the data and is not faked.
//   - Worksheets render as spreadsheet grids: column-letter and row-number
//     rulers derived from the cells' source coordinates, spreadsheet cell
//     alignment, and formula cells re-evaluated by the built-in evaluator
//     when the file carries no cached result (formula text stays as tooltip).
//
// Only the body layer is rendered; furniture / notes / background / invisible
// layers are omitted. Unknown node types and unknown fields are ignored (the
// IR evolution policy only ever adds optional fields).

const SUPPORTED_SCHEMA = 1;

const CSS = `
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
.owl-toolbar button { font-size: 0.88em; }
.owl-toolbar slot[name='actions'] { display: contents; }
.owl-toolbar .owl-badge {
  font-size: 0.7em; font-weight: 700; letter-spacing: 0.06em;
  padding: 0.2em 0.6em; border-radius: 4px;
  background: var(--owl-header-bg, rgba(128,128,128,0.12)); color: var(--owl-ruler-color, #667);
}
.owl-toolbar .owl-doc-name { font-size: 0.82em; opacity: 0.75; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.owl-toolbar-space { flex: 1; }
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
   IR source. Labels are format-specific (Source/Preview, Original/Reading,
   ...) while the mode attribute/events stay format-agnostic. */
.owl-mode-switch { display: inline-flex; gap: 2px; }
.owl-mode-switch button[aria-pressed="true"] {
  background: var(--owl-header-bg, rgba(128,128,128,0.12));
  font-weight: 600;
}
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
  background: var(--owl-page-bg, transparent); color: inherit;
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
.owl-archive-tree { flex: 1 1 auto; min-height: 0; overflow: auto; }
.owl-archive-tree-row { display: flex; align-items: center; gap: 0.1rem; padding-left: calc(var(--owl-tree-depth, 0) * 0.85rem); }
.owl-archive-caret {
  flex: none; width: 1.3em; border: none; background: transparent; color: inherit;
  cursor: pointer; padding: 0.2rem 0;
}
.owl-archive-caret:disabled { cursor: default; opacity: 0.35; }
.owl-archive-tree-btn {
  flex: 1 1 auto; min-width: 0; text-align: left; border: none; background: transparent;
  color: inherit; font: inherit; font-size: 0.9em; cursor: pointer; padding: 0.28rem 0.35rem; border-radius: 4px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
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
`;

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];

// safeColor passes only the IR contract's color forms (#RGB/#RRGGBB/#RRGGBBAA);
// anything else is dropped rather than reaching cssText (CSS injection guard:
// a crafted "color" could smuggle url(...) exfiltration or layout overrides).
function safeColor(v) {
  return typeof v === 'string' && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v) ? v : '';
}

// safeURL passes only web/mail link targets; mammoth's README names unfiltered
// javascript: targets as a real risk, so the filter here is explicit.
function safeURL(v) {
  if (typeof v !== 'string') return '';
  if (/^(https?:|mailto:)/i.test(v)) return v;
  return '';
}

// styleCSS maps IR Style fields to inline CSS (unknown fields are ignored).
function styleCSS(s) {
  const css = [];
  if (s.font_name) css.push(`font-family: '${String(s.font_name).replace(/['\\]/g, '')}'`);
  if (s.font_size) css.push(`font-size: ${Number(s.font_size) || 0}pt`);
  if (s.bold) css.push('font-weight: bold');
  if (s.italic) css.push('font-style: italic');
  if (s.underline) css.push('text-decoration: underline');
  if (s.strike) css.push('text-decoration: line-through');
  const color = safeColor(s.color);
  if (color) css.push(`color: ${color}`);
  const highlight = safeColor(s.highlight);
  if (highlight) css.push(`background: ${highlight}`);
  const align = cssAlign(s.align);
  if (align) css.push(`text-align: ${align}`);
  return css.join('; ');
}

function cssAlign(align) {
  switch (align) {
    case 'left': case 'start': return 'left';
    case 'center': return 'center';
    case 'right': case 'end': return 'right';
    case 'justify': return 'justify';
    default: return '';
  }
}

// appendLinkedText writes text into el, wrapped in the first safe link when
// the node carries one; remaining safe links are appended as a muted list
// (IR links are node-level targets without span positions, so a paragraph
// with one link is wrapped whole rather than split mid-run). Newlines in the
// text become <br> — joined-paragraph nodes (PPTX text boxes) keep their
// line structure instead of collapsing to spaces under HTML whitespace rules.
function appendLinkedText(el, text, links) {
  const safe = (links || []).map((l) => safeURL(l)).filter(Boolean);
  if (text) {
    let target = el;
    if (safe.length) {
      const a = el.ownerDocument.createElement('a');
      a.href = safe[0];
      a.rel = 'noopener noreferrer';
      el.appendChild(a);
      target = a;
    }
    const lines = String(text).split('\n');
    lines.forEach((line, i) => {
      if (i > 0) target.appendChild(el.ownerDocument.createElement('br'));
      if (line) target.appendChild(el.ownerDocument.createTextNode(line));
    });
  }
  if (safe.length > 1) {
    const more = el.ownerDocument.createElement('div');
    more.className = 'owl-extra-links';
    safe.slice(1).forEach((href, i) => {
      if (i > 0) more.appendChild(el.ownerDocument.createTextNode(' '));
      const a = more.ownerDocument.createElement('a');
      a.href = href;
      a.rel = 'noopener noreferrer';
      a.textContent = `[${i + 2}]`;
      more.appendChild(a);
    });
    el.appendChild(more);
  }
}

// ---------------------------------------------------------------------------
// Spreadsheet formula evaluation. Scope: the arithmetic/logic core a preview
// needs — cell refs and ranges within the same sheet, arithmetic, comparison,
// concatenation, percent, and the common aggregate/logical functions. Anything
// outside the subset (cross-sheet refs, unknown names, macro calls) raises and
// the cell falls back to showing the formula text.
// ---------------------------------------------------------------------------

const FORMULA_ERROR = { err: true };

function isErr(v) { return v && typeof v === 'object' && v.err; }
const num = (n) => ({ n });
const str = (s) => ({ s });
const bool = (b) => ({ b });
const errV = (code) => ({ err: true, code });

function toNumber(v) {
  if (isErr(v)) return v;
  if (v.n !== undefined) return num(v.n);
  if (v.b !== undefined) return num(v.b ? 1 : 0);
  if (v.s !== undefined) {
    const t = v.s.trim();
    if (t === '') return num(0);
    const parsed = parseNumericText(t);
    return parsed === null ? errV('#VALUE!') : num(parsed);
  }
  return num(0);
}

function toText(v) {
  if (isErr(v)) return v;
  if (v.n !== undefined) return str(trimNumber(v.n));
  if (v.b !== undefined) return str(v.b ? 'TRUE' : 'FALSE');
  if (v.s !== undefined) return v;
  return str('');
}

function toBool(v) {
  if (isErr(v)) return v;
  if (v.b !== undefined) return v;
  if (v.n !== undefined) return bool(v.n !== 0);
  if (v.s !== undefined) {
    const t = v.s.trim().toUpperCase();
    if (t === 'TRUE') return bool(true);
    if (t === 'FALSE') return bool(false);
    const parsed = parseNumericText(t);
    if (parsed !== null) return bool(parsed !== 0);
    return errV('#VALUE!');
  }
  return bool(false);
}

// parseNumericText parses a displayed cell value into a number: tolerant of
// group separators, currency symbols, a percent suffix (value scaled like
// Excel stores it) and simple fractions ("1/2").
function parseNumericText(t) {
  let s = String(t).trim();
  if (s === '') return null;
  let percent = false;
  if (s.endsWith('%')) { percent = true; s = s.slice(0, -1).trim(); }
  s = s.replace(/[,\s _]/g, '').replace(/^[¥$€£]/, '').replace(/[¥$€£]$/, '');
  if (/^-?\(.*\)$/.test(s)) { s = '-' + s.slice(1, -1); } // accounting negatives
  if (/^-?\d+\/\d+$/.test(s)) {
    const [a, b] = s.split('/').map(Number);
    return b === 0 ? null : (percent ? null : a / b);
  }
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return percent ? n / 100 : n;
}

function trimNumber(n) {
  if (!Number.isFinite(n)) return n > 0 ? '∞' : '-∞';
  const rounded = Number(n.toPrecision(12));
  return String(rounded);
}

// columnLabel renders a 1-based worksheet column as its letters (1→A, 27→AA).
function columnLabel(c) {
  let s = '';
  while (c > 0) {
    const rem = (c - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    c = Math.floor((c - 1) / 26);
  }
  return s;
}

// tokenizeFormula splits a formula body into tokens; returns null when the
// text contains characters the evaluator does not claim.
function tokenizeFormula(src) {
  const tokens = [];
  let i = 0;
  const push = (t, v) => tokens.push({ t, v });
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '"') {
      let out = '';
      i++;
      while (i < src.length) {
        if (src[i] === '"') {
          if (src[i + 1] === '"') { out += '"'; i += 2; continue; }
          break;
        }
        out += src[i++];
      }
      if (src[i] !== '"') return null;
      i++;
      push('str', out);
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/.exec(src.slice(i));
      if (!m) return null;
      push('num', Number(m[0]));
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_$\\]/.test(ch)) {
      const rest = src.slice(i);
      const ref = /^\$?([A-Za-z]{1,3})\$?([0-9]{1,7})(?![A-Za-z0-9_])/.exec(rest);
      if (ref) {
        const col = refLettersToNumber(ref[1]);
        const row = Number(ref[2]);
        if (!col || row < 1) return null;
        i += ref[0].length;
        // range?
        const range = /^:\$?([A-Za-z]{1,3})\$?([0-9]{1,7})(?![A-Za-z0-9_])/.exec(rest.slice(ref[0].length));
        if (range) {
          const col2 = refLettersToNumber(range[1]);
          const row2 = Number(range[2]);
          if (!col2 || row2 < 1) return null;
          i += range[0].length; // ref[0] already consumed above
          push('range', { r1: Math.min(row, row2), c1: Math.min(col, col2), r2: Math.max(row, row2), c2: Math.max(col, col2) });
        } else {
          push('ref', { r: row, c: col });
        }
        continue;
      }
      const name = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(rest);
      if (!name) return null;
      i += name[0].length;
      push('name', name[0].toUpperCase());
      continue;
    }
    switch (ch) {
      case '(': push('lp'); break;
      case ')': push('rp'); break;
      case ',': push('comma'); break;
      case '+': push('op', 'plus'); break;
      case '-': push('op', 'minus'); break;
      case '*': push('op', 'mul'); break;
      case '/': push('op', 'div'); break;
      case '^': push('op', 'pow'); break;
      case '&': push('op', 'cat'); break;
      case '%': push('op', 'pct'); break;
      case '=': push('op', 'eq'); break;
      case '<': {
        if (src[i + 1] === '=') { push('op', 'le'); i++; } else if (src[i + 1] === '>') { push('op', 'ne'); i++; } else { push('op', 'lt'); }
        break;
      }
      case '>': {
        if (src[i + 1] === '=') { push('op', 'ge'); i++; } else { push('op', 'gt'); }
        break;
      }
      default:
        return null; // unsupported character
    }
    i++;
  }
  return tokens;
}

function refLettersToNumber(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    const v = ch.charCodeAt(0) - 64;
    if (v < 1 || v > 26) return 0;
    n = n * 26 + v;
  }
  return n;
}

// parseFormula builds a tiny AST: nodes are arrays ['num', v] | ['str', v] |
// ['bool', b] | ['ref', r, c] | ['range', box] | ['fn', name, args] |
// ['un', op, a] | ['bin', op, a, b] | ['pct', a].
function parseFormula(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const eat = () => tokens[pos++];

  function parseExpr() { return parseCompare(); }

  function parseCompare() {
    let a = parseConcat();
    while (peek() && peek().t === 'op' && ['eq', 'ne', 'lt', 'gt', 'le', 'ge'].includes(peek().v)) {
      const op = eat().v;
      const b = parseConcat();
      a = ['bin', op, a, b];
    }
    return a;
  }

  function parseConcat() {
    let a = parseAdd();
    while (peek() && peek().t === 'op' && peek().v === 'cat') {
      eat();
      a = ['bin', 'cat', a, parseAdd()];
    }
    return a;
  }

  function parseAdd() {
    let a = parseMul();
    while (peek() && peek().t === 'op' && (peek().v === 'plus' || peek().v === 'minus')) {
      const op = eat().v;
      a = ['bin', op, a, parseMul()];
    }
    return a;
  }

  function parseMul() {
    let a = parsePow();
    while (peek() && peek().t === 'op' && (peek().v === 'mul' || peek().v === 'div')) {
      const op = eat().v;
      a = ['bin', op, a, parsePow()];
    }
    return a;
  }

  function parsePow() {
    let a = parseUnary();
    while (peek() && peek().t === 'op' && peek().v === 'pow') {
      eat();
      a = ['bin', 'pow', a, parseUnary()];
    }
    return a;
  }

  function parseUnary() {
    if (peek() && peek().t === 'op' && (peek().v === 'plus' || peek().v === 'minus')) {
      const op = eat().v;
      return ['un', op, parseUnary()];
    }
    return parsePostfix();
  }

  function parsePostfix() {
    let a = parsePrimary();
    while (peek() && peek().t === 'op' && peek().v === 'pct') {
      eat();
      a = ['pct', a];
    }
    return a;
  }

  function parsePrimary() {
    const tk = peek();
    if (!tk) throw new Error('unexpected end');
    if (tk.t === 'num') { eat(); return ['num', tk.v]; }
    if (tk.t === 'str') { eat(); return ['str', tk.v]; }
    if (tk.t === 'ref') { eat(); return ['ref', tk.v.r, tk.v.c]; }
    if (tk.t === 'range') { eat(); return ['range', tk.v]; }
    if (tk.t === 'lp') {
      eat();
      const e = parseExpr();
      if (!peek() || peek().t !== 'rp') throw new Error('missing )');
      eat();
      return e;
    }
    if (tk.t === 'name') {
      eat();
      if (peek() && peek().t === 'lp') {
        eat();
        const args = [];
        if (peek() && peek().t !== 'rp') {
          args.push(parseExpr());
          while (peek() && peek().t === 'comma') {
            eat();
            args.push(parseExpr());
          }
        }
        if (!peek() || peek().t !== 'rp') throw new Error('missing )');
        eat();
        return ['fn', tk.v, args];
      }
      if (tk.v === 'TRUE') return ['bool', true];
      if (tk.v === 'FALSE') return ['bool', false];
      throw new Error('unknown name ' + tk.v);
    }
    throw new Error('unexpected token');
  }

  const ast = parseExpr();
  if (pos !== tokens.length) throw new Error('trailing tokens');
  return ast;
}

const AGGREGATE_FUNCS = new Set(['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'COUNTBLANK', 'PRODUCT']);

function evaluateNode(node, values, visiting) {
  const [tag] = node;
  switch (tag) {
    case 'num': return num(node[1]);
    case 'str': return str(node[1]);
    case 'bool': return bool(node[1]);
    case 'ref': {
      const entry = values.get(`${node[1]},${node[2]}`);
      if (!entry) return num(0); // blank cell in arithmetic acts as 0
      if (entry.num !== null) return num(entry.num);
      if (entry.text === '') return num(0);
      return str(entry.text);
    }
    case 'range': return errV('#VALUE!'); // bare range outside a function
    case 'un': {
      const v = toNumber(evaluateNode(node[2], values, visiting));
      if (isErr(v)) return v;
      return num(node[1] === 'minus' ? -v.n : v.n);
    }
    case 'pct': {
      const v = toNumber(evaluateNode(node[1], values, visiting));
      if (isErr(v)) return v;
      return num(v.n / 100);
    }
    case 'bin': return evaluateBinary(node, values, visiting);
    case 'fn': return evaluateFunction(node, values, visiting);
    default: return errV('#VALUE!');
  }
}

function evaluateBinary(node, values, visiting) {
  const op = node[1];
  let a = evaluateNode(node[2], values, visiting);
  let b = evaluateNode(node[3], values, visiting);
  if (isErr(a)) return a;
  if (isErr(b)) return b;
  if (op === 'cat') {
    a = toText(a); b = toText(b);
    if (isErr(a) || isErr(b)) return errV('#VALUE!');
    return str(a.s + b.s);
  }
  if (['eq', 'ne', 'lt', 'gt', 'le', 'ge'].includes(op)) {
    let cmp;
    if (a.n !== undefined || b.n !== undefined) {
      const na = a.n !== undefined ? a.n : (a.b !== undefined ? (a.b ? 1 : 0) : Number(toNumber(a).n ?? NaN));
      const nb = b.n !== undefined ? b.n : (b.b !== undefined ? (b.b ? 1 : 0) : Number(toNumber(b).n ?? NaN));
      if (!Number.isFinite(na) || !Number.isFinite(nb)) return errV('#VALUE!');
      cmp = na - nb;
    } else if (a.b !== undefined && b.b !== undefined) {
      cmp = (a.b ? 1 : 0) - (b.b ? 1 : 0);
    } else {
      const sa = toText(a).s, sb = toText(b).s;
      cmp = sa < sb ? -1 : sa > sb ? 1 : 0;
    }
    switch (op) {
      case 'eq': return bool(cmp === 0);
      case 'ne': return bool(cmp !== 0);
      case 'lt': return bool(cmp < 0);
      case 'gt': return bool(cmp > 0);
      case 'le': return bool(cmp <= 0);
      default: return bool(cmp >= 0);
    }
  }
  a = toNumber(a); b = toNumber(b);
  if (isErr(a)) return a;
  if (isErr(b)) return b;
  switch (op) {
    case 'plus': return num(a.n + b.n);
    case 'minus': return num(a.n - b.n);
    case 'mul': return num(a.n * b.n);
    case 'div':
      if (b.n === 0) return errV('#DIV/0!');
      return num(a.n / b.n);
    case 'pow': return num(Math.pow(a.n, b.n));
    default: return errV('#VALUE!');
  }
}

function flattenArgs(args, values, visiting) {
  const out = [];
  for (const arg of args) {
    if (arg[0] === 'range') {
      const box = arg[1];
      for (let r = box.r1; r <= box.r2; r++) {
        for (let c = box.c1; c <= box.c2; c++) {
          out.push(entryToValue(values.get(`${r},${c}`)));
        }
      }
    } else {
      out.push(evaluateNode(arg, values, visiting));
    }
  }
  return out;
}

// entryToValue converts a rendered-cell entry into an evaluator value;
// null stands for a blank cell (aggregates skip it, arithmetic reads 0).
function entryToValue(entry) {
  if (!entry || entry.blank) return null;
  if (entry.num !== null && entry.num !== undefined) return num(entry.num);
  return str(entry.text);
}

// parseCriteria compiles an Excel criteria value into a matcher: an optional
// comparison operator prefix (">=5", "<>x") followed by a number or text;
// bare values match by equality (numbers numerically, text case-
// insensitively). Blank cells never match.
function parseCriteria(v) {
  let op = 'eq';
  let target;
  if (v !== null && typeof v === 'object' && v.n !== undefined) target = v.n;
  else if (v !== null && typeof v === 'object' && v.b !== undefined) target = v.b;
  else {
    const s = v === null ? '' : (typeof v === 'object' ? String(v.s ?? '') : String(v));
    const m = /^(>=|<=|<>|=|>|<)([\s\S]*)$/.exec(s);
    if (m) {
      op = { '>=': 'ge', '<=': 'le', '<>': 'ne', '=': 'eq', '>': 'gt', '<': 'lt' }[m[1]];
      const rest = m[2].trim();
      const parsed = parseNumericText(rest);
      target = parsed !== null ? parsed : rest;
    } else {
      const parsed = parseNumericText(s);
      target = s !== '' && parsed !== null ? parsed : s;
    }
  }
  return (item) => matchCriteria(item, op, target);
}

// matchCriteria applies one compiled criterion to an evaluator value. Ordered
// comparisons against a numeric target only accept numeric cells (Excel
// semantics); equality falls back to case-insensitive text comparison.
function matchCriteria(item, op, target) {
  if (item === null) return false;
  const numeric = typeof target === 'number';
  if (numeric && item.n === undefined && op !== 'eq' && op !== 'ne') return false;
  const asCmp = () => {
    if (numeric && item.n !== undefined) return item.n - target;
    const is = item.s !== undefined ? item.s
      : item.n !== undefined ? trimNumber(item.n)
      : item.b !== undefined ? (item.b ? 'TRUE' : 'FALSE') : '';
    const ts = typeof target === 'boolean' ? (target ? 'TRUE' : 'FALSE') : String(target);
    const a = is.toLowerCase(), b = ts.toLowerCase();
    return a < b ? -1 : a > b ? 1 : 0;
  };
  switch (op) {
    case 'eq': return asCmp() === 0;
    case 'ne': return asCmp() !== 0;
    case 'gt': return asCmp() > 0;
    case 'lt': return asCmp() < 0;
    case 'ge': return asCmp() >= 0;
    default: return asCmp() <= 0;
  }
}

function evaluateFunction(node, values, visiting) {
  const name = node[1];
  if (AGGREGATE_FUNCS.has(name)) {
    const items = flattenArgs(node[2], values, visiting);
    const nums = [];
    let blanks = 0;
    for (const it of items) {
      if (it === null) { blanks++; continue; }
      if (isErr(it)) return it;
      if (it.n !== undefined) nums.push(it.n);
      else if (it.b !== undefined && name !== 'COUNT') nums.push(it.b ? 1 : 0);
      // strings are ignored by aggregates (Excel semantics)
    }
    switch (name) {
      case 'SUM': return num(nums.reduce((s, v) => s + v, 0));
      case 'PRODUCT': return num(nums.reduce((s, v) => s * v, 1));
      case 'AVERAGE': return nums.length ? num(nums.reduce((s, v) => s + v, 0) / nums.length) : errV('#DIV/0!');
      case 'MIN': return nums.length ? num(Math.min(...nums)) : num(0);
      case 'MAX': return nums.length ? num(Math.max(...nums)) : num(0);
      case 'COUNT': return num(nums.length);
      case 'COUNTA': return num(items.filter((it) => it !== null && !(it.n === undefined && it.s !== undefined && it.s === '' && it.b === undefined)).length);
      case 'COUNTBLANK': return num(items.filter((it) => it === null || (it.s !== undefined && it.s === '' && it.n === undefined && it.b === undefined)).length);
      default: return errV('#NAME?');
    }
  }
  const arg = (i, coerce) => {
    const v = evaluateNode(node[2][i], values, visiting);
    return isErr(v) ? v : coerce(v);
  };
  switch (name) {
    case 'IF': {
      if (node[2].length < 2) return errV('#VALUE!');
      const cond = arg(0, toBool);
      if (isErr(cond)) return cond;
      if (cond.b) return evaluateNode(node[2][1], values, visiting);
      return node[2].length > 2 ? evaluateNode(node[2][2], values, visiting) : bool(false);
    }
    case 'AND': {
      let result = true;
      for (const raw of flattenArgs(node[2], values, visiting)) {
        if (raw === null) continue;
        const v = toBool(raw);
        if (isErr(v)) return v;
        result = result && v.b;
      }
      return bool(result);
    }
    case 'OR': {
      let result = false;
      for (const raw of flattenArgs(node[2], values, visiting)) {
        if (raw === null) continue;
        const v = toBool(raw);
        if (isErr(v)) return v;
        result = result || v.b;
      }
      return bool(result);
    }
    case 'NOT': {
      const v = arg(0, toBool);
      return isErr(v) ? v : bool(!v.b);
    }
    case 'TRUE': return bool(true);
    case 'FALSE': return bool(false);
    case 'ISBLANK': {
      const raw = node[2][0];
      if (raw[0] === 'ref') {
        const entry = values.get(`${raw[1]},${raw[2]}`);
        return bool(!entry || !!entry.blank);
      }
      if (raw[0] === 'range') return bool(false);
      return bool(false);
    }
    case 'ABS': { const v = arg(0, toNumber); return isErr(v) ? v : num(Math.abs(v.n)); }
    case 'SQRT': { const v = arg(0, toNumber); return isErr(v) ? v : (v.n < 0 ? errV('#NUM!') : num(Math.sqrt(v.n))); }
    case 'INT': { const v = arg(0, toNumber); return isErr(v) ? v : num(Math.floor(v.n)); }
    case 'MOD': {
      const a = arg(0, toNumber); if (isErr(a)) return a;
      const b = arg(1, toNumber); if (isErr(b)) return b;
      if (b.n === 0) return errV('#DIV/0!');
      return num(a.n - b.n * Math.floor(a.n / b.n));
    }
    case 'POWER': {
      const a = arg(0, toNumber); if (isErr(a)) return a;
      const b = arg(1, toNumber); if (isErr(b)) return b;
      return num(Math.pow(a.n, b.n));
    }
    case 'ROUND': {
      const v = arg(0, toNumber); if (isErr(v)) return v;
      const d = node[2].length > 1 ? arg(1, toNumber) : num(0);
      if (isErr(d)) return d;
      const f = Math.pow(10, d.n);
      return num(Math.sign(v.n) * Math.round(Math.abs(v.n) * f) / f);
    }
    case 'ROUNDUP': {
      const v = arg(0, toNumber); if (isErr(v)) return v;
      const d = node[2].length > 1 ? arg(1, toNumber) : num(0);
      if (isErr(d)) return d;
      const f = Math.pow(10, d.n);
      return num(Math.sign(v.n) * Math.ceil(Math.abs(v.n) * f) / f);
    }
    case 'ROUNDDOWN': {
      const v = arg(0, toNumber); if (isErr(v)) return v;
      const d = node[2].length > 1 ? arg(1, toNumber) : num(0);
      if (isErr(d)) return d;
      const f = Math.pow(10, d.n);
      return num(Math.sign(v.n) * Math.floor(Math.abs(v.n) * f) / f);
    }
    case 'COUNTIF': case 'SUMIF': case 'AVERAGEIF': {
      const critV = evaluateNode(node[2][1], values, visiting);
      if (isErr(critV)) return critV;
      const matcher = parseCriteria(critV);
      const rangeArg = node[2][0];
      if (rangeArg[0] !== 'range') return errV('#VALUE!');
      const sumArg = name === 'COUNTIF' ? rangeArg : (node[2].length > 2 ? node[2][2] : rangeArg);
      if (sumArg[0] !== 'range') return errV('#VALUE!');
      const box = rangeArg[1], sbox = sumArg[1];
      let sum = 0, count = 0;
      for (let r = box.r1; r <= box.r2; r++) {
        for (let c = box.c1; c <= box.c2; c++) {
          const item = entryToValue(values.get(`${r},${c}`));
          if (!matcher(item)) continue;
          count++;
          if (name !== 'COUNTIF') {
            // the sum range rides the same shape offset by its top-left corner
            const sr = Math.min(sbox.r1 + (r - box.r1), sbox.r2);
            const sc = Math.min(sbox.c1 + (c - box.c1), sbox.c2);
            const sv = entryToValue(values.get(`${sr},${sc}`));
            if (sv !== null && sv.n !== undefined && Number.isFinite(sv.n)) sum += sv.n;
          }
        }
      }
      if (name === 'COUNTIF') return num(count);
      if (name === 'AVERAGEIF') return count ? num(sum / count) : errV('#DIV/0!');
      return num(sum);
    }
    default:
      return errV('#NAME?'); // unsupported function → caller falls back
  }
}

// evalFormula parses and evaluates; returns { value } or { error } with the
// Excel error code (parse/unsupported failures carry no code and become null).
function evalFormula(formula, values) {
  let ast;
  try {
    const tokens = tokenizeFormula(formula);
    if (!tokens) return { error: null, reason: 'tokenize' };
    ast = parseFormula(tokens);
  } catch (e) {
    return { error: null, reason: String(e && e.message) };
  }
  const visiting = new Set();
  const value = evaluateNode(ast, values, visiting);
  if (isErr(value)) return { error: value.code || '#VALUE!' };
  return { value };
}

// formatWithPattern renders a computed number through the cell's Excel number
// format, best effort: percent / thousands grouping / decimals / literal
// prefixes and suffixes of the first format section. Unsupported patterns
// fall back to the plain number.
function formatWithPattern(n, fmt) {
  if (!Number.isFinite(n)) return String(n);
  if (!fmt || /^general$/i.test(fmt.trim())) return trimNumber(n);
  const section = fmt.split(';')[0];
  if (/[ymdhs]/i.test(section.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, ''))) {
    return trimNumber(n); // date/time patterns: not rendered here
  }
  const percent = /%/.test(section);
  let value = percent ? n * 100 : n;
  const decimalsMatch = /\.(0+)/.exec(section);
  const decimals = decimalsMatch ? decimalsMatch[1].length : 0;
  const grouped = /#,#/.test(section) || /,0/.test(section);
  const negative = value < 0;
  value = Math.abs(value);
  let out = value.toFixed(decimals);
  if (grouped) {
    const parts = out.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    out = parts.join('.');
  }
  // literal prefixes/suffixes: quoted chunks and standalone currency symbols
  const prefixMatch = /^("([^"]*)"|[\s¥$€£_\\*])*/.exec(section);
  let prefix = '';
  if (prefixMatch && prefixMatch[0]) {
    prefix = prefixMatch[0].replace(/"/g, '').replace(/[_\\*]/g, '').trim();
  }
  let suffix = '';
  const suffixMatch = /("([^"]*)"|[\s¥$€£])*$/.exec(section);
  if (suffixMatch && suffixMatch[0] && !/%$/.test(section.trim())) {
    const candidate = suffixMatch[0].replace(/"/g, '').trim();
    if (candidate && !/[0#]/.test(candidate)) suffix = candidate;
  }
  if (percent) suffix = '%' + suffix;
  return (negative ? '-' : '') + prefix + out + suffix;
}

// ---------------------------------------------------------------------------
// IR rendering
// ---------------------------------------------------------------------------

// renderIR renders an owl IR document into container and returns it.
// opts.base resolves relative media refs (defaults to location.href).
//
// The preview chrome (toolbar with format badge / document name / zoom /
// fullscreen, slide pager or worksheet tabs, keyboard and Ctrl+wheel
// navigation) is built here, so a business layer can present the element
// as-is — e.g. inside a dialog — without adding its own controls.
export function renderIR(ir, container, opts = {}) {
  const doc = container.ownerDocument;
  container.innerHTML = '';
  if (!ir || !Array.isArray(ir.nodes)) {
    const err = doc.createElement('div');
    err.className = 'owl-error';
    err.setAttribute('part', 'error');
    err.textContent = 'owl-view: data is not an owl IR document';
    container.appendChild(err);
    return container;
  }
  if (ir.schema > SUPPORTED_SCHEMA) {
    const warn = doc.createElement('div');
    warn.className = 'owl-schema-warn';
    warn.setAttribute('part', 'schema-warn');
    warn.textContent = `Rendered by owl-view for IR schema ${SUPPORTED_SCHEMA}; document is schema ${ir.schema} (newer fields may be omitted).`;
    container.appendChild(warn);
  }
  resolveStyleRefs(ir);
  const ctx = { doc: ir, base: opts.base || (typeof location !== 'undefined' ? location.href : ''), d: container.ownerDocument };
  const pages = partitionPages(ir);
  const paged = pages.some((p) => p.kind !== 'flow');
  const area = doc.createElement('div');
  area.className = 'owl-page-area';
  container.appendChild(area);
  const pageEls = [];
  for (const page of pages) {
    const el = renderPage(ir, page, area, ctx);
    pageEls.push({ el, page });
  }
  // Every document renders inside a fixed-height viewport: chrome pinned,
  // content scrolling within — flow documents scroll continuously (no pager).
  container.classList.add('owl-paged');
  if (paged) {
    container.tabIndex = 0; // keyboard navigation target
    buildNav(ir, container, pages, pageEls, doc);
  }
  if (!opts.noToolbar) {
    buildToolbar(ir, container, doc, opts);
  }
  return container;
}

// documentName extracts a display name from the IR source (last path
// segment; percent-decoded for URL-ish names).
function documentName(ir) {
  const raw = ir && (typeof ir.name === 'string' ? ir.name : ir.source && ir.source.name);
  if (typeof raw !== 'string' || raw === '') return '';
  const tail = raw.split(/[\\/]/).pop();
  try {
    return decodeURIComponent(tail);
  } catch {
    return tail;
  }
}

// buildToolbar renders the preview toolbar: format badge, document name,
// zoom controls (slider + editable percent + reset, Ctrl+wheel over the
// content), a fullscreen toggle when the Fullscreen API is available, and an
// "actions" slot where the business layer can inject its own controls
// (dialog close button, download, ...). opts.hideName drops the document
// name; opts.noToolbar is handled by renderIR and skips the bar entirely.
function buildToolbar(ir, container, doc, opts = {}) {
  const bar = doc.createElement('div');
  bar.className = 'owl-toolbar';
  bar.setAttribute('part', 'toolbar');
  if (opts.back) {
    const back = doc.createElement('button');
    back.type = 'button';
    back.className = 'owl-back';
    back.setAttribute('part', 'back');
    back.textContent = opts.back.label || 'Back';
    if (opts.back.title) back.title = opts.back.title;
    back.addEventListener('click', () => {
      if (typeof opts.back.onClick === 'function') opts.back.onClick();
    });
    bar.appendChild(back);
    // Previous/next file within the listing an entry was opened from (the
    // same display order as the listing, search results included).
    const nav = opts.back.prevNext;
    if (nav && (nav.hasPrev || nav.hasNext)) {
      for (const [part, label, enabled, hint, run] of [
        ['prev', '‹', nav.hasPrev, nav.prevName, nav.onPrev],
        ['next', '›', nav.hasNext, nav.nextName, nav.onNext],
      ]) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'owl-nav-btn';
        btn.setAttribute('part', part);
        btn.textContent = label;
        btn.setAttribute('aria-label', part === 'prev' ? 'previous file' : 'next file');
        btn.title = hint || '';
        btn.disabled = !enabled;
        btn.addEventListener('click', () => {
          if (typeof run === 'function') run();
        });
        bar.appendChild(btn);
      }
    }
  }
  const rawFormat = (opts.format != null && opts.format !== '')
    ? opts.format
    : (ir && typeof ir.format === 'string' ? ir.format : '');
  const format = typeof rawFormat === 'string' ? rawFormat.toUpperCase() : '';
  if (format) {
    const badge = doc.createElement('span');
    badge.className = 'owl-badge';
    badge.setAttribute('part', 'badge');
    badge.textContent = format;
    bar.appendChild(badge);
  }
  const name = opts.hideName ? '' : (opts.name != null ? String(opts.name) : documentName(ir));
  if (name) {
    const nameEl = doc.createElement('span');
    nameEl.className = 'owl-doc-name';
    nameEl.setAttribute('part', 'doc-name');
    nameEl.textContent = name;
    nameEl.title = name;
    bar.appendChild(nameEl);
  }
  if (opts.modeSwitch && Array.isArray(opts.modeSwitch.modes) && opts.modeSwitch.modes.length > 1) {
    const group = doc.createElement('div');
    group.className = 'owl-mode-switch';
    group.setAttribute('part', 'mode');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'preview mode');
    for (const m of opts.modeSwitch.modes) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.setAttribute('part', 'mode-btn');
      btn.textContent = m.label;
      btn.setAttribute('aria-pressed', m.id === opts.modeSwitch.current ? 'true' : 'false');
      btn.addEventListener('click', () => {
        if (typeof opts.modeSwitch.onSelect === 'function') opts.modeSwitch.onSelect(m.id);
      });
      group.appendChild(btn);
    }
    bar.appendChild(group);
  }
  const space = doc.createElement('span');
  space.className = 'owl-toolbar-space';
  bar.appendChild(space);

  // Zoom: a slider for dragging, an editable percent box for exact values,
  // and Ctrl+wheel over the content. Applied as CSS `zoom` (layout reflows).
  let zoom = 1;
  let applying = false;
  const slider = doc.createElement('input');
  slider.className = 'owl-zoom-slider';
  slider.setAttribute('part', 'zoom-slider');
  slider.type = 'range';
  slider.min = '40';
  slider.max = '300';
  slider.step = '5';
  slider.value = '100';
  slider.setAttribute('aria-label', 'zoom');
  slider.addEventListener('input', () => apply(Number(slider.value) / 100));
  const input = doc.createElement('input');
  input.className = 'owl-zoom-input';
  input.setAttribute('part', 'zoom-input');
  input.type = 'text';
  input.inputMode = 'decimal';
  input.value = '100%';
  input.setAttribute('aria-label', 'zoom percent');
  const apply = (z) => {
    if (applying) return;
    applying = true;
    zoom = Math.max(0.4, Math.min(3, z));
    const pct = Math.round(zoom * 100);
    container.style.setProperty('--owl-zoom', String(zoom));
    slider.value = String(Math.round(pct / 5) * 5);
    input.value = `${pct}%`;
    container.dispatchEvent(new CustomEvent('owl-zoom', { detail: { zoom } }));
    applying = false;
  };
  const commitInput = () => {
    const parsed = parseNumericText(input.value);
    if (parsed === null) {
      input.value = `${Math.round(zoom * 100)}%`;
      return;
    }
    // "0.8" and "80" both read as 80%: values below 3 are treated as factors.
    const factor = parsed > 0 && parsed < 3 ? parsed : parsed / 100;
    apply(factor);
  };
  input.addEventListener('change', commitInput);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commitInput(); input.blur(); }
  });
  const reset = doc.createElement('button');
  reset.setAttribute('part', 'tool');
  reset.type = 'button';
  reset.title = 'reset zoom to 100%';
  reset.setAttribute('aria-label', 'reset zoom to 100%');
  const resetIcon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  resetIcon.setAttribute('viewBox', '0 0 24 24');
  resetIcon.setAttribute('width', '13');
  resetIcon.setAttribute('height', '13');
  resetIcon.setAttribute('aria-hidden', 'true');
  resetIcon.style.display = 'block';
  resetIcon.innerHTML = '<polyline points="1 4 1 10 7 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
  reset.appendChild(resetIcon);
  reset.addEventListener('click', () => apply(1));
  if (!opts.noZoom) bar.append(slider, input, reset);

  if (!opts.noZoom) {
    container.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      apply(zoom + (e.deltaY < 0 ? 0.05 : -0.05));
    }, { passive: false });
  }

  if (typeof container.requestFullscreen === 'function') {
    const fsIcon = (expanded) => {
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('width', '12');
      svg.setAttribute('height', '12');
      svg.setAttribute('aria-hidden', 'true');
      svg.style.display = 'block';
      svg.innerHTML = expanded
        ? '<path d="M5 1v4H1M11 1v4h4M5 15v-4H1M11 15v-4h4" fill="none" stroke="currentColor" stroke-width="1.6"/>'
        : '<path d="M1 5h4V1M15 5h-4V1M1 11h4v4M15 11h-4v4" fill="none" stroke="currentColor" stroke-width="1.6"/>';
      return svg;
    };
    const fs = doc.createElement('button');
    fs.setAttribute('part', 'tool');
    fs.type = 'button';
    fs.setAttribute('aria-label', 'toggle fullscreen');
    fs.appendChild(fsIcon(false));
    // :fullscreen matching is immune to fullscreenElement retargeting inside
    // shadow trees; exit whenever any fullscreen is active.
    const sync = () => {
      const active = container.matches(':fullscreen');
      fs.replaceChildren(fsIcon(active));
      fs.title = active ? 'exit fullscreen' : 'fullscreen';
    };
    fs.addEventListener('click', () => {
      if (doc.fullscreenElement) {
        doc.exitFullscreen();
      } else {
        container.requestFullscreen().catch(() => {});
      }
    });
    doc.addEventListener('fullscreenchange', sync);
    sync();
    bar.appendChild(fs);
  }
  // Business-layer extension point: light-DOM children with slot="actions"
  // are projected to the right end of the toolbar (dialog close, download...).
  const actionsSlot = doc.createElement('slot');
  actionsSlot.name = 'actions';
  actionsSlot.setAttribute('part', 'actions');
  bar.appendChild(actionsSlot);
  if (!opts.noZoom) apply(1);
  container.prepend(bar);
}

// buildNav wires page switching: slides get a ‹ n/N › pager, worksheets get
// Excel-style sheet tabs; both share keyboard navigation (arrows, PageUp/
// PageDown, Home/End on the focused container).
function buildNav(ir, container, pages, pageEls, doc) {
  const sheetPages = pages.some((p) => p.kind === 'sheet');
  let current = 0;
  const setStatus = () => {
    if (!statusEl) return;
    statusEl.textContent = `${current + 1} / ${pageEls.length}`;
    prev.disabled = current === 0;
    next.disabled = current === pageEls.length - 1;
  };
  const show = (i) => {
    current = Math.max(0, Math.min(pageEls.length - 1, i));
    pageEls.forEach(({ el }, idx) => { el.hidden = idx !== current; });
    if (tabs) {
      Array.from(tabs.children).forEach((tab, idx) => {
        tab.setAttribute('aria-selected', idx === current ? 'true' : 'false');
      });
      if (tabs.children[current]) tabs.children[current].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    setStatus();
  };
  const goto = (delta) => show(current + delta);

  let prev = null;
  let next = null;
  let statusEl = null;
  let tabs = null;
  if (sheetPages) {
    const bar = doc.createElement('div');
    bar.className = 'owl-tabs';
    bar.setAttribute('part', 'tabs');
    bar.setAttribute('role', 'tablist');
    pages.forEach((page, idx) => {
      const tab = doc.createElement('button');
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('part', 'tab');
      tab.textContent = page.label || `sheet-${idx + 1}`;
      tab.addEventListener('click', () => show(idx));
      bar.appendChild(tab);
    });
    container.appendChild(bar);
    tabs = bar;
  } else {
    const bar = doc.createElement('div');
    bar.className = 'owl-pager';
    bar.setAttribute('part', 'pager');
    prev = doc.createElement('button');
    prev.setAttribute('part', 'pager-btn');
    prev.type = 'button';
    prev.textContent = '‹';
    prev.setAttribute('aria-label', 'previous page');
    statusEl = doc.createElement('span');
    statusEl.className = 'owl-pager-status';
    statusEl.setAttribute('part', 'pager-status');
    next = doc.createElement('button');
    next.setAttribute('part', 'pager-btn');
    next.type = 'button';
    next.textContent = '›';
    next.setAttribute('aria-label', 'next page');
    prev.addEventListener('click', () => goto(-1));
    next.addEventListener('click', () => goto(1));
    bar.append(prev, statusEl, next);
    container.appendChild(bar);
  }

  container.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case 'ArrowRight':
      case 'PageDown':
        goto(1); break;
      case 'ArrowLeft':
      case 'PageUp':
        goto(-1); break;
      case 'Home': show(0); break;
      case 'End': show(pageEls.length - 1); break;
      default: return;
    }
    e.preventDefault();
  });
  show(0);
}

// resolveStyleRefs materializes the wire-level styles dictionary: owl's
// MarshalJSON interns format records shared by 2+ sites into document-level
// `styles` and leaves a `style_ref` index at the site. Resolution mirrors
// owl's UnmarshalJSON — the site takes the record's style (and, for cells,
// number format when it has none inline) — and is idempotent, so re-renders
// (attribute changes, manifest revisits) are safe.
function resolveStyleRefs(ir) {
  const styles = ir.styles;
  if (!Array.isArray(styles) || styles.length === 0) return;
  const walkTable = (td) => {
    for (const row of td.cells || []) {
      for (const c of row) {
        if (c && c.style_ref != null) {
          const rec = styles[c.style_ref];
          if (rec) {
            if (rec.style) c.style = rec.style;
            if (!c.number_format) c.number_format = rec.number_format || '';
          }
          delete c.style_ref;
        }
        (c.nested_tables || []).forEach(walkTable);
      }
    }
  };
  for (const n of ir.nodes || []) {
    if (n.style_ref != null) {
      const rec = styles[n.style_ref];
      if (rec && rec.style) n.style = rec.style;
      delete n.style_ref;
    }
    if (n.table) walkTable(n.table);
  }
}

// partitionPages splits root children into pages: slide/sheet groups become
// one page each, everything else accumulates into flow buckets. Flow-only
// documents yield a single continuous page (the IR carries no page geometry
// for them).
function partitionPages(ir) {
  const root = ir.nodes[ir.root ?? 0];
  const children = (root && root.children) || [];
  const pages = [];
  let flow = null;
  let slideCount = 0;
  for (const child of children) {
    const n = ir.nodes[child];
    if (!n || (n.layer && n.layer !== 'body')) continue;
    const kind = n.type === 'group' && n.group ? n.group.kind : '';
    if (kind === 'slide' || kind === 'sheet') {
      flow = null;
      const page = { kind, node: child, label: n.group.label || '', items: null };
      if (kind === 'slide' && Array.isArray(ir.pages)) {
        page.dims = ir.pages[slideCount++] || null;
      }
      pages.push(page);
    } else {
      if (!flow) {
        flow = { kind: 'flow', node: null, label: '', items: [] };
        pages.push(flow);
      }
      flow.items.push(child);
    }
  }
  return pages;
}

function renderPage(ir, page, container, ctx) {
  const section = createPageShell(page, container, ctx.d);
  fillPage(ir, page, section, container, ctx);
  return section;
}

// createPageShell builds the page frame (section + zoomable body) and mounts
// it in the page area. Manifest mode calls it upfront for every entry so the
// chrome exists before any slice payload arrives; fillPage fills it later.
function createPageShell(page, container, d) {
  const section = d.createElement('section');
  section.className = `owl-page owl-page-${page.kind}`;
  const body = d.createElement('div');
  body.className = 'owl-page-body';
  section.appendChild(body);
  section.setAttribute('part', 'page');
  if (page.label) section.dataset.label = page.label;
  if (page.dims && page.dims.width > 0 && page.dims.height > 0) {
    section.style.aspectRatio = `${page.dims.width} / ${page.dims.height}`;
  }
  container.appendChild(section);
  return section;
}

// fillPage renders one page's content into its shell. `sizing` is the
// element whose box slide frames fit into (the page area).
function fillPage(ir, page, section, sizing, ctx) {
  const body = section.firstChild;
  if (page.kind === 'sheet') {
    ctx.inSheet = true;
    ctx.sheetData = { cells: [], formulas: [] };
  }
  if (page.kind === 'slide' && page.dims && page.dims.width > 0 && page.dims.height > 0) {
    ctx.canvas = { w: page.dims.width, h: page.dims.height };
    // Fit the slide frame to the viewport (contain): the larger dimension
    // fills exactly, the other centers — no dead band above the pager.
    // Layout px are divided by the active zoom, which multiplies back.
    const fitSlide = () => {
      const w = sizing.clientWidth - 2;
      const h = sizing.clientHeight - 2;
      const scale = Math.min(w / page.dims.width, h / page.dims.height);
      section.style.width = `${page.dims.width * scale}px`;
      section.style.height = `${page.dims.height * scale}px`;
      // 1em inside the canvas = 18pt of slide space, keeping text at its
      // real relative size (body text ~18pt, h1 2em ~36pt).
      section.style.fontSize = `${18 * scale}px`;
    };
    const ro = new ResizeObserver(fitSlide);
    ro.observe(sizing);
    fitSlide();
  }
  const ids = page.kind === 'flow' ? page.items : [page.node];
  for (const id of ids) {
    const node = ir.nodes[id];
    if (!node || (node.layer && node.layer !== 'body')) continue;
    renderNode(ir, node, body, ctx);
  }
  if (page.kind === 'sheet') {
    recalcSheet(section, ctx.sheetData);
    ctx.inSheet = false;
    ctx.sheetData = null;
  }
  ctx.canvas = null;
}


// renderChildren renders the body-layer children of node id into parent.
function renderChildren(doc, id, parent, ctx) {
  const n = doc.nodes[id];
  if (!n) return;
  for (const child of n.children || []) {
    const node = doc.nodes[child];
    if (!node || (node.layer && node.layer !== 'body')) continue;
    renderNode(doc, node, parent, ctx);
  }
}

// applyBlock sets text (with newlines as <br>, links wrapped) and block style.
function applyBlock(n, el, ctx) {
  appendLinkedText(el, n.text || '', n.links);
  if (n.style) el.style.cssText = styleCSS(n.style);
}

function renderNode(doc, n, parent, ctx) {
  const d = parent.ownerDocument;
  switch (n.type) {
    case 'group':
      renderGroup(doc, n, parent, ctx);
      return;
    case 'title':
    case 'section_header': {
      const level = Math.min(Math.max(n.level || 1, 1), 6);
      const h = d.createElement(`h${level}`);
      h.setAttribute('part', 'heading');
      applyBlock(n, h, ctx);
      parent.appendChild(h);
      renderChildren(doc, n.id, h, ctx);
      return;
    }
    case 'text':
    case 'list_item': {
      // Stray list items (outside a container) degrade to paragraphs.
      const p = d.createElement('p');
      p.setAttribute('part', 'paragraph');
      applyBlock(n, p, ctx);
      parent.appendChild(p);
      renderChildren(doc, n.id, p, ctx);
      return;
    }
    case 'table':
      parent.appendChild(renderTable(doc, n, ctx));
      renderChildren(doc, n.id, parent, ctx);
      return;
    case 'picture': {
      const img = d.createElement('img');
      img.setAttribute('part', 'image');
      const m = n.media && doc.media ? doc.media[n.media.index] : null;
      if (m && m.ref) img.src = resolveMedia(m.ref, ctx);
      if (n.media && n.media.desc) img.alt = n.media.desc;
      if (n.style) img.style.cssText = styleCSS(n.style);
      parent.appendChild(img);
      renderChildren(doc, n.id, parent, ctx);
      return;
    }
    case 'code': {
      const pre = d.createElement('pre');
      pre.setAttribute('part', 'code');
      const code = d.createElement('code');
      code.textContent = n.text || '';
      pre.appendChild(code);
      parent.appendChild(pre);
      renderChildren(doc, n.id, parent, ctx);
      return;
    }
    case 'formula': {
      const div = d.createElement('div');
      div.className = 'owl-formula';
      div.setAttribute('part', 'formula');
      if (n.text) div.setAttribute('data-latex', n.text);
      div.textContent = n.text || '';
      parent.appendChild(div);
      renderChildren(doc, n.id, parent, ctx);
      return;
    }
    default:
      // Unknown node type: recurse into children so nothing is silently lost.
      renderChildren(doc, n.id, parent, ctx);
  }
}

function renderGroup(doc, n, parent, ctx) {
  const d = parent.ownerDocument;
  const kind = n.group ? n.group.kind : '';
  if (kind === 'list') {
    const ordered = n.attrs ? n.attrs['md.ordered'] === true : false;
    const list = d.createElement(ordered ? 'ol' : 'ul');
    list.setAttribute('part', 'list');
    if (n.style) list.style.cssText = styleCSS(n.style);
    parent.appendChild(list);
    for (const child of n.children || []) {
      const item = doc.nodes[child];
      if (!item) continue;
      const li = d.createElement('li');
      appendLinkedText(li, item.text || '', item.links);
      if (item.style) li.style.cssText = styleCSS(item.style);
      list.appendChild(li);
      // Nested blocks inside the item (tables, images, sub-lists).
      for (const gc of item.children || []) {
        const gn = doc.nodes[gc];
        if (gn) renderNode(doc, gn, li, ctx);
      }
    }
    return;
  }
  if (kind === 'sheet' || kind === 'slide') {
    // Worksheet / slide container: keep the label for styling, render children.
    const section = d.createElement('section');
    section.className = `owl-${kind}`;
    section.setAttribute('part', kind);
    section.dataset.label = n.group.label || '';
    if (n.style) section.style.cssText = styleCSS(n.style);
    parent.appendChild(section);
    // Slide canvas mode: when the slide page carries dims and every shape
    // has a provenance bounding box, position each shape at its slide
    // coordinates (percentages of the canvas). Shapes without boxes fall
    // back to the flow layout for the whole page.
    const isCanvasSlide = kind === 'slide' && ctx.canvas && (n.children || []).length > 0 &&
      (n.children || []).every((cid) => {
        const ch = doc.nodes[cid];
        const b = ch && ch.prov && ch.prov[0] && ch.prov[0].bbox;
        return b && typeof b.x0 === 'number' && typeof b.y0 === 'number' && typeof b.x1 === 'number';
      });
    if (isCanvasSlide) {
      section.classList.add('owl-canvas');
      for (const cid of n.children || []) {
        const ch = doc.nodes[cid];
        if (!ch || (ch.layer && ch.layer !== 'body')) continue;
        const b = ch.prov[0].bbox;
        const shape = d.createElement('div');
        shape.className = 'owl-shape';
        shape.style.left = `${(b.x0 / ctx.canvas.w) * 100}%`;
        shape.style.top = `${(b.y0 / ctx.canvas.h) * 100}%`;
        shape.style.width = `${((b.x1 - b.x0) / ctx.canvas.w) * 100}%`;
        shape.style.height = `${((b.y1 - b.y0) / ctx.canvas.h) * 100}%`;
        // Vertical text anchor (a:bodyPr, inherited from the layout/master).
        const anchor = ch.attrs && ch.attrs['pptx.anchor'];
        if (anchor === 'ctr' || anchor === 'b') {
          shape.dataset.anchor = anchor;
        }
        renderNode(doc, ch, shape, ctx);
        section.appendChild(shape);
      }
      return;
    }
    renderChildren(doc, n.id, section, ctx);
    return;
  }
  // root and other containers: transparent.
  renderChildren(doc, n.id, parent, ctx);
}

// renderTable projects TableData: header rows become thead/th, spans map to
// rowspan/colspan, cell styles apply inline and cell links render as anchors.
// The IR keeps cells covered by a span as zero-value placeholders behind the
// span owner; layout skips them like an HTML table would, so merged grids do
// not grow phantom columns/rows. Inside a worksheet page, tables whose cells
// carry source coordinates render as spreadsheet grids (column-letter and
// row-number rulers, numeric right-alignment) and feed the formula evaluator.
function renderTable(doc, n, ctx) {
  const d = ctx.d;
  const td = n.table || { rows: 0, cols: 0, cells: [] };
  const table = d.createElement('table');
  table.setAttribute('part', 'table');
  if (n.style) table.style.cssText = styleCSS(n.style);
  const rows = td.cells || [];
  let head = 0;
  const rowHeader = (row) => row.length > 0 && row.every((c) => c && (c.header || !c.text));
  while (head < rows.length && rowHeader(rows[head])) head++;

  // Layout pass: for each row, walk cells with a physical column cursor. A
  // zero-value cell is a covered placeholder when it stands inside the reach
  // of the row's last colspan, or on a column occupied by an earlier
  // rowspan; those are dropped. Everything else renders at the next free
  // column and reserves its span footprint.
  const occupied = new Set();
  const placeholderLike = (c) =>
    !c || (!c.text && !c.formula && !c.links && !c.style && !c.header && !c.attrs);
  const laidOut = rows.map((row, r) => {
    const out = [];
    let col = 0;
    let coverFrom = -1; // same-row colspan coverage window [coverFrom, coverTo]
    let coverTo = -1;
    for (const cell of row || []) {
      const cs = cell && cell.colspan > 1 ? cell.colspan : 1;
      const rs = cell && cell.rowspan > 1 ? cell.rowspan : 1;
      if (placeholderLike(cell)) {
        if (coverFrom <= coverTo) {
          coverFrom++; // stands for a column consumed by the row's last colspan
          continue;
        }
        if (occupied.has(`${r}:${col}`)) continue; // stands for a rowspan-covered column
      }
      while (occupied.has(`${r}:${col}`)) col++;
      for (let rr = r; rr < r + rs; rr++) {
        for (let cc = col; cc < col + cs; cc++) occupied.add(`${rr}:${cc}`);
      }
      out.push({ cell, rowspan: rs, colspan: cs, col, tableRow: r });
      if (cs > 1) {
        coverFrom = col + 1;
        coverTo = col + cs - 1;
      }
      col += cs;
    }
    return out;
  });

  // Grid mode: worksheet tables with source coordinates. Rows keep their own
  // sheet row number (readers drop empty rows, so table indices drift from
  // worksheet rows); rows without coordinates are dense leading rows where
  // table index + 1 is exact. Column letters derive from the smallest source
  // column, defaulting to A.
  let grid = null;
  if (ctx.inSheet) {
    let col0 = 1;
    let col0Known = false;
    for (const row of laidOut) {
      for (const item of row) {
        const c = item.cell;
        if (c && typeof c.column === 'number') {
          const candidate = c.column - item.col;
          if (!col0Known || candidate < col0) {
            col0 = candidate;
            col0Known = true;
          }
        }
      }
    }
    grid = { col0 };
    table.className = 'owl-grid';
    // Fixed layout: the narrow ruler column gets a width, the rest of the
    // columns share the remaining space equally (spreadsheet-like grid).
    const colgroup = d.createElement('colgroup');
    const ruler = d.createElement('col');
    ruler.className = 'owl-col-ruler';
    colgroup.appendChild(ruler);
    for (let i = 0; i < Math.max(td.cols, 1); i++) {
      colgroup.appendChild(d.createElement('col'));
    }
    table.appendChild(colgroup);
  }

  const numericText = (t) => typeof t === 'string' && /^-?\(?[¥$€£]?\s?[\d,.]+\)?%?$/.test(t.trim()) && /\d/.test(t);

  const sheet = ctx.inSheet ? ctx.sheetData : null;
  // buildRow renders one laid-out row; used for header and body rows alike so
  // the grid rulers (row numbers) appear on every row.
  const buildRow = (row, header) => {
    const tr = d.createElement('tr');
    // This row's worksheet number: the source row of its first coordinate
    // carrying cell, else table index + 1 (dense leading rows).
    let sheetRow = null;
    for (const item of row) {
      if (item.cell && typeof item.cell.row === 'number') {
        sheetRow = item.cell.row;
        break;
      }
    }
    if (sheetRow === null && row.length > 0 && row[0].cell) {
      sheetRow = row[0].tableRow + 1;
    }
    if (grid) {
      const ruler = d.createElement('th');
      ruler.className = 'owl-rownum';
      ruler.scope = 'row';
      ruler.textContent = String(sheetRow ?? 1);
      tr.appendChild(ruler);
    }
    for (const { cell, rowspan, colspan, col, tableRow } of row) {
      const tag = header || (cell && cell.header) ? 'th' : 'td';
      const el = d.createElement(tag);
      if (rowspan > 1) el.setAttribute('rowspan', rowspan);
      if (colspan > 1) el.setAttribute('colspan', colspan);
      if (cell) {
        if (cell.style) el.style.cssText = styleCSS(cell.style);
        if (cell.text) {
          appendLinkedText(el, cell.text, cell.links);
          if (grid && !(cell.style && cell.style.align) && numericText(cell.text)) el.classList.add('owl-num');
        } else if (cell.formula) {
          const absRow = grid ? (cell.row ?? sheetRow ?? 1) : null;
          const absCol = grid ? (cell.column ?? grid.col0 + col) : null;
          addFormulaCell(el, cell, absCol, absRow, sheet);
        } else {
          appendLinkedText(el, '', cell.links);
        }
      }
      if (grid) {
        const absRow = (cell && typeof cell.row === 'number' ? cell.row : sheetRow) ?? 1;
        const absCol = (cell && typeof cell.column === 'number' ? cell.column : grid.col0 + col);
        sheet.cells.push({
          key: `${absRow},${absCol}`,
          num: cellValueNumber(cell),
          text: cell && cell.text ? cell.text : '',
          blank: !cell || (!cell.text && !cell.formula),
        });
      }
      tr.appendChild(el);
    }
    return tr;
  };

  // Grid ruler row (column letters) merges into the same thead as the table's
  // header rows (HTML allows only one thead).
  const gridHead = grid ? d.createElement('thead') : null;
  if (grid) {
    const rulerRow = d.createElement('tr');
    rulerRow.className = 'owl-grid-head';
    const corner = d.createElement('th');
    corner.setAttribute('aria-hidden', 'true');
    rulerRow.appendChild(corner);
    for (let i = 0; i < Math.max(td.cols, 1); i++) {
      const th = d.createElement('th');
      th.scope = 'col';
      th.textContent = columnLabel(grid.col0 + i);
      rulerRow.appendChild(th);
    }
    gridHead.appendChild(rulerRow);
    for (let r = 0; r < head; r++) {
      gridHead.appendChild(buildRow(laidOut[r], true));
    }
    table.appendChild(gridHead);
  } else if (head > 0) {
    const thead = d.createElement('thead');
    for (let r = 0; r < head; r++) {
      thead.appendChild(buildRow(laidOut[r], true));
    }
    table.appendChild(thead);
  }
  if (laidOut.length > head) {
    const tbody = d.createElement('tbody');
    for (let r = head; r < laidOut.length; r++) {
      tbody.appendChild(buildRow(laidOut[r], false));
    }
    table.appendChild(tbody);
  }
  return table;
}

// addFormulaCell writes the formula preview into a cell and registers it for
// the sheet's recalculation pass (grid mode); outside grids the formula text
// stays as the preview.
function addFormulaCell(el, cell, absCol, absRow, sheet) {
  const f = el.ownerDocument.createElement('span');
  f.className = 'owl-formula-cell';
  f.setAttribute('part', 'formula');
  f.textContent = `=${cell.formula}`;
  el.appendChild(f);
  if (sheet && absCol !== null && absRow !== null) {
    sheet.formulas.push({ el, formula: cell.formula, fmt: cell.number_format || '', key: `${absRow},${absCol}` });
  }
}

// cellValueNumber extracts the numeric value of a cell for the evaluator:
// the IR raw value first, then a tolerant parse of the formatted text.
function cellValueNumber(cell) {
  if (!cell) return null;
  if (cell.value !== undefined && cell.value !== null && cell.value !== '') {
    const raw = Number(cell.value);
    if (Number.isFinite(raw)) return raw;
  }
  if (typeof cell.text === 'string' && cell.text.trim() !== '') {
    return parseNumericText(cell.text);
  }
  return null;
}

// recalcSheet evaluates registered formula cells after the whole worksheet is
// rendered (references may point anywhere in the sheet, including other
// formula cells). Rounds repeat until no pending formula resolves (chains),
// with circular references left as formula text; unsupported formulas keep
// the formula preview.
function recalcSheet(section, sheetData) {
  if (!sheetData) return;
  const values = new Map();
  for (const entry of sheetData.cells) values.set(entry.key, entry);
  const pending = new Map(sheetData.formulas.map((f) => [f.key, f]));
  const results = new Map();
  const d = section.ownerDocument;
  let rounds = pending.size + 1;
  while (rounds-- > 0 && pending.size > 0) {
    let progressed = false;
    for (const [key, f] of [...pending]) {
      const result = evalFormula(f.formula, values);
      if (result.error !== undefined && result.error !== null) {
        results.set(key, result);
        pending.delete(key);
        progressed = true;
      } else if (result.error === null) {
        results.set(key, { error: null }); // unsupported: keep formula text
        pending.delete(key);
        progressed = true;
      } else {
        // evaluated: publish so chained formulas can resolve next round
        const v = result.value;
        let text;
        if (v.b !== undefined) text = v.b ? 'TRUE' : 'FALSE';
        else if (v.s !== undefined) text = v.s;
        else text = formatWithPattern(v.n, f.fmt);
        const numParsed = v.n !== undefined ? v.n : parseNumericText(text);
        values.set(key, { key, num: numParsed, text, blank: false });
        results.set(key, result);
        pending.delete(key);
        progressed = true;
      }
    }
    if (!progressed) break; // circular references
  }
  for (const f of sheetData.formulas) {
    const result = results.get(f.key) || { error: null };
    while (f.el.firstChild) f.el.removeChild(f.el.firstChild);
    if (result.error !== undefined) {
      if (result.error === null) {
        f.el.textContent = `=${f.formula}`;
        continue;
      }
      const errEl = d.createElement('span');
      errEl.className = 'owl-formula-error';
      errEl.textContent = result.error;
      f.el.appendChild(errEl);
      f.el.title = `=${f.formula}`;
      continue;
    }
    const v = result.value;
    let text;
    if (v.b !== undefined) text = v.b ? 'TRUE' : 'FALSE';
    else if (v.s !== undefined) text = v.s;
    else text = formatWithPattern(v.n, f.fmt);
    const out = d.createElement('span');
    out.className = 'owl-num';
    out.textContent = text;
    f.el.appendChild(out);
    f.el.title = `=${f.formula}`;
  }
}

// resolveMedia resolves a media ref against the base URL (data: and absolute
// http(s) URLs pass through).
function resolveMedia(ref, ctx) {
  if (/^(data:|https?:)/i.test(ref)) return ref;
  try {
    return new URL(ref, ctx.base).href;
  } catch {
    return ref;
  }
}

// ---------------------------------------------------------------------------
// Preview modes and source selection.
//
// A document can carry an "original" source (raw bytes rendered natively:
// plain text, image, PDF) and/or an "ir" source (owl IR or a slice manifest
// rendered by this component). The format picks the automatic mode; an
// explicitly requested mode is either honored or reported as unavailable,
// never silently replaced. Source selection stays entirely in the browser:
// raw sources are never parsed by owl, and HTML originals are shown as
// source text (never as an executable document).
// ---------------------------------------------------------------------------

const IMAGE_FORMATS = new Set(['png', 'jpg', 'gif', 'webp', 'bmp', 'avif', 'svg', 'ico']);
const TEXT_FORMATS = new Set(['txt', 'log', 'json', 'xml', 'yaml', 'toml', 'ini', 'cfg', 'conf']);
const MARKDOWN_FORMATS = new Set(['md']);
const HTML_FORMATS = new Set(['html']);
const CSV_FORMATS = new Set(['csv', 'tsv']);
const ARCHIVE_FORMATS = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar']);
const FORMAT_ALIASES = {
  text: 'txt', plain: 'txt', markdown: 'md', mdown: 'md', mkd: 'md',
  htm: 'html', xhtml: 'html', jpeg: 'jpg', jpe: 'jpg', tif: 'tiff', yml: 'yaml',
};

function normalizeFormat(value) {
  if (typeof value !== 'string') return '';
  let s = value.trim().toLowerCase();
  if (!s) return '';
  if (s.includes('/')) return formatFromMime(s);
  s = s.replace(/^\./, '');
  return FORMAT_ALIASES[s] || s;
}

function formatFromMime(mime) {
  if (typeof mime !== 'string') return '';
  const m = mime.split(';')[0].trim().toLowerCase();
  if (!m) return '';
  if (m === 'application/pdf') return 'pdf';
  if (m === 'application/json' || m.endsWith('+json')) return 'json';
  if (m === 'application/xml' || m === 'text/xml' || m.endsWith('+xml')) return 'xml';
  if (m.startsWith('image/')) {
    const sub = m.slice('image/'.length);
    if (sub === 'jpeg') return 'jpg';
    if (sub === 'svg+xml') return 'svg';
    if (sub === 'x-icon' || sub === 'vnd.microsoft.icon') return 'ico';
    return sub;
  }
  if (m === 'text/plain') return 'txt';
  if (m === 'text/markdown') return 'md';
  if (m === 'text/html') return 'html';
  if (m === 'text/csv') return 'csv';
  if (m === 'text/tab-separated-values') return 'tsv';
  if (m === 'text/rtf' || m === 'application/rtf') return 'rtf';
  if (m === 'message/rfc822') return 'eml';
  if (m === 'application/vnd.ms-outlook') return 'msg';
  if (m === 'application/msword') return 'doc';
  if (m === 'application/vnd.ms-excel') return 'xls';
  if (m === 'application/vnd.ms-powerpoint') return 'ppt';
  if (m === 'application/vnd.ms-excel.sheet.binary.macroenabled.12') return 'xlsb';
  if (m.includes('openxmlformats-officedocument.wordprocessingml')) return 'docx';
  if (m.includes('openxmlformats-officedocument.spreadsheetml')) return 'xlsx';
  if (m.includes('openxmlformats-officedocument.presentationml')) return 'pptx';
  if (m.includes('opendocument.text')) return 'odt';
  if (m.includes('opendocument.spreadsheet')) return 'ods';
  if (m.includes('opendocument.presentation')) return 'odp';
  if (m === 'application/epub+zip') return 'epub';
  if (m === 'application/ofd') return 'ofd';
  if (m === 'application/zip' || m === 'application/x-zip-compressed') return 'zip';
  if (m === 'application/x-tar') return 'tar';
  if (m === 'application/gzip' || m === 'application/x-gzip') return 'gz';
  if (m === 'application/x-bzip2') return 'bz2';
  if (m === 'application/x-xz') return 'xz';
  if (m === 'application/x-7z-compressed') return '7z';
  if (m === 'application/vnd.rar') return 'rar';
  return '';
}

function formatFromName(name) {
  if (typeof name !== 'string') return '';
  const clean = name.split(/[?#]/)[0];
  const tail = clean.split(/[\\/]/).pop() || '';
  const dot = tail.lastIndexOf('.');
  if (dot <= 0 || dot === tail.length - 1) return '';
  return normalizeFormat(tail.slice(dot + 1));
}

function formatProfile(format) {
  if (!format) {
    return { category: 'unknown', originalKind: null, prefer: 'ir', labels: { original: 'Original', ir: 'Content' } };
  }
  if (format === 'pdf') {
    return { category: 'pdf', originalKind: 'pdf', prefer: 'original', labels: { original: 'Original', ir: 'Reading' } };
  }
  if (IMAGE_FORMATS.has(format)) {
    return { category: 'image', originalKind: 'image', prefer: 'original', labels: { original: 'Original', ir: 'Text' } };
  }
  if (MARKDOWN_FORMATS.has(format)) {
    return { category: 'markdown', originalKind: 'text', prefer: 'ir', labels: { original: 'Source', ir: 'Preview' } };
  }
  if (HTML_FORMATS.has(format)) {
    return { category: 'html', originalKind: 'text', prefer: 'ir', labels: { original: 'Source', ir: 'Content' } };
  }
  if (CSV_FORMATS.has(format)) {
    return { category: 'csv', originalKind: 'text', prefer: 'ir', labels: { original: 'Source', ir: 'Table' } };
  }
  if (TEXT_FORMATS.has(format) && format !== 'json' && format !== 'xml' && format !== 'yaml' && format !== 'toml') {
    return { category: 'text', originalKind: 'text', prefer: 'original', labels: { original: 'Original', ir: 'Reading' } };
  }
  if (format === 'json' || format === 'xml' || format === 'yaml' || format === 'toml') {
    return { category: 'data', originalKind: 'text', prefer: 'original', labels: { original: 'Source', ir: 'Content' } };
  }
  // Archives preview as their file listing (the ir URL is an archive manifest).
  if (ARCHIVE_FORMATS.has(format)) {
    return { category: 'archive', originalKind: null, prefer: 'ir', labels: { original: 'Original', ir: 'Files' } };
  }
  // Office/OFD/EPUB/email and unknown formats need owl IR.
  return { category: 'ir', originalKind: null, prefer: 'ir', labels: { original: 'Original', ir: 'Content' } };
}

// resolvePreviewPlan decides which source mode to render for a format and
// reports why an explicitly requested mode is unavailable.
export function resolvePreviewPlan(input = {}) {
  const mode = String(input.mode || 'auto').toLowerCase();
  const format = normalizeFormat(input.format) || formatFromMime(input.mime) || formatFromName(input.name);
  const profile = formatProfile(format);
  const hasOriginal = !!input.hasOriginal;
  const hasIR = !!input.hasIR;
  const canOriginal = hasOriginal && profile.originalKind !== null;
  const canIR = hasIR;
  const modes = [];
  if (canOriginal) modes.push('original');
  if (canIR) modes.push('ir');
  const labels = { ...profile.labels };
  const base = {
    format,
    category: profile.category,
    originalKind: profile.originalKind,
    labels,
    modes,
    mode: null,
    error: null,
  };
  if (!['auto', 'original', 'ir'].includes(mode)) {
    base.error = `owl-view: unknown mode "${input.mode}" (expected auto, original, or ir)`;
    return base;
  }
  const upper = format ? format.toUpperCase() : 'this format';
  let selected = null;
  if (mode === 'auto') {
    const order = profile.prefer === 'ir' ? ['ir', 'original'] : ['original', 'ir'];
    selected = order.find((m) => modes.includes(m)) || null;
    if (!selected) {
      base.error = (hasOriginal && !canOriginal)
        ? `owl-view: no IR preview source for ${upper}; provide an owl-preview-manifest with an "ir" URL or point src at IR JSON`
        : `owl-view: no preview source is available for ${upper}`;
      return base;
    }
  } else if (modes.includes(mode)) {
    selected = mode;
  } else if (mode === 'original') {
    base.error = !hasOriginal
      ? `owl-view: original preview is unavailable for ${upper}; no original source was provided${canIR ? ' (IR preview is available)' : ''}`
      : `owl-view: original preview is not supported for ${upper}${canIR ? ' (IR preview is available)' : ''}`;
    return base;
  } else {
    base.error = profile.originalKind === null
      ? `owl-view: no IR preview source for ${upper}; provide an owl-preview-manifest with an "ir" URL or point src at IR JSON`
      : `owl-view: IR preview is unavailable for ${upper}; no IR source was provided${canOriginal ? ' (original preview is available)' : ''}`;
    return base;
  }
  base.mode = selected;
  return base;
}

// resolveURL resolves a manifest/source URL against the base and only lets
// web/blob URLs through: javascript:, data: and other schemes are dropped so
// a crafted manifest cannot turn an iframe/img/text source into active content.
function resolveURL(ref, base) {
  if (typeof ref !== 'string' || ref === '') return '';
  let resolved;
  try {
    resolved = new URL(ref, base).href;
  } catch {
    return '';
  }
  try {
    const u = new URL(resolved);
    if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'blob:') return resolved;
  } catch {
    // fall through
  }
  return '';
}

function dirURL(url) {
  if (!url) return '';
  try {
    return new URL('.', url).href;
  } catch {
    return '';
  }
}

function urlDisplayName(url) {
  if (!url) return '';
  try {
    const base = typeof location !== 'undefined' ? location.href : undefined;
    const u = new URL(url, base);
    const tail = u.pathname.split('/').pop() || '';
    try {
      return decodeURIComponent(tail);
    } catch {
      return tail;
    }
  } catch {
    return '';
  }
}

// resolvePreviewManifest normalizes an owl-preview-manifest descriptor
// (owl-preview-manifest schema 1): resolves the original/ir URLs relative to
// the manifest response URL and normalizes the format from format/mime/name.
// An optional attachments array (mail attachments, PDF embedded files) uses
// the archive entry vocabulary and is normalized by the same rules.
export function resolvePreviewManifest(manifest, baseUrl) {
  if (!manifest || typeof manifest !== 'object' || manifest.kind !== 'owl-preview-manifest') return null;
  const format = normalizeFormat(manifest.format) || formatFromMime(manifest.mime) ||
    formatFromName(manifest.name) || formatFromName(manifest.original);
  const rawAttachments = Array.isArray(manifest.attachments) ? manifest.attachments : [];
  const attachments = [];
  rawAttachments.forEach((raw, i) => {
    const entry = resolveArchiveEntry(raw, baseUrl, i);
    if (entry) attachments.push(entry);
  });
  return {
    kind: 'owl-preview-manifest',
    schema: manifest.schema || 1,
    name: typeof manifest.name === 'string' ? manifest.name : '',
    format,
    mime: typeof manifest.mime === 'string' ? manifest.mime : '',
    size: typeof manifest.size === 'number' ? manifest.size : 0,
    original: resolveURL(manifest.original, baseUrl),
    ir: resolveURL(manifest.ir, baseUrl),
    attachments,
    raw: manifest,
  };
}

// decodeText decodes raw original bytes: BOM first, then an explicit charset
// hint or the Content-Type charset, then strict UTF-8 with a GB18030 fallback
// for legacy Chinese text files (browsers and Node both ship these decoders).
export function decodeText(bytes, contentType = '', charsetHint = '') {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  let enc = '';
  if (u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) enc = 'utf-8';
  else if (u8.length >= 2 && u8[0] === 0xFF && u8[1] === 0xFE) enc = 'utf-16le';
  else if (u8.length >= 2 && u8[0] === 0xFE && u8[1] === 0xFF) enc = 'utf-16be';
  if (!enc && charsetHint) enc = String(charsetHint).trim();
  if (!enc && contentType) {
    const m = /charset\s*=\s*["']?([^"';\s]+)/i.exec(String(contentType));
    if (m) enc = m[1];
  }
  if (enc) {
    try {
      return new TextDecoder(enc).decode(u8);
    } catch {
      // unknown label: fall through to sniffing
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(u8);
    } catch {
      return new TextDecoder('utf-8').decode(u8);
    }
  }
}

// ---------------------------------------------------------------------------
// Archive manifests (owl-archive-manifest schema 1): a directory listing
// protocol for archive hosts. The manifest renders locally; clicking a file
// loads its preview URL on demand through the same IR/slice/preview/original
// pipelines. Entry IDs are opaque identities (never paths) and preview URLs
// stay under the host's control.
// ---------------------------------------------------------------------------

function splitArchivePath(path) {
  if (typeof path !== 'string') return [];
  return path.replace(/\\/g, '/').split('/').filter((seg) => seg !== '' && seg !== '.');
}

function archiveBaseName(path) {
  const segs = splitArchivePath(path);
  return segs.length ? segs[segs.length - 1] : '';
}

function formatArchiveSize(bytes) {
  if (typeof bytes !== 'number' || !(bytes > 0)) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return i === 0 ? `${Math.round(value)} B` : `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

function archiveEntryStatus(entry) {
  const raw = typeof entry.status === 'string' ? entry.status.trim() : '';
  const key = raw.toLowerCase();
  if (key && key !== 'ok') {
    const map = {
      encrypted: 'Encrypted', password: 'Encrypted',
      unsupported: 'Unsupported',
      too_large: 'Too large', oversized: 'Too large', size_limit: 'Too large',
      corrupt: 'Corrupt', damaged: 'Corrupt',
      error: 'Error', failed: 'Error',
    };
    return map[key] || raw;
  }
  if (entry.encrypted) return 'Encrypted';
  if (!entry.isDir && !entry.ir && !entry.original) return 'No preview';
  return '';
}

function archiveIcon(doc, isDir) {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'owl-archive-icon');
  svg.setAttribute('part', 'archive-icon');
  const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', isDir ? 'M1.5 3.5h4l1.5 1.5h7.5v7.5h-13z' : 'M3 1.5h6l4 4v9H3z');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.2');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

// archiveMeta appends size (files only) and modified metadata to a row.
function archiveMeta(doc, row, entry, includeSize) {
  if (includeSize && entry && entry.size > 0) {
    const size = doc.createElement('span');
    size.className = 'owl-archive-meta';
    size.setAttribute('part', 'archive-meta');
    size.textContent = formatArchiveSize(entry.size);
    row.appendChild(size);
  }
  if (entry && entry.modified) {
    const modified = doc.createElement('span');
    modified.className = 'owl-archive-meta';
    modified.setAttribute('part', 'archive-meta');
    modified.textContent = entry.modified;
    row.appendChild(modified);
  }
}

// resolveArchiveEntry normalizes one archive-style entry (archive listing row
// or attachment): the ID becomes an opaque string, ir/original URLs resolve
// relative to the manifest response URL (web/blob schemes only), and
// sizes/status flags are normalized. Wire field names follow owl's JSON
// casing (is_dir, compressed_size, ir); camelCase/preview aliases from early
// drafts are accepted for compatibility, and `name` stands in for a missing
// `path` (owl's attachment listing names files without directories).
function resolveArchiveEntry(raw, baseUrl, index) {
  if (!raw || typeof raw !== 'object') return null;
  const path = typeof raw.path === 'string' ? raw.path
    : (typeof raw.name === 'string' ? raw.name : '');
  const isDir = raw.is_dir === true || raw.isDir === true || /[\\/]$/.test(path);
  const mime = typeof raw.mime === 'string' ? raw.mime : '';
  const format = normalizeFormat(raw.format) || formatFromMime(mime) || formatFromName(path);
  const size = typeof raw.size === 'number' && raw.size >= 0 ? raw.size : 0;
  const compressedSize = typeof raw.compressed_size === 'number'
    ? raw.compressed_size
    : (typeof raw.compressedSize === 'number' ? raw.compressedSize : 0);
  const status = typeof raw.status === 'string' ? raw.status : '';
  return {
    id: raw.id != null ? String(raw.id) : String(index + 1),
    path,
    isDir,
    size,
    compressedSize,
    modified: typeof raw.modified === 'string' ? raw.modified : '',
    encrypted: raw.encrypted === true || status.toLowerCase() === 'encrypted',
    format,
    mime,
    ir: resolveURL(raw.ir || raw.preview, baseUrl),
    original: resolveURL(raw.original, baseUrl),
    status,
    error: typeof raw.error === 'string' ? raw.error : '',
  };
}

// resolveArchiveManifest normalizes an owl-archive-manifest through
// resolveArchiveEntry (see there for the field rules).
export function resolveArchiveManifest(manifest, baseUrl) {
  if (!manifest || typeof manifest !== 'object' || manifest.kind !== 'owl-archive-manifest') return null;
  const rawEntries = Array.isArray(manifest.entries) ? manifest.entries : [];
  const entries = [];
  rawEntries.forEach((raw, i) => {
    const entry = resolveArchiveEntry(raw, baseUrl, i);
    if (entry) entries.push(entry);
  });
  return {
    kind: 'owl-archive-manifest',
    schema: manifest.schema || 1,
    name: typeof manifest.name === 'string' && manifest.name ? manifest.name : urlDisplayName(baseUrl),
    format: normalizeFormat(manifest.format) || 'zip',
    entries,
  };
}

// buildArchiveTree groups entries by path: directories first in the listing,
// implicit parent folders, explicit empty folders preserved, duplicate file
// names kept as separate nodes (identity stays with the entry, not the path).
export function buildArchiveTree(entries = []) {
  const root = { kind: 'dir', name: '', path: '', explicit: false, entry: null, dirs: [], files: [] };
  const dirsByPath = new Map([['', root]]);
  const ensureDir = (segments) => {
    let node = root;
    let path = '';
    for (const seg of segments) {
      path = path ? `${path}/${seg}` : seg;
      let child = dirsByPath.get(path);
      if (!child) {
        child = { kind: 'dir', name: seg, path, explicit: false, entry: null, dirs: [], files: [] };
        dirsByPath.set(path, child);
        node.dirs.push(child);
      }
      node = child;
    }
    return node;
  };
  for (const entry of entries || []) {
    const segments = splitArchivePath(entry.path);
    if (!segments.length) continue;
    if (entry.isDir) {
      const dir = ensureDir(segments);
      dir.explicit = true;
      if (!dir.entry) dir.entry = entry;
      continue;
    }
    const parent = ensureDir(segments.slice(0, -1));
    parent.files.push({ kind: 'file', name: segments[segments.length - 1], path: segments.join('/'), entry });
  }
  return root;
}

function findArchiveDir(root, path) {
  let node = root;
  for (const seg of splitArchivePath(path)) {
    const next = node.dirs.find((d) => d.name === seg);
    if (!next) return root;
    node = next;
  }
  return node;
}

function archiveParentPath(path) {
  const segs = splitArchivePath(path);
  segs.pop();
  return segs.join('/');
}

// Elements at least this wide (px) render the archive browser as a split
// view (folder sidebar + listing/preview); narrower ones page between them.
const ARCHIVE_SPLIT_WIDTH = 720;

function compareText(a, b) {
  const x = String(a == null ? '' : a).toLowerCase();
  const y = String(b == null ? '' : b).toLowerCase();
  return x < y ? -1 : (x > y ? 1 : 0);
}

// archiveModifiedTime parses an entry's modified stamp; 0 when unparseable
// (such entries then fall back to a plain text comparison).
function archiveModifiedTime(entry) {
  const t = Date.parse((entry && entry.modified) || '');
  return Number.isNaN(t) ? 0 : t;
}

// sortArchiveNodes orders listing nodes ({ name, entry }) by the active sort
// key and direction; "default" keeps manifest order. The sort is stable, so
// equal keys keep their relative manifest order.
function sortArchiveNodes(nodes, sort) {
  if (!sort || !sort.key || sort.key === 'default') return nodes;
  const byKey = sort.key === 'name'
    ? (a, b) => compareText(a.name, b.name)
    : (sort.key === 'size'
      ? (a, b) => ((a.entry && a.entry.size) || 0) - ((b.entry && b.entry.size) || 0)
      : (a, b) => {
        const ta = archiveModifiedTime(a.entry);
        const tb = archiveModifiedTime(b.entry);
        return ta && tb ? ta - tb : compareText(a.entry && a.entry.modified, b.entry && b.entry.modified);
      });
  const dir = sort.dir === -1 ? -1 : 1;
  return nodes.slice().sort((a, b) => byKey(a, b) * dir);
}

// searchArchiveFiles returns every file node whose path contains the query
// (case-insensitive), in tree order; an empty query lists all files.
function searchArchiveFiles(root, query) {
  const q = String(query || '').trim().toLowerCase();
  const out = [];
  const walk = (node) => {
    for (const dir of node.dirs) walk(dir);
    for (const file of node.files) {
      if (!q || file.path.toLowerCase().includes(q)) out.push(file);
    }
  };
  walk(root);
  return out;
}

// The element base falls back to an inert class outside browsers, so
// importing the module for SSR is safe: the class is defined (and the named
// export exists) everywhere, while registration below stays browser-only.
const ElementBase = typeof HTMLElement !== 'undefined' ? HTMLElement : class {};

class OwlViewElement extends ElementBase {
  static get observedAttributes() { return ['src', 'format', 'mode', 'charset', 'hide-name', 'no-toolbar', 'theme']; }

  connectedCallback() {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
    }
    // The archive layout follows the element's own width, so the browser can
    // be embedded in a narrow pane on a wide screen and vice versa.
    if (typeof ResizeObserver === 'function' && !this._resizeObserver) {
      this._resizeObserver = new ResizeObserver(() => this._syncArchiveLayout());
      this._resizeObserver.observe(this);
    }
    if (this.hasAttribute('src')) {
      this.load();
    }
  }

  disconnectedCallback() {
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue || !this.isConnected) return;
    if (this._suppressAttrRender) return;
    if (name === 'theme') return; // pure CSS, no re-render needed
    if (name === 'src' || name === 'format') {
      if (this.hasAttribute('src')) this.load();
      return;
    }
    if (name === 'mode') {
      if (this._view) this._renderView(newValue || 'auto');
      return;
    }
    if (name === 'charset') {
      if (this._view) this._renderView(this.getAttribute('mode') || 'auto');
      return;
    }
    // hide-name / no-toolbar: re-render the last document so the change
    // applies live (works for src, manifest-src and setData usage).
    if (this._view) {
      this._renderView(this.getAttribute('mode') || 'auto');
    } else if (this._manifest) {
      const manifest = this._manifest;
      const src = this.getAttribute('src');
      this._manifest = null;
      this.loadManifest(manifest, src);
    } else if (this._ir) {
      this.setData(this._ir);
    }
  }

  _absURL(ref) {
    const base = typeof location !== 'undefined' ? location.href : undefined;
    return resolveURL(ref, base);
  }

  _resetShadow() {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
    }
    const doc = this.shadowRoot.ownerDocument;
    const style = doc.createElement('style');
    style.textContent = CSS;
    this.shadowRoot.innerHTML = '';
    this.shadowRoot.appendChild(style);
    // During an entry preview of a split-layout archive the owning sidebar
    // frames the content: _frame builds it and returns the mount point.
    this._mount = this._frame ? this._frame(doc) : null;
    return doc;
  }

  _newRoot(doc, paged = false) {
    const root = doc.createElement('div');
    root.className = paged ? 'owl-doc owl-paged' : 'owl-doc';
    root.setAttribute('part', 'doc');
    (this._mount || this.shadowRoot).appendChild(root);
    return root;
  }

  _showLoading() {
    const doc = this._resetShadow();
    const loading = doc.createElement('div');
    loading.className = 'owl-loading';
    loading.setAttribute('part', 'loading');
    loading.textContent = 'Loading …';
    this.shadowRoot.appendChild(loading);
  }

  // _beginRender aborts any in-flight view render (mode switches, source
  // changes) and returns a token checked before late responses touch the DOM.
  _beginRender() {
    if (this._renderAbort) this._renderAbort.abort();
    const ac = new AbortController();
    this._renderAbort = ac;
    const seq = (this._renderSeq = (this._renderSeq || 0) + 1);
    return {
      signal: ac.signal,
      seq,
      isCurrent: () => this._renderSeq === seq && !ac.signal.aborted,
    };
  }

  _abortPending() {
    if (this._abort) this._abort.abort();
    if (this._renderAbort) this._renderAbort.abort();
    this._abort = null;
    this._renderAbort = null;
  }

  _reportError(error, detail = {}, view = null) {
    if (view && view.back) {
      this._showErrorView(error.message, view);
    } else {
      this.showError(error.message);
    }
    const out = { ...detail, error };
    if (view && view.entry && out.entry == null) out.entry = view.entry;
    this.dispatchEvent(new CustomEvent('owl-error', { detail: out }));
  }

  _appendBackBar(root, doc, back) {
    const bar = doc.createElement('div');
    bar.className = 'owl-archive-bar owl-entry-bar';
    bar.setAttribute('part', 'archive-bar');
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.setAttribute('part', 'back');
    btn.className = 'owl-back';
    btn.textContent = back.label || 'Back';
    if (back.title) btn.title = back.title;
    btn.addEventListener('click', () => {
      if (typeof back.onClick === 'function') back.onClick();
    });
    bar.appendChild(btn);
    root.prepend(bar);
    return bar;
  }

  _ensureBackChrome(root, doc, back) {
    if (!back || !root || root.querySelector && root.querySelector('[part="back"]')) return;
    if (this.hasAttribute('no-toolbar')) this._appendBackBar(root, doc, back);
  }

  _showErrorView(message, view) {
    const doc = this._resetShadow();
    const root = this._newRoot(doc, true);
    if (!this.hasAttribute('no-toolbar')) {
      buildToolbar({ format: view.format, name: view.name }, root, doc, {
        hideName: this.hasAttribute('hide-name'),
        noToolbar: this.hasAttribute('no-toolbar'),
        noZoom: true,
        back: view.back,
      });
    } else if (view.back) {
      this._appendBackBar(root, doc, view.back);
    }
    const err = doc.createElement('div');
    err.className = 'owl-error';
    err.setAttribute('part', 'error');
    err.textContent = message;
    root.appendChild(err);
  }

  _showLoadingView(view) {
    if (!view.back) {
      this._showLoading();
      return;
    }
    const doc = this._resetShadow();
    const root = this._newRoot(doc, true);
    if (!this.hasAttribute('no-toolbar')) {
      buildToolbar({ format: view.format, name: view.name }, root, doc, {
        hideName: this.hasAttribute('hide-name'),
        noToolbar: this.hasAttribute('no-toolbar'),
        noZoom: true,
        back: view.back,
      });
    } else {
      this._appendBackBar(root, doc, view.back);
    }
    const loading = doc.createElement('div');
    loading.className = 'owl-loading';
    loading.setAttribute('part', 'loading');
    loading.textContent = 'Loading …';
    root.appendChild(loading);
  }

  _finishLoad(seq, src, root) {
    if (seq !== this._loadSeq) return null;
    if (!root) return null;
    if (this._viewError) {
      this._viewError = null;
      return root;
    }
    const detail = { src, mode: this._currentMode, format: this._currentFormat };
    if (this._view && this._view.kind === 'archive') {
      detail.archive = true;
      delete detail.mode;
    } else if (this._view && (this._view.kind === 'slice' ||
      (this._currentMode === 'ir' && this._view.irData && this._view.irData.kind === 'slice'))) {
      detail.manifest = true;
    }
    this.dispatchEvent(new CustomEvent('owl-loaded', { detail }));
    return root;
  }

  // load resolves the src attribute into a preview source: JSON is classified
  // by structure (IR, slice manifest, preview manifest); an explicit format
  // attribute names a raw original file and is rendered without JSON probing.
  // The promise resolves with the content root (docx-preview's renderAsync
  // contract shape: the stable surface is the function, and it is async).
  load() {
    const src = this.getAttribute('src');
    if (!src) return Promise.resolve(null);
    this._ir = null;
    this._manifest = null;
    this._view = null;
    this._stack = []; // navigation frames of nested entry previews
    this._frame = null;
    this._layout = null;
    this._abortPending();
    const seq = (this._loadSeq = (this._loadSeq || 0) + 1);
    const ac = new AbortController();
    this._abort = ac;
    this._showLoading();
    const formatAttr = normalizeFormat(this.getAttribute('format'));
    if (formatAttr) {
      const url = this._absURL(src);
      this._view = {
        kind: 'raw',
        src,
        url,
        name: urlDisplayName(url) || src,
        format: formatAttr,
        mime: '',
        original: url,
        irUrl: '',
        irData: null,
      };
      return this._renderView(this.getAttribute('mode') || 'auto', { loadSeq: seq })
        .then((root) => this._finishLoad(seq, src, root))
        .catch((error) => {
          if (seq !== this._loadSeq || ac.signal.aborted) return null;
          this._reportError(new Error(`owl-view: failed to load ${src}: ${error.message}`), { src });
          return null;
        });
    }
    return fetch(src, { signal: ac.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json().then((json) => ({ json, url: res.url || this._absURL(src) }));
      })
      .then(({ json, url }) => {
        if (seq !== this._loadSeq || ac.signal.aborted) return null;
        if (json && typeof json === 'object' && json.kind === 'owl-slice-manifest') {
          this._view = {
            kind: 'slice',
            src,
            url,
            format: normalizeFormat(json.format) || formatFromName(json.source && json.source.name),
            name: (json.source && typeof json.source.name === 'string' && json.source.name) || urlDisplayName(url) || src,
            mime: '',
            original: '',
            irUrl: '',
            irData: { kind: 'slice', manifest: json, url },
          };
        } else if (json && typeof json === 'object' && json.kind === 'owl-archive-manifest') {
          const archive = resolveArchiveManifest(json, url) || {
            kind: 'owl-archive-manifest', schema: 1, name: '', format: 'zip', entries: [],
          };
          this._view = this._newArchiveView(archive, {
            src, url, name: archive.name || urlDisplayName(url) || src,
          });
        } else if (json && typeof json === 'object' && json.kind === 'owl-preview-manifest') {
          const preview = resolvePreviewManifest(json, url);
          this._view = {
            kind: 'preview',
            src,
            url,
            format: preview.format,
            name: preview.name || urlDisplayName(preview.original || preview.ir || url) || urlDisplayName(url) || src,
            mime: preview.mime,
            original: preview.original,
            irUrl: preview.ir,
            irData: null,
            preview,
            attachments: preview.attachments,
            attOpen: true,
            selectedId: null,
            contentScroll: 0,
            order: [],
            entryCache: new Map(),
            frameArchive: null,
          };
        } else {
          this._view = {
            kind: 'ir',
            src,
            url,
            format: normalizeFormat(json && json.format),
            name: (json && json.source && typeof json.source.name === 'string' && json.source.name) || urlDisplayName(url) || src,
            mime: '',
            original: '',
            irUrl: '',
            irData: { kind: 'ir', ir: json, url },
          };
        }
        return this._renderView(this.getAttribute('mode') || 'auto', { loadSeq: seq })
          .then((root) => this._finishLoad(seq, src, root));
      })
      .catch((error) => {
        if (seq !== this._loadSeq || ac.signal.aborted) return null;
        this._reportError(new Error(`owl-view: failed to load ${src}: ${error.message}`), { src });
        return null;
      });
  }

  // setData renders an IR document programmatically and returns the content
  // root. The media base defaults to the src attribute's directory so relative
  // refs resolve the same way as in fetch mode.
  setData(ir) {
    this._ir = ir;
    this._manifest = null;
    this._view = null;
    this._stack = [];
    this._frame = null;
    this._abortPending();
    const doc = this._resetShadow();
    const root = this._newRoot(doc);
    const base = this.getAttribute('base') ||
      (this.hasAttribute('src') ? dirURL(this._absURL(this.getAttribute('src'))) : '');
    renderIR(ir, root, {
      base,
      hideName: this.hasAttribute('hide-name'),
      noToolbar: this.hasAttribute('no-toolbar'),
    });
    return root;
  }

  // loadManifest renders an owl-slice-manifest (owl -format json-slices
  // output): the toolbar and the worksheet tabs or slide pager are built
  // from the manifest itself, and each slice payload is fetched on first
  // activation, rendered into its page shell and kept cached for instant
  // revisits; the next entry prefetches in the background so paging feels
  // immediate. Returns the content root.
  loadManifest(manifest, src) {
    this._manifest = manifest;
    this._ir = null;
    this._view = null;
    this._stack = [];
    this._frame = null;
    this._abortPending();
    const ctx = this._beginRender();
    return this._renderManifest(manifest, src, { ctx }).then(({ root, error, aborted }) => {
      if (aborted) return null;
      if (error) return root || null;
      this.dispatchEvent(new CustomEvent('owl-loaded', { detail: { src, manifest: true } }));
      return root;
    });
  }

  // _renderView resolves the requested mode against the current source pair
  // and renders either the original (raw text/image/PDF) or the owl IR.
  // Missing or explicitly unavailable modes produce a readable error instead
  // of a silent replacement.
  async _renderView(modeRequest, loadCtx = {}) {
    const view = this._view;
    if (!view) return null;
    if (loadCtx.loadSeq != null && loadCtx.loadSeq !== this._loadSeq) return null;
    const ctx = this._beginRender();
    this._viewError = null;
    this._frame = this._frameFor(view);
    this._layout = view.kind === 'archive' || this._frame ? this._archiveLayout() : null;
    if (view.kind === 'archive') {
      this._currentMode = undefined;
      this._currentFormat = view.format;
      return this._renderArchive(view, ctx);
    }
    const plan = resolvePreviewPlan({
      format: view.format,
      mime: view.mime,
      name: view.name,
      hasOriginal: !!view.original,
      hasIR: !!view.irData || !!view.irUrl,
      mode: modeRequest || this.getAttribute('mode') || 'auto',
    });
    if (plan.error) {
      if (!ctx.isCurrent()) return null;
      const error = new Error(plan.error);
      this._viewError = error;
      this._reportError(error, { src: view.src }, view);
      return null;
    }
    this._currentMode = plan.mode;
    this._currentFormat = plan.format;
    const modeSwitch = plan.modes.length > 1 ? {
      current: plan.mode,
      modes: plan.modes.map((id) => ({ id, label: plan.labels[id] })),
      onSelect: (id) => this._selectMode(id),
    } : null;
    const back = view.back || null;
    const root = plan.mode === 'original'
      ? await this._renderOriginal(view, plan, modeSwitch, back, ctx)
      : await this._renderIRView(view, plan, modeSwitch, back, ctx);
    // A nested archive takes over the view inside _renderIRView and owns
    // its chrome (sidebar + listing), so no document post-processing runs.
    if (!root || this._view !== view || !ctx.isCurrent()) return root;
    this._afterContentRender(root, view, ctx);
    return root;
  }

  // _afterContentRender appends the attachments panel of a document that
  // carries one and restores the content scroll position saved when an
  // attachment was opened from this view.
  _afterContentRender(root, view, ctx) {
    if (Array.isArray(view.attachments) && view.attachments.length) {
      this._appendAttachments(root, view);
    }
    const area = root.querySelector('.owl-page-area');
    const saved = view.contentScroll || 0;
    if (area && saved > 0) {
      area.scrollTop = saved;
      const restore = () => {
        if (ctx.isCurrent()) area.scrollTop = saved;
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(restore);
      else setTimeout(restore, 0);
    }
  }

  // _appendAttachments renders the attachments list below a document body.
  // Rows are archive entry rows; opening one goes through the on-demand
  // entry preview with Back to this document (position preserved).
  _appendAttachments(root, view) {
    const doc = root.ownerDocument;
    const panel = doc.createElement('section');
    panel.className = 'owl-attachments' + (view.attOpen === false ? ' owl-collapsed' : '');
    panel.setAttribute('part', 'attachments');
    panel.setAttribute('aria-label', 'attachments');
    const head = doc.createElement('button');
    head.type = 'button';
    head.className = 'owl-attachments-head';
    head.setAttribute('part', 'attachments-toggle');
    head.setAttribute('aria-expanded', view.attOpen === false ? 'false' : 'true');
    head.textContent = `Attachments (${view.attachments.length})`;
    head.addEventListener('click', () => {
      view.attOpen = !view.attOpen;
      panel.classList.toggle('owl-collapsed', !view.attOpen);
      head.setAttribute('aria-expanded', view.attOpen ? 'true' : 'false');
    });
    panel.appendChild(head);
    const list = doc.createElement('div');
    list.className = 'owl-attachments-list owl-archive-list';
    list.setAttribute('part', 'attachments-list');
    list.setAttribute('role', 'list');
    view.attachments.forEach((entry) => {
      list.appendChild(this._entryItem(doc, entry, {
        name: archiveBaseName(entry.path) || entry.path || entry.id,
        selected: entry.id === view.selectedId,
        onOpen: () => this._openEntry(view, entry),
      }));
    });
    panel.appendChild(list);
    root.appendChild(panel);
    view.order = view.attachments.filter((entry) => entry.ir || entry.original);
  }

  _selectMode(mode) {
    if (this._currentMode === mode) return;
    if (this.getAttribute('mode') === mode) {
      this._renderView(mode);
      return;
    }
    this.setAttribute('mode', mode); // attributeChangedCallback re-renders
  }

  async _renderIRView(view, plan, modeSwitch, back, ctx) {
    let data = view.irData;
    while (!data) {
      this._showLoadingView(view);
      try {
        const res = await fetch(view.irUrl, { signal: ctx.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const url = res.url || view.irUrl;
        if (!ctx.isCurrent()) return null;
        if (json && typeof json === 'object' && json.kind === 'owl-preview-manifest') {
          // A nested preview manifest (a forwarded mail with its own
          // attachments, say) describes this entry's sources: fold it into
          // the view and resolve the mode again. The hop bound stops a
          // manifest chain that loops back on itself.
          view.previewHops = (view.previewHops || 0) + 1;
          if (view.previewHops > 8) throw new Error('owl-view: nested owl-preview-manifest chain is too deep');
          const preview = resolvePreviewManifest(json, url);
          view.attachments = preview.attachments;
          view.attOpen = view.attOpen !== false;
          view.irUrl = preview.ir;
          view.original = view.original || preview.original;
          view.mime = view.mime || preview.mime;
          view.format = view.format || preview.format;
          view.name = view.name || preview.name;
          return this._renderView(this.getAttribute('mode') || 'auto');
        }
        data = (json && typeof json === 'object' && json.kind === 'owl-slice-manifest')
          ? { kind: 'slice', manifest: json, url }
          : (json && typeof json === 'object' && json.kind === 'owl-archive-manifest')
            ? {
              kind: 'archive', url,
              archive: resolveArchiveManifest(json, url) || {
                kind: 'owl-archive-manifest', schema: 1, name: view.name, format: view.format || 'zip', entries: [],
              },
            }
            : { kind: 'ir', ir: json, url };
        view.irData = data;
      } catch (error) {
        if (!ctx.isCurrent() || ctx.signal.aborted) return null;
        const err = new Error(`owl-view: failed to load IR for ${view.src}: ${error.message}`);
        this._viewError = err;
        this._reportError(err, { src: view.src }, view);
        return null;
      }
    }
    if (!ctx.isCurrent()) return null;
    if (data.kind === 'archive') {
      // Nested archive (a ZIP inside an archive or a mail attachment): its
      // listing takes over the view; Back returns to the opening listing.
      const nested = this._newArchiveView(data.archive, {
        src: view.src, url: data.url, name: view.name, back: view.back, entry: view.entry,
      });
      view.nested = nested;
      this._view = nested;
      this._frame = null;
      this._layout = this._archiveLayout();
      this._currentMode = undefined;
      this._currentFormat = nested.format;
      return this._renderArchive(nested, ctx);
    }
    const displayName = view.kind === 'preview' && view.preview && view.preview.name
      ? documentName({ name: view.preview.name })
      : (view.kind === 'entry' ? view.name : undefined);
    const fmtOverride = view.format || undefined;
    if (data.kind === 'slice') {
      const { root, error, aborted } = await this._renderManifest(data.manifest, data.url, {
        ctx,
        modeSwitch,
        displayName,
        format: fmtOverride,
        sourceSrc: view.src,
        back,
        view,
        base: this.getAttribute('base') || dirURL(data.url),
        cache: view.sliceCache || (view.sliceCache = new Map()),
      });
      if (aborted || !ctx.isCurrent()) return null;
      if (error) this._viewError = error;
      return root;
    }
    const doc = this._resetShadow();
    const root = this._newRoot(doc);
    renderIR(data.ir, root, {
      base: this.getAttribute('base') || dirURL(data.url),
      hideName: this.hasAttribute('hide-name'),
      noToolbar: this.hasAttribute('no-toolbar'),
      name: displayName,
      format: fmtOverride,
      modeSwitch,
      back,
    });
    this._ensureBackChrome(root, doc, back);
    return root;
  }

  async _renderOriginal(view, plan, modeSwitch, back, ctx) {
    const kind = plan.originalKind;
    let text = null;
    if (kind === 'text') {
      if (typeof view.originalText === 'string') {
        text = view.originalText;
      } else {
        this._showLoadingView(view);
        try {
          const res = await fetch(view.original, { signal: ctx.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buf = await res.arrayBuffer();
          if (!ctx.isCurrent()) return null;
          text = decodeText(buf, res.headers.get('content-type') || '', this.getAttribute('charset') || '');
          view.originalText = text;
        } catch (error) {
          if (!ctx.isCurrent() || ctx.signal.aborted) return null;
          const err = new Error(`owl-view: failed to load original for ${view.src}: ${error.message}`);
          this._viewError = err;
          this._reportError(err, { src: view.src }, view);
          return null;
        }
      }
    }
    if (!ctx.isCurrent()) return null;
    const doc = this._resetShadow();
    const root = this._newRoot(doc, true);
    const area = doc.createElement('div');
    area.className = 'owl-page-area owl-original-area';
    area.setAttribute('part', 'original');
    root.appendChild(area);
    if (kind === 'pdf') {
      const frame = doc.createElement('iframe');
      frame.className = 'owl-original-pdf';
      frame.setAttribute('part', 'original-pdf');
      frame.setAttribute('title', view.name || 'PDF');
      frame.src = view.original;
      area.classList.add('owl-original-pdf-area');
      area.appendChild(frame);
    } else if (kind === 'image') {
      const body = doc.createElement('div');
      body.className = 'owl-original-body';
      const img = doc.createElement('img');
      img.setAttribute('part', 'original-image');
      img.alt = view.name || 'original image';
      img.src = view.original;
      body.appendChild(img);
      area.classList.add('owl-original-image');
      area.appendChild(body);
    } else {
      const body = doc.createElement('div');
      body.className = 'owl-original-body';
      const pre = doc.createElement('pre');
      pre.className = 'owl-original-text';
      pre.setAttribute('part', 'original-text');
      pre.textContent = text == null ? '' : text;
      body.appendChild(pre);
      area.appendChild(body);
    }
    if (!this.hasAttribute('no-toolbar')) {
      buildToolbar({ format: view.format || plan.format, name: view.name }, root, doc, {
        base: this.getAttribute('base') || dirURL(view.original),
        hideName: this.hasAttribute('hide-name'),
        noToolbar: this.hasAttribute('no-toolbar'),
        modeSwitch,
        back,
      });
    }
    this._ensureBackChrome(root, doc, back);
    return root;
  }

  // _renderManifest builds the slice-manifest chrome and prefetching cache.
  // renderOpts is internal (preview manifests and archive entries reuse this
  // path with a mode switch and a per-view slice cache). Resolves
  // { root, error, aborted }.
  async _renderManifest(manifest, src, renderOpts = {}) {
    const ctx = renderOpts.ctx || this._beginRender();
    const srcRef = renderOpts.sourceSrc || src;
    const doc = this._resetShadow();
    const root = this._newRoot(doc);
    const opts = {
      base: renderOpts.base || this.getAttribute('base') || dirURL(this._absURL(src)) ||
        (typeof location !== 'undefined' ? dirURL(location.href) : ''),
      hideName: this.hasAttribute('hide-name'),
      noToolbar: this.hasAttribute('no-toolbar'),
      name: renderOpts.displayName,
      format: renderOpts.format,
      modeSwitch: renderOpts.modeSwitch,
      back: renderOpts.back,
    };
    const entries = Array.isArray(manifest.entries) ? manifest.entries : [];
    const slices = typeof manifest.slices === 'string' ? manifest.slices : 'none';
    const isSheets = slices === 'sheets';
    const isSlides = slices === 'slides';
    // Any non-'none' slice kind pages through its entries; sheets/slides keep
    // their specialized layout and new/flow kinds (pages, chapters, future
    // additions) fall back to continuous flow pages with the shared pager.
    const sliced = entries.length > 1 && slices !== 'none';
    const entryFile = (i) => (entries[i] && entries[i].file) || `slice-${i}.json`;
    if (!sliced) {
      // A single slice is just a document: fetch it and take the ordinary
      // rendering path (its Source/Format carry the chrome unless the caller
      // overrides them from a preview manifest).
      try {
        const res = await fetch(new URL(entryFile(0), opts.base).href, { signal: ctx.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const ir = await res.json();
        if (!ctx.isCurrent()) return { root: null, error: null, aborted: true };
        renderIR(ir, root, {
          base: opts.base,
          hideName: opts.hideName,
          noToolbar: opts.noToolbar,
          name: renderOpts.displayName,
          format: renderOpts.format,
          modeSwitch: renderOpts.modeSwitch,
          back: renderOpts.back,
        });
        this._ensureBackChrome(root, doc, renderOpts.back);
        return { root, error: null };
      } catch (error) {
        if (!ctx.isCurrent() || ctx.signal.aborted) return { root: null, error: null, aborted: true };
        const err = new Error(`owl-view: failed to load ${srcRef}: ${error.message}`);
        this._reportError(err, { src: srcRef }, renderOpts.view || null);
        return { root: null, error: err };
      }
    }

    root.classList.add('owl-paged');
    root.tabIndex = 0;
    const area = doc.createElement('div');
    area.className = 'owl-page-area';
    root.appendChild(area);

    // One shell per entry, upfront: slide and fixed-layout page frames get
    // their aspect ratio from the manifest's page facts so layout is stable
    // while loading; unfilled bodies show a loading hint.
    const shells = entries.map((entry) => {
      const kind = isSheets ? 'sheet' : (isSlides ? 'slide' : 'flow');
      const dims = !isSheets && entry.width > 0 && entry.height > 0
        ? { width: entry.width, height: entry.height }
        : null;
      const shell = createPageShell({ kind, label: entry.label || '', dims }, area, doc);
      const hint = doc.createElement('div');
      hint.className = 'owl-loading';
      hint.setAttribute('part', 'loading');
      hint.textContent = 'Loading …';
      shell.firstChild.appendChild(hint);
      return shell;
    });

    const cache = renderOpts.cache || new Map();
    const fetchSlice = (i) => {
      if (cache.has(i)) return Promise.resolve(cache.get(i));
      return fetch(new URL(entryFile(i), opts.base).href, { signal: ctx.signal })
        .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
        .then((ir) => {
          if (!ctx.isCurrent()) return null;
          cache.set(i, ir);
          return ir;
        });
    };

    // Navigation mirrors buildNav: sheet tabs or a ‹ n/N › pager, plus the
    // same keyboard map (arrows, PageUp/PageDown, Home/End).
    let current = -1;
    let prev = null;
    let next = null;
    let statusEl = null;
    let tabs = null;
    const setStatus = () => {
      if (statusEl) statusEl.textContent = `${current + 1} / ${entries.length}`;
      if (prev) prev.disabled = current === 0;
      if (next) next.disabled = current === entries.length - 1;
      if (tabs) {
        Array.from(tabs.children).forEach((tab, idx) => {
          tab.setAttribute('aria-selected', idx === current ? 'true' : 'false');
        });
        if (tabs.children[current]) tabs.children[current].scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    };
    const activate = (i) => {
      if (!ctx.isCurrent()) return Promise.resolve({ shell: null, error: null, aborted: true });
      current = Math.max(0, Math.min(entries.length - 1, i));
      shells.forEach((shell, idx) => { shell.hidden = idx !== current; });
      setStatus();
      this.dispatchEvent(new CustomEvent('owl-slice', { detail: { index: current, entry: entries[current] } }));
      const shell = shells[current];
      if (shell.dataset.filled) return Promise.resolve({ shell, error: null });
      return fetchSlice(current)
        .then((ir) => {
          if (!ctx.isCurrent() || !ir) return { shell, error: null, aborted: true };
          if (shell.dataset.filled) return { shell, error: null }; // superseded while fetching
          resolveStyleRefs(ir);
          const pages = partitionPages(ir);
          const pageCtx = { doc: ir, base: opts.base, d: doc };
          shell.firstChild.textContent = '';
          fillPage(ir, pages[0], shell, area, pageCtx);
          shell.dataset.filled = '1';
          if (current + 1 < entries.length) fetchSlice(current + 1).catch(() => {});
          return { shell, error: null };
        })
        .catch((error) => {
          if (!ctx.isCurrent() || ctx.signal.aborted) return { shell, error: null, aborted: true };
          shell.firstChild.textContent = '';
          const err = doc.createElement('div');
          err.className = 'owl-error';
          err.setAttribute('part', 'error');
          const wrapped = new Error(`owl-view: failed to load slice ${current + 1}: ${error.message}`);
          err.textContent = wrapped.message;
          shell.firstChild.appendChild(err);
          const detail = { src: srcRef, index: current, error: wrapped };
          if (renderOpts.view && renderOpts.view.entry) detail.entry = renderOpts.view.entry;
          this.dispatchEvent(new CustomEvent('owl-error', { detail }));
          return { shell, error: wrapped };
        });
    };
    const goto = (delta) => activate(current + delta);

    if (isSheets) {
      const bar = doc.createElement('div');
      bar.className = 'owl-tabs';
      bar.setAttribute('part', 'tabs');
      bar.setAttribute('role', 'tablist');
      entries.forEach((entry, idx) => {
        const tab = doc.createElement('button');
        tab.type = 'button';
        tab.setAttribute('role', 'tab');
        tab.setAttribute('part', 'tab');
        tab.textContent = entry.label || entry.id || `sheet-${idx + 1}`;
        tab.addEventListener('click', () => activate(idx));
        bar.appendChild(tab);
      });
      root.appendChild(bar);
      tabs = bar;
    } else {
      const bar = doc.createElement('div');
      bar.className = 'owl-pager';
      bar.setAttribute('part', 'pager');
      prev = doc.createElement('button');
      prev.setAttribute('part', 'pager-btn');
      prev.type = 'button';
      prev.textContent = '‹';
      prev.setAttribute('aria-label', 'previous page');
      statusEl = doc.createElement('span');
      statusEl.className = 'owl-pager-status';
      statusEl.setAttribute('part', 'pager-status');
      next = doc.createElement('button');
      next.setAttribute('part', 'pager-btn');
      next.type = 'button';
      next.textContent = '›';
      next.setAttribute('aria-label', 'next page');
      prev.addEventListener('click', () => goto(-1));
      next.addEventListener('click', () => goto(1));
      bar.append(prev, statusEl, next);
      root.appendChild(bar);
    }
    root.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      switch (e.key) {
        case 'ArrowRight': case 'PageDown': goto(1); break;
        case 'ArrowLeft': case 'PageUp': goto(-1); break;
        case 'Home': activate(0); break;
        case 'End': activate(entries.length - 1); break;
        default: return;
      }
      e.preventDefault();
    });
    if (!opts.noToolbar) {
      buildToolbar({ format: renderOpts.format || manifest.format, source: manifest.source }, root, doc, opts);
    }
    this._ensureBackChrome(root, doc, renderOpts.back);
    const first = await activate(0);
    if (first.aborted || !ctx.isCurrent()) return { root: null, error: null, aborted: true };
    if (first.error) return { root, error: first.error };
    return { root, error: null };
  }

  // _newArchiveView creates the browser state of one archive listing: a
  // top-level owl-archive-manifest or a nested archive opened from an entry.
  _newArchiveView(archive, { src, url, name, back = null, entry = null }) {
    return {
      kind: 'archive',
      src,
      url,
      format: archive.format,
      name: name || archive.name,
      mime: '',
      original: '',
      irUrl: '',
      irData: null,
      archive,
      tree: buildArchiveTree(archive.entries),
      dirPath: '',
      selectedId: null,
      listScroll: 0,
      query: '',
      sortKey: 'default',
      sortDir: 1,
      collapsed: new Set(),
      showTree: false,
      order: [],
      entryCache: new Map(),
      back,
      entry,
    };
  }

  // Navigation stack: opening an archive entry or an attachment pushes a
  // frame naming the listing/document to return to plus the mode attribute
  // at that moment. Back pops one frame, so nested paths (archive → entry →
  // nested archive → entry, or mail → attachment → forwarded mail → …)
  // unwind one level at a time with position and mode restored.
  _saveOwnerState(owner) {
    if (this._view !== owner) return;
    if (owner.kind === 'archive') {
      const list = this.shadowRoot && this.shadowRoot.querySelector('[part="archive-list"]');
      if (list) owner.listScroll = list.scrollTop;
      return;
    }
    const area = this.shadowRoot && this.shadowRoot.querySelector('.owl-page-area');
    owner.contentScroll = area ? area.scrollTop : 0;
  }

  // _restoreModeAttr puts the mode attribute back to the value recorded when
  // a frame was pushed; an absent attribute comes back as the documented
  // "auto" reset after a mode toggle inside the preview.
  _restoreModeAttr(modeAttr) {
    if (this.getAttribute('mode') === modeAttr) return;
    this._suppressAttrRender = true;
    this.setAttribute('mode', modeAttr == null ? 'auto' : modeAttr);
    this._suppressAttrRender = false;
  }

  _goBack() {
    const frame = this._stack.pop();
    if (!frame) return Promise.resolve(null);
    this._view = frame.view;
    this._restoreModeAttr(frame.modeAttr);
    return this._renderView(frame.modeAttr || 'auto');
  }

  // _returnTo unwinds to a listing the user navigated to directly (a sidebar
  // folder click while an entry preview is open), dropping the frames above.
  _returnTo(view) {
    if (this._view === view) return this._renderView('auto');
    let frame = null;
    while (this._stack.length) {
      frame = this._stack.pop();
      if (frame.view === view) break;
    }
    this._view = view;
    if (frame && frame.view === view) this._restoreModeAttr(frame.modeAttr);
    return this._renderView('auto');
  }

  // _openEntry previews an archive entry or an attachment on demand. push
  // adds a navigation frame (previous/next reuse the frame they sit on); the
  // per-listing cache keeps loaded previews by entry ID so reopening one
  // never refetches, and a new src (archive version) starts a fresh cache.
  _openEntry(owner, entry, { push = true } = {}) {
    if (push) this._saveOwnerState(owner);
    owner.selectedId = entry.id;
    const order = owner.order || [];
    const index = order.indexOf(entry);
    const cached = owner.entryCache.get(entry.id);
    let entryView = cached ? (cached.nested || cached) : null;
    if (!entryView) {
      const name = archiveBaseName(entry.path) || entry.path || entry.id;
      const format = entry.format || formatFromMime(entry.mime) || formatFromName(entry.path);
      entryView = {
        kind: 'entry',
        src: owner.src,
        url: entry.ir || entry.original || owner.url,
        name,
        format,
        mime: entry.mime || '',
        original: entry.original || '',
        irUrl: entry.ir || '',
        irData: null,
        attachments: [],
        attOpen: true,
        selectedId: null,
        contentScroll: 0,
        order: [],
        entryCache: new Map(),
        entry,
        archive: owner.kind === 'archive' ? owner : null,
        // The archive whose sidebar frames this preview in the split layout.
        frameArchive: owner.kind === 'archive' ? owner : owner.frameArchive,
        back: {
          label: 'Back',
          title: owner.kind === 'archive' ? 'Back to archive files' : 'Back to document',
          onClick: () => this._goBack(),
        },
      };
      owner.entryCache.set(entry.id, entryView);
    }
    entryView.nav = { owner, index };
    entryView.back.prevNext = order.length > 1 ? {
      hasPrev: index > 0,
      hasNext: index >= 0 && index < order.length - 1,
      prevName: index > 0 ? archiveBaseName(order[index - 1].path) : '',
      nextName: index >= 0 && index < order.length - 1 ? archiveBaseName(order[index + 1].path) : '',
      onPrev: () => this._openNeighbor(-1),
      onNext: () => this._openNeighbor(1),
    } : null;
    if (push) this._stack.push({ view: owner, modeAttr: this.getAttribute('mode') });
    this._view = entryView;
    this.dispatchEvent(new CustomEvent('owl-entry', { detail: { entry } }));
    return this._renderView(this.getAttribute('mode') || 'auto');
  }

  _openNeighbor(delta) {
    const view = this._view;
    if (!view || !view.nav) return Promise.resolve(null);
    const { owner, index } = view.nav;
    const target = (owner.order || [])[index + delta];
    if (!target) return Promise.resolve(null);
    return this._openEntry(owner, target, { push: false });
  }

  _archiveNavigate(view, dirPath) {
    view.dirPath = dirPath;
    view.listScroll = 0;
    view.selectedId = null;
    view.showTree = false;
    // The target folder's ancestors stay expanded in the tree.
    const segs = splitArchivePath(dirPath);
    for (let i = 1; i < segs.length; i++) view.collapsed.delete(segs.slice(0, i).join('/'));
    if (this._view !== view) return this._returnTo(view);
    return this._renderView('auto');
  }

  _archiveToggleDir(view, path) {
    if (view.collapsed.has(path)) view.collapsed.delete(path);
    else view.collapsed.add(path);
    const old = this.shadowRoot && this.shadowRoot.querySelector('[part="archive-tree"]');
    if (old) old.replaceWith(this._buildArchiveTree(old.ownerDocument, view));
    const caret = Array.from(this.shadowRoot.querySelectorAll('[part="archive-caret"]'))
      .find((b) => b.dataset.path === path);
    if (caret) caret.focus();
  }

  _archiveSearch(view, query) {
    view.query = query;
    view.listScroll = 0;
    view.selectedId = null;
    if (this._view !== view) {
      // A sidebar search while an entry preview is open returns to the listing.
      return Promise.resolve(this._returnTo(view)).then(() => this._refocus('[part="archive-search"]', view.query.length));
    }
    // The sidebar (and the focused input) stays in place; the bar, the page
    // and the list refresh around it, so IME composition is not interrupted.
    view.showTree = false;
    this._refreshArchiveChrome(view);
    return null;
  }

  _archiveSort(view, key, dir) {
    view.sortKey = key;
    view.sortDir = dir;
    view.listScroll = 0;
    const done = () => this._refocus('[part="archive-sort"]');
    return Promise.resolve(this._view !== view ? this._returnTo(view) : this._renderView('auto')).then(done);
  }

  _refocus(selector, caret) {
    const el = this.shadowRoot && this.shadowRoot.querySelector(selector);
    if (!el || typeof el.focus !== 'function') return;
    el.focus();
    if (caret != null && typeof el.setSelectionRange === 'function') {
      try {
        el.setSelectionRange(caret, caret);
      } catch {
        // inputs without a selection API keep the default caret
      }
    }
  }

  // _archiveLayout picks the archive layout from the element's own width so
  // the browser also adapts when embedded in a narrow pane on a wide screen.
  _archiveLayout() {
    const rect = typeof this.getBoundingClientRect === 'function' ? this.getBoundingClientRect() : null;
    return rect && rect.width >= ARCHIVE_SPLIT_WIDTH ? 'split' : 'single';
  }

  // _frameFor returns the sidebar frame builder for entry previews in the
  // split layout: the owning archive's search/sort/tree stay visible and the
  // preview renders in the right pane. Listings (which build their own
  // sidebar) and narrow layouts render without a frame.
  _frameFor(view) {
    const archive = view && view.frameArchive;
    if (!archive || view.kind === 'archive' || this._archiveLayout() !== 'split') return null;
    return (doc) => {
      const frame = doc.createElement('div');
      frame.className = 'owl-archive-frame';
      frame.setAttribute('part', 'archive-frame');
      frame.appendChild(this._buildArchiveSide(doc, archive));
      const main = doc.createElement('div');
      main.className = 'owl-archive-main';
      main.setAttribute('part', 'archive-main');
      frame.appendChild(main);
      this.shadowRoot.appendChild(frame);
      return main;
    };
  }

  // _syncArchiveLayout re-renders when the element crosses the split-view
  // width threshold (ResizeObserver). View state lives on the view objects,
  // so directory, query, sort and selection survive the re-render.
  _syncArchiveLayout() {
    if (!this._layout || !this._view || !this.isConnected) return;
    if (this._archiveLayout() === this._layout) return;
    this._renderView(this._view.kind === 'archive' ? 'auto' : (this.getAttribute('mode') || 'auto'));
  }

  _archiveCountText(view) {
    if (view.query.trim()) {
      const n = searchArchiveFiles(view.tree, view.query).length;
      return `${n} match${n === 1 ? '' : 'es'}`;
    }
    const dir = findArchiveDir(view.tree, view.dirPath);
    const total = dir.dirs.length + dir.files.length;
    return `${total} item${total === 1 ? '' : 's'}`;
  }

  // _buildArchiveBar renders the archive bar: tree/list page toggle (narrow
  // layout), parent-folder button, breadcrumb (or the active search) and the
  // item/match count. It is rebuilt in place while a search is typed, so the
  // search input itself is never replaced (that would break IME composition).
  _buildArchiveBar(doc, view) {
    const layout = this._archiveLayout();
    const searching = !!view.query.trim();
    const dir = findArchiveDir(view.tree, view.dirPath);
    const bar = doc.createElement('div');
    bar.className = 'owl-archive-bar';
    bar.setAttribute('part', 'archive-bar');
    if (layout === 'single') {
      // One page at a time: the toggle switches between listing and tree.
      const toggle = doc.createElement('button');
      toggle.type = 'button';
      toggle.setAttribute('part', 'archive-tree-toggle');
      toggle.textContent = view.showTree ? 'Files' : 'Folders';
      toggle.addEventListener('click', () => {
        view.showTree = !view.showTree;
        this._refreshArchiveChrome(view);
        const page = this.shadowRoot.querySelector('[part="archive-page"]');
        if (page) page.replaceChildren(view.showTree ? this._buildArchiveTree(doc, view) : this._buildArchiveList(doc, view));
      });
      bar.appendChild(toggle);
    }
    if (dir.path && !searching && !view.showTree) {
      const up = doc.createElement('button');
      up.type = 'button';
      up.setAttribute('part', 'archive-up');
      up.setAttribute('aria-label', 'parent folder');
      up.title = 'parent folder';
      up.textContent = '↑';
      up.addEventListener('click', () => this._archiveNavigate(view, archiveParentPath(dir.path)));
      bar.appendChild(up);
    }
    const crumbs = doc.createElement('nav');
    crumbs.className = 'owl-breadcrumb';
    crumbs.setAttribute('part', 'breadcrumb');
    crumbs.setAttribute('aria-label', 'archive path');
    const addCrumb = (label, path, current, onClick) => {
      if (crumbs.childNodes.length) {
        const sep = doc.createElement('span');
        sep.className = 'owl-breadcrumb-sep';
        sep.textContent = '/';
        crumbs.appendChild(sep);
      }
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.setAttribute('part', 'breadcrumb-btn');
      btn.textContent = label;
      if (current) {
        btn.setAttribute('aria-current', 'true');
        btn.disabled = true;
      } else {
        btn.addEventListener('click', onClick || (() => this._archiveNavigate(view, path)));
      }
      crumbs.appendChild(btn);
      return btn;
    };
    if (searching) {
      const query = view.query.trim();
      addCrumb(view.name || 'Archive', '', false, () => this._archiveSearch(view, ''));
      addCrumb(`Search: ${query}`, '', true).title = query;
    } else {
      addCrumb(view.name || 'Archive', '', !dir.path);
      let acc = '';
      dir.path.split('/').filter(Boolean).forEach((seg, idx, all) => {
        acc = acc ? `${acc}/${seg}` : seg;
        addCrumb(seg, acc, idx === all.length - 1);
      });
    }
    bar.appendChild(crumbs);
    const count = doc.createElement('span');
    count.className = 'owl-archive-count';
    count.setAttribute('part', 'archive-count');
    count.textContent = this._archiveCountText(view);
    bar.appendChild(count);
    return bar;
  }

  // _refreshArchiveChrome replaces the bar and the list/page of the archive
  // view on screen without touching the sidebar (search input, sort select,
  // tree) or the toolbar.
  _refreshArchiveChrome(view) {
    const doc = this.shadowRoot.ownerDocument;
    const bar = this.shadowRoot.querySelector('[part="archive-bar"]');
    if (bar) bar.replaceWith(this._buildArchiveBar(doc, view));
    const list = this._buildArchiveList(doc, view);
    const page = this.shadowRoot.querySelector('[part="archive-page"]');
    const old = this.shadowRoot.querySelector('[part="archive-list"]');
    if (page) page.replaceChildren(list);
    else if (old) old.replaceWith(list);
    // The query may have changed elsewhere (breadcrumb root clears it).
    const input = this.shadowRoot.querySelector('[part="archive-search"]');
    if (input && input.value !== view.query) input.value = view.query;
  }

  _renderArchive(view, ctx) {
    if (!ctx.isCurrent()) return null;
    // Re-rendering the listing already on screen (layout change) keeps its scroll.
    if (this._view === view) {
      const current = this.shadowRoot && this.shadowRoot.querySelector('[part="archive-list"]');
      if (current) view.listScroll = current.scrollTop;
    }
    const doc = this._resetShadow();
    const root = this._newRoot(doc, true);
    root.classList.add('owl-archive');
    const layout = this._archiveLayout();
    root.dataset.layout = layout;
    view.dirPath = findArchiveDir(view.tree, view.dirPath).path;
    if (!this.hasAttribute('no-toolbar')) {
      buildToolbar({ format: view.format, name: view.name }, root, doc, {
        hideName: this.hasAttribute('hide-name'),
        noToolbar: this.hasAttribute('no-toolbar'),
        noZoom: true,
        back: view.back,
      });
    }
    this._ensureBackChrome(root, doc, view.back);
    const body = doc.createElement('div');
    body.className = 'owl-archive-frame';
    body.setAttribute('part', 'archive-frame');
    const main = doc.createElement('div');
    main.className = 'owl-archive-main';
    main.setAttribute('part', 'archive-main');
    if (layout === 'split') {
      body.appendChild(this._buildArchiveSide(doc, view));
      main.appendChild(this._buildArchiveList(doc, view));
    } else {
      main.appendChild(this._buildArchiveTools(doc, view));
      // The page holds the listing or the tree; switching replaces only this
      // container so the tools row above keeps its focus.
      const page = doc.createElement('div');
      page.className = 'owl-archive-page';
      page.setAttribute('part', 'archive-page');
      page.appendChild(view.showTree ? this._buildArchiveTree(doc, view) : this._buildArchiveList(doc, view));
      main.appendChild(page);
    }
    body.appendChild(main);
    root.appendChild(this._buildArchiveBar(doc, view));
    root.appendChild(body);
    const list = body.querySelector('[part="archive-list"]');
    const savedScroll = view.listScroll || 0;
    if (list && savedScroll > 0) {
      list.scrollTop = savedScroll;
      const restore = () => {
        if (ctx.isCurrent()) list.scrollTop = savedScroll;
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(restore);
      else setTimeout(restore, 0);
    }
    return root;
  }

  // Search and sort tools shared by the split-view sidebar and the
  // single-page tools row.
  _buildArchiveTools(doc, view) {
    const tools = doc.createElement('div');
    tools.className = 'owl-archive-tools';
    tools.setAttribute('part', 'archive-tools');
    const search = doc.createElement('input');
    search.type = 'search';
    search.className = 'owl-archive-search';
    search.setAttribute('part', 'archive-search');
    search.placeholder = 'Search';
    search.setAttribute('aria-label', 'search archive');
    search.value = view.query;
    search.addEventListener('input', () => this._archiveSearch(view, search.value));
    const sort = doc.createElement('select');
    sort.className = 'owl-archive-sort';
    sort.setAttribute('part', 'archive-sort');
    sort.setAttribute('aria-label', 'sort files');
    for (const [value, label] of [['default', 'Default'], ['name', 'Name'], ['size', 'Size'], ['modified', 'Date']]) {
      const option = doc.createElement('option');
      option.value = value;
      option.textContent = label;
      sort.appendChild(option);
    }
    sort.value = view.sortKey;
    sort.addEventListener('change', () => this._archiveSort(view, sort.value, view.sortDir));
    const direction = doc.createElement('button');
    direction.type = 'button';
    direction.className = 'owl-archive-sort-dir';
    direction.setAttribute('part', 'archive-sort-dir');
    direction.textContent = view.sortDir === -1 ? '↓' : '↑';
    direction.title = view.sortDir === -1 ? 'descending' : 'ascending';
    direction.setAttribute('aria-label', direction.title);
    direction.disabled = view.sortKey === 'default';
    direction.addEventListener('click', () => this._archiveSort(view, view.sortKey, -view.sortDir));
    tools.append(search, sort, direction);
    return tools;
  }

  _buildArchiveSide(doc, view) {
    const side = doc.createElement('aside');
    side.className = 'owl-archive-side';
    side.setAttribute('part', 'archive-side');
    side.appendChild(this._buildArchiveTools(doc, view));
    side.appendChild(this._buildArchiveTree(doc, view));
    return side;
  }

  // Collapsible folder tree: folders only (files stay in the listing), the
  // current folder marked, ancestors kept expanded by _archiveNavigate.
  _buildArchiveTree(doc, view) {
    const tree = doc.createElement('div');
    tree.className = 'owl-archive-tree';
    tree.setAttribute('part', 'archive-tree');
    tree.setAttribute('role', 'tree');
    tree.setAttribute('aria-label', 'folders');
    const add = (node, depth) => {
      for (const dir of sortArchiveNodes(node.dirs, { key: view.sortKey, dir: view.sortDir })) {
        const row = doc.createElement('div');
        row.className = 'owl-archive-tree-row';
        row.setAttribute('role', 'none');
        row.style.setProperty('--owl-tree-depth', String(depth));
        const open = !view.collapsed.has(dir.path);
        const caret = doc.createElement('button');
        caret.type = 'button';
        caret.className = 'owl-archive-caret';
        caret.setAttribute('part', 'archive-caret');
        caret.dataset.path = dir.path;
        caret.textContent = dir.dirs.length ? (open ? '▾' : '▸') : '·';
        caret.disabled = !dir.dirs.length;
        caret.setAttribute('aria-label', `${open ? 'collapse' : 'expand'} ${dir.name}`);
        caret.addEventListener('click', () => this._archiveToggleDir(view, dir.path));
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'owl-archive-tree-btn';
        btn.setAttribute('part', 'archive-tree-btn');
        btn.setAttribute('role', 'treeitem');
        btn.textContent = dir.name;
        btn.title = dir.path;
        if (dir.path === view.dirPath) btn.setAttribute('aria-current', 'true');
        btn.addEventListener('click', () => this._archiveNavigate(view, dir.path));
        row.append(caret, btn);
        tree.appendChild(row);
        if (open) add(dir, depth + 1);
      }
    };
    add(view.tree, 0);
    if (!view.tree.dirs.length) {
      const empty = doc.createElement('div');
      empty.className = 'owl-archive-tree-empty';
      empty.textContent = 'No folders';
      tree.appendChild(empty);
    }
    return tree;
  }

  // _buildArchiveList renders the current folder (folders first) or the flat
  // search results (folder path shown next to the name), in the active sort
  // order, and records the openable entries as the previous/next sequence.
  _buildArchiveList(doc, view) {
    const searching = !!view.query.trim();
    const dir = findArchiveDir(view.tree, view.dirPath);
    const sort = { key: view.sortKey, dir: view.sortDir };
    const dirs = searching ? [] : sortArchiveNodes(dir.dirs, sort);
    const files = searching
      ? sortArchiveNodes(searchArchiveFiles(view.tree, view.query), sort)
      : sortArchiveNodes(dir.files, sort);
    const list = doc.createElement('div');
    list.className = 'owl-archive-list';
    list.setAttribute('part', 'archive-list');
    list.setAttribute('role', 'list');
    list.tabIndex = 0;
    for (const folder of dirs) {
      const item = doc.createElement('div');
      item.className = 'owl-archive-item';
      item.setAttribute('role', 'listitem');
      const row = doc.createElement('button');
      row.type = 'button';
      row.className = 'owl-archive-row owl-archive-dir';
      row.setAttribute('part', 'archive-row');
      row.dataset.path = folder.path;
      row.appendChild(archiveIcon(doc, true));
      const nameEl = doc.createElement('span');
      nameEl.className = 'owl-archive-name';
      nameEl.setAttribute('part', 'archive-name');
      nameEl.textContent = folder.name;
      nameEl.title = folder.name;
      row.appendChild(nameEl);
      archiveMeta(doc, row, folder.entry, false);
      row.addEventListener('click', () => this._archiveNavigate(view, folder.path));
      item.appendChild(row);
      list.appendChild(item);
    }
    for (const file of files) {
      const parent = archiveParentPath(file.path);
      list.appendChild(this._entryItem(doc, file.entry, {
        name: file.name,
        pathMeta: searching && parent ? `${parent}/` : '',
        selected: file.entry.id === view.selectedId,
        onOpen: () => this._openEntry(view, file.entry),
      }));
    }
    if (!dirs.length && !files.length) {
      const empty = doc.createElement('div');
      empty.className = 'owl-archive-empty';
      empty.setAttribute('part', 'archive-empty');
      empty.textContent = searching ? 'No matches' : (dir.path ? 'Empty folder' : 'Empty archive');
      list.appendChild(empty);
    }
    view.order = files.map((f) => f.entry).filter((entry) => entry.ir || entry.original);
    const count = this.shadowRoot && this.shadowRoot.querySelector('[part="archive-count"]');
    if (count) count.textContent = this._archiveCountText(view);
    return list;
  }

  // _entryItem renders one file/attachment row: icon, name, optional folder
  // path, format and status chips, size/modified metadata. Rows without a
  // preview source stay visible but disabled (one broken entry never blocks
  // browsing the rest).
  _entryItem(doc, entry, { name, pathMeta = '', selected = false, onOpen = null }) {
    const item = doc.createElement('div');
    item.className = 'owl-archive-item';
    item.setAttribute('role', 'listitem');
    const row = doc.createElement('button');
    row.type = 'button';
    row.className = 'owl-archive-row owl-archive-file';
    row.setAttribute('part', 'archive-row');
    row.dataset.entryId = entry.id;
    row.dataset.path = entry.path || name;
    row.appendChild(archiveIcon(doc, false));
    const nameEl = doc.createElement('span');
    nameEl.className = 'owl-archive-name';
    nameEl.setAttribute('part', 'archive-name');
    nameEl.textContent = name;
    nameEl.title = entry.path || name;
    row.appendChild(nameEl);
    if (pathMeta) {
      const path = doc.createElement('span');
      path.className = 'owl-archive-path';
      path.setAttribute('part', 'archive-path');
      path.textContent = pathMeta;
      row.appendChild(path);
    }
    if (entry.format) {
      const fmt = doc.createElement('span');
      fmt.className = 'owl-archive-chip';
      fmt.setAttribute('part', 'archive-format');
      fmt.textContent = entry.format.toUpperCase();
      row.appendChild(fmt);
    }
    const status = archiveEntryStatus(entry);
    if (status) {
      const chip = doc.createElement('span');
      chip.className = 'owl-archive-chip';
      chip.setAttribute('part', 'archive-status');
      chip.textContent = status;
      if (entry.error) chip.title = entry.error;
      row.appendChild(chip);
    }
    archiveMeta(doc, row, entry, true);
    if (!(entry.ir || entry.original) || !onOpen) {
      row.disabled = true;
      if (entry.error) row.title = entry.error;
    } else {
      if (selected) row.dataset.selected = 'true';
      row.addEventListener('click', onOpen);
    }
    item.appendChild(row);
    return item;
  }

  showError(message) {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
    }
    const style = this.shadowRoot.ownerDocument.createElement('style');
    style.textContent = CSS;
    this.shadowRoot.innerHTML = '';
    this.shadowRoot.appendChild(style);
    const err = this.shadowRoot.ownerDocument.createElement('div');
    err.className = 'owl-error';
    err.textContent = message;
    this.shadowRoot.appendChild(err);
  }
}

// Register only in a browser context so the module stays importable elsewhere.
if (typeof window !== 'undefined' && window.customElements && !customElements.get('owl-view')) {
  customElements.define('owl-view', OwlViewElement);
}

export { OwlViewElement, SUPPORTED_SCHEMA, evalFormula, formatWithPattern, tokenizeFormula, partitionPages, resolveStyleRefs };
