/* GLASSES AI — artifact cards, code viewer/editor and sandboxed live preview */
(() => {
'use strict';
const { h, icon, $, Toast, Clip, Menu, Modal, clamp, isTouch } = GL;
const U = GL.U, P = GL.Projects;

const fileIcon = n => ['md', 'txt'].includes(U.extOf(n)) ? 'filetext' : 'filecode';
const canPreview = p => p.files.some(f => /\.html?$/.test(f.name));
const entryOf = p => P.file(p, 'index.html') || p.files.find(f => /\.html?$/.test(f.name));
const typeLabel = n => (U.LANG_NAME[U.langOf(n)] || (U.extOf(n).toUpperCase() + ' File'));

/* ═══════════ Artifact card in chat ═══════════ */
function projectCard(pid, opts = {}) {
  const p = P.get(pid);
  const root = h('div', { class: 'pcard', data: { pid } });
  if (!p) { root.append(h('div', { class: 'pc-missing' }, icon('alert', 'sm'), h('span', { text: 'This project is no longer stored on this device.' }))); return root; }
  renderCard(root, p, opts); return root;
}
function renderCard(root, p, opts = {}) {
  root.replaceChildren();
  const single = p.files.length === 1, size = U.kb(P.size(p));
  const title = single ? p.files[0].name : p.name + '/';
  const sub = single ? typeLabel(p.files[0].name) + ' · ' + size : p.files.length + ' files · ' + size;
  const head = h('div', { class: 'pc-head' },
    h('div', { class: 'pc-tile', 'aria-hidden': 'true' }, icon(single ? fileIcon(p.files[0].name) : 'folder', 'lg'), single ? h('span', { class: 'pc-ext', text: U.extOf(p.files[0].name).toUpperCase().slice(0, 4) }) : null),
    h('div', { class: 'pc-meta' }, h('div', { class: 'pc-title' }, h('span', { text: title }), p.version > 1 ? h('span', { class: 'pc-ver', text: 'v' + p.version }) : null), h('div', { class: 'pc-sub', text: sub })));
  root.append(head);
  if (p.desc) root.append(h('p', { class: 'pc-desc', text: p.desc }));
  if (!single) {
    root.append(h('ul', { class: 'pc-files' }, p.files.map(f => h('li', {},
      h('button', { class: 'pc-file', type: 'button', onclick: () => Viewer.open(p.id, { file: f.name }), 'aria-label': 'Open ' + f.name }, icon(fileIcon(f.name), 'sm'), h('span', { class: 'pf-n', text: f.name }), h('span', { class: 'pf-s', text: U.kb(U.bytes(f.content)) })),
      h('button', { class: 'icon-btn sm-btn', type: 'button', 'aria-label': 'Download ' + f.name, title: 'Download ' + f.name, onclick: () => U.downloadFile(f.name, f.content) }, icon('download', 'sm'))))));
  }
  const act = (label, ic, fn, cls = '') => h('button', { class: 'pc-btn ' + cls, type: 'button', onclick: fn }, icon(ic, 'sm'), h('span', { text: label }));
  const acts = h('div', { class: 'pc-actions' },
    act('Open', 'code', () => Viewer.open(p.id, {}), 'primary'),
    canPreview(p) ? act('Preview', 'play', () => Viewer.open(p.id, { mode: 'preview' })) : null,
    act('Download', 'download', () => Actions.download(p)),
    act('Share', 'share', () => Actions.share(p)),
    h('button', { class: 'pc-btn icon-only', type: 'button', 'aria-label': 'Copy', title: 'Copy', onclick: () => Actions.copy(p) }, icon('copy', 'sm')));
  root.append(acts);
}
document.addEventListener('glasses:project', e => {
  document.querySelectorAll('.pcard[data-pid="' + e.detail + '"]').forEach(n => { const p = P.get(e.detail); if (p) renderCard(n, p); });
});

const Actions = {
  download(p) {
    if (p.files.length === 1) return U.downloadFile(p.files[0].name, p.files[0].content);
    U.saveBlob(U.makeZip(p.files, p.name), p.name + '.zip'); Toast.show('Downloaded ' + p.name + '.zip');
  },
  async copy(p, name) {
    const f = name ? P.file(p, name) : null;
    const txt = f ? f.content : p.files.length === 1 ? p.files[0].content : p.files.map(x => '/* ===== ' + x.name + ' ===== */\n' + x.content).join('\n\n');
    Toast.show((await Clip.copy(txt)) ? (f || p.files.length === 1 ? 'Code copied' : 'All files copied') : 'Copy failed');
  },
  async share(p, name) {
    const f = name ? P.file(p, name) : null;
    if (f || p.files.length === 1) { const x = f || p.files[0]; return U.shareFiles({ title: x.name, files: [x] }); }
    const zip = new File([U.makeZip(p.files, p.name)], p.name + '.zip', { type: 'application/zip' });
    let ok = false;
    try { if (navigator.canShare && navigator.canShare({ files: [zip] })) { await navigator.share({ files: [zip], title: p.name }); ok = true; } } catch (e) { if (e && e.name === 'AbortError') return; }
    if (!ok) U.shareFiles({ title: p.name, files: p.files, blobs: null });
  }
};

/* ═══════════ Preview document builder ═══════════ */
const BRIDGE = `<script>(function(){
try{localStorage.length}catch(e){var m={},s={getItem:function(k){return k in m?m[k]:null},setItem:function(k,v){m[k]=String(v)},removeItem:function(k){delete m[k]},clear:function(){m={}},key:function(i){return Object.keys(m)[i]||null},get length(){return Object.keys(m).length}};try{Object.defineProperty(window,'localStorage',{value:s,configurable:true});Object.defineProperty(window,'sessionStorage',{value:s,configurable:true})}catch(x){}}
function post(l,a){try{parent.postMessage({glasses:'log',level:l,msg:Array.prototype.map.call(a,function(x){try{return typeof x==='string'?x:(x&&x.stack)||JSON.stringify(x)}catch(e){return String(x)}}).join(' ')},'*')}catch(e){}}
['error','warn'].forEach(function(l){var o=console[l];console[l]=function(){post(l,arguments);o.apply(console,arguments)}});
addEventListener('error',function(e){post('error',[e.message+(e.lineno?' (line '+e.lineno+')':'')])});
addEventListener('unhandledrejection',function(e){post('error',['Unhandled promise rejection: '+(e.reason&&e.reason.message||e.reason)])});
})();<\/script>`;
function dataModule(p, name, depth, seen) {
  const f = P.file(p, name); if (!f) return null;
  let src = f.content;
  if (depth < 3) src = rewriteImports(p, src, depth + 1, seen);
  return 'data:text/javascript;charset=utf-8,' + encodeURIComponent(src);
}
function rewriteImports(p, src, depth, seen) {
  return src.replace(/(from\s*|import\s*\(?\s*)(['"])\.\/?([^'"]+)\2/g, (m, pre, q, name) => { const d = dataModule(p, name, depth, seen); return d ? pre + q + d + q : m; });
}
function buildDoc(p, entryName) {
  const entry = (entryName && P.file(p, entryName)) || entryOf(p);
  if (!entry) return '<!DOCTYPE html><body style="font:15px system-ui;padding:24px;color:#555">Nothing to preview.</body>';
  let html = entry.content;
  html = html.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, tag => {
    const m = /href=["']([^"']+)["']/i.exec(tag); const f = m && P.file(p, m[1].replace(/^\.\//, ''));
    return f ? '<style data-file="' + f.name + '">' + f.content.replace(/<\/style/gi, '<\\/style') + '</style>' : tag;
  });
  html = html.replace(/<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (tag, a, src, b) => {
    const f = P.file(p, src.replace(/^\.\//, '')); if (!f) return tag;
    const isMod = /type=["']module["']/i.test(a + b);
    const code = isMod ? rewriteImports(p, f.content, 1, new Set()) : f.content;
    return '<script' + (isMod ? ' type="module"' : '') + ' data-file="' + f.name + '">' + code.replace(/<\/script/gi, '<\\/script') + '<\/script>';
  });
  // inline module scripts importing project files
  html = html.replace(/<script\b([^>]*type=["']module["'][^>]*)>([\s\S]*?)<\/script>/gi, (tag, a, code) => /\bsrc=/.test(a) ? tag : '<script ' + a + '>' + rewriteImports(p, code, 1, new Set()) + '<\/script>');
  if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, m => m + BRIDGE); else html = BRIDGE + html;
  return html;
}

/* ═══════════ Viewer (code editor + preview) ═══════════ */
const Viewer = {
  layer: $('#layerViewer'), el: null, st: null,
  isOpen() { return !!this.el; },
  open(pid, { file, mode = 'code' } = {}) {
    const p = P.get(pid); if (!p) return Toast.show('Project not found');
    if (this.el) this.close(true);
    Menu.close(true);
    const st = this.st = { pid, file: file || (entryOf(p) && mode === 'code' ? (p.files[0].name) : p.files[0].name), mode, q: '', hits: [], cur: -1, editing: false, device: 'desktop', logs: [] };
    if (file && P.file(p, file)) st.file = file;
    const el = this.el = h('div', { class: 'viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Code viewer' });
    this.build(el); this.layer.append(el);
    requestAnimationFrame(() => el.classList.add('in'));
    this.prevFocus = document.activeElement;
    this.setMode(mode, true);
    el.querySelector('.vw-close').focus({ preventScroll: true });
    window.addEventListener('message', this.onMsg = e => {
      if (!e.data || e.data.glasses !== 'log' || !this.st || !this.frame || e.source !== this.frame.contentWindow) return;
      this.st.logs.push({ level: e.data.level, msg: String(e.data.msg).slice(0, 400) }); this.syncLogs();
    });
    document.addEventListener('keydown', this.onKey = e => this.key(e), true);
    document.addEventListener('fullscreenchange', this.onFs = () => { if (this.pvBox) this.pvBox.classList.toggle('is-full', document.fullscreenElement === this.pvBox || this.pvBox.classList.contains('css-full')); this.fit(); });
  },
  close(instant) {
    const el = this.el; if (!el) return;
    if (document.fullscreenElement) { try { document.exitFullscreen(); } catch (e) {} }
    window.removeEventListener('message', this.onMsg); document.removeEventListener('keydown', this.onKey, true); document.removeEventListener('fullscreenchange', this.onFs);
    if (this.ro) { this.ro.disconnect(); this.ro = null; }
    this.el = null; this.st = null; this.frame = null; this.pvBox = null;
    if (instant) { el.remove(); return; }
    el.classList.remove('in'); el.classList.add('out'); setTimeout(() => el.remove(), 260);
    if (this.prevFocus && this.prevFocus.isConnected) this.prevFocus.focus({ preventScroll: true });
  },
  key(e) {
    if (!this.el) return;
    if (e.key === 'Escape') {
      if (Menu.el || document.querySelector('#layerModal .backdrop')) return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (this.pvBox && this.pvBox.classList.contains('css-full')) return this.toggleFull();
      if (this.st.editing) return this.stopEdit(false);
      if (this.st.searchOpen) return this.toggleSearch(false);
      if (this.st.mode === 'preview') return this.setMode('code');
      this.close();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && this.st.mode === 'code') { e.preventDefault(); this.toggleSearch(true); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && this.st.editing) { e.preventDefault(); this.stopEdit(true); }
  },
  get p() { return P.get(this.st.pid); },
  get f() { return P.file(this.p, this.st.file); },

  build(el) {
    const st = this.st, p = this.p;
    const ib = (ic, label, fn, cls = '') => h('button', { class: 'icon-btn vw-ib ' + cls, type: 'button', 'aria-label': label, title: label, onclick: fn }, icon(ic));
    this.btnClose = ib('back', 'Close viewer', () => this.close(), 'vw-close');
    this.title = h('div', { class: 'vw-title' }, h('b', { text: p.files.length > 1 ? p.name + '/' : p.files[0].name }), h('span', { text: '' }));
    this.btnSearch = ib('search', 'Search in code (Ctrl+F)', () => this.toggleSearch());
    this.btnEdit = ib('edit', 'Edit file', () => this.startEdit());
    this.btnCopy = ib('copy', 'Copy code', () => P.get(st.pid) && Actions.copy(this.p, st.file));
    this.btnDl = ib('download', 'Download file', () => this.f && U.downloadFile(this.f.name, this.f.content), 'hide-sm');
    this.btnShare = ib('share', 'Share', () => Actions.share(this.p, st.file), 'hide-sm');
    this.btnMore = ib('more', 'More', () => this.more());
    this.btnPrev = h('button', { class: 'vw-pill', type: 'button', onclick: () => this.setMode('preview') }, icon('play', 'sm'), h('span', { text: 'Preview' }));
    this.tabs = h('div', { class: 'vw-tabs', role: 'tablist', 'aria-label': 'Files' });
    this.searchInput = h('input', { type: 'search', placeholder: 'Search in file', 'aria-label': 'Search in code', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' });
    this.searchCount = h('span', { class: 'vw-count', text: '' });
    this.searchBar = h('div', { class: 'vw-search', hidden: true },
      icon('search', 'sm'), this.searchInput, this.searchCount,
      h('button', { class: 'icon-btn sm-btn', type: 'button', 'aria-label': 'Previous match', onclick: () => this.step(-1) }, icon('up', 'sm')),
      h('button', { class: 'icon-btn sm-btn', type: 'button', 'aria-label': 'Next match', onclick: () => this.step(1) }, icon('down', 'sm')),
      h('button', { class: 'icon-btn sm-btn', type: 'button', 'aria-label': 'Close search', onclick: () => this.toggleSearch(false) }, icon('x', 'sm')));
    this.searchInput.addEventListener('input', () => { st.q = this.searchInput.value; this.renderCode(true); });
    this.searchInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.step(e.shiftKey ? -1 : 1); } });
    this.codeBox = h('div', { class: 'vw-code', tabindex: '0', 'aria-label': 'Code' });
    this.editBar = h('div', { class: 'vw-editbar', hidden: true }, h('span', { text: 'Editing — changes apply to preview and downloads' }), h('div', {},
      h('button', { class: 'btn ghost sm', type: 'button', text: 'Cancel', onclick: () => this.stopEdit(false) }),
      h('button', { class: 'btn primary sm', type: 'button', text: 'Save', onclick: () => this.stopEdit(true) })));
    this.status = h('div', { class: 'vw-status' }, h('span', { class: 'st-l' }), h('span', { class: 'st-r' }));
    this.codePane = h('div', { class: 'vw-pane vw-codepane' }, this.searchBar, this.editBar, this.codeBox, this.status);
    // preview pane
    this.pvDesk = h('button', { class: 'seg-btn', type: 'button', 'aria-pressed': 'true', onclick: () => this.setDevice('desktop') }, icon('monitor', 'sm'), h('span', { text: 'Desktop' }));
    this.pvMob = h('button', { class: 'seg-btn', type: 'button', 'aria-pressed': 'false', onclick: () => this.setDevice('mobile') }, icon('phone', 'sm'), h('span', { text: 'Mobile' }));
    this.pvLog = h('button', { class: 'vw-log', type: 'button', hidden: true, onclick: () => this.logPanel.toggleAttribute('hidden') }, icon('alert', 'sm'), h('span', { text: '0' }));
    const pvBar = h('div', { class: 'vw-pvbar' },
      h('button', { class: 'vw-pill', type: 'button', onclick: () => this.setMode('code') }, icon('code', 'sm'), h('span', { text: 'Code' })),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Device' }, this.pvDesk, this.pvMob),
      h('div', { class: 'pv-tools' }, this.pvLog,
        h('button', { class: 'icon-btn vw-ib', type: 'button', 'aria-label': 'Refresh preview', title: 'Refresh', onclick: () => this.refresh() }, icon('refresh')),
        h('button', { class: 'icon-btn vw-ib', type: 'button', 'aria-label': 'Fullscreen', title: 'Fullscreen', onclick: () => this.toggleFull() }, icon('expand'))));
    this.stage = h('div', { class: 'vw-stage' });
    this.logPanel = h('div', { class: 'vw-logs', hidden: true });
    this.pvBox = h('div', { class: 'vw-pv', 'data-device': 'desktop' }, pvBar, this.stage, this.logPanel,
      h('button', { class: 'pv-exit icon-btn', type: 'button', 'aria-label': 'Exit fullscreen', onclick: () => this.toggleFull() }, icon('shrink')));
    this.pvPane = h('div', { class: 'vw-pane vw-pvpane', hidden: true }, this.pvBox);
    el.append(h('header', { class: 'vw-head panel' }, this.btnClose, this.title, h('div', { class: 'vw-acts' }, this.btnPrev, this.btnSearch, this.btnEdit, this.btnCopy, this.btnDl, this.btnShare, this.btnMore)),
      this.tabs, this.codePane, this.pvPane);
    this.renderTabs();
  },
  renderTabs() {
    const p = this.p, st = this.st;
    this.tabs.replaceChildren(...p.files.map(f => h('button', { class: 'vw-tab', type: 'button', role: 'tab', 'aria-selected': String(f.name === st.file), onclick: () => this.selectFile(f.name) }, icon(fileIcon(f.name), 'sm'), h('span', { text: f.name }))));
    this.tabs.hidden = p.files.length < 2 && st.mode === 'code' && false;
    const act = this.tabs.querySelector('[aria-selected=true]'); if (act && act.scrollIntoView) act.scrollIntoView({ block: 'nearest', inline: 'center' });
    const t = this.title; t.querySelector('b').textContent = p.files.length > 1 ? p.name + '/' : p.files[0].name;
    t.querySelector('span').textContent = (p.files.length > 1 ? p.files.length + ' files · ' : U.langName ? '' : '') + U.kb(P.size(p)) + (p.version > 1 ? ' · v' + p.version : '');
    this.btnPrev.hidden = !canPreview(p);
  },
  selectFile(name) {
    if (this.st.editing) this.stopEdit(false);
    this.st.file = name; this.st.q = ''; this.searchInput.value = ''; this.renderTabs(); this.renderCode(); this.codeBox.scrollTo(0, 0);
    if (this.st.mode === 'preview') this.setMode('code');
  },
  setMode(mode, first) {
    const st = this.st; if (st.editing) this.stopEdit(false);
    st.mode = mode;
    const pv = mode === 'preview' && canPreview(this.p);
    if (mode === 'preview' && !pv) { Toast.show('This file type has no live preview'); st.mode = 'code'; }
    this.codePane.hidden = st.mode === 'preview'; this.pvPane.hidden = st.mode !== 'preview';
    this.tabs.hidden = st.mode === 'preview';
    this.el.dataset.mode = st.mode;
    ['btnSearch', 'btnEdit', 'btnCopy'].forEach(k => { this[k].hidden = st.mode === 'preview'; });
    this.btnPrev.hidden = !canPreview(this.p) || st.mode === 'preview';
    if (st.mode === 'preview') { this.mountPreview(); } else { this.unmountPreview(); this.renderCode(); }
  },
  /* code view */
  renderCode(keepScroll) {
    const f = this.f, st = this.st; if (!f) return;
    const lang = U.langOf(f.name), lines = U.highlightLines(f.content, lang);
    const box = this.codeBox, top = keepScroll ? box.scrollTop : 0;
    const wrap = h('div', { class: 'cv', role: 'presentation' });
    const q = st.q, hits = [];
    lines.forEach((frag, i) => {
      const lc = h('span', { class: 'lc' }, frag);
      if (!frag.childNodes.length) lc.append('\u200b');
      if (q) markIn(lc, q, hits);
      wrap.append(h('div', { class: 'cl' }, h('span', { class: 'ln', 'aria-hidden': 'true', text: String(i + 1) }), lc));
    });
    box.replaceChildren(wrap);
    st.hits = hits; if (!hits.length) st.cur = -1; else if (st.cur < 0 || st.cur >= hits.length) st.cur = 0;
    this.markCur(!keepScroll || !!q);
    if (keepScroll) box.scrollTop = top;
    this.status.querySelector('.st-l').textContent = U.LANG_NAME[lang] || lang.toUpperCase();
    this.status.querySelector('.st-r').textContent = lines.length + ' lines · ' + U.kb(U.bytes(f.content));
    this.searchCount.textContent = q ? (hits.length ? (st.cur + 1) + '/' + hits.length : 'No results') : '';
  },
  markCur(scroll) {
    const st = this.st;
    st.hits.forEach((m, i) => m.classList.toggle('cur', i === st.cur));
    if (scroll && st.cur >= 0 && st.hits[st.cur]) st.hits[st.cur].scrollIntoView({ block: 'center', inline: 'nearest' });
  },
  step(d) {
    const st = this.st; if (!st.hits.length) return;
    st.cur = (st.cur + d + st.hits.length) % st.hits.length; this.markCur(true);
    this.searchCount.textContent = (st.cur + 1) + '/' + st.hits.length;
  },
  toggleSearch(force) {
    const st = this.st, on = force != null ? force : !st.searchOpen;
    if (on && st.mode !== 'code') return;
    st.searchOpen = on; this.searchBar.hidden = !on; this.btnSearch.classList.toggle('on', on);
    if (on) { this.searchInput.focus(); this.searchInput.select(); }
    else { st.q = ''; this.searchInput.value = ''; this.renderCode(true); }
  },
  /* editing */
  startEdit() {
    const st = this.st, f = this.f; if (!f || st.editing) return;
    st.editing = true; this.editBar.hidden = false; this.btnEdit.classList.add('on');
    const ta = h('textarea', { class: 'vw-ta', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', 'aria-label': 'Edit ' + f.name });
    ta.value = f.content; this.ta = ta;
    ta.addEventListener('keydown', e => {
      if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText('  ', s, ta.selectionEnd, 'end'); }
    });
    this.codeBox.replaceChildren(ta); ta.focus();
  },
  stopEdit(save) {
    const st = this.st; if (!st.editing) return;
    if (save && this.ta) {
      const p = this.p, v = this.ta.value;
      if (v !== this.f.content) { const files = p.files.map(x => x.name === st.file ? { ...x, content: v } : { ...x }); P.update(p, files, 'Edited manually'); document.dispatchEvent(new CustomEvent('glasses:project', { detail: p.id })); Toast.show('Saved'); }
    }
    st.editing = false; this.editBar.hidden = true; this.btnEdit.classList.remove('on'); this.ta = null; this.renderTabs(); this.renderCode();
  },
  more() {
    const p = this.p, st = this.st;
    Menu.open(this.btnMore, [
      { icon: 'download', label: p.files.length > 1 ? 'Download project (.zip)' : 'Download file', onClick: () => Actions.download(p) },
      { icon: 'copy', label: p.files.length > 1 ? 'Copy all files' : 'Copy code', onClick: () => Actions.copy(p) },
      { icon: 'share', label: 'Share project', onClick: () => Actions.share(p) },
      ...(canPreview(p) ? ['sep', { icon: 'play', label: 'Live preview', onClick: () => this.setMode('preview') }] : [])
    ], { align: 'right' });
  },
  /* preview */
  mountPreview() {
    const st = this.st, p = this.p; st.logs = []; this.syncLogs();
    this.stage.replaceChildren();
    const frame = h('iframe', { class: 'vw-frame', title: 'Preview — ' + p.name, sandbox: 'allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock', referrerpolicy: 'no-referrer', loading: 'eager' });
    const wrap = h('div', { class: 'vw-dev' }, frame);
    this.stage.append(wrap); this.frame = frame; this.devWrap = wrap;
    frame.srcdoc = buildDoc(p, /\.html?$/.test(st.file) ? st.file : null);
    this.ro = new ResizeObserver(() => this.fit()); this.ro.observe(this.stage);
    this.setDevice(st.device, true);
  },
  unmountPreview() { if (this.ro) { this.ro.disconnect(); this.ro = null; } if (this.frame) { this.frame.src = 'about:blank'; } this.stage.replaceChildren(); this.frame = null; },
  refresh() {
    if (!this.frame) return; const st = this.st; st.logs = []; this.syncLogs();
    this.frame.srcdoc = buildDoc(this.p, /\.html?$/.test(st.file) ? st.file : null);
    Toast.show('Preview refreshed');
  },
  setDevice(d, quiet) {
    const st = this.st; st.device = d;
    this.pvBox.dataset.device = d;
    this.pvDesk.setAttribute('aria-pressed', String(d === 'desktop')); this.pvMob.setAttribute('aria-pressed', String(d === 'mobile'));
    this.fit();
  },
  fit() {
    if (!this.devWrap || !this.stage) return;
    const s = this.stage, w = this.devWrap;
    if (this.st.device === 'mobile') {
      const W = 390, H = 800, pad = 28, k = Math.min(1, (s.clientWidth - pad) / (W + 24), (s.clientHeight - pad) / (H + 24));
      w.style.cssText = 'width:' + W + 'px;height:' + H + 'px;transform:scale(' + Math.max(.3, k) + ');';
      w.parentElement.style.setProperty('--sc', Math.max(.3, k));
    } else { w.style.cssText = ''; s.style.removeProperty('--sc'); }
  },
  toggleFull() {
    const box = this.pvBox; if (!box) return;
    const full = document.fullscreenElement === box || box.classList.contains('css-full');
    if (full) { if (document.fullscreenElement) { try { document.exitFullscreen(); } catch (e) {} } box.classList.remove('css-full', 'is-full'); this.fit(); return; }
    if (box.requestFullscreen) { box.requestFullscreen().catch(() => { box.classList.add('css-full', 'is-full'); this.fit(); }); }
    else { box.classList.add('css-full', 'is-full'); }
    setTimeout(() => this.fit(), 120);
  },
  syncLogs() {
    const logs = this.st.logs; this.pvLog.hidden = !logs.length; this.pvLog.querySelector('span').textContent = String(logs.length);
    this.logPanel.replaceChildren(...logs.slice(-30).map(l => h('div', { class: 'lg lg-' + l.level, text: l.msg })));
    if (!logs.length) this.logPanel.hidden = true;
  }
};

function markIn(root, q, hits) {
  const ql = q.toLowerCase(), walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(n => {
    const text = n.nodeValue, low = text.toLowerCase(); let i = low.indexOf(ql), last = 0; if (i < 0) return;
    const frag = document.createDocumentFragment();
    while (i >= 0) {
      if (i > last) frag.append(text.slice(last, i));
      const m = document.createElement('mark'); m.className = 'hit'; m.textContent = text.slice(i, i + q.length); frag.append(m); hits.push(m);
      last = i + q.length; i = low.indexOf(ql, last);
    }
    if (last < text.length) frag.append(text.slice(last));
    n.parentNode.replaceChild(frag, n);
  });
}

GL.UI = { projectCard, Actions };
GL.Viewer = Viewer;
GL.Viewer.buildDoc = buildDoc;
})();
