// IR rendering: renderIR, page partitioning, sheet recalculation and the
// preview chrome builders (toolbar, pager/tabs, media resolution).

import { evalFormula, formatWithPattern, parseNumericText, columnLabel } from './formula.js';
import { stringsFor } from './i18n.js';

const SUPPORTED_SCHEMA = 1;

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];

// safeColor passes only the IR contract's color forms (#RGB/#RRGGBB/#RRGGBBAA);
// anything else is dropped rather than reaching cssText (CSS injection guard:
// a crafted "color" could smuggle url(...) exfiltration or layout overrides).
function safeColor(v) {
  return typeof v === 'string' && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v) ? v : '';
}

// safeURL passes only web/mail link targets; mammoth's README names unfiltered
// javascript: targets as a real risk, so the filter here is explicit.
function safeURL(v) {
  if (typeof v !== 'string') return '';
  if (/^(https?:|mailto:)/i.test(v)) return v;
  return '';
}

// styleCSS maps IR Style fields to inline CSS (unknown fields are ignored).
function styleCSS(s) {
  const css = [];
  if (s.font_name) css.push(`font-family: '${String(s.font_name).replace(/['\\]/g, '')}'`);
  if (s.font_size) css.push(`font-size: ${Number(s.font_size) || 0}pt`);
  if (s.bold) css.push('font-weight: bold');
  if (s.italic) css.push('font-style: italic');
  if (s.underline) css.push('text-decoration: underline');
  if (s.strike) css.push('text-decoration: line-through');
  const color = safeColor(s.color);
  if (color) css.push(`color: ${color}`);
  const highlight = safeColor(s.highlight);
  if (highlight) css.push(`background: ${highlight}`);
  const align = cssAlign(s.align);
  if (align) css.push(`text-align: ${align}`);
  return css.join('; ');
}

function cssAlign(align) {
  switch (align) {
    case 'left': case 'start': return 'left';
    case 'center': return 'center';
    case 'right': case 'end': return 'right';
    case 'justify': return 'justify';
    default: return '';
  }
}

// appendLinkedText writes text into el, wrapped in the first safe link when
// the node carries one; remaining safe links are appended as a muted list
// (IR links are node-level targets without span positions, so a paragraph
// with one link is wrapped whole rather than split mid-run). Newlines in the
// text become <br> — joined-paragraph nodes (PPTX text boxes) keep their
// line structure instead of collapsing to spaces under HTML whitespace rules.
function appendLinkedText(el, text, links) {
  const safe = (links || []).map((l) => safeURL(l)).filter(Boolean);
  if (text) {
    let target = el;
    if (safe.length) {
      const a = el.ownerDocument.createElement('a');
      a.href = safe[0];
      a.rel = 'noopener noreferrer';
      el.appendChild(a);
      target = a;
    }
    const lines = String(text).split('\n');
    lines.forEach((line, i) => {
      if (i > 0) target.appendChild(el.ownerDocument.createElement('br'));
      if (line) target.appendChild(el.ownerDocument.createTextNode(line));
    });
  }
  if (safe.length > 1) {
    const more = el.ownerDocument.createElement('div');
    more.className = 'owl-extra-links';
    safe.slice(1).forEach((href, i) => {
      if (i > 0) more.appendChild(el.ownerDocument.createTextNode(' '));
      const a = more.ownerDocument.createElement('a');
      a.href = href;
      a.rel = 'noopener noreferrer';
      a.textContent = `[${i + 2}]`;
      more.appendChild(a);
    });
    el.appendChild(more);
  }
}

// ---------------------------------------------------------------------------
// IR rendering
// ---------------------------------------------------------------------------

// renderIR renders an owl IR document into container and returns it.
// opts.base resolves relative media refs (defaults to location.href).
//
// The preview chrome (toolbar with format badge / document name / zoom /
// fullscreen, slide pager or worksheet tabs, keyboard and Ctrl+wheel
// navigation) is built here, so a business layer can present the element
// as-is — e.g. inside a dialog — without adding its own controls.
function renderIR(ir, container, opts = {}) {
  const doc = container.ownerDocument;
  const s = opts.strings || stringsFor(opts.lang);
  container.innerHTML = '';
  if (!ir || !Array.isArray(ir.nodes)) {
    const err = doc.createElement('div');
    err.className = 'owl-error';
    err.setAttribute('part', 'error');
    err.textContent = s.notIRDocument;
    container.appendChild(err);
    return container;
  }
  if (ir.schema > SUPPORTED_SCHEMA) {
    const warn = doc.createElement('div');
    warn.className = 'owl-schema-warn';
    warn.setAttribute('part', 'schema-warn');
    warn.textContent = s.schemaWarning(SUPPORTED_SCHEMA, ir.schema);
    container.appendChild(warn);
  }
  resolveStyleRefs(ir);
  const ctx = { doc: ir, base: opts.base || (typeof location !== 'undefined' ? location.href : ''), d: container.ownerDocument };
  const pages = partitionPages(ir);
  const paged = pages.some((p) => p.kind !== 'flow');
  // The stage wraps the scrollable content area so chrome overlays (the mode
  // switch) stay pinned to its top-right corner instead of scrolling away.
  const stage = doc.createElement('div');
  stage.className = 'owl-stage';
  const area = doc.createElement('div');
  area.className = 'owl-page-area';
  stage.appendChild(area);
  container.appendChild(stage);
  const pageEls = [];
  for (const page of pages) {
    const el = renderPage(ir, page, area, ctx);
    pageEls.push({ el, page });
  }
  // Every document renders inside a fixed-height viewport: chrome pinned,
  // content scrolling within — flow documents scroll continuously (no pager).
  container.classList.add('owl-paged');
  if (paged) {
    container.tabIndex = 0; // keyboard navigation target
    buildNav(ir, container, pages, pageEls, doc, s);
  }
  if (!opts.noToolbar) {
    buildToolbar(ir, container, doc, { ...opts, strings: opts.strings || s });
  }
  return container;
}

