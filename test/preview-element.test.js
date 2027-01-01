// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import '../src/owl-view.js';

// Minimal IR builders shared by the element tests.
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

function jsonResponse(body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function textResponse(body, headers = {}) {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/plain; charset=utf-8', ...headers },
  });
}

let routes;
let calls;

function route(path, produce) {
  routes.set(path, produce);
}

function onPath(produce) {
  return (init) => produce(init);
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

function modeButton(el, label) {
  return Array.from(el.shadowRoot.querySelectorAll('button[part="mode-btn"]'))
    .find((b) => b.getAttribute('aria-label') === label);
}

beforeEach(() => {
  routes = new Map();
  calls = [];
  document.body.innerHTML = '';
  // happy-dom logs a DOMException when an <iframe src> is attached with its
  // iframe page loader disabled; the PDF-original test attaches one on purpose.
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

describe('owl-view preview manifest basics', () => {
  it('auto-selects original text, switches to IR on demand and caches both sources', async () => {
    route('/preview-txt.json', () => jsonResponse({
      kind: 'owl-preview-manifest', schema: 1, name: 'notes.txt', format: 'txt',
      original: '/orig.txt', ir: '/ir.json',
    }));
    route('/orig.txt', onPath(() => textResponse('line one\nline two')));
    route('/ir.json', onPath(() => jsonResponse(irDoc('IR content', { format: 'txt', name: 'notes.txt' }))));

    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/preview-txt.json');
    const detail = await loaded;
    expect(detail).toMatchObject({ src: '/preview-txt.json', mode: 'original', format: 'txt' });
    expect(calls.map((c) => c.path)).toEqual(['/preview-txt.json', '/orig.txt']);

    const pre = el.shadowRoot.querySelector('pre[part="original-text"]');
    expect(pre.textContent).toBe('line one\nline two');
    expect(el.shadowRoot.querySelector('span[part="badge"]').textContent).toBe('TXT');
    expect(el.shadowRoot.querySelector('span[part="doc-name"]').textContent).toBe('notes.txt');
    const modeBtns = Array.from(el.shadowRoot.querySelectorAll('button[part="mode-btn"]'));
    expect(modeBtns.map((b) => b.getAttribute('aria-label'))).toEqual(['Original', 'Reading']);
    expect(modeBtns.map((b) => b.title)).toEqual(['Original', 'Reading']);
    expect(modeBtns.every((b) => b.textContent === '' && b.querySelector('svg'))).toBe(true);
    // Compact icon switch floats at the content area's top-right corner
    // (inside the stage), not in the toolbar, so the document name keeps the
    // toolbar's left-side width.
    const toolbar = el.shadowRoot.querySelector('[part="toolbar"]');
    const stage = el.shadowRoot.querySelector('.owl-stage');
    expect(toolbar.querySelector('[part="mode"]')).toBeNull();
    expect(el.shadowRoot.querySelector('[part="mode"]').parentElement).toBe(stage);
    expect(stage.querySelector('.owl-page-area')).toBeTruthy();
    expect(modeButton(el, 'Original').getAttribute('aria-pressed')).toBe('true');

    modeButton(el, 'Reading').click();
    await waitFor(() => el.shadowRoot.querySelector('p')?.textContent === 'IR content');
    expect(el.getAttribute('mode')).toBe('ir');
    expect(calls.map((c) => c.path)).toContain('/ir.json');
    expect(modeButton(el, 'Reading').getAttribute('aria-pressed')).toBe('true');

    modeButton(el, 'Original').click();
    await waitFor(() => el.shadowRoot.querySelector('pre[part="original-text"]'));
    expect(calls.filter((c) => c.path === '/orig.txt')).toHaveLength(1);
    expect(el.shadowRoot.querySelector('pre[part="original-text"]').textContent).toBe('line one\nline two');
  });

  it('auto-selects the native PDF viewer and only fetches the IR after switching', async () => {
    route('/preview-pdf.json', () => jsonResponse({
      kind: 'owl-preview-manifest', schema: 1, name: 'contract.pdf', mime: 'application/pdf',
      original: '/doc.pdf', ir: '/ir.json',
    }));
    route('/ir.json', onPath(() => jsonResponse(irDoc('PDF reading', { format: 'pdf', name: 'contract.pdf' }))));

    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/preview-pdf.json');
    const detail = await loaded;
    expect(detail).toMatchObject({ mode: 'original', format: 'pdf' });

    const frame = el.shadowRoot.querySelector('iframe[part="original-pdf"]');
    expect(frame).toBeTruthy();
    expect(new URL(frame.src).pathname).toBe('/doc.pdf');
    expect(calls.some((c) => c.path === '/ir.json')).toBe(false);
    expect(Array.from(el.shadowRoot.querySelectorAll('button[part="mode-btn"]')).map((b) => b.getAttribute('aria-label')))
      .toEqual(['Original', 'Reading']);
    modeButton(el, 'Reading').click();
    await waitFor(() => el.shadowRoot.querySelector('p')?.textContent === 'PDF reading');
    expect(calls.some((c) => c.path === '/ir.json')).toBe(true);
  });

  it('shows HTML originals as plain source text, never renders markup or scripts', async () => {
    route('/preview-html.json', () => jsonResponse({
      kind: 'owl-preview-manifest', schema: 1, name: 'page.html', format: 'html',
      original: '/page.html', ir: '/page.json',
    }));
    route('/page.html', onPath(() => new Response(
      '<script>window.__owlPwned = 1;<\/script><h1>Hello</h1>',
      { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
    )));
    route('/page.json', onPath(() => jsonResponse({
      schema: 1, format: 'html', source: { name: 'page.html' },
      nodes: [
        { id: 0, type: 'group', parent: 0, group: { kind: 'root' }, children: [1] },
        { id: 1, type: 'title', parent: 0, level: 1, text: 'Hello' },
      ],
    })));

    const el = create({ mode: 'original' });
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/preview-html.json');
    await loaded;

    const pre = el.shadowRoot.querySelector('pre[part="original-text"]');
    expect(pre.textContent).toContain('<script>window.__owlPwned = 1;</script>');
    expect(el.shadowRoot.querySelector('script')).toBeNull();
    expect(el.shadowRoot.querySelector('h1')).toBeNull();
    expect(window.__owlPwned).toBeUndefined();
    expect(calls.map((c) => c.path)).toEqual(['/preview-html.json', '/page.html']);

    modeButton(el, 'Content').click();
    await waitFor(() => el.shadowRoot.querySelector('h1')?.textContent === 'Hello');
    expect(calls.some((c) => c.path === '/page.json')).toBe(true);
  });
});

describe('owl-view raw format attribute', () => {
  it('renders a raw text file without probing JSON and uses the charset decoder', async () => {
    route('/raw.txt', onPath(() => new Response(new Uint8Array([0xD6, 0xD0, 0xCE, 0xC4]), {
      status: 200, headers: { 'content-type': 'text/plain; charset=gbk' },
    })));
    const el = create({ format: 'txt' });
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/raw.txt');
    const detail = await loaded;
    expect(detail).toMatchObject({ mode: 'original', format: 'txt' });
    expect(el.shadowRoot.querySelector('pre[part="original-text"]').textContent).toBe('中文');
    expect(calls.map((c) => c.path)).toEqual(['/raw.txt']);
    expect(el.shadowRoot.querySelector('button[part="mode-btn"]')).toBeNull();
  });

  it('renders raw images and PDFs natively, and rejects raw Office sources', async () => {
    const img = create({ format: 'png' });
    const imgLoaded = eventPromise(img, 'owl-loaded');
    img.setAttribute('src', '/pic.png');
    await imgLoaded;
    const imgEl = img.shadowRoot.querySelector('img[part="original-image"]');
    expect(new URL(imgEl.src).pathname).toBe('/pic.png');
    expect(calls).toHaveLength(0);

    const pdf = create({ format: 'pdf' });
    const pdfLoaded = eventPromise(pdf, 'owl-loaded');
    pdf.setAttribute('src', '/doc.pdf');
    await pdfLoaded;
    const frame = pdf.shadowRoot.querySelector('iframe[part="original-pdf"]');
    expect(new URL(frame.src).pathname).toBe('/doc.pdf');

    const docx = create({ format: 'docx' });
    const docxError = eventPromise(docx, 'owl-error');
    docx.setAttribute('src', '/raw.docx');
    const errDetail = await docxError;
    expect(errDetail.error.message).toContain('no IR preview source for DOCX');
    expect(docx.shadowRoot.querySelector('.owl-error').textContent).toContain('no IR preview source for DOCX');
    expect(calls).toHaveLength(0);
  });

  it('reports an unavailable explicit IR mode instead of substituting the original', async () => {
    route('/raw.md', onPath(() => textResponse('# Title')));
    const el = create({ format: 'md' });
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/raw.md');
    await loaded;
    expect(el.shadowRoot.querySelector('pre[part="original-text"]').textContent).toBe('# Title');

    const errorEvent = eventPromise(el, 'owl-error');
    el.setAttribute('mode', 'ir');
    const detail = await errorEvent;
    expect(detail.error.message).toContain('IR preview is unavailable for MD');
    expect(detail.error.message).toContain('no IR source was provided');
    expect(el.shadowRoot.querySelector('.owl-error').textContent).toContain('IR preview is unavailable for MD');
  });
});

describe('owl-view preview manifest failures and cancellation', () => {
  it('ignores dangerous source schemes and falls back to the safe IR source', async () => {
    route('/evil.json', () => jsonResponse({
      kind: 'owl-preview-manifest', schema: 1, name: 'evil.pdf', format: 'pdf',
      original: 'javascript:alert(1)', ir: '/ir.json',
    }));
    route('/ir.json', onPath(() => jsonResponse(irDoc('safe content', { format: 'pdf', name: 'evil.pdf' }))));
    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/evil.json');
    const detail = await loaded;
    expect(detail).toMatchObject({ mode: 'ir', format: 'pdf' });
    expect(el.shadowRoot.querySelector('iframe')).toBeNull();
    expect(el.shadowRoot.querySelector('p')?.textContent).toBe('safe content');
  });

  it('reports missing original/IR sources and unknown modes', async () => {
    route('/missing-orig.json', () => jsonResponse({
      kind: 'owl-preview-manifest', schema: 1, name: 'a.docx', format: 'docx', ir: '/ir.json',
    }));
    const el = create({ mode: 'original' });
    const err = eventPromise(el, 'owl-error');
    el.setAttribute('src', '/missing-orig.json');
    const detail = await err;
    expect(detail.error.message).toContain('original preview is unavailable for DOCX');
    expect(calls.map((c) => c.path)).toEqual(['/missing-orig.json']);

    route('/missing-ir.json', () => jsonResponse({
      kind: 'owl-preview-manifest', schema: 1, name: 'a.pdf', format: 'pdf', original: '/doc.pdf',
    }));
    const el2 = create({ mode: 'ir' });
    const err2 = eventPromise(el2, 'owl-error');
    el2.setAttribute('src', '/missing-ir.json');
    const detail2 = await err2;
    expect(detail2.error.message).toContain('IR preview is unavailable for PDF');
    expect(detail2.error.message).toContain('original preview is available');

    route('/bad-mode.json', () => jsonResponse({
      kind: 'owl-preview-manifest', schema: 1, format: 'txt', original: '/a.txt',
    }));
    const el3 = create({ mode: 'raw' });
    const err3 = eventPromise(el3, 'owl-error');
    el3.setAttribute('src', '/bad-mode.json');
    const detail3 = await err3;
    expect(detail3.error.message).toContain('unknown mode "raw"');
  });

  it('ignores late responses after a mode switch and aborts the stale fetch', async () => {
    route('/preview-txt.json', () => jsonResponse({
      kind: 'owl-preview-manifest', schema: 1, name: 'notes.txt', format: 'txt',
      original: '/orig.txt', ir: '/slow-ir.json',
    }));
    route('/orig.txt', onPath(() => textResponse('original text')));
    let releaseSlow;
    route('/slow-ir.json', () => new Promise((resolve) => {
      releaseSlow = () => resolve(jsonResponse(irDoc('STALE IR', { format: 'txt', name: 'notes.txt' })));
    }));

    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/preview-txt.json');
    await loaded;
    expect(el.shadowRoot.querySelector('pre[part="original-text"]').textContent).toBe('original text');

    modeButton(el, 'Reading').click();
    await waitFor(() => calls.some((c) => c.path === '/slow-ir.json'));
    const slowCall = calls.find((c) => c.path === '/slow-ir.json');
    expect(slowCall.signal).toBeTruthy();

    el.setAttribute('mode', 'original');
    await waitFor(() => el.shadowRoot.querySelector('pre[part="original-text"]'));
    expect(slowCall.signal.aborted).toBe(true);

    releaseSlow();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(el.shadowRoot.querySelector('pre[part="original-text"]').textContent).toBe('original text');
    expect(el.shadowRoot.textContent).not.toContain('STALE IR');
    expect(el.getAttribute('mode')).toBe('original');
  });

  it('ignores a late src load after the src attribute changes', async () => {
    let releaseA;
    route('/slow.json', () => new Promise((resolve) => {
      releaseA = () => resolve(jsonResponse(irDoc('STALE A', { name: 'a.docx' })));
    }));
    route('/fast.json', onPath(() => jsonResponse(irDoc('FRESH B', { name: 'b.docx' }))));

    const el = create();
    el.setAttribute('src', '/slow.json');
    await waitFor(() => releaseA);
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/fast.json');
    await loaded;
    await waitFor(() => el.shadowRoot.querySelector('p')?.textContent === 'FRESH B');

    releaseA();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(el.shadowRoot.querySelector('p')?.textContent).toBe('FRESH B');
    expect(el.shadowRoot.textContent).not.toContain('STALE A');
  });
});

describe('owl-view preview content with slice manifests', () => {
  it('still loads a direct slice manifest src lazily and resolves slices from it', async () => {
    route('/slices/manifest.json', () => jsonResponse({
      kind: 'owl-slice-manifest', schema: 1, format: 'xlsx',
      source: { name: 'book.xlsx' }, slices: 'sheets',
      entries: [
        { id: 'sheet-1', label: 'One', file: 'slice-0.json' },
        { id: 'sheet-2', label: 'Two', file: 'slice-1.json' },
      ],
    }));
    route('/slices/slice-0.json', onPath(() => jsonResponse(sheetIR('One', 'direct one'))));
    route('/slices/slice-1.json', onPath(() => jsonResponse(sheetIR('Two', 'direct two'))));

    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/slices/manifest.json');
    const detail = await loaded;
    expect(detail).toMatchObject({ mode: 'ir', format: 'xlsx', manifest: true });
    expect(el.shadowRoot.textContent).toContain('direct one');
    expect(el.shadowRoot.querySelector('span[part="doc-name"]').textContent).toBe('book.xlsx');
    expect(calls.map((c) => c.path)).toEqual([
      '/slices/manifest.json', '/slices/slice-0.json', '/slices/slice-1.json',
    ]);
  });

  it('supports the public loadManifest interface unchanged', async () => {
    route('/slices/slice-0.json', onPath(() => jsonResponse(sheetIR('Only', 'public manifest'))));
    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    const promise = el.loadManifest({
      kind: 'owl-slice-manifest', schema: 1, format: 'xlsx',
      source: { name: 'only.xlsx' }, slices: 'sheets',
      entries: [{ id: 'sheet-1', label: 'Only', file: 'slice-0.json' }],
    }, '/slices/manifest.json');
    await loaded;
    const root = await promise;
    expect(root).toBeTruthy();
    expect(el.shadowRoot.textContent).toContain('public manifest');
    expect(calls.map((c) => c.path)).toEqual(['/slices/slice-0.json']);
  });

  it('keeps lazy slice loading and resolves slice URLs relative to the IR manifest', async () => {
    route('/preview-book.json', () => jsonResponse({
      kind: 'owl-preview-manifest', schema: 1, name: 'book.xlsx', format: 'xlsx',
      original: '/book.xlsx', ir: '/book/manifest.json',
    }));
    route('/book/manifest.json', () => jsonResponse({
      kind: 'owl-slice-manifest', schema: 1, format: 'xlsx',
      source: { name: 'book.xlsx' }, slices: 'sheets',
      entries: [
        { id: 'sheet-1', label: 'One', file: 'slice-0.json' },
        { id: 'sheet-2', label: 'Two', file: 'slice-1.json' },
      ],
    }));
    route('/book/slice-0.json', onPath(() => jsonResponse(sheetIR('One', 'sheet one'))));
    route('/book/slice-1.json', onPath(() => jsonResponse(sheetIR('Two', 'sheet two'))));

    const el = create({ mode: 'ir' });
    const slideEvents = [];
    el.addEventListener('owl-slice', (e) => slideEvents.push(e.detail.index));
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/preview-book.json');
    const detail = await loaded;
    expect(detail).toMatchObject({ mode: 'ir', format: 'xlsx', manifest: true });
    // Only the first slice is rendered, but the neighbor prefetches in the background.
    expect(calls.map((c) => c.path)).toEqual([
      '/preview-book.json', '/book/manifest.json', '/book/slice-0.json', '/book/slice-1.json',
    ]);
    expect(el.shadowRoot.textContent).toContain('sheet one');

    const tabs = Array.from(el.shadowRoot.querySelectorAll('button[part="tab"]'));
    expect(tabs.map((t) => t.textContent)).toEqual(['One', 'Two']);
    tabs[1].click();
    await waitFor(() => el.shadowRoot.textContent.includes('sheet two'));
    await waitFor(() => calls.some((c) => c.path === '/book/slice-1.json'));
    expect(slideEvents).toEqual([0, 1]);
    expect(el.shadowRoot.querySelector('span[part="badge"]').textContent).toBe('XLSX');
    expect(el.shadowRoot.querySelector('span[part="doc-name"]').textContent).toBe('book.xlsx');
  });

  it('supports an owl-preview-manifest whose ir URL is a slice manifest', async () => {
    route('/book-preview.json', () => jsonResponse({
      kind: 'owl-preview-manifest', schema: 1, name: 'book.xlsx', format: 'xlsx',
      original: '/book.xlsx', ir: '/book/manifest.json',
    }));
    route('/book/manifest.json', () => jsonResponse({
      kind: 'owl-slice-manifest', schema: 1, format: 'xlsx',
      source: { name: 'book.xlsx' }, slices: 'sheets',
      entries: [{ id: 'sheet-1', label: 'Summary', file: 'slice-0.json' }],
    }));
    route('/book/slice-0.json', onPath(() => jsonResponse(sheetIR('Summary', 'single'))));

    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/book-preview.json');
    const detail = await loaded;
    expect(detail).toMatchObject({ mode: 'ir', manifest: true });
    expect(el.shadowRoot.textContent).toContain('single');
    expect(calls.map((c) => c.path)).toEqual(['/book-preview.json', '/book/manifest.json', '/book/slice-0.json']);
  });

  it('pages chapters and future non-none slice kinds lazily as flow slices', async () => {
    route('/epub/manifest.json', () => jsonResponse({
      kind: 'owl-slice-manifest', schema: 1, format: 'epub',
      source: { name: 'book.epub' }, slices: 'chapters',
      entries: [
        { id: 'chapter-1', label: 'Chapter 1', file: 'slice-0.json' },
        { id: 'chapter-2', label: 'Chapter 2', file: 'slice-1.json' },
      ],
    }));
    route('/epub/slice-0.json', onPath(() => jsonResponse(irDoc('chapter one', { format: 'epub', name: 'book.epub' }))));
    route('/epub/slice-1.json', onPath(() => jsonResponse(irDoc('chapter two', { format: 'epub', name: 'book.epub' }))));

    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/epub/manifest.json');
    await loaded;
    expect(el.shadowRoot.querySelector('[part="pager-status"]').textContent).toBe('1 / 2');
    expect(el.shadowRoot.textContent).toContain('chapter one');
    const next = el.shadowRoot.querySelector('button[aria-label="next page"]');
    next.click();
    await waitFor(() => el.shadowRoot.textContent.includes('chapter two'));
    expect(el.shadowRoot.querySelector('[part="pager-status"]').textContent).toBe('2 / 2');

    route('/future/manifest.json', () => jsonResponse({
      kind: 'owl-slice-manifest', schema: 1, format: 'pdf',
      source: { name: 'future.pdf' }, slices: 'sections',
      entries: [
        { id: 's1', label: 'S1', file: 'slice-0.json' },
        { id: 's2', label: 'S2', file: 'slice-1.json' },
      ],
    }));
    route('/future/slice-0.json', onPath(() => jsonResponse(irDoc('section one', { format: 'pdf', name: 'future.pdf' }))));
    route('/future/slice-1.json', onPath(() => jsonResponse(irDoc('section two', { format: 'pdf', name: 'future.pdf' }))));

    const el2 = create();
    const loaded2 = eventPromise(el2, 'owl-loaded');
    el2.setAttribute('src', '/future/manifest.json');
    await loaded2;
    expect(el2.shadowRoot.querySelector('[part="pager-status"]').textContent).toBe('1 / 2');
    expect(el2.shadowRoot.textContent).toContain('section one');
  });

  it('keeps page dimensions on fixed-layout page slices', async () => {
    route('/pages/manifest.json', () => jsonResponse({
      kind: 'owl-slice-manifest', schema: 1, format: 'pdf',
      source: { name: 'doc.pdf' }, slices: 'pages',
      entries: [
        { id: 'page-1', label: 'Page 1', file: 'slice-0.json', width: 612, height: 792 },
        { id: 'page-2', label: 'Page 2', file: 'slice-1.json', width: 595, height: 842 },
      ],
    }));
    route('/pages/slice-0.json', onPath(() => jsonResponse(irDoc('page one', { format: 'pdf', name: 'doc.pdf' }))));
    route('/pages/slice-1.json', onPath(() => jsonResponse(irDoc('page two', { format: 'pdf', name: 'doc.pdf' }))));

    const el = create();
    const loaded = eventPromise(el, 'owl-loaded');
    el.setAttribute('src', '/pages/manifest.json');
    await loaded;
    const shells = Array.from(el.shadowRoot.querySelectorAll('.owl-page-flow'));
    expect(shells).toHaveLength(2);
    expect(shells[0].style.aspectRatio).toBe('612 / 792');
    expect(shells[1].style.aspectRatio).toBe('595 / 842');
    expect(el.shadowRoot.querySelector('[part="pager-status"]').textContent).toBe('1 / 2');
  });
});
