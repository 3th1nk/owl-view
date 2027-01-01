// The <owl-view> custom element: attributes and events, slice-manifest lazy
// loading, preview/archive/attachment views, the navigation stack and layout.

import { CSS } from './styles.js';
import { stringsFor } from './i18n.js';
import {
  renderIR, documentName, buildToolbar, resolveStyleRefs, partitionPages, createPageShell, fillPage,
} from './ir-render.js';
import {
  normalizeFormat, formatFromMime, formatFromName, resolvePreviewPlan, resolveURL, dirURL, urlDisplayName,
  resolvePreviewManifest, decodeText, splitArchivePath, archiveBaseName, formatArchiveSize, archiveEntryStatus,
  resolveArchiveManifest, buildArchiveTree, findArchiveDir, archiveParentPath, ARCHIVE_SPLIT_WIDTH,
  sortArchiveNodes, searchArchiveFiles,
} from './manifests.js';

function archiveIcon(doc, isDir) {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'owl-archive-icon');
  svg.setAttribute('part', 'archive-icon');
  const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', isDir ? 'M1.5 3.5h4l1.5 1.5h7.5v7.5h-13z' : 'M3 1.5h6l4 4v9H3z');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.2');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

// archiveMeta appends size and modified metadata to a file row. Folder rows
// stay metadata-free: implicit parent folders carry no entry metadata, so
// showing a timestamp for an explicit directory entry alone would be
// inconsistent (and folder times are not useful for navigating).
function archiveMeta(doc, row, entry) {
  if (entry && entry.size > 0) {
    const size = doc.createElement('span');
    size.className = 'owl-archive-meta';
    size.setAttribute('part', 'archive-meta');
    size.textContent = formatArchiveSize(entry.size);
    row.appendChild(size);
  }
  if (entry && entry.modified) {
    const modified = doc.createElement('span');
    modified.className = 'owl-archive-meta';
    modified.setAttribute('part', 'archive-meta');
    modified.textContent = entry.modified;
    row.appendChild(modified);
  }
}

// The element base falls back to an inert class outside browsers, so
// importing the module for SSR is safe: the class is defined (and the named
// export exists) everywhere, while registration below stays browser-only.
const ElementBase = typeof HTMLElement !== 'undefined' ? HTMLElement : class {};

class OwlViewElement extends ElementBase {
  static get observedAttributes() { return ['src', 'format', 'mode', 'charset', 'hide-name', 'no-toolbar', 'theme', 'lang']; }