// documentName extracts a display name from the IR source (last path
// segment; percent-decoded for URL-ish names).
function documentName(ir) {
  const raw = ir && (typeof ir.name === 'string' ? ir.name : ir.source && ir.source.name);
  if (typeof raw !== 'string' || raw === '') return '';
  const tail = raw.split(/[\\/]/).pop();
  try {
    return decodeURIComponent(tail);
  } catch {
    return tail;
  }
}

// modeSwitchIcon returns the source/rendered icon of one preview-mode button:
// code brackets for the raw original/source mode, an eye for the rendered
// owl IR mode. Format-specific labels live in the button's title/aria-label.
function modeSwitchIcon(doc, mode) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('aria-hidden', 'true');
  const add = (tag, attrs) => {
    const el = doc.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.appendChild(el);
  };
  if (mode === 'ir') {
    add('path', {
      d: 'M1.5 8C3.2 5.2 5.4 4 8 4s4.8 1.2 6.5 4c-1.7 2.8-3.9 4-6.5 4S3.2 10.8 1.5 8z',
      fill: 'none', stroke: 'currentColor', 'stroke-width': '1.3', 'stroke-linejoin': 'round',
    });
    add('circle', { cx: '8', cy: '8', r: '1.9', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.3' });
  } else {
    add('path', {
      d: 'M5 4.5 1.5 8 5 11.5M11 4.5 14.5 8 11 11.5M9.3 3.2 6.7 12.8',
      fill: 'none', stroke: 'currentColor', 'stroke-width': '1.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    });
  }
  return svg;
}

// buildToolbar renders the preview toolbar: format badge, document name,
// zoom controls (slider + editable percent + reset, Ctrl+wheel over the
// content), a fullscreen toggle when the Fullscreen API is available, the
// mode switch (compact icon buttons at the right end) and an "actions" slot
// where the business layer can inject its own controls (dialog close button,
// download, ...). opts.hideName drops the document name; opts.noToolbar is
// handled by renderIR and skips the bar entirely.
function buildToolbar(ir, container, doc, opts = {}) {
  const s = opts.strings || stringsFor(opts.lang);
  const bar = doc.createElement('div');
  bar.className = 'owl-toolbar';
  bar.setAttribute('part', 'toolbar');
  if (opts.back) {
    const back = doc.createElement('button');
    back.type = 'button';
    back.className = 'owl-back';
    back.setAttribute('part', 'back');
    back.textContent = '←';
    back.setAttribute('aria-label', opts.back.label || s.back);
    if (opts.back.title) back.title = opts.back.title;
    back.addEventListener('click', () => {
      if (typeof opts.back.onClick === 'function') opts.back.onClick();
    });
    bar.appendChild(back);
  }
  const rawFormat = (opts.format != null && opts.format !== '')
    ? opts.format
    : (ir && typeof ir.format === 'string' ? ir.format : '');
  const format = typeof rawFormat === 'string' ? rawFormat.toUpperCase() : '';
  if (format) {
    const badge = doc.createElement('span');
    badge.className = 'owl-badge';
    badge.setAttribute('part', 'badge');
    badge.textContent = format;
    bar.appendChild(badge);
  }
  const name = opts.hideName ? '' : (opts.name != null ? String(opts.name) : documentName(ir));
  if (name) {
    const nameEl = doc.createElement('span');
    nameEl.className = 'owl-doc-name';
    nameEl.setAttribute('part', 'doc-name');
    nameEl.textContent = name;
    nameEl.title = name;
    bar.appendChild(nameEl);
  }
  // Previous/next file within the listing an entry was opened from (the same
  // display order as the listing, search results included). It renders as a
  // joined stepper beside the document name so sibling-file navigation reads
  // clearly apart from the standalone back arrow at the far left.
  const nav = opts.back && opts.back.prevNext;
  if (nav && (nav.hasPrev || nav.hasNext)) {
    const group = doc.createElement('span');
    group.className = 'owl-nav-group';
    group.setAttribute('part', 'nav');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', s.browseFiles);
    for (const [part, label, enabled, hint, run] of [
      ['prev', '‹', nav.hasPrev, nav.prevName, nav.onPrev],
      ['next', '›', nav.hasNext, nav.nextName, nav.onNext],
    ]) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'owl-nav-btn';
      btn.setAttribute('part', part);
      btn.textContent = label;
      btn.setAttribute('aria-label', part === 'prev' ? s.previousFile : s.nextFile);
      btn.title = hint || '';
      btn.disabled = !enabled;
      btn.addEventListener('click', () => {
        if (typeof run === 'function') run();
      });
      group.appendChild(btn);
    }
    bar.appendChild(group);
  }
  const space = doc.createElement('span');
  space.className = 'owl-toolbar-space';
  bar.appendChild(space);

  // Zoom: a slider for dragging, an editable percent box for exact values,
  // and Ctrl+wheel over the content. Applied as CSS `zoom` (layout reflows).
  let zoom = 1;
  let applying = false;
  const slider = doc.createElement('input');
  slider.className = 'owl-zoom-slider';
  slider.setAttribute('part', 'zoom-slider');
  slider.type = 'range';
  slider.min = '40';
  slider.max = '300';
  slider.step = '5';
  slider.value = '100';
  slider.setAttribute('aria-label', s.zoom);
  slider.addEventListener('input', () => apply(Number(slider.value) / 100));
  const input = doc.createElement('input');
  input.className = 'owl-zoom-input';
  input.setAttribute('part', 'zoom-input');
  input.type = 'text';
  input.inputMode = 'decimal';
  input.value = '100%';
  input.setAttribute('aria-label', s.zoomPercent);
  const apply = (z) => {
    if (applying) return;
    applying = true;
    zoom = Math.max(0.4, Math.min(3, z));
    const pct = Math.round(zoom * 100);
    container.style.setProperty('--owl-zoom', String(zoom));
    slider.value = String(Math.round(pct / 5) * 5);
    input.value = `${pct}%`;
    container.dispatchEvent(new CustomEvent('owl-zoom', { detail: { zoom } }));
    applying = false;
  };
  const commitInput = () => {
    const parsed = parseNumericText(input.value);
    if (parsed === null) {
      input.value = `${Math.round(zoom * 100)}%`;
      return;
    }
    // "0.8" and "80" both read as 80%: values below 3 are treated as factors.
    const factor = parsed > 0 && parsed < 3 ? parsed : parsed / 100;
    apply(factor);
  };
  input.addEventListener('change', commitInput);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commitInput(); input.blur(); }
  });
  const reset = doc.createElement('button');
  reset.setAttribute('part', 'tool');
  reset.type = 'button';
  reset.title = s.resetZoom;
  reset.setAttribute('aria-label', s.resetZoom);
  const resetIcon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  resetIcon.setAttribute('viewBox', '0 0 24 24');
  resetIcon.setAttribute('width', '13');
  resetIcon.setAttribute('height', '13');
  resetIcon.setAttribute('aria-hidden', 'true');
  resetIcon.style.display = 'block';
  resetIcon.innerHTML = '<polyline points="1 4 1 10 7 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
  reset.appendChild(resetIcon);
  reset.addEventListener('click', () => apply(1));
  if (!opts.noZoom) bar.append(slider, input, reset);

  if (!opts.noZoom) {
    container.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      apply(zoom + (e.deltaY < 0 ? 0.05 : -0.05));
    }, { passive: false });
  }

  if (typeof container.requestFullscreen === 'function') {
    const fsIcon = (expanded) => {
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('width', '12');
      svg.setAttribute('height', '12');
      svg.setAttribute('aria-hidden', 'true');
      svg.style.display = 'block';
      svg.innerHTML = expanded
        ? '<path d="M5 1v4H1M11 1v4h4M5 15v-4H1M11 15v-4h4" fill="none" stroke="currentColor" stroke-width="1.6"/>'
        : '<path d="M1 5h4V1M15 5h-4V1M1 11h4v4M15 11h-4v4" fill="none" stroke="currentColor" stroke-width="1.6"/>';
      return svg;
    };
    const fs = doc.createElement('button');
    fs.setAttribute('part', 'tool');
    fs.type = 'button';
    fs.setAttribute('aria-label', s.toggleFullscreen);
    fs.appendChild(fsIcon(false));
    // :fullscreen matching is immune to fullscreenElement retargeting inside
    // shadow trees; exit whenever any fullscreen is active.
    const sync = () => {
      const active = container.matches(':fullscreen');
      fs.replaceChildren(fsIcon(active));
      fs.title = active ? s.exitFullscreen : s.fullscreen;
    };
    fs.addEventListener('click', () => {
      if (doc.fullscreenElement) {
        doc.exitFullscreen();
      } else {
        container.requestFullscreen().catch(() => {});
      }
    });
    doc.addEventListener('fullscreenchange', sync);
    sync();
    bar.appendChild(fs);
  }
  // Mode switch: compact icon buttons floating at the top-right corner of
  // the content area (over the stage, so they stay visible while content
  // scrolls), with the format-specific label carried by title/aria-label.
  // Keeping it out of the toolbar leaves the document name its full width.
  if (opts.modeSwitch && Array.isArray(opts.modeSwitch.modes) && opts.modeSwitch.modes.length > 1) {
    const group = doc.createElement('div');
    group.className = 'owl-mode-switch';
    group.setAttribute('part', 'mode');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', s.previewMode);
    for (const m of opts.modeSwitch.modes) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'owl-mode-btn';
      btn.setAttribute('part', 'mode-btn');
      btn.setAttribute('aria-pressed', m.id === opts.modeSwitch.current ? 'true' : 'false');
      btn.setAttribute('aria-label', m.label);
      btn.title = m.label;
      btn.appendChild(modeSwitchIcon(doc, m.id));
      btn.addEventListener('click', () => {
        if (typeof opts.modeSwitch.onSelect === 'function') opts.modeSwitch.onSelect(m.id);
      });
      group.appendChild(btn);
    }
    const stage = container.querySelector('.owl-stage');
    if (stage) stage.appendChild(group);
    else bar.appendChild(group);
  }
  // Business-layer extension point: light-DOM children with slot="actions"
  // are projected to the right end of the toolbar (dialog close, download...).
  const actionsSlot = doc.createElement('slot');
  actionsSlot.name = 'actions';
  actionsSlot.setAttribute('part', 'actions');
  bar.appendChild(actionsSlot);
  if (!opts.noZoom) apply(1);
  container.prepend(bar);
}

