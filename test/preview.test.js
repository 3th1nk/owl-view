import { describe, it, expect } from 'vitest';
import { resolvePreviewPlan, resolvePreviewManifest, decodeText } from '../src/owl-view.js';

describe('resolvePreviewPlan: automatic mode selection', () => {
  it('prefers the browser-native original for PDF, images and plain text', () => {
    const pdf = resolvePreviewPlan({ format: 'pdf', hasOriginal: true, hasIR: true });
    expect(pdf).toMatchObject({
      format: 'pdf', originalKind: 'pdf', mode: 'original',
      modes: ['original', 'ir'],
      labels: { original: 'Original', ir: 'Reading' },
      error: null,
    });
    expect(resolvePreviewPlan({ format: 'png', hasOriginal: true, hasIR: true })).toMatchObject({
      mode: 'original', labels: { original: 'Original', ir: 'Text' },
    });
    expect(resolvePreviewPlan({ format: 'txt', hasOriginal: true, hasIR: true })).toMatchObject({
      mode: 'original', labels: { original: 'Original', ir: 'Reading' },
    });
  });

  it('prefers IR content for Markdown, HTML and CSV when available, falling back to source text', () => {
    expect(resolvePreviewPlan({ format: 'md', hasOriginal: true, hasIR: true })).toMatchObject({
      mode: 'ir', labels: { original: 'Source', ir: 'Preview' },
    });
    expect(resolvePreviewPlan({ format: 'md', hasOriginal: true, hasIR: false })).toMatchObject({
      mode: 'original', error: null,
    });
    expect(resolvePreviewPlan({ format: 'html', hasOriginal: true, hasIR: true })).toMatchObject({
      mode: 'ir', labels: { original: 'Source', ir: 'Content' },
    });
    expect(resolvePreviewPlan({ format: 'html', hasOriginal: true, hasIR: false })).toMatchObject({
      mode: 'original', error: null,
    });
    expect(resolvePreviewPlan({ format: 'csv', hasOriginal: true, hasIR: true })).toMatchObject({
      mode: 'ir', labels: { original: 'Source', ir: 'Table' },
    });
    expect(resolvePreviewPlan({ format: 'csv', hasOriginal: true, hasIR: false })).toMatchObject({
      mode: 'original', error: null,
    });
  });

  it('office formats only support content; a raw office source asks for IR', () => {
    expect(resolvePreviewPlan({ format: 'docx', hasOriginal: true, hasIR: true })).toMatchObject({
      mode: 'ir', modes: ['ir'], originalKind: null,
    });
    const raw = resolvePreviewPlan({ format: 'docx', hasOriginal: true, hasIR: false });
    expect(raw.mode).toBeNull();
    expect(raw.error).toContain('no IR preview source for DOCX');
  });

  it('infers the format from mime or name when format is omitted', () => {
    expect(resolvePreviewPlan({ mime: 'application/pdf', hasOriginal: true }).format).toBe('pdf');
    expect(resolvePreviewPlan({ name: 'Invoice.PNG', hasOriginal: true }).format).toBe('png');
    expect(resolvePreviewPlan({ name: 'notes.md', hasOriginal: true, hasIR: true }).format).toBe('md');
    expect(resolvePreviewPlan({ format: 'MD', hasOriginal: true, hasIR: true }).format).toBe('md');
    expect(resolvePreviewPlan({ format: 'text', hasOriginal: true }).format).toBe('txt');
  });
});

