// UI string tables for the component chrome, archive browser, status chips,
// preview-mode labels and diagnostic messages. English is the base fallback;
// Simplified Chinese ships built in. Select a table with the standard HTML
// lang attribute on the element (or inherited from an ancestor / <html>);
// registerLocale adds or overrides a locale at runtime.

const EN = {
  loading: 'Loading …',
  back: 'Back',
  backToArchive: 'Back to archive files',
  backToDocument: 'Back to document',
  parentFolder: 'parent folder',
  browseFiles: 'browse files',
  previousFile: 'previous file',
  nextFile: 'next file',
  previousPage: 'previous page',
  nextPage: 'next page',
  previewMode: 'preview mode',
  zoom: 'zoom',
  zoomPercent: 'zoom percent',
  resetZoom: 'reset zoom to 100%',
  toggleFullscreen: 'toggle fullscreen',
  exitFullscreen: 'exit fullscreen',
  fullscreen: 'fullscreen',

  labelOriginal: 'Original',
  labelReading: 'Reading',
  labelText: 'Text',
  labelSource: 'Source',
  labelPreview: 'Preview',
  labelContent: 'Content',
  labelTable: 'Table',
  labelFiles: 'Files',

  archivePath: 'archive path',
  archiveFallback: 'Archive',
  attachments: 'attachments',
  attachmentsToggle: (n) => `Attachments (${n})`,
  searchPlaceholder: 'Search',
  searchArchive: 'search archive',
  sortFiles: 'sort files',
  sortDefault: 'Default',
  sortName: 'Name',
  sortSize: 'Size',
  sortDate: 'Date',
  ascending: 'ascending',
  descending: 'descending',
  foldersAria: 'folders',
  collapse: 'collapse',
  expand: 'expand',
  treeToggleFiles: 'Files',
  treeToggleFolders: 'Folders',
  noFolders: 'No folders',
  emptyFolder: 'Empty folder',
  emptyArchive: 'Empty archive',
  noMatches: 'No matches',
  searchCrumb: (q) => `Search: ${q}`,
  itemCount: (n) => `${n} item${n === 1 ? '' : 's'}`,
  matchCount: (n) => `${n} match${n === 1 ? '' : 'es'}`,
  sheetFallback: (n) => `sheet-${n}`,

  statusEncrypted: 'Encrypted',
  statusUnsupported: 'Unsupported',
  statusTooLarge: 'Too large',
  statusCorrupt: 'Corrupt',
  statusError: 'Error',
  statusNoPreview: 'No preview',

  thisFormat: 'this format',
  unknownMode: (mode) => `owl-view: unknown mode "${mode}" (expected auto, original, or ir)`,
  noIRSource: (format) => `owl-view: no IR preview source for ${format}; provide an owl-preview-manifest with an "ir" URL or point src at IR JSON`,
  noPreviewSource: (format) => `owl-view: no preview source is available for ${format}`,
  originalUnavailable: (format, hasIR) => `owl-view: original preview is unavailable for ${format}; no original source was provided${hasIR ? ' (IR preview is available)' : ''}`,
  originalUnsupported: (format, hasIR) => `owl-view: original preview is not supported for ${format}${hasIR ? ' (IR preview is available)' : ''}`,
  irUnavailable: (format, hasOriginal) => `owl-view: IR preview is unavailable for ${format}; no IR source was provided${hasOriginal ? ' (original preview is available)' : ''}`,
  notIRDocument: 'owl-view: data is not an owl IR document',
  schemaWarning: (supported, actual) => `Rendered by owl-view for IR schema ${supported}; document is schema ${actual} (newer fields may be omitted).`,
  loadFailed: (src, message) => `owl-view: failed to load ${src}: ${message}`,
  loadIRFailed: (src, message) => `owl-view: failed to load IR for ${src}: ${message}`,
  loadOriginalFailed: (src, message) => `owl-view: failed to load original for ${src}: ${message}`,
  sliceFailed: (n, message) => `owl-view: failed to load slice ${n}: ${message}`,
  nestedTooDeep: 'owl-view: nested owl-preview-manifest chain is too deep',
};