// buildNav wires page switching: slides get a ‹ n/N › pager, worksheets get
// Excel-style sheet tabs; both share keyboard navigation (arrows, PageUp/
// PageDown, Home/End on the focused container).
function buildNav(ir, container, pages, pageEls, doc, s = stringsFor()) {
  const sheetPages = pages.some((p) => p.kind === 'sheet');
  let current = 0;
  const setStatus = () => {
    if (!statusEl) return;
    statusEl.textContent = `${current + 1} / ${pageEls.length}`;
    prev.disabled = current === 0;
    next.disabled = current === pageEls.length - 1;
  };
  const show = (i) => {
    current = Math.max(0, Math.min(pageEls.length - 1, i));
    pageEls.forEach(({ el }, idx) => { el.hidden = idx !== current; });
    if (tabs) {
      Array.from(tabs.children).forEach((tab, idx) => {
        tab.setAttribute('aria-selected', idx === current ? 'true' : 'false');
      });
      if (tabs.children[current]) tabs.children[current].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    setStatus();
  };
  const goto = (delta) => show(current + delta);

  let prev = null;
  let next = null;
  let statusEl = null;
  let tabs = null;
  if (sheetPages) {
    const bar = doc.createElement('div');
    bar.className = 'owl-tabs';
    bar.setAttribute('part', 'tabs');
    bar.setAttribute('role', 'tablist');
    pages.forEach((page, idx) => {
      const tab = doc.createElement('button');
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('part', 'tab');
      tab.textContent = page.label || s.sheetFallback(idx + 1);
      tab.addEventListener('click', () => show(idx));
      bar.appendChild(tab);
    });
    container.appendChild(bar);
    tabs = bar;
  } else {
    const bar = doc.createElement('div');
    bar.className = 'owl-pager';
    bar.setAttribute('part', 'pager');
    prev = doc.createElement('button');
    prev.setAttribute('part', 'pager-btn');
    prev.type = 'button';
    prev.textContent = '‹';
    prev.setAttribute('aria-label', s.previousPage);
    statusEl = doc.createElement('span');
    statusEl.className = 'owl-pager-status';
    statusEl.setAttribute('part', 'pager-status');
    next = doc.createElement('button');
    next.setAttribute('part', 'pager-btn');
    next.type = 'button';
    next.textContent = '›';
    next.setAttribute('aria-label', s.nextPage);
    prev.addEventListener('click', () => goto(-1));
    next.addEventListener('click', () => goto(1));
    bar.append(prev, statusEl, next);
    container.appendChild(bar);
  }

  container.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case 'ArrowRight':
      case 'PageDown':
        goto(1); break;
      case 'ArrowLeft':
      case 'PageUp':
        goto(-1); break;
      case 'Home': show(0); break;
      case 'End': show(pageEls.length - 1); break;
      default: return;
    }
    e.preventDefault();
  });
  show(0);
}

