import { describe, it, expect } from 'vitest';
import { partitionPages, resolveStyleRefs } from '../src/owl-view.js';

// ir builds a minimal IR document: nodes is a flat pool, root children are
// given as node objects.
function ir(children, { pages, nodes = [], root = 0 } = {}) {
  const pool = [{
    id: 0, type: 'group', parent: 0, group: { kind: 'root' },
    children: children.map((c) => c.id),
  }, ...nodes];
  return { schema: 1, root, nodes: pool, pages };
}

const text = (id, t, extra = {}) => ({ id, type: 'text', parent: 0, text: t, ...extra });
const group = (id, kind, label, childIds = [], extra = {}) => ({
  id, type: 'group', parent: 0, group: { kind, label }, children: childIds, ...extra,
});

describe('partitionPages', () => {
  it('flow-only documents yield one continuous page', () => {
    const doc = ir([text(1, 'a'), text(2, 'b')], { nodes: [text(1, 'a'), text(2, 'b')] });
    const pages = partitionPages(doc);
    expect(pages).toHaveLength(1);
    expect(pages[0].kind).toBe('flow');
    expect(pages[0].items).toEqual([1, 2]);
  });

  it('sheet groups become one page each with labels', () => {
    const s1 = group(1, 'sheet', 'Summary');
    const s2 = group(2, 'sheet', 'Detail');
    const doc = ir([s1, s2], { nodes: [s1, s2] });
    const pages = partitionPages(doc);
    expect(pages).toHaveLength(2);
    expect(pages[0]).toMatchObject({ kind: 'sheet', label: 'Summary', node: 1 });
    expect(pages[1]).toMatchObject({ kind: 'sheet', label: 'Detail', node: 2 });
  });

  it('slide pages carry canvas dims in document order', () => {
    const g1 = group(1, 'slide', 'slide-1');
    const g2 = group(2, 'slide', 'slide-2');
    const doc = ir([g1, g2], {
      nodes: [g1, g2],
      pages: [{ width: 960, height: 540 }, { width: 793, height: 446 }],
    });
    const pages = partitionPages(doc);
    expect(pages).toHaveLength(2);
    expect(pages[0].dims).toEqual({ width: 960, height: 540 });
    expect(pages[1].dims).toEqual({ width: 793, height: 446 });
  });

  it('non-body layers are skipped and flow buckets merge around groups', () => {
    const note = text(1, 'note', { layer: 'notes' });
    const lead = text(2, 'lead');
    const s1 = group(3, 'sheet', 'S');
    const tail = text(4, 'tail');
    const doc = ir([note, lead, s1, tail], { nodes: [note, lead, s1, tail] });
    const pages = partitionPages(doc);
    // a group closes the current flow bucket; content after it opens a new one
    expect(pages).toHaveLength(3);
    expect(pages[0]).toMatchObject({ kind: 'flow', items: [2] });
    expect(pages[1]).toMatchObject({ kind: 'sheet', node: 3 });
    expect(pages[2]).toMatchObject({ kind: 'flow', items: [4] });
  });
});

describe('resolveStyleRefs', () => {
  it('resolves cell refs to style and number format', () => {
    const doc = {
      styles: [{ style: { bold: true }, number_format: '#,##0.00' }],
      nodes: [{
        id: 0, type: 'group', children: [1],
      }, {
        id: 1, type: 'table',
        table: { rows: 1, cols: 2, cells: [[
          { text: 'a', style_ref: 0 },
          { text: 'b', style_ref: 0 },
        ]] },
      }],
    };
    resolveStyleRefs(doc);
    const cell = doc.nodes[1].table.cells[0][0];
    expect(cell.style).toEqual({ bold: true });
    expect(cell.number_format).toBe('#,##0.00');
    expect(cell.style_ref).toBeUndefined();
  });

  it('resolves node-level refs and walks nested tables', () => {
    const doc = {
      styles: [{ style: { align: 'center' } }, { number_format: '0%' }],
      nodes: [{
        id: 0, type: 'group', children: [1],
      }, {
        id: 1, type: 'table', style_ref: 0,
        table: { rows: 1, cols: 1, cells: [[
          { text: 'x', number_format: 'General', style_ref: 1, nested_tables: [{
            rows: 1, cols: 1, cells: [[{ text: 'y', style_ref: 0 }]],
          }] },
        ]] },
      }],
    };
    resolveStyleRefs(doc);
    expect(doc.nodes[1].style).toEqual({ align: 'center' });
    const outer = doc.nodes[1].table.cells[0][0];
    expect(outer.number_format).toBe('General'); // inline wins, dictionary style applied
    expect(outer.style).toBeUndefined();
    expect(outer.nested_tables[0].cells[0][0].style).toEqual({ align: 'center' });
  });

  it('keeps an existing inline number format over the record one', () => {
    const doc = {
      styles: [{ number_format: '0%' }],
      nodes: [{ id: 0, type: 'group', children: [1] }, {
        id: 1, type: 'table',
        table: { rows: 1, cols: 1, cells: [[{ text: 'a', number_format: '0.00', style_ref: 0 }]] },
      }],
    };
    resolveStyleRefs(doc);
    expect(doc.nodes[1].table.cells[0][0].number_format).toBe('0.00');
  });

  it('is idempotent and tolerant of out-of-range refs', () => {
    const doc = {
      styles: [{ style: { bold: true } }],
      nodes: [{ id: 0, type: 'group', children: [1] }, {
        id: 1, type: 'table',
        table: { rows: 1, cols: 1, cells: [[{ text: 'a', style_ref: 7 }]] },
      }],
    };
    resolveStyleRefs(doc);
    resolveStyleRefs(doc); // second run is a no-op
    expect(doc.nodes[1].table.cells[0][0].style).toBeUndefined();
    expect(doc.nodes[1].table.cells[0][0].style_ref).toBeUndefined();
  });

  it('documents without a dictionary pass through untouched', () => {
    const doc = { nodes: [{ id: 0, type: 'group', children: [] }] };
    const before = JSON.stringify(doc);
    resolveStyleRefs(doc);
    expect(JSON.stringify(doc)).toBe(before);
  });
});
