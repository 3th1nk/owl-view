// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resolvePreviewPlan, registerLocale } from '../src/owl-view.js';
import { stringsFor } from '../src/i18n.js';
import { archiveEntryStatus } from '../src/manifests.js';

function irDoc(text, { format = 'txt', name = 'a.txt' } = {}) {
  return {
    schema: 1,
    format,
    source: { name },
    nodes: [
      { id: 0, type: 'group', parent: 0, group: { kind: 'root' }, children: [1] },
      { id: 1, type: 'text', parent: 0, text },
    ],
  };
}

function jsonResponse(body) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

let routes;
let calls;

function route(path, produce) {
  routes.set(path, produce);
}

async function waitFor(check, timeout = 2000) {
  const start = Date.now();
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() - start > timeout) throw new Error('waitFor timeout');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function eventPromise(el, type) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${type}`)), 2000);
    el.addEventListener(type, (e) => {
      clearTimeout(timer);
      resolve(e.detail);
    }, { once: true });
  });
}

function create(attrs = {}) {
  const el = document.createElement('owl-view');
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  return el;
}

function rows(el) {
  return Array.from(el.shadowRoot.querySelectorAll('button[part="archive-row"]'));
}

function rowByName(el, name) {
  return rows(el).find((row) => row.querySelector('[part="archive-name"]').textContent === name);
}

beforeEach(() => {
  routes = new Map();
  calls = [];
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('lang');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  globalThis.fetch = vi.fn((input, init = {}) => {
    const abs = new URL(String(input), location.href).href;
    const pathname = new URL(abs).pathname;
    calls.push({ url: abs, path: pathname, signal: init.signal });
    const handler = routes.get(pathname);
    if (!handler) return Promise.resolve(new Response('missing', { status: 404 }));
    return Promise.resolve(handler(init || {}));
  });
});

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('lang');
  vi.restoreAllMocks();
});

describe('i18n tables and localized helpers', () => {
  it('resolves built-in Chinese labels by BCP 47 tag and falls back to English', () => {
    expect(stringsFor('zh-CN').searchPlaceholder).toBe('搜索');
    expect(stringsFor('zh-Hans').back).toBe('返回');
    expect(stringsFor('en-US').searchPlaceholder).toBe('Search');
    expect(stringsFor('').loading).toBe('Loading …');
    expect(Object.keys(stringsFor('zh')).sort()).toEqual(Object.keys(stringsFor('en')).sort());
  });

  it('localizes preview plan labels and errors while keeping the English default', () => {
    const zhPdf = resolvePreviewPlan({ format: 'pdf', hasOriginal: true, hasIR: true, lang: 'zh-CN' });
    expect(zhPdf.mode).toBe('original');
    expect(zhPdf.labels).toEqual({ original: '原貌', ir: '阅读' });
    expect(resolvePreviewPlan({ format: 'md', hasOriginal: true, hasIR: true, lang: 'zh' }).labels)
      .toEqual({ original: '源文件', ir: '预览' });
    expect(resolvePreviewPlan({ format: 'zip', hasIR: true, lang: 'zh' }).labels)
      .toEqual({ original: '原貌', ir: '文件' });

    const unknown = resolvePreviewPlan({ format: 'pdf', mode: 'raw', hasOriginal: true, lang: 'zh' });
    expect(unknown.error).toContain('未知模式 "raw"');
    expect(unknown.error).toContain('auto、original 或 ir');
    const irErr = resolvePreviewPlan({ format: 'pdf', mode: 'ir', hasOriginal: true, hasIR: false, lang: 'zh' });
    expect(irErr.error).toContain('PDF 无法使用 IR 预览');
    expect(irErr.error).toContain('可使用原貌预览');
    const en = resolvePreviewPlan({ format: 'pdf', mode: 'raw', hasOriginal: true });
    expect(en.error).toContain('unknown mode "raw"');
  });

  it('localizes archive entry status labels', () => {
    expect(archiveEntryStatus({ status: 'encrypted' }, 'zh')).toBe('已加密');
    expect(archiveEntryStatus({ status: 'corrupt' }, 'zh')).toBe('已损坏');
    expect(archiveEntryStatus({}, 'zh')).toBe('无预览');
    expect(archiveEntryStatus({ status: 'encrypted' })).toBe('Encrypted');
  });

  it('registerLocale adds locales with English fallback and partial overrides', () => {
    registerLocale('qaa', { back: 'Retour', itemCount: (n) => `${n} objet${n === 1 ? '' : 's'}` });
    expect(stringsFor('qaa').back).toBe('Retour');
    expect(stringsFor('qaa-FR').back).toBe('Retour');
    expect(stringsFor('qaa').loading).toBe('Loading …');
    expect(Object.keys(stringsFor('qaa')).sort()).toEqual(Object.keys(stringsFor('en')).sort());
    expect(resolvePreviewPlan({ format: 'md', hasOriginal: true, hasIR: true, lang: 'qaa' }).labels)
      .toEqual({ original: 'Source', ir: 'Preview' });
    registerLocale('qaa', { back: 'Retour2' });
    expect(stringsFor('qaa').back).toBe('Retour2');
  });
});

describe('owl-view UI language', () => {
  it('renders archive chrome in Chinese and re-renders live on lang change without refetching', async () => {
    route('/archive.json', () => jsonResponse({
      kind: 'owl-archive-manifest', schema: 1, name: '资料.zip', format: 'zip',
      entries: [
        { id: 'a', path: 'docs/a.txt', size: 10, format: 'txt', modified: '2026-12-30 09:00:00', ir: '/e/a.json' },
        { id: 'b', path: 'docs/b.txt', size: 20, format: 'txt', modified: '2026-12-30 10:00:00', ir: '/e/b.json' },
        { id: 'c', path: 'docs/locked.pdf', size: 30, status: 'encrypted' },
        { id: 'd', path: '空目录/', is_dir: true },
      ],
    }));
    route('/e/a.json', () => jsonResponse(irDoc('FILE A', { name: 'a.txt' })));
    route('/e/b.json', () => jsonResponse(irDoc('FILE B', { name: 'b.txt' })));
    const el = create({ lang: 'zh-CN' });
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/archive.json');
    await loaded;

    const search = el.shadowRoot.querySelector('input[part="archive-search"]');
    expect(search.placeholder).toBe('搜索');
    expect(search.getAttribute('aria-label')).toBe('搜索归档');
    expect(Array.from(el.shadowRoot.querySelectorAll('select[part="archive-sort"] option')).map((o) => o.textContent))
      .toEqual(['默认', '名称', '大小', '日期']);
    expect(el.shadowRoot.querySelector('button[part="archive-sort-dir"]').title).toBe('升序');
    expect(el.shadowRoot.querySelector('[part="archive-count"]').textContent).toBe('2 项');
    expect(rowByName(el, 'docs').querySelector('[part="archive-meta"]').textContent).toBe('3 项');
    expect(rowByName(el, '空目录').querySelector('[part="archive-meta"]').textContent).toBe('0 项');

    // Folder tree (single-page layout in happy-dom): localized toggle, aria and counts.
    el.shadowRoot.querySelector('button[part="archive-tree-toggle"]').click();
    await waitFor(() => el.shadowRoot.querySelector('[part="archive-tree"]'));
    expect(el.shadowRoot.querySelector('button[part="archive-tree-toggle"]').textContent).toBe('文件');
    expect(el.shadowRoot.querySelector('[part="archive-tree"]').getAttribute('aria-label')).toBe('文件夹');
    expect(el.shadowRoot.querySelector('[part="archive-tree"]').textContent).toContain('3 项');
    el.shadowRoot.querySelector('button[part="archive-tree-toggle"]').click();
    await waitFor(() => rowByName(el, 'docs'));

    rowByName(el, 'docs').click();
    await waitFor(() => rowByName(el, 'locked.pdf'));
    expect(rowByName(el, 'locked.pdf').querySelector('[part="archive-status"]').textContent).toBe('已加密');

    // Entry preview: back label/title, file stepper and zoom controls.
    rowByName(el, 'a.txt').click();
    await waitFor(() => el.shadowRoot.querySelector('p')?.textContent === 'FILE A');
    const back = el.shadowRoot.querySelector('button[part="back"]');
    expect(back.getAttribute('aria-label')).toBe('返回');
    expect(back.title).toBe('返回压缩包文件列表');
    expect(el.shadowRoot.querySelector('[part="nav"]').getAttribute('aria-label')).toBe('浏览文件');
    expect(el.shadowRoot.querySelector('button[part="prev"]').getAttribute('aria-label')).toBe('上一个文件');
    expect(el.shadowRoot.querySelector('button[part="next"]').getAttribute('aria-label')).toBe('下一个文件');
    expect(el.shadowRoot.querySelector('input[part="zoom-slider"]').getAttribute('aria-label')).toBe('缩放');
    expect(el.shadowRoot.querySelector('input[part="zoom-input"]').getAttribute('aria-label')).toBe('缩放百分比');
    expect(el.shadowRoot.querySelector('button[part="tool"]').title).toBe('重置缩放为 100%');

    // Live language switch relabels the cached preview and listing without refetching.
    const fetchesBefore = calls.length;
    el.setAttribute('lang', 'en');
    await waitFor(() => el.shadowRoot.querySelector('button[part="back"]')?.getAttribute('aria-label') === 'Back');
    expect(el.shadowRoot.querySelector('button[part="back"]').title).toBe('Back to archive files');
    expect(el.shadowRoot.querySelector('[part="nav"]').getAttribute('aria-label')).toBe('browse files');
    expect(el.shadowRoot.querySelector('button[part="prev"]').getAttribute('aria-label')).toBe('previous file');
    expect(calls.length).toBe(fetchesBefore);
    el.shadowRoot.querySelector('button[part="back"]').click();
    await waitFor(() => rowByName(el, 'a.txt'));
    expect(el.shadowRoot.querySelector('input[part="archive-search"]').placeholder).toBe('Search');
    expect(el.shadowRoot.querySelector('[part="archive-count"]').textContent).toBe('3 items');
    expect(calls.length).toBe(fetchesBefore);
  });

  it('inherits the document lang, localizes empty/search states, and honors registerLocale', async () => {
    document.documentElement.setAttribute('lang', 'zh-CN');
    route('/archive.json', () => jsonResponse({
      kind: 'owl-archive-manifest', schema: 1, name: 'z.zip', format: 'zip',
      entries: [{ id: 'd', path: '空目录/', is_dir: true }],
    }));
    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/archive.json');
    await loaded;
    expect(el.shadowRoot.querySelector('input[part="archive-search"]').placeholder).toBe('搜索');
    rowByName(el, '空目录').click();
    await waitFor(() => el.shadowRoot.querySelector('[part="archive-empty"]'));
    expect(el.shadowRoot.querySelector('[part="archive-empty"]').textContent).toBe('空文件夹');
    expect(el.shadowRoot.querySelector('[part="archive-count"]').textContent).toBe('0 项');
    expect(el.shadowRoot.querySelector('button[part="archive-up"]').title).toBe('上级目录');
    expect(el.shadowRoot.querySelector('button[part="archive-tree-toggle"]').textContent).toBe('文件夹');

    registerLocale('x-fr', { zoom: 'Zoom FR', resetZoom: 'Réinitialiser' });
    const custom = create({ lang: 'x-fr' });
    custom.setData(irDoc('hello'));
    expect(custom.shadowRoot.querySelector('input[part="zoom-slider"]').getAttribute('aria-label')).toBe('Zoom FR');
    expect(custom.shadowRoot.querySelector('button[part="tool"]').title).toBe('Réinitialiser');
    expect(custom.shadowRoot.querySelector('button[part="tool"]').getAttribute('aria-label')).toBe('Réinitialiser');
  });

  it('localizes pager, sheet fallback tabs, strings and schema warnings', async () => {
    route('/pdf.json', () => jsonResponse({
      schema: 2, format: 'pdf', source: { name: 'report.pdf' },
      nodes: [
        { id: 0, type: 'group', parent: 0, group: { kind: 'root' }, children: [1, 3, 4] },
        { id: 1, type: 'group', parent: 0, group: { kind: 'slide', label: '' }, children: [2] },
        { id: 2, type: 'text', parent: 1, text: 'slide one' },
        { id: 3, type: 'group', parent: 0, group: { kind: 'slide', label: 'Two' }, children: [] },
        { id: 4, type: 'group', parent: 0, group: { kind: 'slide', label: 'Three' }, children: [] },
      ],
    }));
    const el = create({ lang: 'zh' });
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/pdf.json');
    await loaded;
    expect(el.shadowRoot.querySelector('[part="schema-warn"]').textContent).toContain('owl-view 按 IR schema');
    expect(el.shadowRoot.querySelector('[part="pager-btn"]').getAttribute('aria-label')).toBe('上一页');
    expect(Array.from(el.shadowRoot.querySelectorAll('[part="pager-btn"]')).pop().getAttribute('aria-label')).toBe('下一页');
    // Sheet fallback labels localize too (no labels in the manifest entries).
    route('/sheets.json', () => jsonResponse({
      kind: 'owl-slice-manifest', schema: 1, format: 'xlsx', slices: 'sheets',
      source: { name: 'book.xlsx' },
      entries: [{ file: 'slice-0.json' }, { file: 'slice-1.json' }],
    }));
    route('/slice-0.json', () => jsonResponse({
      schema: 1, format: 'xlsx', source: { name: 'book.xlsx' },
      nodes: [
        { id: 0, type: 'group', parent: 0, group: { kind: 'root' }, children: [1] },
        { id: 1, type: 'group', parent: 0, group: { kind: 'sheet', label: 'S1' }, children: [] },
      ],
    }));
    route('/slice-1.json', () => jsonResponse({
      schema: 1, format: 'xlsx', source: { name: 'book.xlsx' },
      nodes: [
        { id: 0, type: 'group', parent: 0, group: { kind: 'root' }, children: [1] },
        { id: 1, type: 'group', parent: 0, group: { kind: 'sheet', label: 'S2' }, children: [] },
      ],
    }));
    const sheetEl = create({ lang: 'zh' });
    const sheetsLoaded = eventPromise(sheetEl, 'owl-loaded');
    sheetEl.setAttribute('src', '/sheets.json');
    await sheetsLoaded;
    expect(Array.from(sheetEl.shadowRoot.querySelectorAll('[part="tab"]')).map((t) => t.textContent))
      .toEqual(['工作表-1', '工作表-2']);
    expect(stringsFor('zh').attachments).toBe('附件');
    expect(stringsFor('zh').attachmentsToggle(3)).toBe('附件 (3)');
  });
});