const ZH = {
  loading: '加载中…',
  back: '返回',
  backToArchive: '返回压缩包文件列表',
  backToDocument: '返回文档',
  parentFolder: '上级目录',
  browseFiles: '浏览文件',
  previousFile: '上一个文件',
  nextFile: '下一个文件',
  previousPage: '上一页',
  nextPage: '下一页',
  previewMode: '预览模式',
  zoom: '缩放',
  zoomPercent: '缩放百分比',
  resetZoom: '重置缩放为 100%',
  toggleFullscreen: '切换全屏',
  exitFullscreen: '退出全屏',
  fullscreen: '全屏',

  labelOriginal: '原貌',
  labelReading: '阅读',
  labelText: '文本',
  labelSource: '源文件',
  labelPreview: '预览',
  labelContent: '内容',
  labelTable: '表格',
  labelFiles: '文件',

  archivePath: '归档路径',
  archiveFallback: '归档',
  attachments: '附件',
  attachmentsToggle: (n) => `附件 (${n})`,
  searchPlaceholder: '搜索',
  searchArchive: '搜索归档',
  sortFiles: '排序文件',
  sortDefault: '默认',
  sortName: '名称',
  sortSize: '大小',
  sortDate: '日期',
  ascending: '升序',
  descending: '降序',
  foldersAria: '文件夹',
  collapse: '折叠',
  expand: '展开',
  treeToggleFiles: '文件',
  treeToggleFolders: '文件夹',
  noFolders: '无文件夹',
  emptyFolder: '空文件夹',
  emptyArchive: '空归档',
  noMatches: '无匹配项',
  searchCrumb: (q) => `搜索：${q}`,
  itemCount: (n) => `${n} 项`,
  matchCount: (n) => `匹配 ${n} 项`,
  sheetFallback: (n) => `工作表-${n}`,

  statusEncrypted: '已加密',
  statusUnsupported: '不支持',
  statusTooLarge: '过大',
  statusCorrupt: '已损坏',
  statusError: '错误',
  statusNoPreview: '无预览',

  thisFormat: '该格式',
  unknownMode: (mode) => `owl-view：未知模式 "${mode}"（应为 auto、original 或 ir）`,
  noIRSource: (format) => `owl-view：${format} 没有 IR 预览源；请提供带 "ir" URL 的 owl-preview-manifest，或把 src 指向 IR JSON`,
  noPreviewSource: (format) => `owl-view：${format} 没有可用的预览源`,
  originalUnavailable: (format, hasIR) => `owl-view：${format} 无法使用原貌预览；未提供原貌源${hasIR ? '（可使用 IR 预览）' : ''}`,
  originalUnsupported: (format, hasIR) => `owl-view：${format} 不支持原貌预览${hasIR ? '（可使用 IR 预览）' : ''}`,
  irUnavailable: (format, hasOriginal) => `owl-view：${format} 无法使用 IR 预览；未提供 IR 源${hasOriginal ? '（可使用原貌预览）' : ''}`,
  notIRDocument: 'owl-view：数据不是 owl IR 文档',
  schemaWarning: (supported, actual) => `owl-view 按 IR schema ${supported} 渲染；文档为 schema ${actual}（较新字段可能省略）。`,
  loadFailed: (src, message) => `owl-view：加载 ${src} 失败：${message}`,
  loadIRFailed: (src, message) => `owl-view：加载 ${src} 的 IR 失败：${message}`,
  loadOriginalFailed: (src, message) => `owl-view：加载 ${src} 的原貌失败：${message}`,
  sliceFailed: (n, message) => `owl-view：加载第 ${n} 个切片失败：${message}`,
  nestedTooDeep: 'owl-view：嵌套 owl-preview-manifest 层级过深',
};

const TABLES = new Map([['en', EN], ['zh', ZH]]);

function normalizeTag(lang) {
  return String(lang == null ? '' : lang).trim().toLowerCase().replace(/_/g, '-');
}

// stringsFor returns the message table for a language tag: exact match, then
// base tag (zh-CN / zh-Hans -> zh), then English. A missing or empty tag also
// resolves to English.
export function stringsFor(lang) {
  const tag = normalizeTag(lang);
  if (!tag) return EN;
  const exact = TABLES.get(tag);
  if (exact) return exact;
  return TABLES.get(tag.split('-')[0]) || EN;
}

// registerLocale adds a locale or overrides individual messages; keys not
// provided inherit from the closest existing table (or English). Values are
// strings or functions receiving the same arguments as the built-in entries.
export function registerLocale(lang, messages) {
  const tag = normalizeTag(lang);
  if (!tag || !messages || typeof messages !== 'object') return;
  TABLES.set(tag, { ...stringsFor(tag), ...messages });
}

export { EN as defaultMessages };