// resolveStyleRefs materializes the wire-level styles dictionary: owl's
// MarshalJSON interns format records shared by 2+ sites into document-level
// `styles` and leaves a `style_ref` index at the site. Resolution mirrors
// owl's UnmarshalJSON — the site takes the record's style (and, for cells,
// number format when it has none inline) — and is idempotent, so re-renders
// (attribute changes, manifest revisits) are safe.
function resolveStyleRefs(ir) {
  const styles = ir.styles;
  if (!Array.isArray(styles) || styles.length === 0) return;
  const walkTable = (td) => {
    for (const row of td.cells || []) {
      for (const c of row) {
        if (c && c.style_ref != null) {
          const rec = styles[c.style_ref];
          if (rec) {
            if (rec.style) c.style = rec.style;
            if (!c.number_format) c.number_format = rec.number_format || '';
          }
          delete c.style_ref;
        }
        (c.nested_tables || []).forEach(walkTable);
      }
    }
  };
  for (const n of ir.nodes || []) {
    if (n.style_ref != null) {
      const rec = styles[n.style_ref];
      if (rec && rec.style) n.style = rec.style;
      delete n.style_ref;
    }
    if (n.table) walkTable(n.table);
  }
}

// partitionPages splits root children into pages: slide/sheet groups become
// one page each, everything else accumulates into flow buckets. Flow-only
// documents yield a single continuous page (the IR carries no page geometry
// for them).
function partitionPages(ir) {
  const root = ir.nodes[ir.root ?? 0];
  const children = (root && root.children) || [];
  const pages = [];
  let flow = null;
  let slideCount = 0;
  for (const child of children) {
    const n = ir.nodes[child];
    if (!n || (n.layer && n.layer !== 'body')) continue;
    const kind = n.type === 'group' && n.group ? n.group.kind : '';
    if (kind === 'slide' || kind === 'sheet') {
      flow = null;
      const page = { kind, node: child, label: n.group.label || '', items: null };
      if (kind === 'slide' && Array.isArray(ir.pages)) {
        page.dims = ir.pages[slideCount++] || null;
      }
      pages.push(page);
    } else {
      if (!flow) {
        flow = { kind: 'flow', node: null, label: '', items: [] };
        pages.push(flow);
      }
      flow.items.push(child);
    }
  }
  return pages;
}

