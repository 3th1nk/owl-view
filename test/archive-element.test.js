// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import '../src/owl-view.js';

function irDoc(text, { format = 'docx', name = 'sample.docx' } = {}) {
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

function sheetIR(label, text) {
  return {
    schema: 1,
    format: 'xlsx',
    source: { name: 'book.xlsx' },
    nodes: [
      { id: 0, type: 'group', parent: 0, group: { kind: 'root' }, children: [1] },
      { id: 1, type: 'group', parent: 0, group: { kind: 'sheet', label }, children: [2] },
      { id: 2, type: 'text', parent: 1, text },
    ],
  };
}

function jsonResponse(body) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function textResponse(body) {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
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

function clickBreadcrumb(el, label) {
  const btn = Array.from(el.shadowRoot.querySelectorAll('button[part="breadcrumb-btn"]'))
    .find((b) => b.textContent === label);
  if (!btn) throw new Error(`breadcrumb not found: ${label}`);
  btn.click();
}

beforeEach(() => {
  routes = new Map();
  calls = [];
  document.body.innerHTML = '';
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
  vi.restoreAllMocks();
});

describe('owl-view archive manifest browsing', () => {
  it('lists folders first with metadata and status chips, and navigates folders/breadcrumbs', async () => {
    route('/archive.json', () => jsonResponse({
      kind: 'owl-archive-manifest', schema: 1, name: '项目资料.zip', format: 'zip',
      entries: [
        { id: 'f1', path: '报告/季度报告.pdf', size: 1280000, modified: '2026-12-30 09:00:00', format: 'PDF', ir: 'entries/f1.json' },
        { id: 'd1', path: '合同文件/', is_dir: true, modified: '2026-12-29 08:00:00' },
        { id: 'f2', path: '空目录/', is_dir: true },
        { id: 'f3', path: '加密/合同.pdf', size: 1024, status: 'encrypted' },
        { id: 'f4', path: '坏文件.docx', size: 2048, status: 'corrupt', error: 'unexpected end of file' },
        { id: 'f5', path: 'README.txt', size: 300, modified: '2026-12-30 10:00:00', format: 'txt', original: 'entries/f5.txt' },
      ],
    }));
    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/archive.json');
    const detail = await loaded;
    expect(detail).toMatchObject({ src: '/archive.json', format: 'zip', archive: true });
    expect(calls.map((c) => c.path)).toEqual(['/archive.json']);

    expect(el.shadowRoot.querySelector('span[part="badge"]').textContent).toBe('ZIP');
    expect(el.shadowRoot.querySelector('span[part="doc-name"]').textContent).toBe('项目资料.zip');
    expect(el.shadowRoot.querySelector('input[part="zoom-slider"]')).toBeNull();
    expect(el.shadowRoot.querySelector('[part="archive-count"]').textContent).toBe('6 items');
    expect(rows(el).map((r) => r.querySelector('[part="archive-name"]').textContent)).toEqual([
      '报告', '合同文件', '空目录', '加密', '坏文件.docx', 'README.txt',
    ]);

    const readme = rowByName(el, 'README.txt');
    expect(readme.dataset.entryId).toBe('f5');
    expect(readme.textContent).toContain('TXT');
    expect(readme.textContent).toContain('300 B');
    expect(readme.textContent).toContain('2026-12-30 10:00:00');
    expect(readme.disabled).toBe(false);

    // Folder rows show their child count instead of a timestamp: implicit
    // parent folders carry no entry metadata, so explicit directory entries
    // drop their lone modified field.
    const folder = rowByName(el, '合同文件');
    expect(folder.querySelector('[part="archive-meta"]').textContent).toBe('0 items');
    expect(folder.textContent).not.toContain('2026-12-29 08:00:00');
    expect(rowByName(el, '报告').querySelector('[part="archive-meta"]').textContent).toBe('1 item');

    const corrupt = rowByName(el, '坏文件.docx');
    expect(corrupt.disabled).toBe(true);
    const corruptChip = corrupt.querySelector('[part="archive-status"]');
    expect(corruptChip.textContent).toBe('Corrupt');
    expect(corruptChip.title).toBe('unexpected end of file');

    rowByName(el, '空目录').click();
    await waitFor(() => el.shadowRoot.querySelector('[part="archive-empty"]'));
    expect(el.shadowRoot.querySelector('[part="archive-empty"]').textContent).toBe('Empty folder');
    expect(el.shadowRoot.querySelector('[part="archive-count"]').textContent).toBe('0 items');
    expect(Array.from(el.shadowRoot.querySelectorAll('button[part="breadcrumb-btn"]')).map((b) => b.textContent))
      .toEqual(['项目资料.zip', '空目录']);
    const up = el.shadowRoot.querySelector('button[part="archive-up"]');
    expect(up.textContent).toBe('←');
    expect(up.title).toBe('parent folder');

    up.click();
    await waitFor(() => rows(el).length === 6);

    rowByName(el, '报告').click();
    await waitFor(() => rows(el).length === 1);
    const report = rowByName(el, '季度报告.pdf');
    expect(report.textContent).toContain('PDF');
    expect(report.textContent).toContain('1.2 MB');
    expect(report.textContent).toContain('2026-12-30 09:00:00');
    clickBreadcrumb(el, '项目资料.zip');
    await waitFor(() => rows(el).length === 6);

    rowByName(el, '加密').click();
    await waitFor(() => rows(el).length === 1);
    const enc = rowByName(el, '合同.pdf');
    expect(enc.disabled).toBe(true);
    expect(enc.querySelector('[part="archive-status"]').textContent).toBe('Encrypted');
    expect(calls).toHaveLength(1);
  });

  it('previews an entry on demand and restores folder, selection and scroll on back', async () => {
    route('/archive.json', () => jsonResponse({
      kind: 'owl-archive-manifest', schema: 1, name: 'docs.zip', format: 'zip',
      entries: [
        { id: 'e1', path: 'docs/a.txt', size: 10, format: 'txt', modified: '2026-12-30 11:00:00', ir: 'entries/e1.json' },
        { id: 'e2', path: 'docs/b.txt', size: 20, format: 'txt', ir: 'entries/e2.json' },
        { id: 'e3', path: 'docs/c.txt', size: 30, format: 'txt', ir: 'entries/e3.json' },
      ],
    }));
    route('/entries/e1.json', () => jsonResponse(irDoc('ENTRY A', { format: 'txt', name: 'a.txt' })));
    route('/entries/e2.json', () => jsonResponse(irDoc('ENTRY B', { format: 'txt', name: 'b.txt' })));
    route('/entries/e3.json', () => jsonResponse(irDoc('ENTRY C', { format: 'txt', name: 'c.txt' })));

    const el = create();
    const entryEvents = [];
    el.addEventListener('owl-entry', (e) => entryEvents.push(e.detail.entry.id));
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/archive.json');
    await loaded;
    rowByName(el, 'docs').click();
    await waitFor(() => rowByName(el, 'a.txt'));

    const list = el.shadowRoot.querySelector('[part="archive-list"]');
    list.scrollTop = 77;
    rowByName(el, 'a.txt').click();
    await waitFor(() => el.shadowRoot.querySelector('p')?.textContent === 'ENTRY A');
    expect(entryEvents).toEqual(['e1']);
    expect(calls.map((c) => c.path)).toEqual(['/archive.json', '/entries/e1.json']);
    const back = el.shadowRoot.querySelector('button[part="back"]');
    expect(back.textContent).toBe('←');
    expect(back.getAttribute('aria-label')).toBe('Back');
    expect(back.title).toBe('Back to archive files');
    expect(el.shadowRoot.querySelector('span[part="badge"]').textContent).toBe('TXT');
    expect(el.shadowRoot.querySelector('span[part="doc-name"]').textContent).toBe('a.txt');

    el.shadowRoot.querySelector('button[part="back"]').click();
    await waitFor(() => rowByName(el, 'a.txt'));
    expect(Array.from(el.shadowRoot.querySelectorAll('button[part="breadcrumb-btn"]')).map((b) => b.textContent))
      .toEqual(['docs.zip', 'docs']);
    expect(rowByName(el, 'a.txt').dataset.selected).toBe('true');
    await waitFor(() => el.shadowRoot.querySelector('[part="archive-list"]').scrollTop === 77);

    rowByName(el, 'b.txt').click();
    await waitFor(() => el.shadowRoot.querySelector('p')?.textContent === 'ENTRY B');
    el.shadowRoot.querySelector('button[part="back"]').click();
    await waitFor(() => rowByName(el, 'b.txt'));
    expect(rowByName(el, 'b.txt').dataset.selected).toBe('true');
    expect(rowByName(el, 'a.txt').dataset.selected).toBeUndefined();
  });

  it('keeps the back button during loading and ignores stale previews after rapid switching', async () => {
    route('/archive.json', () => jsonResponse({
      kind: 'owl-archive-manifest', schema: 1, name: 'work.zip', format: 'zip',
      entries: [
        { id: 'slow', path: 'work/slow.txt', format: 'txt', ir: 'entries/slow.json' },
        { id: 'fast', path: 'work/fast.txt', format: 'txt', ir: 'entries/fast.json' },
      ],
    }));
    let releaseSlow;
    route('/entries/slow.json', () => new Promise((resolve) => {
      releaseSlow = () => resolve(jsonResponse(irDoc('STALE SLOW', { format: 'txt', name: 'slow.txt' })));
    }));
    route('/entries/fast.json', () => jsonResponse(irDoc('FRESH FAST', { format: 'txt', name: 'fast.txt' })));

    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/archive.json');
    await loaded;
    rowByName(el, 'work').click();
    await waitFor(() => rowByName(el, 'slow.txt'));

    rowByName(el, 'slow.txt').click();
    await waitFor(() => calls.some((c) => c.path === '/entries/slow.json'));
    const slowCall = calls.find((c) => c.path === '/entries/slow.json');
    expect(slowCall.signal).toBeTruthy();
    const backDuringLoad = el.shadowRoot.querySelector('button[part="back"]');
    expect(backDuringLoad).toBeTruthy();

    backDuringLoad.click();
    await waitFor(() => rowByName(el, 'fast.txt'));
    expect(slowCall.signal.aborted).toBe(true);
    rowByName(el, 'fast.txt').click();
    await waitFor(() => el.shadowRoot.querySelector('p')?.textContent === 'FRESH FAST');

    releaseSlow();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(el.shadowRoot.querySelector('p')?.textContent).toBe('FRESH FAST');
    expect(el.shadowRoot.textContent).not.toContain('STALE SLOW');
  });

  it('shows a recoverable error view with back when an entry preview fails', async () => {
    route('/archive.json', () => jsonResponse({
      kind: 'owl-archive-manifest', schema: 1, name: 'mix.zip', format: 'zip',
      entries: [
        { id: 'bad', path: 'bad.docx', format: 'docx', ir: 'entries/bad.json' },
        { id: 'ok', path: 'ok.txt', format: 'txt', ir: 'entries/ok.json' },
      ],
    }));
    route('/entries/bad.json', () => new Response('missing', { status: 404 }));
    route('/entries/ok.json', () => jsonResponse(irDoc('OK ENTRY', { format: 'txt', name: 'ok.txt' })));

    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/archive.json');
    await loaded;

    const err = eventPromise(el, 'owl-error');
    rowByName(el, 'bad.docx').click();
    const detail = await err;
    expect(detail.entry.id).toBe('bad');
    expect(detail.error.message).toContain('failed to load IR');
    expect(el.shadowRoot.querySelector('.owl-error').textContent).toContain('HTTP 404');
    expect(el.shadowRoot.querySelector('button[part="back"]')).toBeTruthy();

    el.shadowRoot.querySelector('button[part="back"]').click();
    await waitFor(() => rowByName(el, 'ok.txt'));
    rowByName(el, 'ok.txt').click();
    await waitFor(() => el.shadowRoot.querySelector('p')?.textContent === 'OK ENTRY');
  });

  it('previews original-only entries and keeps back navigation with no-toolbar', async () => {
    route('/archive.json', () => jsonResponse({
      kind: 'owl-archive-manifest', schema: 1, name: 'notes.zip', format: 'zip',
      entries: [
        { id: 'n1', path: 'notes.txt', size: 26, format: 'txt', original: 'entries/notes.txt' },
      ],
    }));
    route('/entries/notes.txt', () => textResponse('hello raw\nline 2'));

    const el = create({ 'no-toolbar': '' });
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/archive.json');
    await loaded;
    expect(el.shadowRoot.querySelector('[part="toolbar"]')).toBeNull();
    expect(el.shadowRoot.querySelector('[part="archive-bar"]')).toBeTruthy();

    rowByName(el, 'notes.txt').click();
    await waitFor(() => el.shadowRoot.querySelector('pre[part="original-text"]'));
    expect(el.shadowRoot.querySelector('pre[part="original-text"]').textContent).toBe('hello raw\nline 2');
    expect(calls.map((c) => c.path)).toEqual(['/archive.json', '/entries/notes.txt']);
    const back = el.shadowRoot.querySelector('.owl-entry-bar button[part="back"]');
    expect(back).toBeTruthy();
    back.click();
    await waitFor(() => rowByName(el, 'notes.txt'));
  });

  it('keeps PDF entries dual-source, switches modes, and resets mode on back', async () => {
    route('/archive.json', () => jsonResponse({
      kind: 'owl-archive-manifest', schema: 1, name: 'pdfs.zip', format: 'zip',
      entries: [
        { id: 'p1', path: '合同.pdf', format: 'pdf', size: 5000, original: 'files/contract.pdf', ir: 'entries/p1.json' },
      ],
    }));
    route('/entries/p1.json', () => jsonResponse(irDoc('PDF READING', { format: 'pdf', name: '合同.pdf' })));

    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/archive.json');
    await loaded;
    rowByName(el, '合同.pdf').click();
    await waitFor(() => el.shadowRoot.querySelector('iframe[part="original-pdf"]'));
    const frame = el.shadowRoot.querySelector('iframe[part="original-pdf"]');
    expect(new URL(frame.src).pathname).toBe('/files/contract.pdf');
    expect(calls.some((c) => c.path === '/entries/p1.json')).toBe(false);

    const reading = Array.from(el.shadowRoot.querySelectorAll('button[part="mode-btn"]'))
      .find((b) => b.getAttribute('aria-label') === 'Reading');
    reading.click();
    await waitFor(() => el.shadowRoot.querySelector('p')?.textContent === 'PDF READING');
    expect(el.getAttribute('mode')).toBe('ir');

    el.shadowRoot.querySelector('button[part="back"]').click();
    await waitFor(() => rowByName(el, '合同.pdf'));
    expect(el.getAttribute('mode')).toBe('auto');
    rowByName(el, '合同.pdf').click();
    await waitFor(() => el.shadowRoot.querySelector('iframe[part="original-pdf"]'));
    expect(calls.filter((c) => c.path === '/entries/p1.json')).toHaveLength(1);
  });

  it('resolves an entry slice manifest relative to the entry preview URL', async () => {
    route('/archive.json', () => jsonResponse({
      kind: 'owl-archive-manifest', schema: 1, name: 'books.zip', format: 'zip',
      entries: [
        { id: 'x1', path: '书籍.xlsx', format: 'xlsx', ir: 'entries/x1/manifest.json' },
      ],
    }));
    route('/entries/x1/manifest.json', () => jsonResponse({
      kind: 'owl-slice-manifest', schema: 1, format: 'xlsx',
      source: { name: 'book.xlsx' }, slices: 'sheets',
      entries: [
        { id: 'sheet-1', label: 'One', file: 'slice-0.json' },
        { id: 'sheet-2', label: 'Two', file: 'slice-1.json' },
      ],
    }));
    route('/entries/x1/slice-0.json', () => jsonResponse(sheetIR('One', 'book one')));
    route('/entries/x1/slice-1.json', () => jsonResponse(sheetIR('Two', 'book two')));

    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/archive.json');
    await loaded;
    rowByName(el, '书籍.xlsx').click();
    await waitFor(() => el.shadowRoot.textContent.includes('book one'));
    expect(calls.map((c) => c.path)).toEqual([
      '/archive.json', '/entries/x1/manifest.json', '/entries/x1/slice-0.json', '/entries/x1/slice-1.json',
    ]);
    expect(el.shadowRoot.querySelector('span[part="badge"]').textContent).toBe('XLSX');
    expect(el.shadowRoot.querySelector('span[part="doc-name"]').textContent).toBe('书籍.xlsx');
    expect(el.shadowRoot.querySelector('button[part="back"]')).toBeTruthy();
  });

  it('shows an empty-archive message for an archive with no entries', async () => {
    route('/empty.json', () => jsonResponse({
      kind: 'owl-archive-manifest', schema: 1, name: 'empty.zip', format: 'zip', entries: [],
    }));
    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/empty.json');
    const detail = await loaded;
    expect(detail).toMatchObject({ archive: true, format: 'zip' });
    expect(el.shadowRoot.querySelector('[part="archive-empty"]').textContent).toBe('Empty archive');
    expect(el.shadowRoot.querySelector('[part="archive-count"]').textContent).toBe('0 items');
  });
});

const names = (el) => rows(el).map((r) => r.querySelector('[part="archive-name"]').textContent);
const crumbs = (el) => Array.from(el.shadowRoot.querySelectorAll('button[part="breadcrumb-btn"]')).map((b) => b.textContent);
const treeNames = (el) => Array.from(el.shadowRoot.querySelectorAll('[part="archive-tree-btn"]')).map((b) => b.textContent);
const treeButton = (el, name) => Array.from(el.shadowRoot.querySelectorAll('[part="archive-tree-btn"]'))
  .find((b) => b.textContent === name);
const caret = (el, path) => Array.from(el.shadowRoot.querySelectorAll('[part="archive-caret"]'))
  .find((b) => b.dataset.path === path);
const bodyText = (el) => el.shadowRoot.querySelector('p')?.textContent;

async function openArchive(path, manifest, attrs = {}) {
  route(path, () => jsonResponse(manifest));
  const el = create(attrs);
  const loaded = eventPromise(el, 'owl-loaded');
  el.setAttribute('src', path);
  await loaded;
  return el;
}

describe('owl-view archive browsing: search and sort', () => {
  const entries = [
    { id: '1', path: 'docs/readme.md', size: 300, modified: '2026-12-30 10:00:00', format: 'md', ir: 'e/1.json' },
    { id: '2', path: 'docs/报告.docx', size: 900, modified: '2026-12-28 09:00:00', format: 'docx', ir: 'e/2.json' },
    { id: '3', path: 'src/main.go', size: 100, modified: '2026-12-31 08:00:00', format: 'txt', ir: 'e/3.json' },
    { id: '4', path: 'src/README.txt', size: 500, modified: '2026-12-29 08:00:00', format: 'txt', ir: 'e/4.json' },
    { id: '5', path: 'docs/images/', is_dir: true, modified: '2026-12-27 08:00:00' },
  ];
  const manifest = { kind: 'owl-archive-manifest', schema: 1, name: 'sort.zip', format: 'zip', entries };
  const search = (el, value) => {
    const input = el.shadowRoot.querySelector('input[part="archive-search"]');
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const sort = (el, value) => {
    const select = el.shadowRoot.querySelector('select[part="archive-sort"]');
    select.value = value;
    select.dispatchEvent(new Event('change'));
  };

  beforeEach(() => {
    for (const i of [1, 2, 3, 4]) route(`/e/${i}.json`, () => jsonResponse(irDoc(`FILE ${i}`, { name: `f${i}` })));
  });

  it('searches the whole archive flat with folder paths, and restores the folder when cleared', async () => {
    const el = await openArchive('/archive.json', manifest);
    expect(names(el)).toEqual(['docs', 'src']);

    search(el, 'readme');
    expect(names(el)).toEqual(['readme.md', 'README.txt']);
    expect(rowByName(el, 'readme.md').querySelector('[part="archive-path"]').textContent).toBe('docs/');
    expect(rowByName(el, 'README.txt').querySelector('[part="archive-path"]').textContent).toBe('src/');
    expect(el.shadowRoot.querySelector('[part="archive-count"]').textContent).toBe('2 matches');
    expect(crumbs(el)).toEqual(['sort.zip', 'Search: readme']);
    expect(el.shadowRoot.querySelector('button[part="archive-up"]')).toBeNull();
    expect(calls).toHaveLength(1); // filtering stays local

    // A hit opens in preview; Back returns to the search results with the hit marked.
    rowByName(el, 'README.txt').click();
    await waitFor(() => bodyText(el) === 'FILE 4');
    el.shadowRoot.querySelector('button[part="back"]').click();
    await waitFor(() => rowByName(el, 'README.txt'));
    expect(names(el)).toEqual(['readme.md', 'README.txt']);
    expect(rowByName(el, 'README.txt').dataset.selected).toBe('true');

    clickBreadcrumb(el, 'sort.zip');
    await waitFor(() => names(el).includes('src'));
    expect(el.shadowRoot.querySelector('input[part="archive-search"]').value).toBe('');
    expect(names(el)).toEqual(['docs', 'src']);
    expect(el.shadowRoot.querySelector('[part="archive-count"]').textContent).toBe('2 items');

    search(el, 'nothing-matches');
    expect(el.shadowRoot.querySelector('[part="archive-empty"]').textContent).toBe('No matches');
    expect(el.shadowRoot.querySelector('[part="archive-count"]').textContent).toBe('0 matches');
  });

  it('sorts by size, name and date with a direction toggle while folders stay first', async () => {
    const el = await openArchive('/archive.json', manifest);
    const direction = () => el.shadowRoot.querySelector('button[part="archive-sort-dir"]');
    rowByName(el, 'docs').click();
    await waitFor(() => rowByName(el, '报告.docx'));
    expect(names(el)).toEqual(['images', 'readme.md', '报告.docx']); // manifest order by default
    expect(direction().disabled).toBe(true);

    sort(el, 'size'); // 300 B then 900 B ascending happens to match the manifest order
    await waitFor(() => !direction().disabled);
    expect(direction().dataset.dir).toBe('asc');
    expect(direction().querySelectorAll('svg path')).toHaveLength(2);
    expect(names(el)).toEqual(['images', 'readme.md', '报告.docx']);
    direction().click();
    await waitFor(() => names(el)[1] === '报告.docx');
    expect(direction().dataset.dir).toBe('desc');
    expect(names(el)).toEqual(['images', '报告.docx', 'readme.md']); // 900 B first descending

    sort(el, 'name'); // still descending: 报告.docx sorts after readme.md
    await waitFor(() => direction().dataset.dir === 'desc');
    expect(names(el)).toEqual(['images', '报告.docx', 'readme.md']);
    direction().click();
    await waitFor(() => names(el)[1] === 'readme.md');
    expect(names(el)).toEqual(['images', 'readme.md', '报告.docx']);

    sort(el, 'modified'); // ascending: 12-28 before 12-30
    await waitFor(() => names(el)[1] === '报告.docx');
    expect(direction().dataset.dir).toBe('asc');
    expect(names(el)).toEqual(['images', '报告.docx', 'readme.md']);
    direction().click();
    await waitFor(() => names(el)[1] === 'readme.md');
    expect(names(el)).toEqual(['images', 'readme.md', '报告.docx']);

    // Folders sort too: back at the root, name descending puts src before docs.
    sort(el, 'name');
    await waitFor(() => direction().dataset.dir === 'desc');
    clickBreadcrumb(el, 'sort.zip');
    await waitFor(() => names(el).includes('src'));
    expect(names(el)).toEqual(['src', 'docs']);
  });
});

describe('owl-view archive browsing: folder tree and layouts', () => {
  const entries = [
    { id: '1', path: 'a/x/deep/file.txt', format: 'txt', ir: 'e/1.json' },
    { id: '2', path: 'a/y/other.txt', format: 'txt', ir: 'e/2.json' },
    { id: '3', path: 'b/top.txt', format: 'txt', ir: 'e/3.json' },
  ];
  const manifest = { kind: 'owl-archive-manifest', schema: 1, name: 'tree.zip', format: 'zip', entries };

  beforeEach(() => {
    for (const i of [1, 2, 3]) route(`/e/${i}.json`, () => jsonResponse(irDoc(`FILE ${i}`, { name: `f${i}` })));
  });

  it('pages between listing and tree on narrow elements; folders collapse and ancestors stay expanded', async () => {
    const el = await openArchive('/archive.json', manifest);
    expect(el.shadowRoot.querySelector('[part="doc"]').dataset.layout).toBe('single');
    expect(el.shadowRoot.querySelector('[part="archive-side"]')).toBeNull();
    expect(el.shadowRoot.querySelector('[part="archive-tree"]')).toBeNull();
    expect(names(el)).toEqual(['a', 'b']);
    expect(el.shadowRoot.querySelector('button[part="archive-tree-toggle"]').textContent).toBe('Folders');

    el.shadowRoot.querySelector('button[part="archive-tree-toggle"]').click();
    await waitFor(() => el.shadowRoot.querySelector('[part="archive-tree"]'));
    expect(el.shadowRoot.querySelector('[part="archive-list"]')).toBeNull();
    expect(el.shadowRoot.querySelector('button[part="archive-tree-toggle"]').textContent).toBe('Files');
    expect(treeNames(el)).toEqual(['a', 'x', 'deep', 'y', 'b']);

    // Tree rows show a folder icon and child count; leaf folders keep the
    // caret slot blank so only expandable folders show a caret.
    expect(treeButton(el, 'deep').querySelector('[part="archive-icon"]')).toBeTruthy();
    expect(caret(el, 'a').textContent).toBe('▾');
    expect(caret(el, 'a/x/deep').textContent).toBe('');
    expect(caret(el, 'a').parentElement.querySelector('[part="archive-meta"]').textContent).toBe('2 items');
    expect(caret(el, 'a/x/deep').parentElement.querySelector('[part="archive-meta"]').textContent).toBe('1 item');

    caret(el, 'a').click();
    expect(treeNames(el)).toEqual(['a', 'b']);
    expect(caret(el, 'a').textContent).toBe('▸');
    caret(el, 'a').click();
    expect(treeNames(el)).toEqual(['a', 'x', 'deep', 'y', 'b']);
    caret(el, 'a/x').click(); // collapse x only
    expect(treeNames(el)).toEqual(['a', 'x', 'y', 'b']);

    // Back on the listing page, walk down to a/x/deep; the tree re-expands the ancestors.
    el.shadowRoot.querySelector('button[part="archive-tree-toggle"]').click();
    await waitFor(() => rowByName(el, 'a'));
    for (const folder of ['a', 'x', 'deep']) {
      rowByName(el, folder).click();
      await waitFor(() => crumbs(el)[crumbs(el).length - 1] === folder);
    }
    expect(names(el)).toEqual(['file.txt']);
    el.shadowRoot.querySelector('button[part="archive-tree-toggle"]').click();
    await waitFor(() => el.shadowRoot.querySelector('[part="archive-tree"]'));
    expect(treeNames(el)).toEqual(['a', 'x', 'deep', 'y', 'b']);
    expect(treeButton(el, 'deep').getAttribute('aria-current')).toBe('true');

    // Picking a folder in the tree returns to the listing page in that folder.
    treeButton(el, 'y').click();
    await waitFor(() => rowByName(el, 'other.txt'));
    expect(el.shadowRoot.querySelector('[part="archive-tree"]')).toBeNull();
    expect(crumbs(el)).toEqual(['tree.zip', 'a', 'y']);
  });

  it('keeps the sidebar beside the listing and entry previews on wide elements and navigates from it', async () => {
    const el = create();
    el.getBoundingClientRect = () => ({ width: 900, height: 600 });
    route('/archive.json', () => jsonResponse(manifest));
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/archive.json');
    await loaded;
    expect(el.shadowRoot.querySelector('[part="doc"]').dataset.layout).toBe('split');
    expect(el.shadowRoot.querySelector('[part="archive-side"]')).toBeTruthy();
    expect(el.shadowRoot.querySelector('button[part="archive-tree-toggle"]')).toBeNull();
    expect(treeNames(el)).toEqual(['a', 'x', 'deep', 'y', 'b']);
    expect(names(el)).toEqual(['a', 'b']);

    treeButton(el, 'x').click();
    await waitFor(() => rowByName(el, 'deep'));
    expect(treeButton(el, 'x').getAttribute('aria-current')).toBe('true');
    expect(crumbs(el)).toEqual(['tree.zip', 'a', 'x']);
    treeButton(el, 'deep').click();
    await waitFor(() => rowByName(el, 'file.txt'));

    // The entry preview renders in the right pane; the sidebar stays.
    rowByName(el, 'file.txt').click();
    await waitFor(() => bodyText(el) === 'FILE 1');
    expect(el.shadowRoot.querySelector('[part="archive-side"]')).toBeTruthy();
    expect(el.shadowRoot.querySelector('[part="archive-frame"] [part="archive-main"] [part="doc"]')).toBeTruthy();
    expect(treeButton(el, 'deep').getAttribute('aria-current')).toBe('true');

    // Searching from the sidebar leaves the preview and shows the results.
    const input = el.shadowRoot.querySelector('input[part="archive-search"]');
    input.value = 'other';
    input.dispatchEvent(new Event('input'));
    await waitFor(() => rowByName(el, 'other.txt'));
    expect(names(el)).toEqual(['other.txt']);
    expect(el.shadowRoot.querySelector('button[part="back"]')).toBeNull();
    expect(el.shadowRoot.querySelector('[part="doc"]').dataset.layout).toBe('split');
    expect([el, el.shadowRoot.querySelector('input[part="archive-search"]')]).toContain(document.activeElement);

    // Crossing the width threshold re-renders in the single-page layout with state kept.
    el.getBoundingClientRect = () => ({ width: 480, height: 600 });
    el._syncArchiveLayout();
    await waitFor(() => el.shadowRoot.querySelector('[part="doc"]').dataset.layout === 'single');
    expect(el.shadowRoot.querySelector('[part="archive-side"]')).toBeNull();
    expect(names(el)).toEqual(['other.txt']);
    expect(el.shadowRoot.querySelector('input[part="archive-search"]').value).toBe('other');
  });
});

describe('owl-view archive browsing: previous/next, preview cache and nested archives', () => {
  const manifest = {
    kind: 'owl-archive-manifest', schema: 1, name: 'outer.zip', format: 'zip',
    entries: [
      { id: 'n1', path: 'inner.zip', format: 'zip', size: 2000, ir: 'nested/manifest.json' },
      { id: 'a1', path: 'a.txt', format: 'txt', ir: 'e/a.json' },
      { id: 'a2', path: 'b.txt', format: 'txt', ir: 'e/b.json' },
      { id: 'x1', path: 'locked.txt', status: 'encrypted' },
      { id: 'a3', path: 'c.txt', format: 'txt', ir: 'e/c.json' },
    ],
  };

  beforeEach(() => {
    route('/e/a.json', () => jsonResponse(irDoc('FILE A', { name: 'a.txt' })));
    route('/e/b.json', () => jsonResponse(irDoc('FILE B', { name: 'b.txt' })));
    route('/e/c.json', () => jsonResponse(irDoc('FILE C', { name: 'c.txt' })));
    route('/nested/manifest.json', () => jsonResponse({
      kind: 'owl-archive-manifest', schema: 1, name: 'inner.zip', format: 'zip',
      entries: [
        { id: 'i1', path: 'inner/one.txt', format: 'txt', ir: 'one.json' },
        { id: 'i2', path: 'inner/two.txt', format: 'txt', ir: 'two.json' },
      ],
    }));
    route('/nested/one.json', () => jsonResponse(irDoc('NESTED ONE', { name: 'one.txt' })));
    route('/nested/two.json', () => jsonResponse(irDoc('NESTED TWO', { name: 'two.txt' })));
  });

  it('moves previous/next through the openable entries in display order and caches previews', async () => {
    const el = await openArchive('/archive.json', manifest);
    rowByName(el, 'a.txt').click();
    await waitFor(() => bodyText(el) === 'FILE A');
    const prev = () => el.shadowRoot.querySelector('button[part="prev"]');
    const next = () => el.shadowRoot.querySelector('button[part="next"]');
    expect(prev().disabled).toBe(false);
    expect(prev().title).toBe('inner.zip');
    expect(next().title).toBe('b.txt');
    // Prev/next form a joined stepper beside the document name, separate from
    // the standalone back arrow.
    expect(prev().parentElement).toBe(next().parentElement);
    expect(prev().parentElement.getAttribute('part')).toBe('nav');
    expect(prev().parentElement.className).toBe('owl-nav-group');
    const toolbarKids = Array.from(el.shadowRoot.querySelector('[part="toolbar"]').children);
    expect(toolbarKids.indexOf(prev().parentElement))
      .toBeGreaterThan(toolbarKids.indexOf(el.shadowRoot.querySelector('[part="doc-name"]')));

    next().click();
    await waitFor(() => bodyText(el) === 'FILE B');
    expect(el.shadowRoot.querySelector('span[part="doc-name"]').textContent).toBe('b.txt');
    next().click(); // the encrypted entry is skipped
    await waitFor(() => bodyText(el) === 'FILE C');
    expect(next().disabled).toBe(true);
    prev().click();
    await waitFor(() => bodyText(el) === 'FILE B');
    expect(calls.filter((c) => c.path === '/e/b.json')).toHaveLength(1); // cached: no refetch

    el.shadowRoot.querySelector('button[part="back"]').click();
    await waitFor(() => rowByName(el, 'b.txt'));
    expect(rowByName(el, 'b.txt').dataset.selected).toBe('true');
    rowByName(el, 'c.txt').click();
    await waitFor(() => bodyText(el) === 'FILE C');
    expect(calls.filter((c) => c.path === '/e/c.json')).toHaveLength(1);

    // A new src (another archive version) starts a fresh cache.
    route('/archive2.json', () => jsonResponse({ ...manifest, name: 'outer-v2.zip' }));
    const reloaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/archive2.json');
    await reloaded;
    expect(el.shadowRoot.querySelector('span[part="doc-name"]').textContent).toBe('outer-v2.zip');
    rowByName(el, 'c.txt').click();
    await waitFor(() => bodyText(el) === 'FILE C');
    expect(calls.filter((c) => c.path === '/e/c.json')).toHaveLength(2);
  });

  it('opens a nested archive from an entry and walks up with the archive bar arrow', async () => {
    const el = await openArchive('/archive.json', manifest);
    rowByName(el, 'inner.zip').click();
    await waitFor(() => rowByName(el, 'inner'));
    expect(el.shadowRoot.querySelector('span[part="badge"]').textContent).toBe('ZIP');
    expect(el.shadowRoot.querySelector('span[part="doc-name"]').textContent).toBe('inner.zip');
    expect(crumbs(el)).toEqual(['inner.zip']);
    expect(el.shadowRoot.querySelector('button[part="back"]')).toBeNull(); // listings use the archive bar arrow
    let up = el.shadowRoot.querySelector('button[part="archive-up"]');
    expect(up.textContent).toBe('←');
    expect(up.getAttribute('aria-label')).toBe('Back');
    expect(up.title).toBe('Back to archive files');

    rowByName(el, 'inner').click();
    await waitFor(() => rowByName(el, 'one.txt'));
    up = el.shadowRoot.querySelector('button[part="archive-up"]');
    expect(up.title).toBe('parent folder');
    rowByName(el, 'one.txt').click();
    await waitFor(() => bodyText(el) === 'NESTED ONE');

    const back = el.shadowRoot.querySelector('button[part="back"]');
    expect(back.textContent).toBe('←');
    expect(back.title).toBe('Back to archive files');
    back.click();
    await waitFor(() => rowByName(el, 'one.txt'));
    expect(crumbs(el)).toEqual(['inner.zip', 'inner']);
    expect(rowByName(el, 'one.txt').dataset.selected).toBe('true');

    // The archive bar arrow climbs one path level at a time: folder ->
    // nested root -> outer listing.
    el.shadowRoot.querySelector('button[part="archive-up"]').click();
    await waitFor(() => rowByName(el, 'inner'));
    expect(crumbs(el)).toEqual(['inner.zip']);
    el.shadowRoot.querySelector('button[part="archive-up"]').click();
    await waitFor(() => rowByName(el, 'inner.zip'));
    expect(crumbs(el)).toEqual(['outer.zip']);
    expect(rowByName(el, 'inner.zip').dataset.selected).toBe('true');
    expect(el.shadowRoot.querySelector('button[part="archive-up"]')).toBeNull(); // top-level root
    expect(el.shadowRoot.querySelector('button[part="back"]')).toBeNull();

    // Reopening the entry reuses the cached nested listing and preview.
    rowByName(el, 'inner.zip').click();
    await waitFor(() => rowByName(el, 'inner'));
    expect(crumbs(el)).toEqual(['inner.zip']);
    rowByName(el, 'inner').click();
    await waitFor(() => rowByName(el, 'one.txt'));
    rowByName(el, 'one.txt').click();
    await waitFor(() => bodyText(el) === 'NESTED ONE');
    expect(calls.filter((c) => c.path === '/nested/manifest.json')).toHaveLength(1);
    expect(calls.filter((c) => c.path === '/nested/one.json')).toHaveLength(1);
  });
});