  connectedCallback() {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
    }
    // The archive layout follows the element's own width, so the browser can
    // be embedded in a narrow pane on a wide screen and vice versa.
    if (typeof ResizeObserver === 'function' && !this._resizeObserver) {
      this._resizeObserver = new ResizeObserver(() => this._syncArchiveLayout());
      this._resizeObserver.observe(this);
    }
    if (this.hasAttribute('src')) {
      this.load();
    }
  }

  disconnectedCallback() {
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue || !this.isConnected) return;
    if (this._suppressAttrRender) return;
    if (name === 'theme') return; // pure CSS, no re-render needed
    if (name === 'src' || name === 'format') {
      if (this.hasAttribute('src')) this.load();
      return;
    }
    if (name === 'mode') {
      if (this._view) this._renderView(newValue || 'auto');
      return;
    }
    if (name === 'charset') {
      if (this._view) this._renderView(this.getAttribute('mode') || 'auto');
      return;
    }
    // hide-name / no-toolbar: re-render the last document so the change
    // applies live (works for src, manifest-src and setData usage).
    if (this._view) {
      this._renderView(this.getAttribute('mode') || 'auto');
    } else if (this._manifest) {
      const manifest = this._manifest;
      const src = this.getAttribute('src');
      this._manifest = null;
      this.loadManifest(manifest, src);
    } else if (this._ir) {
      this.setData(this._ir);
    }
  }

  // _lang resolves the UI language: the element's own lang attribute, then
  // the nearest ancestor lang, then <html lang>, else English.
  _lang() {
    const own = this.getAttribute('lang');
    if (own) return own;
    for (let el = this.parentElement; el; el = el.parentElement) {
      const lang = el.getAttribute && el.getAttribute('lang');
      if (lang) return lang;
    }
    const docLang = typeof document !== 'undefined' && document.documentElement
      ? document.documentElement.getAttribute('lang') : '';
    return docLang || 'en';
  }

  _strings() {
    return stringsFor(this._lang());
  }

  // Back descriptors store i18n keys (labelKey/titleKey); resolve them at
  // render time so a live lang change relabels cached views too.
  _localizeBack(back, s = this._strings()) {
    if (!back) return null;
    const label = back.labelKey ? s[back.labelKey] : back.label;
    const title = back.titleKey ? s[back.titleKey] : back.title;
    return { ...back, label: label || s.back, title: title || '' };
  }

  _absURL(ref) {
    const base = typeof location !== 'undefined' ? location.href : undefined;
    return resolveURL(ref, base);
  }

  _resetShadow() {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
    }
    const doc = this.shadowRoot.ownerDocument;
    const style = doc.createElement('style');
    style.textContent = CSS;
    this.shadowRoot.innerHTML = '';
    this.shadowRoot.appendChild(style);
    // During an entry preview of a split-layout archive the owning sidebar
    // frames the content: _frame builds it and returns the mount point.
    this._mount = this._frame ? this._frame(doc) : null;
    return doc;
  }

  _newRoot(doc, paged = false) {
    const root = doc.createElement('div');
    root.className = paged ? 'owl-doc owl-paged' : 'owl-doc';
    root.setAttribute('part', 'doc');
    (this._mount || this.shadowRoot).appendChild(root);
    return root;
  }

  _showLoading() {
    const doc = this._resetShadow();
    const loading = doc.createElement('div');
    loading.className = 'owl-loading';
    loading.setAttribute('part', 'loading');
    loading.textContent = this._strings().loading;
    this.shadowRoot.appendChild(loading);
  }

  // _beginRender aborts any in-flight view render (mode switches, source
  // changes) and returns a token checked before late responses touch the DOM.
  _beginRender() {
    if (this._renderAbort) this._renderAbort.abort();
    const ac = new AbortController();
    this._renderAbort = ac;
    const seq = (this._renderSeq = (this._renderSeq || 0) + 1);
    return {
      signal: ac.signal,
      seq,
      isCurrent: () => this._renderSeq === seq && !ac.signal.aborted,
    };
  }

  _abortPending() {
    if (this._abort) this._abort.abort();
    if (this._renderAbort) this._renderAbort.abort();
    this._abort = null;
    this._renderAbort = null;
  }

  _reportError(error, detail = {}, view = null) {
    if (view && view.back) {
      this._showErrorView(error.message, view);
    } else {
      this.showError(error.message);
    }
    const out = { ...detail, error };
    if (view && view.entry && out.entry == null) out.entry = view.entry;
    this.dispatchEvent(new CustomEvent('owl-error', { detail: out }));
  }

  _appendBackBar(root, doc, back) {
    const bar = doc.createElement('div');
    bar.className = 'owl-archive-bar owl-entry-bar';
    bar.setAttribute('part', 'archive-bar');
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.setAttribute('part', 'back');
    btn.className = 'owl-back';
    btn.textContent = '←';
    btn.setAttribute('aria-label', back.label || this._strings().back);
    if (back.title) btn.title = back.title;
    btn.addEventListener('click', () => {
      if (typeof back.onClick === 'function') back.onClick();
    });
    bar.appendChild(btn);
    root.prepend(bar);
    return bar;
  }

  _ensureBackChrome(root, doc, back) {
    if (!back || !root || root.querySelector && root.querySelector('[part="back"]')) return;
    if (this.hasAttribute('no-toolbar')) this._appendBackBar(root, doc, back);
  }

  _showErrorView(message, view) {
    const doc = this._resetShadow();
    const root = this._newRoot(doc, true);
    const s = this._strings();
    const back = this._localizeBack(view.back, s);
    if (!this.hasAttribute('no-toolbar')) {
      buildToolbar({ format: view.format, name: view.name }, root, doc, {
        hideName: this.hasAttribute('hide-name'),
        noToolbar: this.hasAttribute('no-toolbar'),
        noZoom: true,
        back,
        strings: s,
      });
    } else if (back) {
      this._appendBackBar(root, doc, back);
    }
    const err = doc.createElement('div');
    err.className = 'owl-error';
    err.setAttribute('part', 'error');
    err.textContent = message;
    root.appendChild(err);
  }

  _showLoadingView(view) {
    if (!view.back) {
      this._showLoading();
      return;
    }
    const doc = this._resetShadow();
    const root = this._newRoot(doc, true);
    const s = this._strings();
    const back = this._localizeBack(view.back, s);
    if (!this.hasAttribute('no-toolbar')) {
      buildToolbar({ format: view.format, name: view.name }, root, doc, {
        hideName: this.hasAttribute('hide-name'),
        noToolbar: this.hasAttribute('no-toolbar'),
        noZoom: true,
        back,
        strings: s,
      });
    } else {
      this._appendBackBar(root, doc, back);
    }
    const loading = doc.createElement('div');
    loading.className = 'owl-loading';
    loading.setAttribute('part', 'loading');
    loading.textContent = s.loading;
    root.appendChild(loading);
  }

  _finishLoad(seq, src, root) {
    if (seq !== this._loadSeq) return null;
    if (!root) return null;
    if (this._viewError) {
      this._viewError = null;
      return root;
    }
    const detail = { src, mode: this._currentMode, format: this._currentFormat };
    if (this._view && this._view.kind === 'archive') {
      detail.archive = true;
      delete detail.mode;
    } else if (this._view && (this._view.kind === 'slice' ||
      (this._currentMode === 'ir' && this._view.irData && this._view.irData.kind === 'slice'))) {
      detail.manifest = true;
    }
    this.dispatchEvent(new CustomEvent('owl-loaded', { detail }));
    return root;
  }

  // load resolves the src attribute into a preview source: JSON is classified
  // by structure (IR, slice manifest, preview manifest); an explicit format
  // attribute names a raw original file and is rendered without JSON probing.
  // The promise resolves with the content root (docx-preview's renderAsync
  // contract shape: the stable surface is the function, and it is async).
  load() {
    const src = this.getAttribute('src');
    if (!src) return Promise.resolve(null);
    this._ir = null;
    this._manifest = null;
    this._view = null;
    this._stack = []; // navigation frames of nested entry previews
    this._frame = null;
    this._layout = null;
    this._abortPending();
    const seq = (this._loadSeq = (this._loadSeq || 0) + 1);
    const ac = new AbortController();
    this._abort = ac;
    this._showLoading();
    const formatAttr = normalizeFormat(this.getAttribute('format'));
    if (formatAttr) {
      const url = this._absURL(src);
      this._view = {
        kind: 'raw',
        src,
        url,
        name: urlDisplayName(url) || src,
        format: formatAttr,
        mime: '',
        original: url,
        irUrl: '',
        irData: null,
      };
      return this._renderView(this.getAttribute('mode') || 'auto', { loadSeq: seq })
        .then((root) => this._finishLoad(seq, src, root))
        .catch((error) => {
          if (seq !== this._loadSeq || ac.signal.aborted) return null;
          this._reportError(new Error(this._strings().loadFailed(src, error.message)), { src });
          return null;
        });
    }
    return fetch(src, { signal: ac.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json().then((json) => ({ json, url: res.url || this._absURL(src) }));
      })
      .then(({ json, url }) => {
        if (seq !== this._loadSeq || ac.signal.aborted) return null;
        if (json && typeof json === 'object' && json.kind === 'owl-slice-manifest') {
          this._view = {
            kind: 'slice',
            src,
            url,
            format: normalizeFormat(json.format) || formatFromName(json.source && json.source.name),
            name: (json.source && typeof json.source.name === 'string' && json.source.name) || urlDisplayName(url) || src,
            mime: '',
            original: '',
            irUrl: '',
            irData: { kind: 'slice', manifest: json, url },
          };
        } else if (json && typeof json === 'object' && json.kind === 'owl-archive-manifest') {
          const archive = resolveArchiveManifest(json, url) || {
            kind: 'owl-archive-manifest', schema: 1, name: '', format: 'zip', entries: [],
          };
          this._view = this._newArchiveView(archive, {
            src, url, name: archive.name || urlDisplayName(url) || src,
          });
        } else if (json && typeof json === 'object' && json.kind === 'owl-preview-manifest') {
          const preview = resolvePreviewManifest(json, url);
          this._view = {
            kind: 'preview',
            src,
            url,
            format: preview.format,
            name: preview.name || urlDisplayName(preview.original || preview.ir || url) || urlDisplayName(url) || src,
            mime: preview.mime,
            original: preview.original,
            irUrl: preview.ir,
            irData: null,
            preview,
            attachments: preview.attachments,
            attOpen: true,
            selectedId: null,
            contentScroll: 0,
            order: [],
            entryCache: new Map(),
            frameArchive: null,
          };
        } else {
          this._view = {
            kind: 'ir',
            src,
            url,
            format: normalizeFormat(json && json.format),
            name: (json && json.source && typeof json.source.name === 'string' && json.source.name) || urlDisplayName(url) || src,
            mime: '',
            original: '',
            irUrl: '',
            irData: { kind: 'ir', ir: json, url },
          };
        }
        return this._renderView(this.getAttribute('mode') || 'auto', { loadSeq: seq })
          .then((root) => this._finishLoad(seq, src, root));
      })
      .catch((error) => {
        if (seq !== this._loadSeq || ac.signal.aborted) return null;
        this._reportError(new Error(this._strings().loadFailed(src, error.message)), { src });
        return null;
      });
  }

  // setData renders an IR document programmatically and returns the content
  // root. The media base defaults to the src attribute's directory so relative
  // refs resolve the same way as in fetch mode.
  setData(ir) {
    this._ir = ir;
    this._manifest = null;
    this._view = null;
    this._stack = [];
    this._frame = null;
    this._abortPending();
    const doc = this._resetShadow();
    const root = this._newRoot(doc);
    const base = this.getAttribute('base') ||
      (this.hasAttribute('src') ? dirURL(this._absURL(this.getAttribute('src'))) : '');
    renderIR(ir, root, {
      base,
      hideName: this.hasAttribute('hide-name'),
      noToolbar: this.hasAttribute('no-toolbar'),
      strings: this._strings(),
    });
    return root;
  }

  // loadManifest renders an owl-slice-manifest (owl -format json-slices
  // output): the toolbar and the worksheet tabs or slide pager are built
  // from the manifest itself, and each slice payload is fetched on first
  // activation, rendered into its page shell and kept cached for instant
  // revisits; the next entry prefetches in the background so paging feels
  // immediate. Returns the content root.
  loadManifest(manifest, src) {
    this._manifest = manifest;
    this._ir = null;
    this._view = null;
    this._stack = [];
    this._frame = null;
    this._abortPending();
    const ctx = this._beginRender();
    return this._renderManifest(manifest, src, { ctx }).then(({ root, error, aborted }) => {
      if (aborted) return null;
      if (error) return root || null;
      this.dispatchEvent(new CustomEvent('owl-loaded', { detail: { src, manifest: true } }));
      return root;
    });
  }

  // _renderView resolves the requested mode against the current source pair
  // and renders either the original (raw text/image/PDF) or the owl IR.
  // Missing or explicitly unavailable modes produce a readable error instead
  // of a silent replacement.
  async _renderView(modeRequest, loadCtx = {}) {
    const view = this._view;
    if (!view) return null;
    if (loadCtx.loadSeq != null && loadCtx.loadSeq !== this._loadSeq) return null;
    const ctx = this._beginRender();
    this._viewError = null;
    this._frame = this._frameFor(view);
    this._layout = view.kind === 'archive' || this._frame ? this._archiveLayout() : null;
    if (view.kind === 'archive') {
      this._currentMode = undefined;
      this._currentFormat = view.format;
      return this._renderArchive(view, ctx);
    }
    const plan = resolvePreviewPlan({
      format: view.format,
      mime: view.mime,
      name: view.name,
      hasOriginal: !!view.original,
      hasIR: !!view.irData || !!view.irUrl,
      mode: modeRequest || this.getAttribute('mode') || 'auto',
      lang: this._lang(),
    });
    if (plan.error) {
      if (!ctx.isCurrent()) return null;
      const error = new Error(plan.error);
      this._viewError = error;
      this._reportError(error, { src: view.src }, view);
      return null;
    }
    this._currentMode = plan.mode;
    this._currentFormat = plan.format;
    const modeSwitch = plan.modes.length > 1 ? {
      current: plan.mode,
      modes: plan.modes.map((id) => ({ id, label: plan.labels[id] })),
      onSelect: (id) => this._selectMode(id),
    } : null;
    const back = this._localizeBack(view.back);
    const root = plan.mode === 'original'
      ? await this._renderOriginal(view, plan, modeSwitch, back, ctx)
      : await this._renderIRView(view, plan, modeSwitch, back, ctx);
    // A nested archive takes over the view inside _renderIRView and owns
    // its chrome (sidebar + listing), so no document post-processing runs.
    if (!root || this._view !== view || !ctx.isCurrent()) return root;
    this._afterContentRender(root, view, ctx);
    return root;
  }

  // _afterContentRender appends the attachments panel of a document that
  // carries one and restores the content scroll position saved when an
  // attachment was opened from this view.
  _afterContentRender(root, view, ctx) {
    if (Array.isArray(view.attachments) && view.attachments.length) {
      this._appendAttachments(root, view);
    }
    const area = root.querySelector('.owl-page-area');
    const saved = view.contentScroll || 0;
    if (area && saved > 0) {
      area.scrollTop = saved;
      const restore = () => {
        if (ctx.isCurrent()) area.scrollTop = saved;
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(restore);
      else setTimeout(restore, 0);
    }
  }

  // _appendAttachments renders the attachments list below a document body.
  // Rows are archive entry rows; opening one goes through the on-demand
  // entry preview with Back to this document (position preserved).
  _appendAttachments(root, view) {
    const doc = root.ownerDocument;
    const s = this._strings();
    const panel = doc.createElement('section');
    panel.className = 'owl-attachments' + (view.attOpen === false ? ' owl-collapsed' : '');
    panel.setAttribute('part', 'attachments');
    panel.setAttribute('aria-label', s.attachments);
    const head = doc.createElement('button');
    head.type = 'button';
    head.className = 'owl-attachments-head';
    head.setAttribute('part', 'attachments-toggle');
    head.setAttribute('aria-expanded', view.attOpen === false ? 'false' : 'true');
    head.textContent = s.attachmentsToggle(view.attachments.length);
    head.addEventListener('click', () => {
      view.attOpen = !view.attOpen;
      panel.classList.toggle('owl-collapsed', !view.attOpen);
      head.setAttribute('aria-expanded', view.attOpen ? 'true' : 'false');
    });
    panel.appendChild(head);
    const list = doc.createElement('div');
    list.className = 'owl-attachments-list owl-archive-list';
    list.setAttribute('part', 'attachments-list');
    list.setAttribute('role', 'list');
    view.attachments.forEach((entry) => {
      list.appendChild(this._entryItem(doc, entry, {
        name: archiveBaseName(entry.path) || entry.path || entry.id,
        selected: entry.id === view.selectedId,
        onOpen: () => this._openEntry(view, entry),
      }));
    });
    panel.appendChild(list);
    root.appendChild(panel);
    view.order = view.attachments.filter((entry) => entry.ir || entry.original);
  }

  _selectMode(mode) {
    if (this._currentMode === mode) return;
    if (this.getAttribute('mode') === mode) {
      this._renderView(mode);
      return;
    }
    this.setAttribute('mode', mode); // attributeChangedCallback re-renders
  }

  async _renderIRView(view, plan, modeSwitch, back, ctx) {
    const s = this._strings();
    let data = view.irData;
    while (!data) {
      this._showLoadingView(view);
      try {
        const res = await fetch(view.irUrl, { signal: ctx.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const url = res.url || view.irUrl;
        if (!ctx.isCurrent()) return null;
        if (json && typeof json === 'object' && json.kind === 'owl-preview-manifest') {
          // A nested preview manifest (a forwarded mail with its own
          // attachments, say) describes this entry's sources: fold it into
          // the view and resolve the mode again. The hop bound stops a
          // manifest chain that loops back on itself.
          view.previewHops = (view.previewHops || 0) + 1;
          if (view.previewHops > 8) throw new Error(s.nestedTooDeep);
          const preview = resolvePreviewManifest(json, url);
          view.attachments = preview.attachments;
          view.attOpen = view.attOpen !== false;
          view.irUrl = preview.ir;
          view.original = view.original || preview.original;
          view.mime = view.mime || preview.mime;
          view.format = view.format || preview.format;
          view.name = view.name || preview.name;
          return this._renderView(this.getAttribute('mode') || 'auto');
        }
        data = (json && typeof json === 'object' && json.kind === 'owl-slice-manifest')
          ? { kind: 'slice', manifest: json, url }
          : (json && typeof json === 'object' && json.kind === 'owl-archive-manifest')
            ? {
              kind: 'archive', url,
              archive: resolveArchiveManifest(json, url) || {
                kind: 'owl-archive-manifest', schema: 1, name: view.name, format: view.format || 'zip', entries: [],
              },
            }
            : { kind: 'ir', ir: json, url };
        view.irData = data;
      } catch (error) {
        if (!ctx.isCurrent() || ctx.signal.aborted) return null;
        const err = new Error(s.loadIRFailed(view.src, error.message));
        this._viewError = err;
        this._reportError(err, { src: view.src }, view);
        return null;
      }
    }
    if (!ctx.isCurrent()) return null;
    if (data.kind === 'archive') {
      // Nested archive (a ZIP inside an archive or a mail attachment): its
      // listing takes over the view; Back returns to the opening listing.
      const nested = this._newArchiveView(data.archive, {
        src: view.src, url: data.url, name: view.name, back: view.back, entry: view.entry,
      });
      view.nested = nested;
      this._view = nested;
      this._frame = null;
      this._layout = this._archiveLayout();
      this._currentMode = undefined;
      this._currentFormat = nested.format;
      return this._renderArchive(nested, ctx);
    }
    const displayName = view.kind === 'preview' && view.preview && view.preview.name
      ? documentName({ name: view.preview.name })
      : (view.kind === 'entry' ? view.name : undefined);
    const fmtOverride = view.format || undefined;
    if (data.kind === 'slice') {
      const { root, error, aborted } = await this._renderManifest(data.manifest, data.url, {
        ctx,
        modeSwitch,
        displayName,
        format: fmtOverride,
        sourceSrc: view.src,
        back,
        view,
        base: this.getAttribute('base') || dirURL(data.url),
        cache: view.sliceCache || (view.sliceCache = new Map()),
        strings: s,
      });
      if (aborted || !ctx.isCurrent()) return null;
      if (error) this._viewError = error;
      return root;
    }
    const doc = this._resetShadow();
    const root = this._newRoot(doc);
    renderIR(data.ir, root, {
      base: this.getAttribute('base') || dirURL(data.url),
      hideName: this.hasAttribute('hide-name'),
      noToolbar: this.hasAttribute('no-toolbar'),
      name: displayName,
      format: fmtOverride,
      modeSwitch,
      back,
      strings: s,
    });
    this._ensureBackChrome(root, doc, back);
    return root;
  }

  async _renderOriginal(view, plan, modeSwitch, back, ctx) {
    const s = this._strings();
    const kind = plan.originalKind;
    let text = null;
    if (kind === 'text') {
      if (typeof view.originalText === 'string') {
        text = view.originalText;
      } else {
        this._showLoadingView(view);
        try {
          const res = await fetch(view.original, { signal: ctx.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buf = await res.arrayBuffer();
          if (!ctx.isCurrent()) return null;
          text = decodeText(buf, res.headers.get('content-type') || '', this.getAttribute('charset') || '');
          view.originalText = text;
        } catch (error) {
          if (!ctx.isCurrent() || ctx.signal.aborted) return null;
          const err = new Error(s.loadOriginalFailed(view.src, error.message));
          this._viewError = err;
          this._reportError(err, { src: view.src }, view);
          return null;
        }
      }
    }
    if (!ctx.isCurrent()) return null;
    const doc = this._resetShadow();
    const root = this._newRoot(doc, true);
    const stage = doc.createElement('div');
    stage.className = 'owl-stage';
    const area = doc.createElement('div');
    area.className = 'owl-page-area owl-original-area';
    area.setAttribute('part', 'original');
    stage.appendChild(area);
    root.appendChild(stage);
    if (kind === 'pdf') {
      const frame = doc.createElement('iframe');
      frame.className = 'owl-original-pdf';
      frame.setAttribute('part', 'original-pdf');
      frame.setAttribute('title', view.name || 'PDF');
      frame.src = view.original;
      area.classList.add('owl-original-pdf-area');
      area.appendChild(frame);
    } else if (kind === 'image') {
      const body = doc.createElement('div');
      body.className = 'owl-original-body';
      const img = doc.createElement('img');
      img.setAttribute('part', 'original-image');
      img.alt = view.name || 'original image';
      img.src = view.original;
      body.appendChild(img);
      area.classList.add('owl-original-image');
      area.appendChild(body);
    } else {
      const body = doc.createElement('div');
      body.className = 'owl-original-body';
      const pre = doc.createElement('pre');
      pre.className = 'owl-original-text';
      pre.setAttribute('part', 'original-text');
      pre.textContent = text == null ? '' : text;
      body.appendChild(pre);
      area.appendChild(body);
    }
    if (!this.hasAttribute('no-toolbar')) {
      buildToolbar({ format: view.format || plan.format, name: view.name }, root, doc, {
        base: this.getAttribute('base') || dirURL(view.original),
        hideName: this.hasAttribute('hide-name'),
        noToolbar: this.hasAttribute('no-toolbar'),
        modeSwitch,
        back,
        strings: s,
      });
    }
    this._ensureBackChrome(root, doc, back);
    return root;
  }

  // _renderManifest builds the slice-manifest chrome and prefetching cache.
  // renderOpts is internal (preview manifests and archive entries reuse this
  // path with a mode switch and a per-view slice cache). Resolves
  // { root, error, aborted }.
  async _renderManifest(manifest, src, renderOpts = {}) {
    const ctx = renderOpts.ctx || this._beginRender();
    const srcRef = renderOpts.sourceSrc || src;
    const s = renderOpts.strings || this._strings();
    const doc = this._resetShadow();
    const root = this._newRoot(doc);
    const opts = {
      base: renderOpts.base || this.getAttribute('base') || dirURL(this._absURL(src)) ||
        (typeof location !== 'undefined' ? dirURL(location.href) : ''),
      hideName: this.hasAttribute('hide-name'),
      noToolbar: this.hasAttribute('no-toolbar'),
      name: renderOpts.displayName,
      format: renderOpts.format,
      modeSwitch: renderOpts.modeSwitch,
      back: renderOpts.back,
      strings: s,
    };
    const entries = Array.isArray(manifest.entries) ? manifest.entries : [];
    const slices = typeof manifest.slices === 'string' ? manifest.slices : 'none';
    const isSheets = slices === 'sheets';
    const isSlides = slices === 'slides';
    // Any non-'none' slice kind pages through its entries; sheets/slides keep
    // their specialized layout and new/flow kinds (pages, chapters, future
    // additions) fall back to continuous flow pages with the shared pager.
    const sliced = entries.length > 1 && slices !== 'none';
    const entryFile = (i) => (entries[i] && entries[i].file) || `slice-${i}.json`;
    if (!sliced) {
      // A single slice is just a document: fetch it and take the ordinary
      // rendering path (its Source/Format carry the chrome unless the caller
      // overrides them from a preview manifest).
      try {
        const res = await fetch(new URL(entryFile(0), opts.base).href, { signal: ctx.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const ir = await res.json();
        if (!ctx.isCurrent()) return { root: null, error: null, aborted: true };
        renderIR(ir, root, {
          base: opts.base,
          hideName: opts.hideName,
          noToolbar: opts.noToolbar,
          name: renderOpts.displayName,
          format: renderOpts.format,
          modeSwitch: renderOpts.modeSwitch,
          back: renderOpts.back,
          strings: s,
        });
        this._ensureBackChrome(root, doc, renderOpts.back);
        return { root, error: null };
      } catch (error) {
        if (!ctx.isCurrent() || ctx.signal.aborted) return { root: null, error: null, aborted: true };
        const err = new Error(s.loadFailed(srcRef, error.message));
        this._reportError(err, { src: srcRef }, renderOpts.view || null);
        return { root: null, error: err };
      }
    }

    root.classList.add('owl-paged');
    root.tabIndex = 0;
    const stage = doc.createElement('div');
    stage.className = 'owl-stage';
    const area = doc.createElement('div');
    area.className = 'owl-page-area';
    stage.appendChild(area);
    root.appendChild(stage);

    // One shell per entry, upfront: slide and fixed-layout page frames get
    // their aspect ratio from the manifest's page facts so layout is stable
    // while loading; unfilled bodies show a loading hint.
    const shells = entries.map((entry) => {
      const kind = isSheets ? 'sheet' : (isSlides ? 'slide' : 'flow');
      const dims = !isSheets && entry.width > 0 && entry.height > 0
        ? { width: entry.width, height: entry.height }
        : null;
      const shell = createPageShell({ kind, label: entry.label || '', dims }, area, doc);
      const hint = doc.createElement('div');
      hint.className = 'owl-loading';
      hint.setAttribute('part', 'loading');
      hint.textContent = s.loading;
      shell.firstChild.appendChild(hint);
      return shell;
    });

    const cache = renderOpts.cache || new Map();
    const fetchSlice = (i) => {
      if (cache.has(i)) return Promise.resolve(cache.get(i));
      return fetch(new URL(entryFile(i), opts.base).href, { signal: ctx.signal })
        .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
        .then((ir) => {
          if (!ctx.isCurrent()) return null;
          cache.set(i, ir);
          return ir;
        });
    };

    // Navigation mirrors buildNav: sheet tabs or a ‹ n/N › pager, plus the
    // same keyboard map (arrows, PageUp/PageDown, Home/End).
    let current = -1;
    let prev = null;
    let next = null;
    let statusEl = null;
    let tabs = null;
    const setStatus = () => {
      if (statusEl) statusEl.textContent = `${current + 1} / ${entries.length}`;
      if (prev) prev.disabled = current === 0;
      if (next) next.disabled = current === entries.length - 1;
      if (tabs) {
        Array.from(tabs.children).forEach((tab, idx) => {
          tab.setAttribute('aria-selected', idx === current ? 'true' : 'false');
        });
        if (tabs.children[current]) tabs.children[current].scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    };
    const activate = (i) => {
      if (!ctx.isCurrent()) return Promise.resolve({ shell: null, error: null, aborted: true });
      current = Math.max(0, Math.min(entries.length - 1, i));
      shells.forEach((shell, idx) => { shell.hidden = idx !== current; });
      setStatus();
      this.dispatchEvent(new CustomEvent('owl-slice', { detail: { index: current, entry: entries[current] } }));
      const shell = shells[current];
      if (shell.dataset.filled) return Promise.resolve({ shell, error: null });
      return fetchSlice(current)
        .then((ir) => {
          if (!ctx.isCurrent() || !ir) return { shell, error: null, aborted: true };
          if (shell.dataset.filled) return { shell, error: null }; // superseded while fetching
          resolveStyleRefs(ir);
          const pages = partitionPages(ir);
          const pageCtx = { doc: ir, base: opts.base, d: doc };
          shell.firstChild.textContent = '';
          fillPage(ir, pages[0], shell, area, pageCtx);
          shell.dataset.filled = '1';
          if (current + 1 < entries.length) fetchSlice(current + 1).catch(() => {});
          return { shell, error: null };
        })
        .catch((error) => {
          if (!ctx.isCurrent() || ctx.signal.aborted) return { shell, error: null, aborted: true };
          shell.firstChild.textContent = '';
          const err = doc.createElement('div');
          err.className = 'owl-error';
          err.setAttribute('part', 'error');
          const wrapped = new Error(s.sliceFailed(current + 1, error.message));
          err.textContent = wrapped.message;
          shell.firstChild.appendChild(err);
          const detail = { src: srcRef, index: current, error: wrapped };
          if (renderOpts.view && renderOpts.view.entry) detail.entry = renderOpts.view.entry;
          this.dispatchEvent(new CustomEvent('owl-error', { detail }));
          return { shell, error: wrapped };
        });
    };
    const goto = (delta) => activate(current + delta);

    if (isSheets) {
      const bar = doc.createElement('div');
      bar.className = 'owl-tabs';
      bar.setAttribute('part', 'tabs');
      bar.setAttribute('role', 'tablist');
      entries.forEach((entry, idx) => {
        const tab = doc.createElement('button');
        tab.type = 'button';
        tab.setAttribute('role', 'tab');
        tab.setAttribute('part', 'tab');
        tab.textContent = entry.label || entry.id || s.sheetFallback(idx + 1);
        tab.addEventListener('click', () => activate(idx));
        bar.appendChild(tab);
      });
      root.appendChild(bar);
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
      root.appendChild(bar);
    }
    root.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      switch (e.key) {
        case 'ArrowRight': case 'PageDown': goto(1); break;
        case 'ArrowLeft': case 'PageUp': goto(-1); break;
        case 'Home': activate(0); break;
        case 'End': activate(entries.length - 1); break;
        default: return;
      }
      e.preventDefault();
    });
    if (!opts.noToolbar) {
      buildToolbar({ format: renderOpts.format || manifest.format, source: manifest.source }, root, doc, opts);
    }
    this._ensureBackChrome(root, doc, renderOpts.back);
    const first = await activate(0);
    if (first.aborted || !ctx.isCurrent()) return { root: null, error: null, aborted: true };
    if (first.error) return { root, error: first.error };
    return { root, error: null };
  }

  // _newArchiveView creates the browser state of one archive listing: a
  // top-level owl-archive-manifest or a nested archive opened from an entry.
  _newArchiveView(archive, { src, url, name, back = null, entry = null }) {
    return {
      kind: 'archive',
      src,
      url,
      format: archive.format,
      name: name || archive.name,
      mime: '',
      original: '',
      irUrl: '',
      irData: null,
      archive,
      tree: buildArchiveTree(archive.entries),
      dirPath: '',
      selectedId: null,
      listScroll: 0,
      query: '',
      sortKey: 'default',
      sortDir: 1,
      collapsed: new Set(),
      showTree: false,
      order: [],
      entryCache: new Map(),
      back,
      entry,
    };
  }

  // Navigation stack: opening an archive entry or an attachment pushes a
  // frame naming the listing/document to return to plus the mode attribute
  // at that moment. Back pops one frame, so nested paths (archive → entry →
  // nested archive → entry, or mail → attachment → forwarded mail → …)
  // unwind one level at a time with position and mode restored.
  _saveOwnerState(owner) {
    if (this._view !== owner) return;
    if (owner.kind === 'archive') {
      const list = this.shadowRoot && this.shadowRoot.querySelector('[part="archive-list"]');
      if (list) owner.listScroll = list.scrollTop;
      return;
    }
    const area = this.shadowRoot && this.shadowRoot.querySelector('.owl-page-area');
    owner.contentScroll = area ? area.scrollTop : 0;
  }

  // _restoreModeAttr puts the mode attribute back to the value recorded when
  // a frame was pushed; an absent attribute comes back as the documented
  // "auto" reset after a mode toggle inside the preview.
  _restoreModeAttr(modeAttr) {
    if (this.getAttribute('mode') === modeAttr) return;
    this._suppressAttrRender = true;
    this.setAttribute('mode', modeAttr == null ? 'auto' : modeAttr);
    this._suppressAttrRender = false;
  }

  _goBack() {
    const frame = this._stack.pop();
    if (!frame) return Promise.resolve(null);
    this._view = frame.view;
    this._restoreModeAttr(frame.modeAttr);
    return this._renderView(frame.modeAttr || 'auto');
  }

  // _returnTo unwinds to a listing the user navigated to directly (a sidebar
  // folder click while an entry preview is open), dropping the frames above.
  _returnTo(view) {
    if (this._view === view) return this._renderView('auto');
    let frame = null;
    while (this._stack.length) {
      frame = this._stack.pop();
      if (frame.view === view) break;
    }
    this._view = view;
    if (frame && frame.view === view) this._restoreModeAttr(frame.modeAttr);
    return this._renderView('auto');
  }

  // _openEntry previews an archive entry or an attachment on demand. push
  // adds a navigation frame (previous/next reuse the frame they sit on); the
  // per-listing cache keeps loaded previews by entry ID so reopening one
  // never refetches, and a new src (archive version) starts a fresh cache.
  _openEntry(owner, entry, { push = true } = {}) {
    if (push) this._saveOwnerState(owner);
    owner.selectedId = entry.id;
    const order = owner.order || [];
    const index = order.indexOf(entry);
    const cached = owner.entryCache.get(entry.id);
    let entryView = cached ? (cached.nested || cached) : null;
    if (!entryView) {
      const name = archiveBaseName(entry.path) || entry.path || entry.id;
      const format = entry.format || formatFromMime(entry.mime) || formatFromName(entry.path);
      entryView = {
        kind: 'entry',
        src: owner.src,
        url: entry.ir || entry.original || owner.url,
        name,
        format,
        mime: entry.mime || '',
        original: entry.original || '',
        irUrl: entry.ir || '',
        irData: null,
        attachments: [],
        attOpen: true,
        selectedId: null,
        contentScroll: 0,
        order: [],
        entryCache: new Map(),
        entry,
        archive: owner.kind === 'archive' ? owner : null,
        // The archive whose sidebar frames this preview in the split layout.
        frameArchive: owner.kind === 'archive' ? owner : owner.frameArchive,
        back: {
          labelKey: 'back',
          titleKey: owner.kind === 'archive' ? 'backToArchive' : 'backToDocument',
          onClick: () => this._goBack(),
        },
      };
      owner.entryCache.set(entry.id, entryView);
    }
    entryView.nav = { owner, index };
    entryView.back.prevNext = order.length > 1 ? {
      hasPrev: index > 0,
      hasNext: index >= 0 && index < order.length - 1,
      prevName: index > 0 ? archiveBaseName(order[index - 1].path) : '',
      nextName: index >= 0 && index < order.length - 1 ? archiveBaseName(order[index + 1].path) : '',
      onPrev: () => this._openNeighbor(-1),
      onNext: () => this._openNeighbor(1),
    } : null;
    if (push) this._stack.push({ view: owner, modeAttr: this.getAttribute('mode') });
    this._view = entryView;
    this.dispatchEvent(new CustomEvent('owl-entry', { detail: { entry } }));
    return this._renderView(this.getAttribute('mode') || 'auto');
  }

  _openNeighbor(delta) {
    const view = this._view;
    if (!view || !view.nav) return Promise.resolve(null);
    const { owner, index } = view.nav;
    const target = (owner.order || [])[index + delta];
    if (!target) return Promise.resolve(null);
    return this._openEntry(owner, target, { push: false });
  }

  _archiveNavigate(view, dirPath) {
    view.dirPath = dirPath;
    view.listScroll = 0;
    view.selectedId = null;
    view.showTree = false;
    // The target folder's ancestors stay expanded in the tree.
    const segs = splitArchivePath(dirPath);
    for (let i = 1; i < segs.length; i++) view.collapsed.delete(segs.slice(0, i).join('/'));
    if (this._view !== view) return this._returnTo(view);
    return this._renderView('auto');
  }

  _archiveToggleDir(view, path) {
    if (view.collapsed.has(path)) view.collapsed.delete(path);
    else view.collapsed.add(path);
    const old = this.shadowRoot && this.shadowRoot.querySelector('[part="archive-tree"]');
    if (old) old.replaceWith(this._buildArchiveTree(old.ownerDocument, view));
    const caret = Array.from(this.shadowRoot.querySelectorAll('[part="archive-caret"]'))
      .find((b) => b.dataset.path === path);
    if (caret) caret.focus();
  }

  _archiveSearch(view, query) {
    view.query = query;
    view.listScroll = 0;
    view.selectedId = null;
    if (this._view !== view) {
      // A sidebar search while an entry preview is open returns to the listing.
      return Promise.resolve(this._returnTo(view)).then(() => this._refocus('[part="archive-search"]', view.query.length));
    }
    // The sidebar (and the focused input) stays in place; the bar, the page
    // and the list refresh around it, so IME composition is not interrupted.
    view.showTree = false;
    this._refreshArchiveChrome(view);
    return null;
  }

  _archiveSort(view, key, dir) {
    view.sortKey = key;
    view.sortDir = dir;
    view.listScroll = 0;
    const done = () => this._refocus('[part="archive-sort"]');
    return Promise.resolve(this._view !== view ? this._returnTo(view) : this._renderView('auto')).then(done);
  }

  _refocus(selector, caret) {
    const el = this.shadowRoot && this.shadowRoot.querySelector(selector);
    if (!el || typeof el.focus !== 'function') return;
    el.focus();
    if (caret != null && typeof el.setSelectionRange === 'function') {
      try {
        el.setSelectionRange(caret, caret);
      } catch {
        // inputs without a selection API keep the default caret
      }
    }
  }

  // _archiveLayout picks the archive layout from the element's own width so
  // the browser also adapts when embedded in a narrow pane on a wide screen.
  _archiveLayout() {
    const rect = typeof this.getBoundingClientRect === 'function' ? this.getBoundingClientRect() : null;
    return rect && rect.width >= ARCHIVE_SPLIT_WIDTH ? 'split' : 'single';
  }

  // _frameFor returns the sidebar frame builder for entry previews in the
  // split layout: the owning archive's search/sort/tree stay visible and the
  // preview renders in the right pane. Listings (which build their own
  // sidebar) and narrow layouts render without a frame.
  _frameFor(view) {
    const archive = view && view.frameArchive;
    if (!archive || view.kind === 'archive' || this._archiveLayout() !== 'split') return null;
    return (doc) => {
      const frame = doc.createElement('div');
      frame.className = 'owl-archive-frame';
      frame.setAttribute('part', 'archive-frame');
      frame.appendChild(this._buildArchiveSide(doc, archive));
      const main = doc.createElement('div');
      main.className = 'owl-archive-main';
      main.setAttribute('part', 'archive-main');
      frame.appendChild(main);
      this.shadowRoot.appendChild(frame);
      return main;
    };
  }

  // _syncArchiveLayout re-renders when the element crosses the split-view
  // width threshold (ResizeObserver). View state lives on the view objects,
  // so directory, query, sort and selection survive the re-render.
  _syncArchiveLayout() {
    if (!this._layout || !this._view || !this.isConnected) return;
    if (this._archiveLayout() === this._layout) return;
    this._renderView(this._view.kind === 'archive' ? 'auto' : (this.getAttribute('mode') || 'auto'));
  }

  _archiveCountText(view, s = this._strings()) {
    if (view.query.trim()) {
      const n = searchArchiveFiles(view.tree, view.query).length;
      return s.matchCount(n);
    }
    const dir = findArchiveDir(view.tree, view.dirPath);
    const total = dir.dirs.length + dir.files.length;
    return s.itemCount(total);
  }

  // _buildArchiveBar renders the archive bar: tree/list page toggle (narrow
  // layout), parent-folder button, breadcrumb (or the active search) and the
  // item/match count. It is rebuilt in place while a search is typed, so the
  // search input itself is never replaced (that would break IME composition).
  _buildArchiveBar(doc, view) {
    const layout = this._archiveLayout();
    const s = this._strings();
    const searching = !!view.query.trim();
    const dir = findArchiveDir(view.tree, view.dirPath);
    const bar = doc.createElement('div');
    bar.className = 'owl-archive-bar';
    bar.setAttribute('part', 'archive-bar');
    if (layout === 'single') {
      // One page at a time: the toggle switches between listing and tree.
      const toggle = doc.createElement('button');
      toggle.type = 'button';
      toggle.setAttribute('part', 'archive-tree-toggle');
      toggle.textContent = view.showTree ? s.treeToggleFiles : s.treeToggleFolders;
      toggle.addEventListener('click', () => {
        view.showTree = !view.showTree;
        this._refreshArchiveChrome(view);
        const page = this.shadowRoot.querySelector('[part="archive-page"]');
        if (page) page.replaceChildren(view.showTree ? this._buildArchiveTree(doc, view) : this._buildArchiveList(doc, view));
      });
      bar.appendChild(toggle);
    }
    // One left arrow covers walking up the navigation path: the parent folder
    // inside an archive, and at a nested archive's root the way back to the
    // outer listing (same spot as the folder up button, same glyph as the
    // preview Back button).
    if ((dir.path || view.back) && !searching && !view.showTree) {
      const up = doc.createElement('button');
      up.type = 'button';
      up.setAttribute('part', 'archive-up');
      up.textContent = '←';
      if (dir.path) {
        up.setAttribute('aria-label', s.parentFolder);
        up.title = s.parentFolder;
        up.addEventListener('click', () => this._archiveNavigate(view, archiveParentPath(dir.path)));
      } else {
        const back = this._localizeBack(view.back, s);
        up.setAttribute('aria-label', back.label || s.back);
        up.title = back.title || back.label || s.back;
        up.addEventListener('click', () => {
          if (typeof view.back.onClick === 'function') view.back.onClick();
        });
      }
      bar.appendChild(up);
    }
    const crumbs = doc.createElement('nav');
    crumbs.className = 'owl-breadcrumb';
    crumbs.setAttribute('part', 'breadcrumb');
    crumbs.setAttribute('aria-label', s.archivePath);
    const addCrumb = (label, path, current, onClick) => {
      if (crumbs.childNodes.length) {
        const sep = doc.createElement('span');
        sep.className = 'owl-breadcrumb-sep';
        sep.textContent = '/';
        crumbs.appendChild(sep);
      }
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.setAttribute('part', 'breadcrumb-btn');
      btn.textContent = label;
      if (current) {
        btn.setAttribute('aria-current', 'true');
        btn.disabled = true;
      } else {
        btn.addEventListener('click', onClick || (() => this._archiveNavigate(view, path)));
      }
      crumbs.appendChild(btn);
      return btn;
    };
    if (searching) {
      const query = view.query.trim();
      addCrumb(view.name || s.archiveFallback, '', false, () => this._archiveSearch(view, ''));
      addCrumb(s.searchCrumb(query), '', true).title = query;
    } else {
      addCrumb(view.name || s.archiveFallback, '', !dir.path);
      let acc = '';
      dir.path.split('/').filter(Boolean).forEach((seg, idx, all) => {
        acc = acc ? `${acc}/${seg}` : seg;
        addCrumb(seg, acc, idx === all.length - 1);
      });
    }
    bar.appendChild(crumbs);
    const count = doc.createElement('span');
    count.className = 'owl-archive-count';
    count.setAttribute('part', 'archive-count');
    count.textContent = this._archiveCountText(view, s);
    bar.appendChild(count);
    return bar;
  }

  // _refreshArchiveChrome replaces the bar and the list/page of the archive
  // view on screen without touching the sidebar (search input, sort select,
  // tree) or the toolbar.
  _refreshArchiveChrome(view) {
    const doc = this.shadowRoot.ownerDocument;
    const bar = this.shadowRoot.querySelector('[part="archive-bar"]');
    if (bar) bar.replaceWith(this._buildArchiveBar(doc, view));
    const list = this._buildArchiveList(doc, view);
    const page = this.shadowRoot.querySelector('[part="archive-page"]');
    const old = this.shadowRoot.querySelector('[part="archive-list"]');
    if (page) page.replaceChildren(list);
    else if (old) old.replaceWith(list);
    // The query may have changed elsewhere (breadcrumb root clears it).
    const input = this.shadowRoot.querySelector('[part="archive-search"]');
    if (input && input.value !== view.query) input.value = view.query;
  }

  _renderArchive(view, ctx) {
    if (!ctx.isCurrent()) return null;
    // Re-rendering the listing already on screen (layout change) keeps its scroll.
    if (this._view === view) {
      const current = this.shadowRoot && this.shadowRoot.querySelector('[part="archive-list"]');
      if (current) view.listScroll = current.scrollTop;
    }
    const doc = this._resetShadow();
    const root = this._newRoot(doc, true);
    root.classList.add('owl-archive');
    const layout = this._archiveLayout();
    root.dataset.layout = layout;
    view.dirPath = findArchiveDir(view.tree, view.dirPath).path;
    if (!this.hasAttribute('no-toolbar')) {
      buildToolbar({ format: view.format, name: view.name }, root, doc, {
        hideName: this.hasAttribute('hide-name'),
        noToolbar: this.hasAttribute('no-toolbar'),
        noZoom: true,
        strings: this._strings(),
      });
    }
    const body = doc.createElement('div');
    body.className = 'owl-archive-frame';
    body.setAttribute('part', 'archive-frame');
    const main = doc.createElement('div');
    main.className = 'owl-archive-main';
    main.setAttribute('part', 'archive-main');
    if (layout === 'split') {
      body.appendChild(this._buildArchiveSide(doc, view));
      main.appendChild(this._buildArchiveList(doc, view));
    } else {
      main.appendChild(this._buildArchiveTools(doc, view));
      // The page holds the listing or the tree; switching replaces only this
      // container so the tools row above keeps its focus.
      const page = doc.createElement('div');
      page.className = 'owl-archive-page';
      page.setAttribute('part', 'archive-page');
      page.appendChild(view.showTree ? this._buildArchiveTree(doc, view) : this._buildArchiveList(doc, view));
      main.appendChild(page);
    }
    body.appendChild(main);
    root.appendChild(this._buildArchiveBar(doc, view));
    root.appendChild(body);
    const list = body.querySelector('[part="archive-list"]');
    const savedScroll = view.listScroll || 0;
    if (list && savedScroll > 0) {
      list.scrollTop = savedScroll;
      const restore = () => {
        if (ctx.isCurrent()) list.scrollTop = savedScroll;
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(restore);
      else setTimeout(restore, 0);
    }
    return root;
  }

  // Search and sort tools shared by the split-view sidebar and the
  // single-page tools row.
  _buildArchiveTools(doc, view) {
    const s = this._strings();
    const tools = doc.createElement('div');
    tools.className = 'owl-archive-tools';
    tools.setAttribute('part', 'archive-tools');
    const search = doc.createElement('input');
    search.type = 'search';
    search.className = 'owl-archive-search';
    search.setAttribute('part', 'archive-search');
    search.placeholder = s.searchPlaceholder;
    search.setAttribute('aria-label', s.searchArchive);
    search.value = view.query;
    search.addEventListener('input', () => this._archiveSearch(view, search.value));
    const sort = doc.createElement('select');
    sort.className = 'owl-archive-sort';
    sort.setAttribute('part', 'archive-sort');
    sort.setAttribute('aria-label', s.sortFiles);
    for (const [value, label] of [
      ['default', s.sortDefault], ['name', s.sortName], ['size', s.sortSize], ['modified', s.sortDate],
    ]) {
      const option = doc.createElement('option');
      option.value = value;
      option.textContent = label;
      sort.appendChild(option);
    }
    sort.value = view.sortKey;
    sort.addEventListener('change', () => this._archiveSort(view, sort.value, view.sortDir));
    const direction = doc.createElement('button');
    direction.type = 'button';
    direction.className = 'owl-archive-sort-dir';
    direction.setAttribute('part', 'archive-sort-dir');
    direction.dataset.dir = view.sortDir === -1 ? 'desc' : 'asc';
    direction.title = view.sortDir === -1 ? s.descending : s.ascending;
    direction.setAttribute('aria-label', direction.title);
    // Both arrows stay visible; the active direction is highlighted by CSS.
    const sortIcon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    sortIcon.setAttribute('viewBox', '0 0 10 14');
    sortIcon.setAttribute('aria-hidden', 'true');
    for (const [cls, d] of [['owl-sort-asc', 'M5 0.5 9.5 5.5H.5z'], ['owl-sort-desc', 'M5 13.5 9.5 8.5H.5z']]) {
      const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', cls);
      sortIcon.appendChild(path);
    }
    direction.appendChild(sortIcon);
    direction.disabled = view.sortKey === 'default';
    direction.addEventListener('click', () => this._archiveSort(view, view.sortKey, -view.sortDir));
    tools.append(search, sort, direction);
    return tools;
  }

  _buildArchiveSide(doc, view) {
    const side = doc.createElement('aside');
    side.className = 'owl-archive-side';
    side.setAttribute('part', 'archive-side');
    side.appendChild(this._buildArchiveTools(doc, view));
    side.appendChild(this._buildArchiveTree(doc, view));
    return side;
  }

  // Collapsible folder tree: folders only (files stay in the listing), the
  // current folder marked, ancestors kept expanded by _archiveNavigate.
  _buildArchiveTree(doc, view) {
    const s = this._strings();
    const tree = doc.createElement('div');
    tree.className = 'owl-archive-tree';
    tree.setAttribute('part', 'archive-tree');
    tree.setAttribute('role', 'tree');
    tree.setAttribute('aria-label', s.foldersAria);
    const add = (node, depth) => {
      for (const dir of sortArchiveNodes(node.dirs, { key: view.sortKey, dir: view.sortDir })) {
        const row = doc.createElement('div');
        row.className = 'owl-archive-tree-row';
        row.setAttribute('role', 'none');
        row.style.setProperty('--owl-tree-depth', String(depth));
        const open = !view.collapsed.has(dir.path);
        const hasSubdirs = dir.dirs.length > 0;
        const caret = doc.createElement('button');
        caret.type = 'button';
        caret.className = 'owl-archive-caret';
        caret.setAttribute('part', 'archive-caret');
        caret.dataset.path = dir.path;
        // Leaf folders keep the caret slot blank (no dot); their child count
        // distinguishes an empty folder from one that only holds files.
        caret.textContent = hasSubdirs ? (open ? '▾' : '▸') : '';
        caret.disabled = !hasSubdirs;
        if (hasSubdirs) caret.setAttribute('aria-label', `${open ? s.collapse : s.expand} ${dir.name}`);
        else caret.setAttribute('aria-hidden', 'true');
        caret.addEventListener('click', () => this._archiveToggleDir(view, dir.path));
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'owl-archive-tree-btn';
        btn.setAttribute('part', 'archive-tree-btn');
        btn.setAttribute('role', 'treeitem');
        btn.appendChild(archiveIcon(doc, true));
        const nameEl = doc.createElement('span');
        nameEl.className = 'owl-archive-tree-name';
        nameEl.textContent = dir.name;
        btn.appendChild(nameEl);
        btn.title = dir.path;
        if (dir.path === view.dirPath) btn.setAttribute('aria-current', 'true');
        btn.addEventListener('click', () => this._archiveNavigate(view, dir.path));
        const meta = doc.createElement('span');
        meta.className = 'owl-archive-meta';
        meta.setAttribute('part', 'archive-meta');
        meta.textContent = s.itemCount(dir.dirs.length + dir.files.length);
        row.append(caret, btn, meta);
        tree.appendChild(row);
        if (open) add(dir, depth + 1);
      }
    };
    add(view.tree, 0);
    if (!view.tree.dirs.length) {
      const empty = doc.createElement('div');
      empty.className = 'owl-archive-tree-empty';
      empty.textContent = s.noFolders;
      tree.appendChild(empty);
    }
    return tree;
  }

  // _buildArchiveList renders the current folder (folders first) or the flat
  // search results (folder path shown next to the name), in the active sort
  // order, and records the openable entries as the previous/next sequence.
  _buildArchiveList(doc, view) {
    const s = this._strings();
    const searching = !!view.query.trim();
    const dir = findArchiveDir(view.tree, view.dirPath);
    const sort = { key: view.sortKey, dir: view.sortDir };
    const dirs = searching ? [] : sortArchiveNodes(dir.dirs, sort);
    const files = searching
      ? sortArchiveNodes(searchArchiveFiles(view.tree, view.query), sort)
      : sortArchiveNodes(dir.files, sort);
    const list = doc.createElement('div');
    list.className = 'owl-archive-list';
    list.setAttribute('part', 'archive-list');
    list.setAttribute('role', 'list');
    list.tabIndex = 0;
    for (const folder of dirs) {
      const item = doc.createElement('div');
      item.className = 'owl-archive-item';
      item.setAttribute('role', 'listitem');
      const row = doc.createElement('button');
      row.type = 'button';
      row.className = 'owl-archive-row owl-archive-dir';
      row.setAttribute('part', 'archive-row');
      row.dataset.path = folder.path;
      row.appendChild(archiveIcon(doc, true));
      const nameEl = doc.createElement('span');
      nameEl.className = 'owl-archive-name';
      nameEl.setAttribute('part', 'archive-name');
      nameEl.textContent = folder.name;
      nameEl.title = folder.name;
      row.appendChild(nameEl);
      const meta = doc.createElement('span');
      meta.className = 'owl-archive-meta';
      meta.setAttribute('part', 'archive-meta');
      meta.textContent = s.itemCount(folder.dirs.length + folder.files.length);
      row.appendChild(meta);
      row.addEventListener('click', () => this._archiveNavigate(view, folder.path));
      item.appendChild(row);
      list.appendChild(item);
    }
    for (const file of files) {
      const parent = archiveParentPath(file.path);
      list.appendChild(this._entryItem(doc, file.entry, {
        name: file.name,
        pathMeta: searching && parent ? `${parent}/` : '',
        selected: file.entry.id === view.selectedId,
        onOpen: () => this._openEntry(view, file.entry),
      }));
    }
    if (!dirs.length && !files.length) {
      const empty = doc.createElement('div');
      empty.className = 'owl-archive-empty';
      empty.setAttribute('part', 'archive-empty');
      empty.textContent = searching ? s.noMatches : (dir.path ? s.emptyFolder : s.emptyArchive);
      list.appendChild(empty);
    }
    view.order = files.map((f) => f.entry).filter((entry) => entry.ir || entry.original);
    const count = this.shadowRoot && this.shadowRoot.querySelector('[part="archive-count"]');
    if (count) count.textContent = this._archiveCountText(view, s);
    return list;
  }

  // _entryItem renders one file/attachment row: icon, name, optional folder
  // path, format and status chips, size/modified metadata. Rows without a
  // preview source stay visible but disabled (one broken entry never blocks
  // browsing the rest).
  _entryItem(doc, entry, { name, pathMeta = '', selected = false, onOpen = null }) {
    const item = doc.createElement('div');
    item.className = 'owl-archive-item';
    item.setAttribute('role', 'listitem');
    const row = doc.createElement('button');
    row.type = 'button';
    row.className = 'owl-archive-row owl-archive-file';
    row.setAttribute('part', 'archive-row');
    row.dataset.entryId = entry.id;
    row.dataset.path = entry.path || name;
    row.appendChild(archiveIcon(doc, false));
    const nameEl = doc.createElement('span');
    nameEl.className = 'owl-archive-name';
    nameEl.setAttribute('part', 'archive-name');
    nameEl.textContent = name;
    nameEl.title = entry.path || name;
    row.appendChild(nameEl);
    if (pathMeta) {
      const path = doc.createElement('span');
      path.className = 'owl-archive-path';
      path.setAttribute('part', 'archive-path');
      path.textContent = pathMeta;
      row.appendChild(path);
    }
    if (entry.format) {
      const fmt = doc.createElement('span');
      fmt.className = 'owl-archive-chip';
      fmt.setAttribute('part', 'archive-format');
      fmt.textContent = entry.format.toUpperCase();
      row.appendChild(fmt);
    }
    const status = archiveEntryStatus(entry, this._lang());
    if (status) {
      const chip = doc.createElement('span');
      chip.className = 'owl-archive-chip';
      chip.setAttribute('part', 'archive-status');
      chip.textContent = status;
      if (entry.error) chip.title = entry.error;
      row.appendChild(chip);
    }
    archiveMeta(doc, row, entry);
    if (!(entry.ir || entry.original) || !onOpen) {
      row.disabled = true;
      if (entry.error) row.title = entry.error;
    } else {
      if (selected) row.dataset.selected = 'true';
      row.addEventListener('click', onOpen);
    }
    item.appendChild(row);
    return item;
  }

  showError(message) {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
    }
    const style = this.shadowRoot.ownerDocument.createElement('style');
    style.textContent = CSS;
    this.shadowRoot.innerHTML = '';
    this.shadowRoot.appendChild(style);
    const err = this.shadowRoot.ownerDocument.createElement('div');
    err.className = 'owl-error';
    err.textContent = message;
    this.shadowRoot.appendChild(err);
  }
}

// Register only in a browser context so the module stays importable elsewhere.
if (typeof window !== 'undefined' && window.customElements && !customElements.get('owl-view')) {
  customElements.define('owl-view', OwlViewElement);
}

export { OwlViewElement };