function renderPage(ir, page, container, ctx) {
  const section = createPageShell(page, container, ctx.d);
  fillPage(ir, page, section, container, ctx);
  return section;
}

// createPageShell builds the page frame (section + zoomable body) and mounts
// it in the page area. Manifest mode calls it upfront for every entry so the
// chrome exists before any slice payload arrives; fillPage fills it later.
function createPageShell(page, container, d) {
  const section = d.createElement('section');
  section.className = `owl-page owl-page-${page.kind}`;
  const body = d.createElement('div');
  body.className = 'owl-page-body';
  section.appendChild(body);
  section.setAttribute('part', 'page');
  if (page.label) section.dataset.label = page.label;
  if (page.dims && page.dims.width > 0 && page.dims.height > 0) {
    section.style.aspectRatio = `${page.dims.width} / ${page.dims.height}`;
  }
  container.appendChild(section);
  return section;
}

// fillPage renders one page's content into its shell. `sizing` is the
// element whose box slide frames fit into (the page area).
function fillPage(ir, page, section, sizing, ctx) {
  const body = section.firstChild;
  if (page.kind === 'sheet') {
    ctx.inSheet = true;
    ctx.sheetData = { cells: [], formulas: [] };
  }
  if (page.kind === 'slide' && page.dims && page.dims.width > 0 && page.dims.height > 0) {
    ctx.canvas = { w: page.dims.width, h: page.dims.height };
    // Fit the slide frame to the viewport (contain): the larger dimension
    // fills exactly, the other centers — no dead band above the pager.
    // Layout px are divided by the active zoom, which multiplies back.
    const fitSlide = () => {
      const w = sizing.clientWidth - 2;
      const h = sizing.clientHeight - 2;
      const scale = Math.min(w / page.dims.width, h / page.dims.height);
      section.style.width = `${page.dims.width * scale}px`;
      section.style.height = `${page.dims.height * scale}px`;
      // 1em inside the canvas = 18pt of slide space, keeping text at its
      // real relative size (body text ~18pt, h1 2em ~36pt).
      section.style.fontSize = `${18 * scale}px`;
    };
    const ro = new ResizeObserver(fitSlide);
    ro.observe(sizing);
    fitSlide();
  }
  const ids = page.kind === 'flow' ? page.items : [page.node];
  for (const id of ids) {
    const node = ir.nodes[id];
    if (!node || (node.layer && node.layer !== 'body')) continue;
    renderNode(ir, node, body, ctx);
  }
  if (page.kind === 'sheet') {
    recalcSheet(section, ctx.sheetData);
    ctx.inSheet = false;
    ctx.sheetData = null;
  }
  ctx.canvas = null;
}


// renderChildren renders the body-layer children of node id into parent.
function renderChildren(doc, id, parent, ctx) {
  const n = doc.nodes[id];
  if (!n) return;
  for (const child of n.children || []) {
    const node = doc.nodes[child];
    if (!node || (node.layer && node.layer !== 'body')) continue;
    renderNode(doc, node, parent, ctx);
  }
}

// applyBlock sets text (with newlines as <br>, links wrapped) and block style.
function applyBlock(n, el, ctx) {
  appendLinkedText(el, n.text || '', n.links);
  if (n.style) el.style.cssText = styleCSS(n.style);
}

function renderNode(doc, n, parent, ctx) {
  const d = parent.ownerDocument;
  switch (n.type) {
    case 'group':
      renderGroup(doc, n, parent, ctx);
      return;
    case 'title':
    case 'section_header': {
      const level = Math.min(Math.max(n.level || 1, 1), 6);
      const h = d.createElement(`h${level}`);
      h.setAttribute('part', 'heading');
      applyBlock(n, h, ctx);
      parent.appendChild(h);
      renderChildren(doc, n.id, h, ctx);
      return;
    }
    case 'text':
    case 'list_item': {
      // Stray list items (outside a container) degrade to paragraphs.
      const p = d.createElement('p');
      p.setAttribute('part', 'paragraph');
      applyBlock(n, p, ctx);
      parent.appendChild(p);
      renderChildren(doc, n.id, p, ctx);
      return;
    }
    case 'table':
      parent.appendChild(renderTable(doc, n, ctx));
      renderChildren(doc, n.id, parent, ctx);
      return;
    case 'picture': {
      const img = d.createElement('img');
      img.setAttribute('part', 'image');
      const m = n.media && doc.media ? doc.media[n.media.index] : null;
      if (m && m.ref) img.src = resolveMedia(m.ref, ctx);
      if (n.media && n.media.desc) img.alt = n.media.desc;
      if (n.style) img.style.cssText = styleCSS(n.style);
      parent.appendChild(img);
      renderChildren(doc, n.id, parent, ctx);
      return;
    }
    case 'code': {
      const pre = d.createElement('pre');
      pre.setAttribute('part', 'code');
      const code = d.createElement('code');
      code.textContent = n.text || '';
      pre.appendChild(code);
      parent.appendChild(pre);
      renderChildren(doc, n.id, parent, ctx);
      return;
    }
    case 'formula': {
      const div = d.createElement('div');
      div.className = 'owl-formula';
      div.setAttribute('part', 'formula');
      if (n.text) div.setAttribute('data-latex', n.text);
      div.textContent = n.text || '';
      parent.appendChild(div);
      renderChildren(doc, n.id, parent, ctx);
      return;
    }
    default:
      // Unknown node type: recurse into children so nothing is silently lost.
      renderChildren(doc, n.id, parent, ctx);
  }
}

