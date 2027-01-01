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
// zoom and fullscreen, plus the mode switch (compact icon buttons floating at
// the content area's top-right corner, format-specific labels in title/aria-label);
// arrow keys and Ctrl+wheel navigate/zoom
// when the element has focus. Attributes "hide-name" and "no-toolbar" trim the
// chrome (live), and light-DOM children with slot="actions" are projected to
// the toolbar's right end (dialog close button, download, ...). The standard
// HTML "lang" attribute selects the UI language (built in: en, zh; falls back
// to the nearest ancestor/document lang, then English) and re-renders live;
// registerLocale() adds locales or overrides individual messages.
//
// Preview modes: src points at an IR document, a manifest, or raw file bytes
// when the format attribute is set. Manifest kinds: owl-preview-manifest
// (single-file original/ir sources), owl-archive-manifest (directory listing
// with on-demand entry sources), and owl-slice-manifest (owl core sharded IR);
// all use kind + schema 1, response-URL-relative source URLs and the
// original/ir source-field vocabulary. mode="auto" (default) picks
// the format-appropriate source — original PDF/image/plain text, IR
// for Office/Markdown/HTML (with source-text fallback) — while
// mode="original" / mode="ir" selects explicitly or reports why the
// requested mode is unavailable. Original previews render text as <pre>,
// images as <img> and PDF via the browser's native viewer in an <iframe>;
// HTML originals never render as markup.
//
// Lazy loading: when src points at an owl slice manifest (owl CLI
// -format json-slices output, kind "owl-slice-manifest"), the element fetches
// the manifest first and pulls each slice payload on activation (events:
// "owl-slice" per activation, "owl-loaded" when the first view is ready).
//
// Archive browsing: src may point at an owl-archive-manifest. The element
// renders a folder-first listing with breadcrumb navigation, per-entry
// metadata and status chips (encrypted/unsupported/too_large/corrupt), and
// loads each file's ir/original URL on demand through the same pipeline
// (events: "owl-entry" per file activation, "owl-loaded"
// with detail.archive = true; "owl-error" carries detail.entry for entry
// failures). Returning from a preview restores the directory, selection and
// scroll position; stale preview responses are aborted/ignored. The browser
// searches the whole archive, sorts by name/size/date, shows folder child
// counts and a collapsible folder tree with folder icons, moves previous/next
// through the listed files, caches opened previews per archive session and
// entry ID, and follows nested archives
// (an entry ir URL that returns another archive manifest). Elements at least
// 720px wide render a split view (sidebar + listing/preview); narrower ones
// page between the listing and the tree. Shadow parts for theming: back,
// nav, prev, next, archive-bar, archive-tree-toggle, archive-up, breadcrumb,
// archive-count, archive-side, archive-search, archive-sort, archive-tree,
// archive-tree-btn, archive-list, archive-row, attachments,
// attachments-toggle, attachments-list.
//
// Attachments: an owl-preview-manifest may list `attachments` (mail
// attachments, PDF embedded files) with the archive entry vocabulary. They
// render as a collapsible panel below the document body and open through the
// same on-demand preview with Back to the document position; an attachment
// ir URL may itself be a preview manifest (a forwarded mail with its own
// attachments) or an archive manifest, so nested paths unwind level by level.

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
  slices: 'none' | 'sheets' | 'slides' | 'pages' | 'chapters' | (string & {});
  entries: OwlSliceEntry[];
  [key: string]: unknown;
}

/** Single-file dual-source preview manifest (kind "owl-preview-manifest"). */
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
  /** Embedded files (mail attachments, PDF embedded files, Office embedded documents) in archive entry vocabulary; missing entries default to none. */
  attachments?: OwlArchiveEntry[];
  [key: string]: unknown;
}

export type PreviewMode = 'auto' | 'original' | 'ir';
export type ResolvedPreviewMode = 'original' | 'ir';

export interface PreviewPlanInput {
  format?: string;
  mime?: string;
  name?: string;
  hasOriginal?: boolean;
  hasIR?: boolean;
  mode?: PreviewMode | string;
  /** UI language for mode labels and error messages (default: English). */
  lang?: string;
}

export interface PreviewPlan {
  format: string;
  category: 'pdf' | 'image' | 'markdown' | 'html' | 'csv' | 'text' | 'data' | 'archive' | 'ir' | 'unknown';
  originalKind: 'pdf' | 'image' | 'text' | null;
  labels: { original: string; ir: string };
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
  /** Resolved attachment entries in manifest order; empty when the manifest lists none. */
  attachments: ResolvedArchiveEntry[];
  raw: OwlPreviewManifest;
}

