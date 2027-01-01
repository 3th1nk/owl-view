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
//
// Module layout: this file is the package entry — importing it registers the
// <owl-view> custom element and re-exports the public API. The implementation
// lives in sibling native ES modules (no build step, zero dependencies):
//   formula.js            spreadsheet formula engine
//   i18n.js               UI strings (en built in, zh; registerLocale)
//   ir-render.js          renderIR, page partitioning, preview chrome builders
//   manifests.js          format profiles and preview/archive manifest protocols
//   owl-view-element.js   the <owl-view> custom element
//   styles.js             shadow-DOM stylesheet
import './owl-view-element.js';

export { OwlViewElement } from './owl-view-element.js';
export { SUPPORTED_SCHEMA, renderIR, partitionPages, resolveStyleRefs } from './ir-render.js';
export { evalFormula, formatWithPattern, tokenizeFormula } from './formula.js';
export { resolvePreviewPlan, resolvePreviewManifest, decodeText, resolveArchiveManifest, buildArchiveTree } from './manifests.js';
export { registerLocale } from './i18n.js';
