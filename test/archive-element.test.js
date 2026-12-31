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
        { id: 'f1', path: '报告/季度报告.pdf', size: 1280000, modified: '2026-12-30 09:00:00', format: 'PDF', preview: 'entries/f1.json' },
        { id: 'd1', path: '合同文件/', isDir: true, modified: '2026-12-29 08:00:00' },
        { id: 'f2', path: '空目录/', isDir: true },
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
    expect(el.shadowRoot.querySelector('button[part="archive-up"]')).toBeTruthy();

    el.shadowRoot.querySelector('button[part="archive-up"]').click();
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
        { id: 'e1', path: 'docs/a.txt', size: 10, format: 'txt', modified: '2026-12-30 11:00:00', preview: 'entries/e1.json' },
        { id: 'e2', path: 'docs/b.txt', size: 20, format: 'txt', preview: 'entries/e2.json' },
        { id: 'e3', path: 'docs/c.txt', size: 30, format: 'txt', preview: 'entries/e3.json' },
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
    expect(el.shadowRoot.querySelector('button[part="back"]').textContent).toBe('Back');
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
        { id: 'slow', path: 'work/slow.txt', format: 'txt', preview: 'entries/slow.json' },
        { id: 'fast', path: 'work/fast.txt', format: 'txt', preview: 'entries/fast.json' },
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
        { id: 'bad', path: 'bad.docx', format: 'docx', preview: 'entries/bad.json' },
        { id: 'ok', path: 'ok.txt', format: 'txt', preview: 'entries/ok.json' },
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
    expect(detail.error.message).toContain('failed to load content');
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
        { id: 'p1', path: '合同.pdf', format: 'pdf', size: 5000, original: 'files/contract.pdf', preview: 'entries/p1.json' },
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
      .find((b) => b.textContent === 'Reading');
    reading.click();
    await waitFor(() => el.shadowRoot.querySelector('p')?.textContent === 'PDF READING');
    expect(el.getAttribute('mode')).toBe('content');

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
        { id: 'x1', path: '书籍.xlsx', format: 'xlsx', preview: 'entries/x1/manifest.json' },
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
