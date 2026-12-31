import { describe, it, expect } from 'vitest';
import { resolveArchiveManifest, buildArchiveTree } from '../src/owl-view.js';

const BASE = 'https://example.test/files/archive.json';

describe('resolveArchiveManifest', () => {
  it('normalizes entries, IDs, formats, sizes and status flags', () => {
    const resolved = resolveArchiveManifest({
      kind: 'owl-archive-manifest',
      schema: 1,
      name: '项目资料.zip',
      format: 'zip',
      entries: [
        {
          id: 'a', path: '合同文件/采购合同.pdf', size: 1280000,
          compressed_size: 512000, modified: '2026-12-30 09:00:00',
          format: 'PDF', ir: 'entries/a/ir.json', original: 'entries/a/original',
        },
        { id: 'b', path: '空目录/', is_dir: true, modified: '2026-12-29 08:00:00' },
        { id: 'c', path: '损坏/坏文件.docx', status: 'corrupt', error: 'unexpected end of file' },
        { id: 'd', path: 'evil.txt', ir: 'javascript:alert(1)', original: 'data:text/html,<script>alert(1)</script>' },
        { path: 'no-id.txt', mime: 'text/plain' },
        { id: 0, path: 'zero.bin' },
      ],
    }, BASE);
    expect(resolved).toMatchObject({ kind: 'owl-archive-manifest', schema: 1, name: '项目资料.zip', format: 'zip' });
    expect(resolved.entries).toHaveLength(6);

    const [a, b, c, d, e, zero] = resolved.entries;
    expect(a).toMatchObject({
      id: 'a', path: '合同文件/采购合同.pdf', isDir: false,
      size: 1280000, compressedSize: 512000, modified: '2026-12-30 09:00:00',
      format: 'pdf', ir: 'https://example.test/files/entries/a/ir.json',
      original: 'https://example.test/files/entries/a/original',
    });
    expect(b).toMatchObject({ id: 'b', isDir: true, modified: '2026-12-29 08:00:00' });
    expect(c).toMatchObject({ id: 'c', status: 'corrupt', error: 'unexpected end of file', format: 'docx' });
    expect(d).toMatchObject({ id: 'd', ir: '', original: '', format: 'txt' });
    expect(e).toMatchObject({ id: '5', format: 'txt' });
    expect(zero).toMatchObject({ id: '0', format: 'bin' });
  });

  it('accepts the early-draft camelCase/preview aliases', () => {
    const resolved = resolveArchiveManifest({
      kind: 'owl-archive-manifest',
      entries: [
        {
          id: '1', path: 'dir/a.pdf', isDir: false,
          compressedSize: 4096, preview: 'entries/1/ir.json', original: 'entries/1/original',
        },
        { id: '2', path: 'empty/', isDir: true },
      ],
    }, BASE);
    const [a, b] = resolved.entries;
    expect(a).toMatchObject({
      compressedSize: 4096,
      ir: 'https://example.test/files/entries/1/ir.json',
      original: 'https://example.test/files/entries/1/original',
    });
    expect(b.isDir).toBe(true);
  });

  it('marks encrypted entries from the explicit flag or status', () => {
    const resolved = resolveArchiveManifest({
      kind: 'owl-archive-manifest',
      entries: [
        { id: '1', path: 'a.pdf', encrypted: true },
        { id: '2', path: 'b.pdf', status: 'encrypted' },
      ],
    }, BASE);
    expect(resolved.entries[0].encrypted).toBe(true);
    expect(resolved.entries[1].encrypted).toBe(true);
  });

  it('ignores non-archive manifests and tolerates missing fields', () => {
    expect(resolveArchiveManifest({ kind: 'owl-slice-manifest' }, BASE)).toBeNull();
    expect(resolveArchiveManifest(null, BASE)).toBeNull();
    const empty = resolveArchiveManifest({ kind: 'owl-archive-manifest', name: 'empty.zip' }, BASE);
    expect(empty.entries).toEqual([]);
    expect(empty.format).toBe('zip');
  });
});

describe('buildArchiveTree', () => {
  const entry = (id, path, isDir = false) => ({ id, path, isDir });

  it('groups directories first, creates implicit parents and preserves explicit empty folders', () => {
    const tree = buildArchiveTree([
      entry('1', 'b.txt'),
      entry('2', 'dir/inside.md'),
      entry('3', 'empty/', true),
      entry('4', 'a/z.txt'),
      entry('5', 'deep/nested/file.bin'),
    ]);
    expect(tree.dirs.map((d) => d.name)).toEqual(['dir', 'empty', 'a', 'deep']);
    expect(tree.files.map((f) => f.name)).toEqual(['b.txt']);
    const dir = tree.dirs.find((d) => d.name === 'dir');
    expect(dir.explicit).toBe(false);
    expect(dir.files.map((f) => f.name)).toEqual(['inside.md']);
    const empty = tree.dirs.find((d) => d.name === 'empty');
    expect(empty.explicit).toBe(true);
    expect(empty.entry.id).toBe('3');
    const deep = tree.dirs.find((d) => d.name === 'deep');
    expect(deep.dirs.map((d) => d.name)).toEqual(['nested']);
    expect(deep.dirs[0].files.map((f) => f.name)).toEqual(['file.bin']);
  });

  it('keeps duplicate file names as distinct nodes with their entry identities', () => {
    const tree = buildArchiveTree([
      entry('10', 'a/dup.txt'),
      entry('11', 'a/dup.txt'),
      entry('12', 'a'),
    ]);
    const dir = tree.dirs.find((d) => d.name === 'a');
    expect(dir.files.map((f) => f.name)).toEqual(['dup.txt', 'dup.txt']);
    expect(dir.files.map((f) => f.entry.id)).toEqual(['10', '11']);
  });

  it('normalizes separators and leading dots/slashes without path-key merging files', () => {
    const tree = buildArchiveTree([
      entry('1', 'win\\sub\\file.txt'),
      entry('2', '/leading/slash.txt'),
      entry('3', './dot/./file.txt'),
      entry('4', ''),
    ]);
    expect(tree.dirs.map((d) => d.name)).toEqual(['win', 'leading', 'dot']);
    expect(tree.dirs.find((d) => d.name === 'win').dirs.map((d) => d.name)).toEqual(['sub']);
    expect(tree.dirs.find((d) => d.name === 'dot').files.map((f) => f.name)).toEqual(['file.txt']);
    expect(tree.files).toEqual([]);
  });
});