function renderGroup(doc, n, parent, ctx) {
  const d = parent.ownerDocument;
  const kind = n.group ? n.group.kind : '';
  if (kind === 'attachment') {
    // Recursively merged attachment (IR group kind "attachment"): label is the
    // source path chain; keep embedded content in a labeled block so it reads
    // as distinct from the host document body.
    const section = d.createElement('section');
    section.className = 'owl-attachment-group';
    section.setAttribute('part', 'attachment-group');
    if (n.group.label) {
      const head = d.createElement('div');
      head.className = 'owl-attachment-label';
      head.setAttribute('part', 'attachment-label');
      head.textContent = n.group.label;
      section.appendChild(head);
    }
    parent.appendChild(section);
    renderChildren(doc, n.id, section, ctx);
    return;
  }
  if (kind === 'list') {
    const ordered = n.attrs ? n.attrs['md.ordered'] === true : false;
    const list = d.createElement(ordered ? 'ol' : 'ul');
    list.setAttribute('part', 'list');
    if (n.style) list.style.cssText = styleCSS(n.style);
    parent.appendChild(list);
    for (const child of n.children || []) {
      const item = doc.nodes[child];
      if (!item) continue;
      const li = d.createElement('li');
      appendLinkedText(li, item.text || '', item.links);
      if (item.style) li.style.cssText = styleCSS(item.style);
      list.appendChild(li);
      // Nested blocks inside the item (tables, images, sub-lists).
      for (const gc of item.children || []) {
        const gn = doc.nodes[gc];
        if (gn) renderNode(doc, gn, li, ctx);
      }
    }
    return;
  }
  if (kind === 'sheet' || kind === 'slide') {
    // Worksheet / slide container: keep the label for styling, render children.
    const section = d.createElement('section');
    section.className = `owl-${kind}`;
    section.setAttribute('part', kind);
    section.dataset.label = n.group.label || '';
    if (n.style) section.style.cssText = styleCSS(n.style);
    parent.appendChild(section);
    // Slide canvas mode: when the slide page carries dims and every shape
    // has a provenance bounding box, position each shape at its slide
    // coordinates (percentages of the canvas). Shapes without boxes fall
    // back to the flow layout for the whole page.
    const isCanvasSlide = kind === 'slide' && ctx.canvas && (n.children || []).length > 0 &&
      (n.children || []).every((cid) => {
        const ch = doc.nodes[cid];
        const b = ch && ch.prov && ch.prov[0] && ch.prov[0].bbox;
        return b && typeof b.x0 === 'number' && typeof b.y0 === 'number' && typeof b.x1 === 'number';
      });
    if (isCanvasSlide) {
      section.classList.add('owl-canvas');
      for (const cid of n.children || []) {
        const ch = doc.nodes[cid];
        if (!ch || (ch.layer && ch.layer !== 'body')) continue;
        const b = ch.prov[0].bbox;
        const shape = d.createElement('div');
        shape.className = 'owl-shape';
        shape.style.left = `${(b.x0 / ctx.canvas.w) * 100}%`;
        shape.style.top = `${(b.y0 / ctx.canvas.h) * 100}%`;
        shape.style.width = `${((b.x1 - b.x0) / ctx.canvas.w) * 100}%`;
        shape.style.height = `${((b.y1 - b.y0) / ctx.canvas.h) * 100}%`;
        // Vertical text anchor (a:bodyPr, inherited from the layout/master).
        const anchor = ch.attrs && ch.attrs['pptx.anchor'];
        if (anchor === 'ctr' || anchor === 'b') {
          shape.dataset.anchor = anchor;
        }
        renderNode(doc, ch, shape, ctx);
        section.appendChild(shape);
      }
      return;
    }
    renderChildren(doc, n.id, section, ctx);
    return;
  }
  // root and other containers: transparent.
  renderChildren(doc, n.id, parent, ctx);
}