describe('resolvePreviewPlan: explicit modes and errors', () => {
  it('honors explicit original/content requests when the source exists', () => {
    expect(resolvePreviewPlan({ format: 'pdf', mode: 'ir', hasOriginal: true, hasIR: true }).mode).toBe('ir');
    expect(resolvePreviewPlan({ format: 'md', mode: 'original', hasOriginal: true, hasIR: true }).mode).toBe('original');
  });

  it('reports unavailable original previews with available alternatives', () => {
    const docx = resolvePreviewPlan({ format: 'docx', mode: 'original', hasOriginal: true, hasIR: true });
    expect(docx.mode).toBeNull();
    expect(docx.error).toContain('original preview is not supported for DOCX');
    expect(docx.error).toContain('IR preview is available');

    const noSource = resolvePreviewPlan({ format: 'pdf', mode: 'original', hasOriginal: false, hasIR: true });
    expect(noSource.mode).toBeNull();
    expect(noSource.error).toContain('no original source was provided');
    expect(noSource.error).toContain('IR preview is available');
  });

  it('reports unavailable IR previews instead of substituting the original', () => {
    const pdf = resolvePreviewPlan({ format: 'pdf', mode: 'ir', hasOriginal: true, hasIR: false });
    expect(pdf.mode).toBeNull();
    expect(pdf.error).toContain('IR preview is unavailable for PDF');
    expect(pdf.error).toContain('no IR source was provided');
    expect(pdf.error).toContain('original preview is available');

    const md = resolvePreviewPlan({ format: 'md', mode: 'ir', hasOriginal: true, hasIR: false });
    expect(md.mode).toBeNull();
    expect(md.error).toContain('no IR source was provided');
  });

  it('rejects unknown modes and documents with no sources', () => {
    const unknown = resolvePreviewPlan({ format: 'pdf', mode: 'raw', hasOriginal: true });
    expect(unknown.mode).toBeNull();
    expect(unknown.error).toContain('unknown mode "raw"');

    const legacy = resolvePreviewPlan({ format: 'pdf', mode: 'content', hasOriginal: true, hasIR: true });
    expect(legacy.mode).toBeNull();
    expect(legacy.error).toContain('unknown mode "content"');
    expect(legacy.error).toContain('auto, original, or ir');

    const none = resolvePreviewPlan({ format: 'pdf' });
    expect(none.mode).toBeNull();
    expect(none.error).toContain('no preview source is available for PDF');
  });
});

describe('resolvePreviewManifest', () => {
  it('resolves relative source URLs and derives the format', () => {
    const resolved = resolvePreviewManifest({
      kind: 'owl-preview-manifest',
      schema: 1,
      name: '采购合同.pdf',
      mime: 'application/pdf',
      size: 1837200,
      original: 'files/123/original',
      ir: 'files/123/ir.json',
    }, 'https://example.test/app/manifests/123.json');
    expect(resolved).toMatchObject({
      name: '采购合同.pdf',
      format: 'pdf',
      mime: 'application/pdf',
      size: 1837200,
      original: 'https://example.test/app/manifests/files/123/original',
      ir: 'https://example.test/app/manifests/files/123/ir.json',
    });
  });

  it('falls back to mime and name for the format and ignores other kinds', () => {
    expect(resolvePreviewManifest({ kind: 'owl-preview-manifest', mime: 'text/markdown' }, 'https://x.test/')).toMatchObject({ format: 'md' });
    expect(resolvePreviewManifest({ kind: 'owl-preview-manifest', name: 'a.xlsx' }, 'https://x.test/')).toMatchObject({ format: 'xlsx' });
    expect(resolvePreviewManifest({ kind: 'owl-preview-manifest', original: '/files/1/contract.pdf?v=2' }, 'https://x.test/')).toMatchObject({ format: 'pdf' });
    expect(resolvePreviewManifest({ kind: 'owl-slice-manifest' }, 'https://x.test/')).toBeNull();
    expect(resolvePreviewManifest(null, 'https://x.test/')).toBeNull();
  });

  it('drops non-web source schemes instead of passing them to iframe/img/fetch', () => {
    const resolved = resolvePreviewManifest({
      kind: 'owl-preview-manifest', format: 'pdf',
      original: 'javascript:alert(1)',
      ir: 'data:text/html,<script>alert(1)</script>',
    }, 'https://x.test/');
    expect(resolved.original).toBe('');
    expect(resolved.ir).toBe('');
  });
});

