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

const ATTACHMENT_ROWS = '[part="attachments"] button[part="archive-row"]';
const rows = (el) => Array.from(el.shadowRoot.querySelectorAll(ATTACHMENT_ROWS));
const rowByName = (el, name) => rows(el).find((row) => row.querySelector('[part="archive-name"]').textContent === name);
const bodyText = (el) => el.shadowRoot.querySelector('p')?.textContent;

async function openPreview(path, manifest, attrs = {}) {
  route(path, () => jsonResponse(manifest));
  const el = create(attrs);
  const loaded = eventPromise(el, 'owl-loaded');
  el.setAttribute('src', path);
  await loaded;
  return el;
}

const attachments = [
  {
    id: 1, name: '报价单.pdf', size: 2048, modified: '2026-12-30 09:00:00', format: 'pdf',
    original: 'att/1/raw', ir: 'att/1/ir.json',
  },
  { id: 2, name: '转发邮件.eml', size: 900, format: 'eml', ir: 'att/2/preview.json' },
  { id: 3, name: '附件包.zip', size: 5000, format: 'zip', ir: 'att/3/manifest.json' },
  { id: 4, name: '机密.xlsx', status: 'encrypted' },
];
const manifest = {
  kind: 'owl-preview-manifest', schema: 1, name: '季度邮件.eml', format: 'eml',
  ir: 'body.json', attachments,
};
const paths = () => calls.map((c) => c.path);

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
  route('/mail/body.json', () => jsonResponse(irDoc('MAIL BODY', { format: 'eml', name: '季度邮件.eml' })));
  route('/mail/att/1/ir.json', () => jsonResponse(irDoc('PDF READING', { format: 'pdf', name: '报价单.pdf' })));
  route('/mail/att/2/preview.json', () => jsonResponse({
    kind: 'owl-preview-manifest', schema: 1, name: '转发邮件.eml', format: 'eml',
    ir: 'ir.json',
    attachments: [
      { id: 'f1', name: '合同.pdf', size: 70000, format: 'pdf', original: 'f1/raw', ir: 'f1/ir.json' },
    ],
  }));
  route('/mail/att/2/ir.json', () => jsonResponse(irDoc('FORWARDED BODY', { format: 'eml', name: '转发邮件.eml' })));
  route('/mail/att/2/f1/ir.json', () => jsonResponse(irDoc('CONTRACT READING', { format: 'pdf', name: '合同.pdf' })));
  route('/mail/att/3/manifest.json', () => new Response('missing', { status: 404 }));
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('owl-view attachment lists (owl-preview-manifest attachments)', () => {
  it('lists attachments below the body, previews them on demand and returns to the same position', async () => {
    const el = await openPreview('/mail/preview.json', manifest);
    expect(paths()).toEqual(['/mail/preview.json', '/mail/body.json']);
    expect(bodyText(el)).toBe('MAIL BODY');

    // The panel sits below the content stage (after the body, inside the doc root).
    const root = el.shadowRoot.querySelector('[part="doc"]');
    const panel = el.shadowRoot.querySelector('[part="attachments"]');
    const order = Array.from(root.children);
    const stage = root.querySelector('.owl-stage');
    expect(order.indexOf(stage)).toBeGreaterThanOrEqual(0);
    expect(order.indexOf(stage)).toBeLessThan(order.indexOf(panel));
    expect(el.shadowRoot.querySelector('[part="attachments-toggle"]').textContent).toBe('Attachments (4)');
    expect(el.shadowRoot.querySelector('[part="attachments-toggle"]').getAttribute('aria-expanded')).toBe('true');
    expect(rows(el).map((r) => r.querySelector('[part="archive-name"]').textContent))
      .toEqual(['报价单.pdf', '转发邮件.eml', '附件包.zip', '机密.xlsx']);
    expect(rowByName(el, '报价单.pdf').textContent).toContain('PDF');
    expect(rowByName(el, '报价单.pdf').textContent).toContain('2.0 KB');
    expect(rowByName(el, '机密.xlsx').disabled).toBe(true);
    expect(rowByName(el, '机密.xlsx').querySelector('[part="archive-status"]').textContent).toBe('Encrypted');

    // Collapsing is local: the body is not re-rendered and nothing is fetched.
    el.shadowRoot.querySelector('[part="attachments-toggle"]').click();
    expect(panel.classList.contains('owl-collapsed')).toBe(true);
    expect(el.shadowRoot.querySelector('[part="attachments-toggle"]').getAttribute('aria-expanded')).toBe('false');
    el.shadowRoot.querySelector('[part="attachments-toggle"]').click();
    expect(panel.classList.contains('owl-collapsed')).toBe(false);
    expect(bodyText(el)).toBe('MAIL BODY');
    expect(paths()).toHaveLength(2);

    // A PDF attachment auto-selects the original; its IR stays unfetched.
    const entryEvents = [];
    el.addEventListener('owl-entry', (e) => entryEvents.push(e.detail.entry.id));
    root.querySelector('.owl-page-area').scrollTop = 120;
    rowByName(el, '报价单.pdf').click();
    await waitFor(() => el.shadowRoot.querySelector('iframe[part="original-pdf"]'));
    expect(new URL(el.shadowRoot.querySelector('iframe[part="original-pdf"]').src).pathname).toBe('/mail/att/1/raw');
    expect(el.shadowRoot.querySelector('span[part="doc-name"]').textContent).toBe('报价单.pdf');
    expect(entryEvents).toEqual(['1']);
    const back = el.shadowRoot.querySelector('button[part="back"]');
    expect(back.textContent).toBe('←');
    expect(back.getAttribute('aria-label')).toBe('Back');
    expect(back.title).toBe('Back to document');
    expect(el.shadowRoot.querySelector('button[part="prev"]').disabled).toBe(true);
    expect(el.shadowRoot.querySelector('button[part="next"]').title).toBe('转发邮件.eml');
    expect(paths()).toHaveLength(2);

    // Back restores the body (from the view cache) at the saved scroll with the row marked.
    back.click();
    await waitFor(() => bodyText(el) === 'MAIL BODY');
    await waitFor(() => el.shadowRoot.querySelector('.owl-page-area').scrollTop === 120);
    expect(rowByName(el, '报价单.pdf').dataset.selected).toBe('true');
    expect(el.shadowRoot.querySelector('[part="attachments"]').classList.contains('owl-collapsed')).toBe(false);
    expect(paths()).toHaveLength(2);
    expect(el.shadowRoot.querySelector('button[part="back"]')).toBeNull(); // top-level document
  });

  it('moves next/previous through the attachments and skips ones without a preview', async () => {
    const el = await openPreview('/mail/preview.json', manifest);
    rowByName(el, '报价单.pdf').click();
    await waitFor(() => el.shadowRoot.querySelector('iframe[part="original-pdf"]'));
    // The zip attachment is next after the forwarded mail; the encrypted one has no preview.
    expect(el.shadowRoot.querySelector('button[part="next"]').title).toBe('转发邮件.eml');
    el.shadowRoot.querySelector('button[part="next"]').click();
    await waitFor(() => bodyText(el) === 'FORWARDED BODY');
    expect(el.shadowRoot.querySelector('[part="attachments-toggle"]').textContent).toBe('Attachments (1)');
    expect(el.shadowRoot.querySelector('button[part="next"]').title).toBe('附件包.zip');
    expect(paths()).toEqual([
      '/mail/preview.json', '/mail/body.json', '/mail/att/2/preview.json', '/mail/att/2/ir.json',
    ]);
    el.shadowRoot.querySelector('button[part="next"]').click();
    await waitFor(() => el.shadowRoot.querySelector('.owl-error'));
    expect(el.shadowRoot.querySelector('button[part="next"]').disabled).toBe(true);
    expect(el.shadowRoot.querySelector('button[part="prev"]').title).toBe('转发邮件.eml');
    el.shadowRoot.querySelector('button[part="prev"]').click();
    await waitFor(() => bodyText(el) === 'FORWARDED BODY');
    expect(paths()).toHaveLength(5); // the failed zip fetch is the only addition: the mail preview is cached
    expect(paths().filter((p) => p === '/mail/att/2/ir.json')).toHaveLength(1);
  });

  it('unwinds a nested path one level at a time (mail → forwarded mail → its attachment)', async () => {
    const el = await openPreview('/mail/preview.json', manifest);
    rowByName(el, '转发邮件.eml').click();
    await waitFor(() => bodyText(el) === 'FORWARDED BODY');
    expect(el.shadowRoot.querySelector('span[part="doc-name"]').textContent).toBe('转发邮件.eml');
    rowByName(el, '合同.pdf').click();
    await waitFor(() => el.shadowRoot.querySelector('iframe[part="original-pdf"]'));
    expect(new URL(el.shadowRoot.querySelector('iframe[part="original-pdf"]').src).pathname).toBe('/mail/att/2/f1/raw');
    expect(paths()).toEqual([
      '/mail/preview.json', '/mail/body.json', '/mail/att/2/preview.json', '/mail/att/2/ir.json',
    ]);

    el.shadowRoot.querySelector('button[part="back"]').click();
    await waitFor(() => bodyText(el) === 'FORWARDED BODY');
    expect(rowByName(el, '合同.pdf').dataset.selected).toBe('true');
    el.shadowRoot.querySelector('button[part="back"]').click();
    await waitFor(() => bodyText(el) === 'MAIL BODY');
    expect(rowByName(el, '转发邮件.eml').dataset.selected).toBe('true');
    expect(rowByName(el, '报价单.pdf').dataset.selected).toBeUndefined();
    expect(el.shadowRoot.querySelector('button[part="back"]')).toBeNull();
    expect(paths()).toHaveLength(4); // every level came back from its view cache
  });

  it('keeps a recoverable error view with Back when an attachment preview fails', async () => {
    const el = await openPreview('/mail/preview.json', manifest);
    const errors = [];
    el.addEventListener('owl-error', (e) => errors.push(e.detail));
    rowByName(el, '附件包.zip').click();
    await waitFor(() => el.shadowRoot.querySelector('.owl-error'));
    expect(errors).toHaveLength(1);
    expect(errors[0].entry.id).toBe('3');
    expect(errors[0].error.message).toContain('failed to load IR');
    expect(el.shadowRoot.querySelector('.owl-error').textContent).toContain('HTTP 404');
    expect(el.shadowRoot.querySelector('button[part="back"]')).toBeTruthy();

    el.shadowRoot.querySelector('button[part="back"]').click();
    await waitFor(() => bodyText(el) === 'MAIL BODY');
    expect(el.shadowRoot.querySelector('.owl-error')).toBeNull();
  });

  it('renders the attachments panel without a toolbar and keeps the fallback back bar', async () => {
    const el = await openPreview('/mail/preview.json', manifest, { 'no-toolbar': '' });
    expect(el.shadowRoot.querySelector('[part="toolbar"]')).toBeNull();
    expect(el.shadowRoot.querySelector('[part="attachments"]')).toBeTruthy();
    expect(rows(el)).toHaveLength(4);

    rowByName(el, '报价单.pdf').click();
    await waitFor(() => el.shadowRoot.querySelector('iframe[part="original-pdf"]'));
    expect(el.shadowRoot.querySelector('[part="attachments"]')).toBeNull(); // the attachment has none of its own
    const back = el.shadowRoot.querySelector('.owl-entry-bar button[part="back"]');
    expect(back).toBeTruthy();
    back.click();
    await waitFor(() => bodyText(el) === 'MAIL BODY');
    expect(el.shadowRoot.querySelector('[part="toolbar"]')).toBeNull();
    expect(el.shadowRoot.querySelector('[part="attachments"]')).toBeTruthy();
  });

  it('renders recursively merged attachment groups as labeled sections', async () => {
    const el = create();
    el.setData({
      schema: 1,
      format: 'docx',
      source: { name: 'host.docx' },
      nodes: [
        { id: 0, type: 'group', parent: 0, group: { kind: 'root' }, children: [1, 2] },
        { id: 1, type: 'text', parent: 0, text: 'HOST BODY' },
        {
          id: 2, type: 'group', parent: 0, group: { kind: 'attachment', label: 'word/embeddings/embedded.xlsx' },
          children: [3],
        },
        { id: 3, type: 'text', parent: 2, text: 'EMBEDDED CELL' },
      ],
    });
    const groups = Array.from(el.shadowRoot.querySelectorAll('[part="attachment-group"]'));
    expect(groups).toHaveLength(1);
    expect(groups[0].querySelector('[part="attachment-label"]').textContent).toBe('word/embeddings/embedded.xlsx');
    expect(groups[0].textContent).toContain('EMBEDDED CELL');
    expect(el.shadowRoot.querySelector('[part="doc"]').textContent).toContain('HOST BODY');
  });
});