// renderTable projects TableData: header rows become thead/th, spans map to
// rowspan/colspan, cell styles apply inline and cell links render as anchors.
// The IR keeps cells covered by a span as zero-value placeholders behind the
// span owner; layout skips them like an HTML table would, so merged grids do
// not grow phantom columns/rows. Inside a worksheet page, tables whose cells
// carry source coordinates render as spreadsheet grids (column-letter and
// row-number rulers, numeric right-alignment) and feed the formula evaluator.
function renderTable(doc, n, ctx) {
  const d = ctx.d;
  const td = n.table || { rows: 0, cols: 0, cells: [] };
  const table = d.createElement('table');
  table.setAttribute('part', 'table');
  if (n.style) table.style.cssText = styleCSS(n.style);
  const rows = td.cells || [];
  let head = 0;
  const rowHeader = (row) => row.length > 0 && row.every((c) => c && (c.header || !c.text));
  while (head < rows.length && rowHeader(rows[head])) head++;

  // Layout pass: for each row, walk cells with a physical column cursor. A
  // zero-value cell is a covered placeholder when it stands inside the reach
  // of the row's last colspan, or on a column occupied by an earlier
  // rowspan; those are dropped. Everything else renders at the next free
  // column and reserves its span footprint.
  const occupied = new Set();
  const placeholderLike = (c) =>
    !c || (!c.text && !c.formula && !c.links && !c.style && !c.header && !c.attrs);
  const laidOut = rows.map((row, r) => {
    const out = [];
    let col = 0;
    let coverFrom = -1; // same-row colspan coverage window [coverFrom, coverTo]
    let coverTo = -1;
    for (const cell of row || []) {
      const cs = cell && cell.colspan > 1 ? cell.colspan : 1;
      const rs = cell && cell.rowspan > 1 ? cell.rowspan : 1;
      if (placeholderLike(cell)) {
        if (coverFrom <= coverTo) {
          coverFrom++; // stands for a column consumed by the row's last colspan
          continue;
        }
        if (occupied.has(`${r}:${col}`)) continue; // stands for a rowspan-covered column
      }
      while (occupied.has(`${r}:${col}`)) col++;
      for (let rr = r; rr < r + rs; rr++) {
        for (let cc = col; cc < col + cs; cc++) occupied.add(`${rr}:${cc}`);
      }
      out.push({ cell, rowspan: rs, colspan: cs, col, tableRow: r });
      if (cs > 1) {
        coverFrom = col + 1;
        coverTo = col + cs - 1;
      }
      col += cs;
    }
    return out;
  });

  // Grid mode: worksheet tables with source coordinates. Rows keep their own
  // sheet row number (readers drop empty rows, so table indices drift from
  // worksheet rows); rows without coordinates are dense leading rows where
  // table index + 1 is exact. Column letters derive from the smallest source
  // column, defaulting to A.
  let grid = null;
  if (ctx.inSheet) {
    let col0 = 1;
    let col0Known = false;
    for (const row of laidOut) {
      for (const item of row) {
        const c = item.cell;
        if (c && typeof c.column === 'number') {
          const candidate = c.column - item.col;
          if (!col0Known || candidate < col0) {
            col0 = candidate;
            col0Known = true;
          }
        }
      }
    }
    grid = { col0 };
    table.className = 'owl-grid';
    // Fixed layout: the narrow ruler column gets a width, the rest of the
    // columns share the remaining space equally (spreadsheet-like grid).
    const colgroup = d.createElement('colgroup');
    const ruler = d.createElement('col');
    ruler.className = 'owl-col-ruler';
    colgroup.appendChild(ruler);
    for (let i = 0; i < Math.max(td.cols, 1); i++) {
      colgroup.appendChild(d.createElement('col'));
    }
    table.appendChild(colgroup);
  }

  const numericText = (t) => typeof t === 'string' && /^-?\(?[¥$€£]?\s?[\d,.]+\)?%?$/.test(t.trim()) && /\d/.test(t);

  const sheet = ctx.inSheet ? ctx.sheetData : null;
  // buildRow renders one laid-out row; used for header and body rows alike so
  // the grid rulers (row numbers) appear on every row.
  const buildRow = (row, header) => {
    const tr = d.createElement('tr');
    // This row's worksheet number: the source row of its first coordinate
    // carrying cell, else table index + 1 (dense leading rows).
    let sheetRow = null;
    for (const item of row) {
      if (item.cell && typeof item.cell.row === 'number') {
        sheetRow = item.cell.row;
        break;
      }
    }
    if (sheetRow === null && row.length > 0 && row[0].cell) {
      sheetRow = row[0].tableRow + 1;
    }
    if (grid) {
      const ruler = d.createElement('th');
      ruler.className = 'owl-rownum';
      ruler.scope = 'row';
      ruler.textContent = String(sheetRow ?? 1);
      tr.appendChild(ruler);
    }
    for (const { cell, rowspan, colspan, col, tableRow } of row) {
      const tag = header || (cell && cell.header) ? 'th' : 'td';
      const el = d.createElement(tag);
      if (rowspan > 1) el.setAttribute('rowspan', rowspan);
      if (colspan > 1) el.setAttribute('colspan', colspan);
      if (cell) {
        if (cell.style) el.style.cssText = styleCSS(cell.style);
        if (cell.text) {
          appendLinkedText(el, cell.text, cell.links);
          if (grid && !(cell.style && cell.style.align) && numericText(cell.text)) el.classList.add('owl-num');
        } else if (cell.formula) {
          const absRow = grid ? (cell.row ?? sheetRow ?? 1) : null;
          const absCol = grid ? (cell.column ?? grid.col0 + col) : null;
          addFormulaCell(el, cell, absCol, absRow, sheet);
        } else {
          appendLinkedText(el, '', cell.links);
        }
      }
      if (grid) {
        const absRow = (cell && typeof cell.row === 'number' ? cell.row : sheetRow) ?? 1;
        const absCol = (cell && typeof cell.column === 'number' ? cell.column : grid.col0 + col);
        sheet.cells.push({
          key: `${absRow},${absCol}`,
          num: cellValueNumber(cell),
          text: cell && cell.text ? cell.text : '',
          blank: !cell || (!cell.text && !cell.formula),
        });
      }
      tr.appendChild(el);
    }
    return tr;
  };

  // Grid ruler row (column letters) merges into the same thead as the table's
  // header rows (HTML allows only one thead).
  const gridHead = grid ? d.createElement('thead') : null;
  if (grid) {
    const rulerRow = d.createElement('tr');
    rulerRow.className = 'owl-grid-head';
    const corner = d.createElement('th');
    corner.setAttribute('aria-hidden', 'true');
    rulerRow.appendChild(corner);
    for (let i = 0; i < Math.max(td.cols, 1); i++) {
      const th = d.createElement('th');
      th.scope = 'col';
      th.textContent = columnLabel(grid.col0 + i);
      rulerRow.appendChild(th);
    }
    gridHead.appendChild(rulerRow);
    for (let r = 0; r < head; r++) {
      gridHead.appendChild(buildRow(laidOut[r], true));
    }
    table.appendChild(gridHead);
  } else if (head > 0) {
    const thead = d.createElement('thead');
    for (let r = 0; r < head; r++) {
      thead.appendChild(buildRow(laidOut[r], true));
    }
    table.appendChild(thead);
  }
  if (laidOut.length > head) {
    const tbody = d.createElement('tbody');
    for (let r = head; r < laidOut.length; r++) {
      tbody.appendChild(buildRow(laidOut[r], false));
    }
    table.appendChild(tbody);
  }
  return table;
}

