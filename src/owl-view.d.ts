// Type definitions for owl-view.
// The rendered data contract is owl's IR schema:
// https://github.com/3th1nk/owl/blob/main/docs/ir-schema.md
//
// Presentation boundary: slide and spreadsheet documents render as discrete
// pages with their own navigation — decks use a pager (parts: pager,
// pager-btn, pager-status), workbooks use Excel-style sheet tabs (parts:
// tabs, tab) — and worksheets render as spreadsheet grids with
// column-letter/row-number rulers and formula cells re-evaluated when no
// cached result exists. Flow documents (no page geometry in the IR) render
// as one continuous page. A toolbar (parts: toolbar, badge, doc-name, tool,
// actions, zoom-slider, zoom-input) provides format/file info, zoom and
// fullscreen; arrow keys and Ctrl+wheel navigate/zoom when the element has
// focus. Attributes "hide-name" and "no-toolbar" trim the chrome (live), and
// light-DOM children with slot="actions" are projected to the toolbar's
// right end (dialog close button, download, ...).
//
// Lazy loading: when src points at an owl slice manifest (owl CLI
// -format json-slices output, kind "owl-slice-manifest"), the element fetches
// the manifest first and pulls each slice payload on activation (events:
// "owl-slice" per activation, "owl-loaded" when the first view is ready).

/** A minimal structural view of the owl IR document (unknown fields allowed). */
export interface OwlIRDocument {
  schema: number;
  format?: string;
  root?: number;
  nodes: OwlIRNode[];
  media?: OwlIRMedia[];
  pages?: OwlIRPage[];
  [key: string]: unknown;
}

export interface OwlIRNode {
  id: number;
  type: string; // title | section_header | text | list_item | table | picture | code | formula | group | ...
  layer?: string; // body (rendered) | furniture | background | invisible | notes (omitted)
  text?: string;
  level?: number;
  parent?: number;
  children?: number[];
  style?: OwlIRStyle;
  group?: { kind: string; label?: string };
  table?: OwlIRTable;
  media?: { index: number; desc?: string };
  links?: string[];
  attrs?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface OwlIRStyle {
  font_name?: string;
  font_size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: string;
  strike?: boolean;
  vert_align?: string;
  color?: string;
  highlight?: string;
  align?: string;
  [key: string]: unknown;
}

export interface OwlIRCell {
  text?: string;
  header?: boolean;
  rowspan?: number;
  colspan?: number;
  style?: OwlIRStyle;
  links?: string[];
  [key: string]: unknown;
}

export interface OwlIRTable {
  rows: number;
  cols: number;
  cells: OwlIRCell[][];
}

export interface OwlIRMedia {
  ref?: string;
  name?: string;
  mime?: string;
  size?: number;
  sha256?: string;
}

export interface OwlIRPage {
  width: number;
  height: number;
  rotation?: number;
}

/** One entry of an owl slice manifest (owl CLI -format json-slices). */
export interface OwlSliceEntry {
  id: string; // "sheet-1" / "slide-3" / "doc"
  label?: string;
  file?: string; // payload location, relative to the manifest
  bytes?: number;
  width?: number; // slide canvas facts in pt
  height?: number;
}

/** Manifest describing a sharded IR export; each entry payload is a full OwlIRDocument. */
export interface OwlSliceManifest {
  kind: 'owl-slice-manifest';
  schema: number;
  format?: string;
  source?: { name?: string; [key: string]: unknown };
  slices: 'none' | 'sheets' | 'slides';
  entries: OwlSliceEntry[];
  [key: string]: unknown;
}

export interface RenderOptions {
  /** Base URL for resolving relative media refs (defaults to location.href). */
  base?: string;
}

/**
 * Renders an owl IR document into container and returns it. Content is built
 * with DOM nodes (no innerHTML), link targets are protocol-filtered
 * (http/https/mailto) and color values validated against the IR contract.
 */
export declare function renderIR(
  ir: OwlIRDocument,
  container: HTMLElement,
  opts?: RenderOptions,
): HTMLElement;

export declare const SUPPORTED_SCHEMA: number;

export declare class OwlViewElement extends HTMLElement {
  /** Fetches the src attribute's IR document or slice manifest and renders it. */
  load(): Promise<HTMLElement | null>;
  /** Renders an IR document programmatically; returns the content root. */
  setData(ir: OwlIRDocument): HTMLElement;
  /** Renders a slice manifest with per-entry lazy loading; returns the content root. */
  loadManifest(manifest: OwlSliceManifest, src: string): Promise<HTMLElement | null>;
}

/**
 * Evaluates a spreadsheet formula source against a cell-value map keyed by
 * "col,row" (1-based coordinates; entries are the grid's cell records with
 * raw `value` and formatted `text`). Exported for business layers that need
 * the same engine the grid uses.
 */
export declare function evalFormula(formula: string, values: Map<string, any>): unknown;

/** Formats a number with an OOXML-style number format code. */
export declare function formatWithPattern(n: number, fmt: string): string;

/** Tokenizes a formula source into the engine's token stream. */
export declare function tokenizeFormula(src: string): unknown[];

/**
 * Splits a document's body-layer root children into render pages: one page
 * per slide/sheet group, surrounding content merged into flow buckets.
 * Exported for custom renderers and tests.
 */
export declare function partitionPages(ir: OwlIRDocument): Array<{
  kind: 'flow' | 'sheet' | 'slide';
  node?: number;
  label?: string;
  items?: number[];
  dims?: { width: number; height: number };
}>;

/**
 * Materializes the wire-level styles dictionary: sites carrying `style_ref`
 * take the record's style (and, absent an inline one, its number format).
 * Mutates the document in place; idempotent.
 */
export declare function resolveStyleRefs(ir: OwlIRDocument): void;

declare global {
  interface HTMLElementTagNameMap {
    'owl-view': OwlViewElement;
  }
}
