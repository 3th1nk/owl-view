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
// as one continuous page. A toolbar (parts: toolbar, badge, doc-name, mode,
// mode-btn, tool, actions, zoom-slider, zoom-input) provides format/file info,
// mode switching, zoom and fullscreen; arrow keys and Ctrl+wheel navigate/zoom
// when the element has focus. Attributes "hide-name" and "no-toolbar" trim the
// chrome (live), and light-DOM children with slot="actions" are projected to
// the toolbar's right end (dialog close button, download, ...).
//
// Preview modes: src points at an IR document, an owl slice manifest, or an
// owl-preview-manifest descriptor carrying original and/or ir URLs (or raw
// file bytes when the format attribute is set). mode="auto" (default) picks
// the format-appropriate source — original PDF/image/plain text, IR content
// for Office/Markdown/HTML (with source-text fallback) — while
// mode="original" / mode="content" selects explicitly or reports why the
// requested mode is unavailable. Original previews render text as <pre>,
// images as <img> and PDF via the browser's native viewer in an <iframe>;
// HTML originals never render as markup.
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
  slices: 'none' | 'sheets' | 'slides' | 'pages';
  entries: OwlSliceEntry[];
  [key: string]: unknown;
}

/** Lightweight dual-source preview descriptor (kind "owl-preview-manifest"). */
export interface OwlPreviewManifest {
  kind: 'owl-preview-manifest';
  schema?: number;
  name?: string;
  format?: string;
  mime?: string;
  size?: number;
  /** Original-file URL (resolved relative to the manifest response URL). */
  original?: string;
  /** IR or slice-manifest URL (resolved relative to the manifest response URL). */
  ir?: string;
  [key: string]: unknown;
}

export type PreviewMode = 'auto' | 'original' | 'content';
export type ResolvedPreviewMode = 'original' | 'content';

export interface PreviewPlanInput {
  format?: string;
  mime?: string;
  name?: string;
  hasOriginal?: boolean;
  hasContent?: boolean;
  mode?: PreviewMode | string;
}

export interface PreviewPlan {
  format: string;
  category: 'pdf' | 'image' | 'markdown' | 'html' | 'csv' | 'text' | 'data' | 'content' | 'unknown';
  originalKind: 'pdf' | 'image' | 'text' | null;
  labels: { original: string; content: string };
  modes: ResolvedPreviewMode[];
  mode: ResolvedPreviewMode | null;
  error: string | null;
}

export interface ResolvedPreviewManifest {
  kind: 'owl-preview-manifest';
  schema: number;
  name: string;
  format: string;
  mime: string;
  size: number;
  original: string;
  ir: string;
  raw: OwlPreviewManifest;
}

export interface RenderOptions {
  /** Base URL for resolving relative media refs (defaults to location.href). */
  base?: string;
  /** Drop the document name from the toolbar. */
  hideName?: boolean;
  /** Skip the toolbar entirely. */
  noToolbar?: boolean;
  /** Optional format/name overrides (used by preview manifests). */
  format?: string;
  name?: string;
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
  /** Fetches the src attribute's IR document, slice manifest or preview manifest and renders it. */
  load(): Promise<HTMLElement | null>;
  /** Renders an IR document programmatically; returns the content root. */
  setData(ir: OwlIRDocument): HTMLElement;
  /** Renders a slice manifest with per-entry lazy loading; returns the content root. */
  loadManifest(manifest: OwlSliceManifest, src: string): Promise<HTMLElement | null>;
}

/** Resolves the preview mode for a format/source pair or reports why it is unavailable. */
export declare function resolvePreviewPlan(input?: PreviewPlanInput): PreviewPlan;

/** Normalizes an owl-preview-manifest descriptor and resolves its URLs. */
export declare function resolvePreviewManifest(manifest: OwlPreviewManifest, baseUrl?: string): ResolvedPreviewManifest | null;

/** Decodes raw original bytes (BOM, explicit/Content-Type charset, UTF-8 → GB18030 fallback). */
export declare function decodeText(bytes: ArrayBuffer | Uint8Array, contentType?: string, charsetHint?: string): string;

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