// addFormulaCell writes the formula preview into a cell and registers it for
// the sheet's recalculation pass (grid mode); outside grids the formula text
// stays as the preview.
function addFormulaCell(el, cell, absCol, absRow, sheet) {
  const f = el.ownerDocument.createElement('span');
  f.className = 'owl-formula-cell';
  f.setAttribute('part', 'formula');
  f.textContent = `=${cell.formula}`;
  el.appendChild(f);
  if (sheet && absCol !== null && absRow !== null) {
    sheet.formulas.push({ el, formula: cell.formula, fmt: cell.number_format || '', key: `${absRow},${absCol}` });
  }
}

// cellValueNumber extracts the numeric value of a cell for the evaluator:
// the IR raw value first, then a tolerant parse of the formatted text.
function cellValueNumber(cell) {
  if (!cell) return null;
  if (cell.value !== undefined && cell.value !== null && cell.value !== '') {
    const raw = Number(cell.value);
    if (Number.isFinite(raw)) return raw;
  }
  if (typeof cell.text === 'string' && cell.text.trim() !== '') {
    return parseNumericText(cell.text);
  }
  return null;
}

// recalcSheet evaluates registered formula cells after the whole worksheet is
// rendered (references may point anywhere in the sheet, including other
// formula cells). Rounds repeat until no pending formula resolves (chains),
// with circular references left as formula text; unsupported formulas keep
// the formula preview.
function recalcSheet(section, sheetData) {
  if (!sheetData) return;
  const values = new Map();
  for (const entry of sheetData.cells) values.set(entry.key, entry);
  const pending = new Map(sheetData.formulas.map((f) => [f.key, f]));
  const results = new Map();
  const d = section.ownerDocument;
  let rounds = pending.size + 1;
  while (rounds-- > 0 && pending.size > 0) {
    let progressed = false;
    for (const [key, f] of [...pending]) {
      const result = evalFormula(f.formula, values);
      if (result.error !== undefined && result.error !== null) {
        results.set(key, result);
        pending.delete(key);
        progressed = true;
      } else if (result.error === null) {
        results.set(key, { error: null }); // unsupported: keep formula text
        pending.delete(key);
        progressed = true;
      } else {
        // evaluated: publish so chained formulas can resolve next round
        const v = result.value;
        let text;
        if (v.b !== undefined) text = v.b ? 'TRUE' : 'FALSE';
        else if (v.s !== undefined) text = v.s;
        else text = formatWithPattern(v.n, f.fmt);
        const numParsed = v.n !== undefined ? v.n : parseNumericText(text);
        values.set(key, { key, num: numParsed, text, blank: false });
        results.set(key, result);
        pending.delete(key);
        progressed = true;
      }
    }
    if (!progressed) break; // circular references
  }
  for (const f of sheetData.formulas) {
    const result = results.get(f.key) || { error: null };
    while (f.el.firstChild) f.el.removeChild(f.el.firstChild);
    if (result.error !== undefined) {
      if (result.error === null) {
        f.el.textContent = `=${f.formula}`;
        continue;
      }
      const errEl = d.createElement('span');
      errEl.className = 'owl-formula-error';
      errEl.textContent = result.error;
      f.el.appendChild(errEl);
      f.el.title = `=${f.formula}`;
      continue;
    }
    const v = result.value;
    let text;
    if (v.b !== undefined) text = v.b ? 'TRUE' : 'FALSE';
    else if (v.s !== undefined) text = v.s;
    else text = formatWithPattern(v.n, f.fmt);
    const out = d.createElement('span');
    out.className = 'owl-num';
    out.textContent = text;
    f.el.appendChild(out);
    f.el.title = `=${f.formula}`;
  }
}

// resolveMedia resolves a media ref against the base URL (data: and absolute
// http(s) URLs pass through).
function resolveMedia(ref, ctx) {
  if (/^(data:|https?:)/i.test(ref)) return ref;
  try {
    return new URL(ref, ctx.base).href;
  } catch {
    return ref;
  }
}

export { SUPPORTED_SCHEMA, renderIR, documentName, buildToolbar, resolveStyleRefs, partitionPages, createPageShell, fillPage };