describe('owl-preview-manifest attachments', () => {
  it('normalizes attachment entries with the archive entry rules (name alias, relative URLs, ids)', () => {
    const resolved = resolvePreviewManifest({
      kind: 'owl-preview-manifest', schema: 1, name: '季度邮件.eml', format: 'eml',
      ir: 'body.json',
      attachments: [
        {
          id: 1, name: '报价单.pdf', size: 2048, modified: '2026-12-30 09:00:00', mime: 'application/pdf',
          original: 'attachments/1/raw', ir: 'attachments/1/ir.json',
        },
        { id: 2, path: 'data/表格.xlsx', preview: 'attachments/2/ir.json' },
        { name: '机密.txt', status: 'encrypted' },
        null,
      ],
    }, 'https://x.test/mail/preview.json');
    expect(resolved.attachments).toHaveLength(3);
    expect(resolved.attachments[0]).toMatchObject({
      id: '1', path: '报价单.pdf', format: 'pdf', size: 2048, modified: '2026-12-30 09:00:00',
      mime: 'application/pdf', encrypted: false, status: '',
      original: 'https://x.test/mail/attachments/1/raw', ir: 'https://x.test/mail/attachments/1/ir.json',
    });
    // path wins over name; the early-draft `preview` alias feeds `ir`
    expect(resolved.attachments[1]).toMatchObject({
      id: '2', path: 'data/表格.xlsx', format: 'xlsx',
      original: '', ir: 'https://x.test/mail/attachments/2/ir.json',
    });
    expect(resolved.attachments[2]).toMatchObject({
      id: '3', path: '机密.txt', format: 'txt', encrypted: true, status: 'encrypted', ir: '', original: '',
    });
  });

  it('drops non-web attachment schemes and defaults to an empty list', () => {
    const resolved = resolvePreviewManifest({
      kind: 'owl-preview-manifest', format: 'eml',
      attachments: [{ id: 'a', name: 'x.html', ir: 'javascript:alert(1)', original: 'data:text/html,hi' }],
    }, 'https://x.test/p.json');
    expect(resolved.attachments[0].ir).toBe('');
    expect(resolved.attachments[0].original).toBe('');
    expect(resolvePreviewManifest({ kind: 'owl-preview-manifest', format: 'eml' }, 'https://x.test/p.json').attachments)
      .toEqual([]);
  });
});

describe('resolvePreviewPlan: archives', () => {
  it('previews archives as their file listing and maps archive MIME types', () => {
    expect(resolvePreviewPlan({ format: 'zip', hasIR: true })).toMatchObject({
      category: 'archive', mode: 'ir', originalKind: null, labels: { original: 'Original', ir: 'Files' },
    });
    expect(resolvePreviewPlan({ mime: 'application/x-tar', hasIR: true })).toMatchObject({ format: 'tar', category: 'archive' });
    expect(resolvePreviewPlan({ mime: 'application/x-7z-compressed', hasIR: true }).format).toBe('7z');
    // A raw archive has no browser preview: only the listing (ir) mode exists.
    expect(resolvePreviewPlan({ format: 'zip', hasOriginal: true, hasIR: true }).modes).toEqual(['ir']);
  });
});

describe('decodeText', () => {
  it('strips a UTF-8 BOM and decodes UTF-16 with a BOM', () => {
    expect(decodeText(new Uint8Array([0xEF, 0xBB, 0xBF, 0x68, 0x69]))).toBe('hi');
    expect(decodeText(new Uint8Array([0xFF, 0xFE, 0x68, 0x00, 0x69, 0x00]))).toBe('hi');
    expect(decodeText(new Uint8Array([0xFE, 0xFF, 0x00, 0x68, 0x00, 0x69]))).toBe('hi');
  });

  it('honors a charset hint or Content-Type charset before sniffing', () => {
    const gbk = new Uint8Array([0xD6, 0xD0, 0xCE, 0xC4]); // 中文 in GBK
    expect(decodeText(gbk, 'text/plain; charset=gbk')).toBe('中文');
    expect(decodeText(gbk, '', 'gb18030')).toBe('中文');
  });

  it('falls back to GB18030 when UTF-8 is invalid and keeps plain UTF-8 otherwise', () => {
    expect(decodeText(new Uint8Array([0xD6, 0xD0]))).toBe('中');
    expect(decodeText(new TextEncoder().encode('hello 世界'))).toBe('hello 世界');
  });
});