/** One entry of an archive manifest or preview-manifest attachment list (multiword wire fields follow owl JSON snake_case). */
export interface OwlArchiveEntry {
  /** Opaque container-scoped identity (stringified; never used as a filesystem path). Falls back to the 1-based position. */
  id?: string | number;
  /** Display path (archive) or file name (attachment); `name` stands in when `path` is missing. */
  path?: string;
  name?: string;
  /** Canonical directory flag; `isDir` (early-draft alias) is also accepted. */
  is_dir?: boolean;
  isDir?: boolean;
  size?: number;
  /** Canonical compressed size; `compressedSize` alias is also accepted. */
  compressed_size?: number;
  compressedSize?: number;
  modified?: string;
  format?: string;
  mime?: string;
  /** Raw original-file URL (resolved relative to the manifest response URL). */
  original?: string;
  /** IR or slice-manifest URL (resolved relative to the manifest response URL); `preview` alias is also accepted. */
  ir?: string;
  preview?: string;
  encrypted?: boolean;
  /** "ok" | "encrypted" | "unsupported" | "too_large" | "corrupt" | "error" | ... */
  status?: string;
  error?: string;
  [key: string]: unknown;
}

/** Archive directory listing manifest for hosts (kind "owl-archive-manifest"). */
export interface OwlArchiveManifest {
  kind: 'owl-archive-manifest';
  schema?: number;
  name?: string;
  format?: string;
  entries: OwlArchiveEntry[];
  [key: string]: unknown;
}

export interface ResolvedArchiveEntry {
  id: string;
  path: string;
  isDir: boolean;
  size: number;
  compressedSize: number;
  modified: string;
  encrypted: boolean;
  format: string;
  mime: string;
  original: string;
  ir: string;
  status: string;
  error: string;
}

export interface ResolvedArchiveManifest {
  kind: 'owl-archive-manifest';
  schema: number;
  name: string;
  format: string;
  entries: ResolvedArchiveEntry[];
}

export interface ArchiveDirNode {
  kind: 'dir';
  name: string;
  path: string;
  explicit: boolean;
  entry: ResolvedArchiveEntry | null;
  dirs: ArchiveDirNode[];
  files: ArchiveFileNode[];
}

export interface ArchiveFileNode {
  kind: 'file';
  name: string;
  path: string;
  entry: ResolvedArchiveEntry;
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
  /** UI language for chrome labels and messages (default: English). */
  lang?: string;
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
  /** Fetches the src attribute's IR document, slice manifest, preview manifest or archive manifest and renders it. */
  load(): Promise<HTMLElement | null>;
  /** Renders an IR document programmatically; returns the content root. */
  setData(ir: OwlIRDocument): HTMLElement;
  /** Renders a slice manifest with per-entry lazy loading; returns the content root. */
  loadManifest(manifest: OwlSliceManifest, src: string): Promise<HTMLElement | null>;
}

/** A localized message: a string or a function receiving the same arguments as the built-in entry. */
export type OwlViewMessage = string | ((...args: any[]) => string);

/**
 * Adds a locale or overrides individual UI messages (keys match src/i18n.js;
 * missing keys fall back to the closest existing table or English). Example:
 * registerLocale('ja', { searchPlaceholder: '検索', itemCount: (n) => `${n} 件` }).
 */
export declare function registerLocale(lang: string, messages: Record<string, OwlViewMessage>): void;

/** Resolves the preview mode for a format/source pair or reports why it is unavailable. */
export declare function resolvePreviewPlan(input?: PreviewPlanInput): PreviewPlan;

/** Normalizes an owl-preview-manifest and resolves its URLs. */
export declare function resolvePreviewManifest(manifest: OwlPreviewManifest, baseUrl?: string): ResolvedPreviewManifest | null;

/** Decodes raw original bytes (BOM, explicit/Content-Type charset, UTF-8 → GB18030 fallback). */
export declare function decodeText(bytes: ArrayBuffer | Uint8Array, contentType?: string, charsetHint?: string): string;

/** Normalizes an owl-archive-manifest and resolves entry URLs relative to the manifest response URL. */
export declare function resolveArchiveManifest(manifest: OwlArchiveManifest, baseUrl?: string): ResolvedArchiveManifest | null;

/** Builds the folder tree (folder-first, implicit parents, explicit empty folders, duplicate file identities preserved). */
export declare function buildArchiveTree(entries?: ResolvedArchiveEntry[]): ArchiveDirNode;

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
