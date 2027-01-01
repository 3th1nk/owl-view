// Format profiles and manifest protocols: preview-mode selection, the
// owl-preview-manifest / owl-archive-manifest normalization, MIME/format
// mapping and the archive listing helpers (tree, sort, search).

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

export { normalizeFormat, formatFromMime, formatFromName, resolveURL, dirURL, urlDisplayName, splitArchivePath, archiveBaseName, formatArchiveSize, archiveEntryStatus, findArchiveDir, archiveParentPath, ARCHIVE_SPLIT_WIDTH, sortArchiveNodes, searchArchiveFiles };
