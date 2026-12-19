(() => {
'use strict';

/* ═══════════════════════════════════════════════════════════
   UTILITIES
   ═══════════════════════════════════════════════════════════ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const root = document.documentElement;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const isTouch = window.matchMedia('(pointer: coarse)').matches;
const SVGNS = 'http://www.w3.org/2000/svg';
const abortErr = () => Object.assign(new Error('Aborted'), { name: 'AbortError' });

function icon(name, cls = '') {
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('class', ('ic ' + cls).trim());
  s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(SVGNS, 'use');
  u.setAttribute('href', '#i-' + name);
  s.appendChild(u);
  return s;
}

/** Tiny safe DOM builder: text always goes through textContent / text nodes. */
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'data') Object.assign(e.dataset, v);
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid);
  return e;
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(abortErr());
    let t;
    const onAbort = () => { clearTimeout(t); reject(abortErr()); };
    t = setTimeout(() => { if (signal) signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function cssMs(name) {
  const s = getComputedStyle(root).getPropertyValue(name).trim();
  if (s.endsWith('ms')) return parseFloat(s) || 0;
  if (s.endsWith('s')) return (parseFloat(s) || 0) * 1000;
  return 0;
}
const fmtTime = ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const fmtDay = ts => new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short' });
function fmtSize(b) {
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(b < 10240 ? 1 : 0) + ' KB';
  return (b / 1048576).toFixed(1) + ' MB';
}
function fmtNum(n) {
  if (Number.isInteger(n)) return String(n);
  return String(parseFloat(n.toPrecision(10)));
}
const hasCyr = s => /[а-яіїєґё]/i.test(s);

/** Double-tap protection for elements marked data-guard */
document.addEventListener('click', e => {
  const t = e.target.closest('[data-guard]');
  if (!t) return;
  const now = performance.now();
  if (now - (t._lastClick == null ? -1e9 : t._lastClick) < 450) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  t._lastClick = now;
}, true);

/* ═══════════════════════════════════════════════════════════
   LOGO (faithful vector reconstruction of the supplied mark)
   ═══════════════════════════════════════════════════════════ */
const Logo = {
  LEAF: 'M14 38C16 24 32 22 52 27C85 36 120 60 140 100C147 113 148 118 143 120C132 124 112 125 90 121C55 115 32 90 19 60C15 52 13 45 14 38Z',
  MOUTH: 'M456 152C460 134 478 106 506 105C530 105 548 118 558 132C563 140 566 149 561 153C556 156 550 148 538 143C522 137 506 136 486 143C474 148 466 155 459 155Z',
  create(variant) {
    const tiny = variant === 'mark' ? ' tiny' : '';
    const t = document.createElement('template');
    t.innerHTML =
      '<svg class="logo' + tiny + '" viewBox="0 0 858 236" role="img" aria-label="GLASSES" focusable="false">' +
      '<path class="leaf" d="' + this.LEAF + '"/>' +
      '<g class="lens"><ellipse cx="299" cy="117" rx="126" ry="107"/><ellipse class="hi" cx="240" cy="76" rx="28" ry="21" transform="rotate(-35 240 76)"/></g>' +
      '<path class="mouth" d="' + this.MOUTH + '"/>' +
      '<g class="lens"><ellipse cx="718" cy="117" rx="126" ry="107"/><ellipse class="hi" cx="658" cy="76" rx="28" ry="21" transform="rotate(-35 658 76)"/></g>' +
      '</svg>';
    return t.content.firstElementChild;
  },
  hydrate(scope = document) {
    $$('[data-logo]', scope).forEach(n => { if (!n.firstChild) n.appendChild(this.create(n.dataset.logo)); });
  }
};

/** App icon: drawn on a canvas from the same paths, used as favicon / apple-touch-icon. */
const AppIcon = {
  install() {
    try {
      const S = 512, c = document.createElement('canvas');
      c.width = c.height = S;
      const x = c.getContext('2d');
      const r = 112;
      x.fillStyle = '#0b0b0b';
      x.beginPath();
      x.moveTo(r, 0); x.arcTo(S, 0, S, S, r); x.arcTo(S, S, 0, S, r); x.arcTo(0, S, 0, 0, r); x.arcTo(0, 0, S, 0, r);
      x.closePath(); x.fill();
      const k = (S * 0.8) / 858;
      x.save();
      x.translate(S * 0.1, (S - 236 * k) / 2);
      x.scale(k, k);
      x.fillStyle = '#ffffff';
      x.fill(new Path2D(Logo.LEAF));
      x.fill(new Path2D(Logo.MOUTH));
      [[299, 240], [718, 658]].forEach(([cx, hx]) => {
        x.beginPath(); x.ellipse(cx, 117, 126, 107, 0, 0, Math.PI * 2); x.fill();
        x.save(); x.fillStyle = '#0b0b0b'; x.beginPath();
        x.ellipse(hx, 76, 28, 21, -35 * Math.PI / 180, 0, Math.PI * 2); x.fill(); x.restore();
      });
      x.restore();
      const url = c.toDataURL('image/png');
      [['icon', 'image/png'], ['apple-touch-icon', null]].forEach(([rel, type]) => {
        const l = document.createElement('link'); l.rel = rel; if (type) l.type = type; l.href = url; document.head.appendChild(l);
      });
    } catch (e) { /* icon is optional */ }
  }
};

/* ═══════════════════════════════════════════════════════════
   TOAST
   ═══════════════════════════════════════════════════════════ */
const Toast = {
  root: $('#toasts'),
  show(msg, opts = {}) {
    const { action, onAction, ms = 2400 } = opts;
    let gone = false;
    const dismiss = () => {
      if (gone) return; gone = true;
      el.classList.add('out');
      setTimeout(() => el.remove(), cssMs('--t-fast') + 30);
    };
    const el = h('div', { class: 'toast panel', role: 'status' },
      h('span', { text: msg }),
      action ? h('button', { class: 'toast-act', type: 'button', text: action, onclick: () => { if (onAction) onAction(); dismiss(); } }) : null);
    this.root.appendChild(el);
    while (this.root.children.length > 2) this.root.firstElementChild.remove();
    setTimeout(dismiss, ms);
  }
};

/* ═══════════════════════════════════════════════════════════
   STORAGE MANAGER (safe localStorage with in-memory fallback)
   ═══════════════════════════════════════════════════════════ */
const Storage = (() => {
  const P = 'glasses.v1.';
  const mem = {};
  let warned = false;
  const ls = () => { try { return window.localStorage; } catch (e) { return null; } };
  return {
    get(key, fb) {
      try { const s = ls(); const raw = s ? s.getItem(P + key) : null; if (raw != null) return JSON.parse(raw); } catch (e) {}
      return key in mem ? mem[key] : fb;
    },
    set(key, val) {
      try {
        const s = ls(); if (!s) throw new Error('no storage');
        s.setItem(P + key, JSON.stringify(val, (k, v) => (k.charAt(0) === '_' ? undefined : v))); delete mem[key]; return true;
      } catch (e) {
        mem[key] = val;
        if (!warned) { warned = true; Toast.show('Storage is unavailable or full — changes may not persist'); }
        return false;
      }
    },
    clearAll() {
      try { const s = ls(); if (s) Object.keys(s).filter(k => k.startsWith(P)).forEach(k => s.removeItem(k)); } catch (e) {}
      Object.keys(mem).forEach(k => delete mem[k]);
    }
  };
})();

/* ═══════════════════════════════════════════════════════════
   APP STATE
   ═══════════════════════════════════════════════════════════ */
const State = {
  chats: [],
  activeId: null,
  profile: { name: 'Guest', email: 'guest@glasses.demo', avatar: null },
  ui: { generating: false, attachments: [], search: '', archivedOpen: false, sbMobile: false }
};
const attUrls = new Map(); // attachment id -> object URL (memory only, never persisted)
const attFiles = new Map(); // attachment id -> File (memory only; used by Vision / import)
/** Downscaled JPEG data URL so sent images survive a page reload. */
function makeThumb(file, max = 720) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      try {
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.72));
      } catch (e) { reject(e); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
    img.src = url;
  });
}
const GL = window.GL = { hooks: {} };

/* ═══════════════════════════════════════════════════════════
   THEME MANAGER
   ═══════════════════════════════════════════════════════════ */
const Theme = {
  mq: window.matchMedia('(prefers-color-scheme: dark)'),
  resolved() { const t = Settings.get('theme'); return t === 'system' ? (this.mq.matches ? 'dark' : 'light') : t; },
  apply(animate) {
    const r = this.resolved();
    if (animate) {
      root.classList.add('theme-anim');
      clearTimeout(this._t);
      this._t = setTimeout(() => root.classList.remove('theme-anim'), cssMs('--t-slow') + 120);
    }
    root.dataset.theme = r;
    const m = $('meta[name=theme-color]'); if (m) m.content = r === 'dark' ? '#0c0c0c' : '#f7f7f5';
  }
};

/* ═══════════════════════════════════════════════════════════
   SETTINGS MANAGER
   ═══════════════════════════════════════════════════════════ */
const Settings = (() => {
  const lowEnd = !!(navigator.deviceMemory && navigator.deviceMemory <= 2);
  const defaults = {
    theme: 'system', glass: !lowEnd, smooth: true,
    reduceMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    density: 'comfortable', enterToSend: true, timestamps: false, autoScroll: true, codeFormat: true,
    voiceInput: true, readAloud: true, voiceSpeed: 1, voiceLang: 'auto', sidebarOpen: true, memoryEnabled: true,
    agentNotify: true
  };
  let data = Object.assign({}, defaults, Storage.get('settings', {}));
  function applyOne(k) {
    const v = data[k];
    switch (k) {
      case 'theme': Theme.apply(true); break;
      case 'glass': root.dataset.glass = v ? 'on' : 'off'; break;
      case 'smooth': root.dataset.anim = v ? 'on' : 'off'; break;
      case 'reduceMotion': root.dataset.reduce = v ? '1' : '0'; break;
      case 'density': root.dataset.density = v; break;
      case 'timestamps': root.dataset.timestamps = v ? 'on' : 'off'; break;
      case 'codeFormat': root.dataset.code = v ? 'rich' : 'plain'; break;
      case 'enterToSend': Composer.updateHints(); break;
      case 'sidebarOpen': root.dataset.sbDesktop = v ? 'open' : 'closed'; break;
    }
  }
  return {
    get: k => data[k],
    set(k, v) {
      data[k] = v; Storage.set('settings', data); applyOne(k); this.syncUI();
      if (k === 'agentNotify' && v && GL.AgentRuntime) { try { GL.AgentRuntime.prepareNotifications(); } catch (e) {} }
    },
    applyAll() { Object.keys(defaults).forEach(applyOne); },
    reset() { data = Object.assign({}, defaults); Storage.set('settings', data); this.applyAll(); this.syncUI(); },
    syncUI() {
      $$('[data-key]').forEach(el => {
        const k = el.dataset.key, v = data[k];
        if (el.getAttribute('role') === 'switch') el.setAttribute('aria-checked', String(!!v));
        else if (el.classList.contains('seg-btn')) el.setAttribute('aria-pressed', String(v === el.dataset.value));
        else if (el.type === 'range') { el.value = v; const o = $('#val-' + k); if (o) o.textContent = Number(v).toFixed(1) + '×'; }
      });
    }
  };
})();

/* ═══════════════════════════════════════════════════════════
   MENU (popover) & MODAL
   ═══════════════════════════════════════════════════════════ */
const Menu = {
  el: null, anchor: null,
  layer: $('#layerMenu'),
  open(anchor, items, opts = {}) {
    const same = this.el && this.anchor === anchor;
    this.close(true);
    if (same && anchor instanceof Element) return;
    const el = h('div', { class: 'menu panel', role: 'menu' });
    items.forEach(it => {
      if (it === 'sep') { el.append(h('div', { class: 'menu-sep', role: 'separator' })); return; }
      const b = h('button', { class: 'menu-item' + (it.active ? ' active' : ''), role: 'menuitem', type: 'button', disabled: it.disabled }, icon(it.icon), h('span', { text: it.label }), it.hint ? h('span', { class: 'menu-hint', text: it.hint }) : null, it.active ? icon('check', 'sm menu-check') : null);
      b.addEventListener('click', () => { this.close(); if (it.onClick) it.onClick(); });
      el.append(b);
    });
    this.layer.append(el);
    this.el = el; this.anchor = anchor;
    if (anchor instanceof Element) anchor.setAttribute('aria-expanded', 'true');
    this.place(el, anchor, opts);
    document.addEventListener('pointerdown', this._out, true);
  },
  place(el, anchor, { up = false, align = 'right' } = {}) {
    const r = anchor instanceof Element ? anchor.getBoundingClientRect()
      : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y, width: 0 };
    const vw = window.innerWidth, vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight, m = 8;
    const mw = el.offsetWidth, mh = el.offsetHeight;
    let left = align === 'right' ? r.right - mw : r.left;
    left = clamp(left, m, Math.max(m, vw - mw - m));
    let top = up ? r.top - mh - 6 : r.bottom + 6;
    if (up && top < m) top = r.bottom + 6;
    if (!up && top + mh > vh - m) top = r.top - mh - 6;
    top = clamp(top, m, Math.max(m, vh - mh - m));
    el.style.left = left + 'px'; el.style.top = top + 'px';
    el.style.setProperty('--oy', top < r.top ? '100%' : '0');
    el.style.setProperty('--ox', Math.round((r.left + (r.width || 0) / 2) - left) + 'px');
  },
  _out: e => {
    const t = e.target;
    if (Menu.el && !Menu.el.contains(t) && !(Menu.anchor instanceof Element && Menu.anchor.contains(t))) Menu.close();
  },
  close(instant) {
    const el = this.el; if (!el) return;
    document.removeEventListener('pointerdown', this._out, true);
    if (this.anchor instanceof Element) this.anchor.removeAttribute('aria-expanded');
    this.el = null; this.anchor = null;
    if (instant) { el.remove(); return; }
    el.classList.add('out');
    setTimeout(() => el.remove(), cssMs('--t-fast') + 30);
  }
};

const Modal = (() => {
  const layer = $('#layerModal');
  const stack = [];
  function open({ title, body, actions = [], cls = '', dismissible = true, onClose }) {
    const prev = document.activeElement;
    let closed = false;
    const tid = 'mt' + uid();
    const api = {
      dismissible,
      close() {
        if (closed) return; closed = true;
        const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1);
        backdrop.classList.add('out');
        setTimeout(() => {
          backdrop.remove();
          if (onClose) onClose();
          if (prev && prev.isConnected && prev.focus) prev.focus({ preventScroll: true });
        }, cssMs('--t') + 30);
      }
    };
    const modal = h('div', { class: 'modal panel ' + cls, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': title ? tid : null },
      title ? h('h2', { class: 'modal-title', id: tid, text: title }) : null,
      h('div', { class: 'modal-body' }, body),
      actions.length ? h('div', { class: 'modal-actions' }, actions.map(a =>
        h('button', {
          class: 'btn ' + (a.kind || 'ghost'), type: 'button', text: a.label, data: a.guard ? { guard: '' } : null,
          onclick: () => { if (a.onClick && a.onClick() === false) return; if (a.close !== false) api.close(); }
        }))) : null);
    const backdrop = h('div', { class: 'backdrop' }, modal);
    backdrop.addEventListener('pointerdown', e => { if (e.target === backdrop && dismissible) api.close(); });
    layer.append(backdrop);
    stack.push(api);
    api.el = modal;
    const first = modal.querySelector('[autofocus]') || modal.querySelector('.modal-actions .btn:last-child');
    if (first) first.focus({ preventScroll: true });
    return api;
  }
  return {
    open,
    closeTop() { const t = stack[stack.length - 1]; if (t && t.dismissible) { t.close(); return true; } return false; },
    confirm(title, text, label, onYes) {
      return open({ title, body: h('p', { text }), actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label, kind: 'primary', guard: true, onClick: () => { onYes(); } }
      ] });
    }
  };
})();

/* ═══════════════════════════════════════════════════════════
   ANIMATION MANAGER — thinking orbs
   ═══════════════════════════════════════════════════════════ */
const Anim = {
  /** Thinking indicator: three separate round DOM nodes, each with its own CSS animation and delay. */
  orbs(small) {
    const w = h('span', { class: 'tdots' + (small ? ' sm' : ''), 'aria-hidden': 'true' });
    ['d1', 'd2', 'd3'].forEach(c => w.append(h('i', { class: 'tdot ' + c })));
    return w;
  }
};

/* ═══════════════════════════════════════════════════════════
   MARKDOWN RENDERER (DOM-based, XSS-safe)
   ═══════════════════════════════════════════════════════════ */
function parseBlocks(text) {
  const lines = text.split('\n'), out = [];
  let i = 0;
  const isUl = l => /^\s*[-*]\s+/.test(l), isOl = l => /^\s*\d+[.)]\s+/.test(l);
  const isFence = l => /^\s*(```|~~~)/.test(l), isH = l => /^#{1,4}\s+/.test(l);
  while (i < lines.length) {
    const line = lines[i];
    const f = line.match(/^\s*(```|~~~)\s*([\w+#-]*)\s*$/);
    if (f) {
      const buf = []; let closed = false; i++;
      while (i < lines.length) { if (lines[i].trim().startsWith(f[1])) { closed = true; i++; break; } buf.push(lines[i]); i++; }
      out.push({ t: 'code', lang: f[2] || '', code: buf.join('\n'), open: !closed }); continue;
    }
    if (!line.trim()) { i++; continue; }
    const hd = line.match(/^(#{1,4})\s+(.*)$/);
    if (hd) { out.push({ t: 'h', n: hd[1].length, text: hd[2] }); i++; continue; }
    if (isUl(line) || isOl(line)) {
      const ordered = isOl(line), items = [];
      while (i < lines.length && (ordered ? isOl(lines[i]) : isUl(lines[i]))) { items.push(lines[i].replace(/^\s*(?:[-*]|\d+[.)])\s+/, '')); i++; }
      out.push({ t: ordered ? 'ol' : 'ul', items }); continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !isFence(lines[i]) && !isH(lines[i]) && !isUl(lines[i]) && !isOl(lines[i])) { buf.push(lines[i]); i++; }
    out.push({ t: 'p', text: buf.join('\n') });
  }
  return out;
}

const INLINE_RE = /(`[^`\n]+`|\*\*[^*\n]+?\*\*|\*[^*\s][^*\n]*?\*|https?:\/\/[^\s<>)]+)/g;
function renderInline(text) {
  const frag = document.createDocumentFragment();
  text.split(INLINE_RE).forEach((part, i) => {
    if (!part) return;
    if (i % 2 === 0) {
      const lines = part.split('\n');
      lines.forEach((ln, j) => { if (j) frag.append(document.createElement('br')); if (ln) frag.append(ln); });
      return;
    }
    if (part.startsWith('`')) frag.append(h('code', { text: part.slice(1, -1) }));
    else if (part.startsWith('**')) frag.append(h('strong', { text: part.slice(2, -2) }));
    else if (part.startsWith('*')) frag.append(h('em', { text: part.slice(1, -1) }));
    else frag.append(h('a', { href: part, target: '_blank', rel: 'noopener noreferrer', text: part }));
  });
  return frag;
}

const HL_RE = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(const|let|var|function|return|if|else|for|while|async|await|new|class|import|from|export|try|catch|throw|def|print|true|false|null|undefined|of|display|grid|flex)\b|\b(\d+(?:\.\d+)?)\b/g;
function highlight(code) {
  const frag = document.createDocumentFragment();
  let last = 0, m;
  HL_RE.lastIndex = 0;
  while ((m = HL_RE.exec(code))) {
    if (m.index > last) frag.append(code.slice(last, m.index));
    const cls = m[1] ? 'tk-c' : m[2] ? 'tk-s' : m[3] ? 'tk-k' : 'tk-n';
    frag.append(h('span', { class: cls, text: m[0] }));
    last = m.index + m[0].length;
    if (m[0].length === 0) HL_RE.lastIndex++;
  }
  if (last < code.length) frag.append(code.slice(last));
  return frag;
}

function renderBlock(b) {
  switch (b.t) {
    case 'h': return h('h' + Math.min(4, b.n + 1), {}, renderInline(b.text));
    case 'ul': case 'ol': return h(b.t, {}, b.items.map(it => h('li', {}, renderInline(it))));
    case 'code': {
      const copy = h('button', { class: 'code-copy', type: 'button', 'aria-label': 'Copy code' }, icon('copy', 'xs'), h('span', { text: 'Copy' }));
      copy.addEventListener('click', async () => {
        const ok = await Clip.copy(b.code);
        const lbl = copy.querySelector('span'); lbl.textContent = ok ? 'Copied' : 'Failed';
        setTimeout(() => { lbl.textContent = 'Copy'; }, 1500);
      });
      return h('div', { class: 'code' },
        h('div', { class: 'code-head' }, h('span', { text: b.lang || 'code' }), copy),
        h('pre', {}, h('code', {}, highlight(b.code))));
    }
    default: return h('p', {}, renderInline(b.text));
  }
}

class MarkdownView {
  constructor(el) { this.el = el; this.sigs = []; }
  update(text) {
    const blocks = parseBlocks(text);
    blocks.forEach((b, i) => {
      const sig = b.t + '|' + (b.lang || '') + '|' + (b.text != null ? b.text : b.code != null ? b.code : b.items.join('\u0001'));
      if (this.sigs[i] === sig) return;
      const node = renderBlock(b);
      const old = this.el.children[i];
      if (old) old.replaceWith(node); else this.el.append(node);
      this.sigs[i] = sig;
    });
    while (this.el.children.length > blocks.length) this.el.lastElementChild.remove();
    this.sigs.length = blocks.length;
  }
}

/* ═══════════════════════════════════════════════════════════
   CLIPBOARD
   ═══════════════════════════════════════════════════════════ */
const Clip = {
  async copy(text) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (e) {}
    try {
      const ta = h('textarea', { style: 'position:fixed;left:-9999px;top:0;opacity:0;font-size:16px', readonly: true });
      ta.value = text; document.body.append(ta); ta.select(); ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch (e) { return false; }
  }
};

/* ═══════════════════════════════════════════════════════════
   DEMO AI ENGINE  (local, rule-based — NOT a neural network)
   ═══════════════════════════════════════════════════════════ */
function evalExpr(src) {
  const s = src.replace(/\s+/g, '');
  let i = 0;
  const peek = () => s[i];
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') { const o = s[i++]; const r = term(); v = o === '+' ? v + r : v - r; } return v; }
  function term() { let v = pow(); while (peek() === '*' || peek() === '/') { const o = s[i++]; const r = pow(); v = o === '*' ? v * r : v / r; } return v; }
  function pow() { const b = unary(); if (peek() === '^') { i++; return Math.pow(b, pow()); } return b; }
  function unary() { if (peek() === '-') { i++; return -unary(); } if (peek() === '+') { i++; return unary(); } return primary(); }
  function primary() {
    if (peek() === '(') { i++; const v = expr(); if (peek() !== ')') throw new Error('paren'); i++; return v; }
    const m = /^\d+(?:\.\d+)?/.exec(s.slice(i));
    if (!m) throw new Error('num');
    i += m[0].length; let v = parseFloat(m[0]);
    if (peek() === '%') { i++; v /= 100; }
    return v;
  }
  try { const v = expr(); return i === s.length ? v : null; } catch (e) { return null; }
}

const DemoAI = {
  data: null,
  load() {
    const raw = $('#demoData').textContent, out = {};
    let cat = null, buf = [];
    const flush = () => { if (cat) out[cat] = buf.join('\n').split(/\n---\n/).map(s => s.trim()).filter(Boolean); buf = []; };
    raw.split('\n').forEach(line => {
      const m = line.match(/^===\s*([\w-]+)\s*===\s*$/);
      if (m) { flush(); cat = m[1]; } else if (cat) buf.push(line);
    });
    flush();
    this.data = out;
  },
  tryMath(t) {
    if (/\d{4}-\d{2}-\d{2}/.test(t) || /\d{1,2}[-.\/]\d{1,2}[-.\/]\d{2,4}/.test(t)) return null;
    const cands = t.match(/[\d(][\d\s.,+\-*\/×÷xX^%()]*[\d)%]/g) || [];
    const hasWords = /(скільки|порахуй|обчисли|calculate|compute|=|рівно|дорівнює)/i.test(t);
    const letters = t.replace(/[^a-zа-яіїєґ]/gi, '').length;
    for (const raw of cands) {
      const s = raw.trim().replace(/(\d)\s*[xX×]\s*(?=[\d(])/g, '$1*').replace(/÷/g, '/').replace(/(\d),(\d)/g, '$1.$2').replace(/\s+/g, '');
      if (!/[+\-*\/^]/.test(s.replace(/^[-+]/, ''))) continue;
      if (!/^[\d+\-*\/^%().]+$/.test(s)) continue;
      if (!hasWords && letters > 0 && raw.length < t.length * 0.5) continue;
      const v = evalExpr(s);
      if (v == null || !isFinite(v)) continue;
      return { expr: raw.trim(), result: fmtNum(v) };
    }
    return null;
  },
  detect(text) {
    const t = text.trim(), lower = t.toLowerCase();
    if (/^\/error\b/.test(lower)) throw new Error('Simulated error (/error command)');
    const calc = this.tryMath(t);
    if (calc) return { cat: 'math-calc', vars: calc };
    const sq = lower.match(/(?:корінь(?:\s+квадратний)?(?:\s+з)?|sqrt\s*\(?)\s*(\d+(?:[.,]\d+)?)/);
    if (sq) return { cat: 'math-calc', vars: { expr: '√' + sq[1], result: fmtNum(Math.sqrt(parseFloat(sq[1].replace(',', '.')))) } };
    const rules = [
      ['time', [/котра\s+година/, /який\s+(сьогодні\s+)?(день|час)/, /яке\s+(сьогодні\s+)?число/, /what\s+time/, /what('s|\s+is)\s+the\s+(date|time)/, /today'?s\s+date/]],
      ['thanks', [/дякую/, /дякуй/, /спасибі/, /\bthanks\b/, /thank\s+you/]],
      ['identity', [/хто\s+ти/, /що\s+ти\s+таке/, /як\s+тебе\s+звати/, /твоє\s+ім/, /who\s+are\s+you/, /what\s+are\s+you/]],
      ['capabilities', [/що\s+ти\s+(вмієш|можеш)/, /допоможи/, /можливост/, /^help\b/, /what\s+can\s+you/]],
      ['greeting', [/^(привіт|вітаю|доброго|добрий|здоров|салют|хай)/, /^(hello|hi|hey|yo)\b/]],
      ['css-flex', [/flex/, /флекс/]],
      ['css-grid', [/\bgrid\b/, /грід/, /сітк/]],
      ['css', [/\bcss\b/, /стил/, /верстк/, /адаптив/, /media\s+quer/]],
      ['js-debounce', [/debounce/, /дебаунс/]],
      ['js-async', [/fetch/, /async/, /await/, /promise/, /проміс/, /асинхрон/]],
      ['js-dom', [/\bdom\b/, /addeventlistener/, /queryselector/]],
      ['js', [/javascript/, /\bjs\b/, /скрипт/, /масив/, /змінн/]],
      ['html', [/html/, /\bтег/, /семантичн/]],
      ['code', [/код(?![а-яіїєґ])/, /програм/, /python/, /пайтон/, /react/, /помилк/, /алгоритм/, /\bsql\b/, /\bgit\b/, /\bapi\b/, /debug/, /рефактор/, /\bcode\b/, /\bbug\b/]],
      ['ai', [/штучн/, /нейрон/, /\bai\b/, /\bgpt/, /chatgpt/, /\bllm\b/, /машинн/, /machine\s+learning/, /claude/, /gemini/]],
      ['math', [/математик/, /рівнянн/, /інтеграл/, /похідн/, /теорем/, /геометр/, /алгебр/, /відсотк/, /процент/, /\bmath/]],
      ['creative', [/вірш/, /поезі/, /оповідан/, /казк/, /історію/, /\bpoem/, /\bstory\b/]],
      ['writing', [/лист(?![а-яіїєґ])/, /\be-?mail\b/, /резюме/, /мотиваційн/, /напиши\s+текст/]],
      ['advice', [/порад/, /ідеї/, /ідею/, /як\s+(краще|навчитися|почати)/, /\bplan\b/, /план(?![а-яіїєґ])/]]
    ];
    for (const [cat, res] of rules) if (res.some(re => re.test(lower))) return { cat };
    return { cat: 'unknown' };
  },
  fill(str, vars) { return str.replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] != null ? vars[k] : '')); },
  respond(text, atts, avoid) {
    if (!this.data) this.load();
    const t = (text || '').trim();
    let cat, vars = {};
    if (!t && atts.length) cat = 'attach';
    else { const d = this.detect(t); cat = d.cat; vars = d.vars || {}; }
    const now = new Date();
    Object.assign(vars, {
      name: State.profile.name,
      time: now.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' }),
      date: now.toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      echo: t.replace(/\s+/g, ' ').replace(/[`*]/g, '').slice(0, 80),
      files: atts.map(a => a.name).join(', ')
    });
    let key = cat;
    if (!hasCyr(t) && /[a-z]/i.test(t) && this.data[cat + '-en']) key = cat + '-en';
    const pool = (this.data[key] || this.data.unknown).map(s => this.fill(s, vars));
    let cands = avoid ? pool.filter(s => s !== avoid) : pool;
    if (!cands.length) cands = pool;
    let out = cands[Math.floor(Math.random() * cands.length)];
    if (atts.length && t && cat !== 'attach') out += '\n\n' + this.fill(this.data.attach[0].split('\n\n')[0], vars) + ' (у демо-режимі їх вміст не аналізується).';
    return out;
  }
};

/** Provider abstraction — this is the single place to plug in a real AI backend later. */
const Provider = {
  demo: {
    name: 'demo',
    async reply({ messages, avoid }) {
      const last = messages.slice().reverse().find(m => m.role === 'user');
      return { text: DemoAI.respond(last ? last.text : '', last ? last.attachments || [] : [], avoid) };
    }
  }
  /* FUTURE — real API (call YOUR OWN backend; never put an API key in frontend code):
  api: {
    async reply({ messages, signal }) {
      const res = await fetch('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
        body: JSON.stringify({ messages: messages.map(m => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.text })) })
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return { text: (await res.json()).text };
    }
  } */
};
Provider.current = Provider.demo;

const Typewriter = {
  run(text, onUpdate, signal) {
    return new Promise((resolve, reject) => {
      // Timer-based (not rAF) so generation keeps going if the tab is briefly backgrounded.
      let i = 0, acc = 0, last = performance.now(), timer = 0;
      const cps = clamp(text.length / 5, 90, 300);
      const onAbort = () => { clearTimeout(timer); reject(abortErr()); };
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
      const step = () => {
        const now = performance.now();
        const dt = Math.min(now - last, 120); last = now;
        acc += dt * cps / 1000;
        const n = Math.floor(acc);
        if (n > 0) { acc -= n; i = Math.min(text.length, i + n); onUpdate(text.slice(0, i)); }
        if (i >= text.length) { signal.removeEventListener('abort', onAbort); return resolve(); }
        timer = setTimeout(step, 28);
      };
      timer = setTimeout(step, 28);
    });
  }
};

/* ═══════════════════════════════════════════════════════════
   STORE (persistence of chats / profile)
   ═══════════════════════════════════════════════════════════ */
const Store = {
  _t: 0,
  load() {
    const raw = Storage.get('chats', []);
    State.chats = (Array.isArray(raw) ? raw : []).filter(c => c && c.id && Array.isArray(c.messages)).map(c => ({
      id: String(c.id), title: String(c.title || 'New chat'), created: c.created || Date.now(), updated: c.updated || Date.now(),
      pinned: !!c.pinned, archived: !!c.archived, autoTitle: c.autoTitle !== false,
      messages: c.messages.filter(m => m && m.id && (m.role === 'user' || m.role === 'ai')).map(m => ({
        id: String(m.id), role: m.role, text: String(m.text || ''), ts: m.ts || Date.now(),
        attachments: Array.isArray(m.attachments) ? m.attachments : [], reaction: m.reaction || null,
        x: m.x && typeof m.x === 'object' ? m.x : undefined,
        status: m.role === 'ai' ? (['thinking', 'generating'].includes(m.status) ? 'stopped' : (m.status || 'done')) : undefined
      }))
    }));
    const p = Storage.get('profile', null);
    if (p && typeof p === 'object') Object.assign(State.profile, { name: String(p.name || 'Guest').slice(0, 32), email: String(p.email || ''), avatar: typeof p.avatar === 'string' ? p.avatar : null });
    const a = Storage.get('active', null);
    State.activeId = State.chats.some(c => c.id === a) ? a : null;
  },
  saveSoon() { clearTimeout(this._t); this._t = setTimeout(() => this.flush(), 300); },
  flush() {
    clearTimeout(this._t);
    Storage.set('chats', State.chats.filter(c => c.messages.length));
    Storage.set('active', State.activeId);
  },
  saveProfile() { Storage.set('profile', State.profile); }
};

/* ═══════════════════════════════════════════════════════════
   CHAT DATA HELPERS
   ═══════════════════════════════════════════════════════════ */
const Chats = {
  active() { return State.chats.find(c => c.id === State.activeId) || null; },
  get(id) { return State.chats.find(c => c.id === id) || null; },
  create() {
    const c = { id: uid(), title: 'New chat', created: Date.now(), updated: Date.now(), pinned: false, archived: false, autoTitle: true, messages: [] };
    State.chats.unshift(c); return c;
  },
  pruneEmpty(exceptId) { State.chats = State.chats.filter(c => c.messages.length || c.id === exceptId); },
  title(text, atts) {
    let t = (text || '').replace(/\s+/g, ' ').trim();
    if (!t && atts.length) t = atts[0].name;
    if (!t) return 'New chat';
    if (t.length > 42) { t = t.slice(0, 42); const sp = t.lastIndexOf(' '); if (sp > 20) t = t.slice(0, sp); t = t.replace(/[.,;:!?\s]+$/, '') + '…'; }
    return t;
  },
  groupOf(ts) {
    const n = new Date(); const start = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
    if (ts >= start) return 'Today';
    if (ts >= start - 7 * 864e5) return 'Previous 7 Days';
    return 'Older';
  },
  exportText(c) {
    return c.title + '\n' + '='.repeat(Math.min(40, c.title.length)) + '\n\n' +
      c.messages.map(m => (m.role === 'user' ? 'You' : 'GLASSES') + ' [' + new Date(m.ts).toLocaleString() + ']\n' + m.text).join('\n\n');
  }
};

/* ═══════════════════════════════════════════════════════════
   MESSAGE RENDERER
   ═══════════════════════════════════════════════════════════ */
class MessageView {
  constructor(msg) { this.msg = msg; this.build(); }
  cx(name, child) { return h('div', { class: 'cx cx-' + name }, h('div', { class: 'cx-in' }, child)); }
  btn(name, label, fn, cls = '') {
    return h('button', { class: 'act ' + cls, type: 'button', 'aria-label': label, title: label, onclick: fn }, icon(name));
  }
  attNode(a) {
    const url = attUrls.get(a.id) || a.thumb;
    if (a.kind === 'image' && url) return h('button', { class: 'att-img-btn', type: 'button', 'aria-label': 'Open image ' + a.name, onclick: () => GL.hooks.lightbox && GL.hooks.lightbox(url, a.name) }, h('img', { class: 'att-img', src: url, alt: a.name, loading: 'lazy' }));
    return h('div', { class: 'att-chip' }, icon(a.kind === 'image' ? 'image' : 'file', 'sm'), h('span', { text: a.name }));
  }
  build() {
    const m = this.msg;
    if (m.role === 'user') {
      this.bubble = m.text ? h('div', { class: 'bubble', text: m.text }) : null;
      this.el = h('article', { class: 'msg msg-user', data: { id: m.id } },
        GL.hooks.userTag ? GL.hooks.userTag(m) : null,
        m.attachments && m.attachments.length ? h('div', { class: 'msg-atts' }, m.attachments.map(a => this.attNode(a))) : null,
        this.bubble,
        h('div', { class: 'msg-foot' },
          h('span', { class: 'time', text: fmtTime(m.ts) }),
          this.btn('copy', 'Copy', () => Chat.copyMessage(m.id), 'act-copy'),
          this.btn('edit', 'Edit', () => Chat.startEdit(m.id), 'act-edit')));
      return;
    }
    this.thinkSlot = h('span', { class: 'slot' });
    this.thinkLabel = h('span', { class: 'shimmer think-lbl', text: 'Thinking...' });
    this.genSlot = h('span', { class: 'slot' });
    this.mdEl = h('div', { class: 'md' });
    this.xEl = h('div', { class: 'msg-x' });
    this.md = new MarkdownView(this.mdEl);
    this.errText = h('span', { class: 'err-text', text: 'Something went wrong while generating the reply.' });
    this.retryBtn = h('button', { class: 'btn ghost sm', type: 'button', text: 'Retry', data: { guard: '' }, onclick: () => Chat.regenerate(m.id) });
    this.likeBtn = this.btn('like', 'Like', () => Chat.react(m.id, 'up'), 'act-like');
    this.dislikeBtn = this.btn('dislike', 'Dislike', () => Chat.react(m.id, 'down'), 'act-dislike');
    this.readBtn = h('button', { class: 'act act-read', type: 'button', 'aria-label': 'Read aloud', title: 'Read aloud', 'aria-pressed': 'false', onclick: () => Chat.readAloud(m.id) }, icon('speaker', 'ic-speak'), icon('stop', 'ic-stop sm'));
    const regen = this.btn('refresh', 'Regenerate', () => Chat.regenerate(m.id), 'act-regen');
    regen.dataset.guard = '';
    this.el = h('article', { class: 'msg msg-ai', data: { id: m.id, state: m.status || 'done' } },
      h('div', { class: 'ai-head' }, Logo.create('mark'), h('span', { text: 'GLASSES' }), h('span', { class: 'time', text: fmtTime(m.ts) })),
      this.cx('think', h('div', { class: 'think-row' }, this.thinkSlot, this.thinkLabel)),
      this.mdEl, this.xEl,
      this.cx('gen', h('div', { class: 'gen-row' }, this.genSlot, h('span', { text: 'Generating...' }))),
      this.cx('err', h('div', { class: 'err-row' }, icon('alert', 'sm'), this.errText, this.retryBtn)),
      this.cx('acts', h('div', { class: 'actions' },
        this.btn('copy', 'Copy', () => Chat.copyMessage(m.id), 'act-copy'), regen, this.likeBtn, this.dislikeBtn, this.readBtn)));
    this.md.update(m.text);
    this.refreshX();
    this.syncReaction();
    this.setState(m.status || 'done');
  }
  setState(s) {
    if (this.msg.role !== 'ai') return;
    this.msg.status = s;
    this.el.dataset.state = s;
    this.toggleOrbs(this.thinkSlot, s === 'thinking');
    this.toggleOrbs(this.genSlot, s === 'generating');
    if (s === 'error') this.errText.textContent = 'Something went wrong while generating the reply.';
    if (s === 'stopped') this.errText.textContent = 'Response stopped.';
    this.retryBtn.hidden = s !== 'error';
  }
  toggleOrbs(slot, on) {
    clearTimeout(slot._t);
    if (on) { if (!slot.firstChild) slot.append(Anim.orbs(slot === this.genSlot)); }
    else if (slot.firstChild) slot._t = setTimeout(() => { slot.replaceChildren(); }, cssMs('--t') + 60);
  }
  setText(t) { this.md.update(t); }
  /** Real status line under the thinking dots. Ignored once the message is no longer thinking/generating. */
  setThink(text) {
    if (!this.thinkLabel) return;
    const t = String(text || '').trim();
    if (!t || this.thinkLabel.textContent === t) return;
    const st = this.msg.status;
    if (st !== 'thinking' && st !== 'generating') return;
    this.thinkLabel.textContent = t;
    this.thinkLabel.classList.remove('swap');
    void this.thinkLabel.offsetWidth;
    this.thinkLabel.classList.add('swap');
  }
  refreshX() { if (GL.hooks.renderX) GL.hooks.renderX(this); }
  syncReaction() {
    const r = this.msg.reaction;
    this.likeBtn.setAttribute('aria-pressed', String(r === 'up'));
    this.dislikeBtn.setAttribute('aria-pressed', String(r === 'down'));
  }
  setSpeaking(on) { this.readBtn.setAttribute('aria-pressed', String(on)); this.readBtn.setAttribute('aria-label', on ? 'Stop reading' : 'Read aloud'); }
  flash(btn) {
    const old = btn.firstElementChild;
    const ok = icon('check'); btn.replaceChild(ok, old);
    setTimeout(() => { if (ok.parentNode === btn) btn.replaceChild(old, ok); }, 1400);
  }
  enterEdit() {
    const ta = h('textarea', { class: 'edit-ta', rows: '1', 'aria-label': 'Edit message' });
    ta.value = this.msg.text;
    const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, window.innerHeight * 0.4) + 'px'; };
    ta.addEventListener('input', fit);
    const cancel = h('button', { class: 'btn ghost sm', type: 'button', text: 'Cancel' });
    const save = h('button', { class: 'btn primary sm', type: 'button', text: 'Save & send', data: { guard: '' } });
    const box = h('div', { class: 'edit-box panel' }, ta, h('div', { class: 'edit-actions' }, cancel, save));
    const leave = () => { box.remove(); this.el.classList.remove('editing'); };
    cancel.addEventListener('click', leave);
    save.addEventListener('click', () => { if (Chat.commitEdit(this.msg.id, ta.value)) leave(); });
    ta.addEventListener('keydown', e => { if (e.key === 'Escape') leave(); });
    this.el.classList.add('editing');
    this.el.insertBefore(box, this.el.querySelector('.msg-foot'));
    fit(); ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length);
  }
}

/* ═══════════════════════════════════════════════════════════
   THREAD (message list controller)
   ═══════════════════════════════════════════════════════════ */
const Thread = {
  root: $('#thread'), scroller: $('#chatScroll'), page: $('#page-chat'),
  toBottom: $('#toBottom'), topbar: $('#topbar'),
  views: new Map(), stick: true, _raf: 0,
  init() {
    this.scroller.addEventListener('scroll', () => {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => {
        this._raf = 0;
        const s = this.scroller, dist = s.scrollHeight - s.scrollTop - s.clientHeight;
        this.stick = dist < 90;
        this.toBottom.classList.toggle('show', dist > 260 && State.activeId && !!(Chats.active() || {messages: []}).messages.length);
        this.topbar.classList.toggle('scrolled', s.scrollTop > 4);
      });
    }, { passive: true });
    this.toBottom.addEventListener('click', () => this.scrollToBottom(true));
  },
  show(chat) {
    this.views.forEach(v => { if (v.msg.role === 'ai') { v.toggleOrbs(v.thinkSlot, false); v.toggleOrbs(v.genSlot, false); } });
    this.views.clear();
    this.root.replaceChildren();
    if (chat) chat.messages.forEach(m => this.append(m, false));
    this.syncEmpty(chat);
    this.markLast();
    this.scrollToBottom(false);
  },
  append(msg, animate = true) {
    const v = new MessageView(msg);
    if (!animate) v.el.classList.add('no-anim');
    this.views.set(msg.id, v);
    this.root.append(v.el);
    this.markLast();
    return v;
  },
  markLast() {
    let last = null;
    this.root.querySelectorAll('.msg-ai').forEach(n => { n.classList.remove('is-last'); last = n; });
    if (last) last.classList.add('is-last');
  },
  syncEmpty(chat) {
    const empty = !chat || !chat.messages.length;
    this.page.dataset.empty = empty ? '1' : '0';
    if (empty) Welcome.refresh();
    Topbar.update();
  },
  scrollToBottom(smooth) {
    this.stick = true;
    const behavior = smooth && root.dataset.anim === 'on' && root.dataset.reduce !== '1' ? 'smooth' : 'auto';
    this.scroller.scrollTo({ top: this.scroller.scrollHeight, behavior });
  },
  autoScroll() {
    if (Settings.get('autoScroll') && this.stick) this.scroller.scrollTop = this.scroller.scrollHeight;
  }
};

/* ═══════════════════════════════════════════════════════════
   WELCOME + TOPBAR
   ═══════════════════════════════════════════════════════════ */
const SUGGESTIONS = [
  'Поясни, як працює flexbox у CSS',
  'Напиши функцію debounce на JavaScript',
  'Скільки буде (128 + 72) × 3 ÷ 4?',
  'Створи сучасний сайт ресторану з адаптивним дизайном',
  'Створи зображення футуристичного автомобіля',
  'Що таке штучний інтелект простими словами?'
];
const Welcome = {
  init() {
    const box = $('#sugg');
    SUGGESTIONS.forEach(q => {
      box.append(h('button', { type: 'button', onclick: () => { if (!State.ui.generating) Chat.send(q, [], GL.hooks.beforeSend ? GL.hooks.beforeSend(q, []) : {}); } }, h('span', { text: q }), icon('up', 'sm')));
    });
  },
  refresh() {
    const hr = new Date().getHours();
    const part = hr < 5 ? 'Доброї ночі' : hr < 12 ? 'Доброго ранку' : hr < 18 ? 'Доброго дня' : 'Доброго вечора';
    $('#greetSub').textContent = part + ', ' + State.profile.name + '. Оберіть приклад або напишіть своє запитання.';
  }
};

const Topbar = {
  update() {
    const c = Chats.active();
    $('#tbCrumb').textContent = c && c.messages.length ? c.title : '';
  },
  openMore() {
    const c = Chats.active(), has = !!(c && c.messages.length);
    Menu.open($('#tbMore'), [
      { icon: 'edit', label: 'Rename chat', disabled: !has, onClick: () => { Sidebar.open(); Sidebar.startRename(c.id); } },
      { icon: 'pin', label: has && c.pinned ? 'Unpin chat' : 'Pin chat', disabled: !has, onClick: () => Chat.togglePin(c.id) },
      { icon: 'archive', label: 'Archive chat', disabled: !has, onClick: () => Chat.toggleArchive(c.id) },
      { icon: 'download', label: 'Export as text', disabled: !has, onClick: () => Chat.exportChat(c.id) },
      { icon: 'trash', label: 'Delete chat', disabled: !has, onClick: () => Chat.confirmDelete(c.id) },
      'sep',
      { icon: 'sliders', label: 'Settings', onClick: () => Router.go('settings') },
      { icon: 'user', label: 'Profile', onClick: () => Router.go('profile') }
    ]);
  }
};

/* ═══════════════════════════════════════════════════════════
   VOICE MANAGER
   ═══════════════════════════════════════════════════════════ */
const Voice = {
  SR: window.SpeechRecognition || window.webkitSpeechRecognition,
  rec: null, active: false, base: '', speakingId: null,
  canSpeak() { return 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window; },
  recogLang() {
    const l = Settings.get('voiceLang');
    return l === 'auto' ? (navigator.language || 'uk-UA') : l;
  },
  textLang(text) { return /[іїєґІЇЄҐ]/.test(text) ? 'uk-UA' : /[а-яА-ЯёЁ]/.test(text) ? 'uk-UA' : 'en-US'; },
  toggle() { this.active ? this.stop() : this.start(); },
  start() {
    if (!Settings.get('voiceInput')) return Toast.show('Voice input is turned off in Settings');
    if (!this.SR) return Toast.show('Voice input is not supported in this browser');
    try {
      const rec = new this.SR();
      rec.lang = this.recogLang(); rec.interimResults = true; rec.continuous = !isTouch; rec.maxAlternatives = 1;
      this.base = Composer.input.value ? Composer.input.value.replace(/\s+$/, '') + ' ' : '';
      rec.onresult = e => { let txt = ''; for (let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript; Composer.setText(this.base + txt); };
      rec.onerror = e => {
        const map = { 'not-allowed': 'Microphone access was denied', 'service-not-allowed': 'Microphone access was denied', 'no-speech': 'No speech detected', 'audio-capture': 'No microphone found', network: 'Voice recognition needs a network connection' };
        if (e.error !== 'aborted') Toast.show(map[e.error] || 'Voice input error');
      };
      rec.onend = () => { this.active = false; Composer.setMic(false); };
      this.rec = rec; rec.start(); this.active = true; Composer.setMic(true);
    } catch (e) { this.active = false; Composer.setMic(false); Toast.show('Could not start voice input'); }
  },
  stop() { try { if (this.rec) this.rec.stop(); } catch (e) {} this.active = false; Composer.setMic(false); },
  speak(text, onEnd) {
    if (!this.canSpeak()) { Toast.show('Read aloud is not supported in this browser'); return false; }
    const synth = window.speechSynthesis;
    synth.cancel();
    const clean = text.replace(/```[\s\S]*?```/g, ' ').replace(/~~~[\s\S]*?~~~/g, ' ').replace(/[`*#]/g, '').replace(/https?:\/\/\S+/g, '').trim();
    if (!clean) { Toast.show('Nothing to read aloud'); return false; }
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = this.textLang(clean); u.rate = Number(Settings.get('voiceSpeed')) || 1;
    const v = synth.getVoices().find(x => x.lang && x.lang.toLowerCase().startsWith(u.lang.slice(0, 2).toLowerCase()));
    if (v) u.voice = v;
    u.onend = u.onerror = () => { if (onEnd) onEnd(); };
    synth.speak(u);
    return true;
  },
  cancelSpeech() { if (this.canSpeak()) window.speechSynthesis.cancel(); }
};

/* ═══════════════════════════════════════════════════════════
   ATTACHMENT MANAGER
   ═══════════════════════════════════════════════════════════ */
const Attachments = {
  max: 10, strip: $('#attachStrip'), nodes: new Map(),
  add(files) {
    const arr = Array.from(files || []);
    for (const f of arr) {
      if (State.ui.attachments.length >= this.max) { Toast.show('You can attach up to ' + this.max + ' files'); break; }
      const isImg = (f.type || '').startsWith('image/');
      const a = { id: uid(), file: f, name: f.name || 'photo.jpg', size: f.size, type: f.type || 'application/octet-stream', kind: isImg ? 'image' : 'file', url: isImg ? URL.createObjectURL(f) : null };
      State.ui.attachments.push(a);
      attUrls.set(a.id, a.url); attFiles.set(a.id, f);
      if (isImg) makeThumb(f).then(t => { a.thumb = t; }).catch(() => {});
    }
    this.render(); Composer.refresh(); if (GL.hooks.onAttach) GL.hooks.onAttach();
  },
  remove(id) {
    const i = State.ui.attachments.findIndex(a => a.id === id);
    if (i < 0) return;
    const [a] = State.ui.attachments.splice(i, 1);
    if (a.url) { URL.revokeObjectURL(a.url); }
    attUrls.delete(id);
    const n = this.nodes.get(id);
    this.nodes.delete(id);
    if (n) { n.classList.add('out'); setTimeout(() => n.remove(), cssMs('--t-fast') + 30); }
    Composer.refresh();
  },
  render() {
    State.ui.attachments.forEach(a => {
      if (this.nodes.has(a.id)) return;
      const x = h('button', { class: 'att-x', type: 'button', 'aria-label': 'Remove ' + a.name, onclick: () => this.remove(a.id) }, icon('x'));
      const body = a.kind === 'image' && a.url
        ? h('img', { src: a.url, alt: a.name })
        : h('div', { class: 'att-file' }, icon(a.kind === 'image' ? 'image' : 'file', 'sm'), h('span', { class: 'nm' }, h('b', { text: a.name }), h('i', { text: fmtSize(a.size) })));
      const n = h('div', { class: 'att' }, body, x);
      this.nodes.set(a.id, n); this.strip.append(n);
    });
  },
  /** Called after send: ownership of object URLs moves to the sent message. */
  release() { State.ui.attachments = []; this.nodes.forEach(n => n.remove()); this.nodes.clear(); }
};

/* ═══════════════════════════════════════════════════════════
   CAMERA
   ═══════════════════════════════════════════════════════════ */
const Camera = {
  stream: null, facing: 'environment', modal: null, video: null,
  async open() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { Toast.show('Camera is not available here (a secure HTTPS context is required)'); return; }
    const video = h('video', { class: 'cam-video', autoplay: true, playsinline: true, 'aria-label': 'Camera preview' });
    video.muted = true; this.video = video;
    const flip = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Switch camera', onclick: async () => {
      this.facing = this.facing === 'environment' ? 'user' : 'environment';
      try { await this.start(); } catch (e) { Toast.show('Could not switch camera'); }
    } }, icon('refresh', 'lg'));
    const shutter = h('button', { class: 'shutter', type: 'button', 'aria-label': 'Take photo', onclick: () => this.capture() });
    const close = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close camera', onclick: () => this.modal.close() }, icon('x', 'lg'));
    this.modal = Modal.open({ cls: 'cam-modal', body: h('div', { class: 'cam' }, video, h('div', { class: 'cam-ctrl' }, flip, shutter, close)), onClose: () => this.stop() });
    try { await this.start(); }
    catch (e) {
      this.modal.close();
      const n = e && e.name;
      Toast.show(n === 'NotAllowedError' ? 'Camera access was denied' : n === 'NotFoundError' ? 'No camera found' : 'Could not start the camera');
    }
  },
  async start() {
    this.stop();
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: this.facing }, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
    this.video.srcObject = this.stream;
    try { await this.video.play(); } catch (e) {}
  },
  capture() {
    const v = this.video; if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    c.toBlob(b => {
      if (!b) return;
      Attachments.add([new File([b], 'photo-' + Date.now() + '.jpg', { type: 'image/jpeg' })]);
      this.modal.close(); Toast.show('Photo added');
    }, 'image/jpeg', 0.88);
  },
  stop() { if (this.stream) this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
};

/* ═══════════════════════════════════════════════════════════
   COMPOSER
   ═══════════════════════════════════════════════════════════ */
const Composer = {
  form: $('#composer'), input: $('#input'), sendBtn: $('#sendBtn'), plusBtn: $('#plusBtn'), micBtn: $('#micBtn'),
  init() {
    const { form, input } = this;
    input.addEventListener('input', () => { this.autosize(); this.refresh(); });
    input.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      const enter = Settings.get('enterToSend');
      if (enter ? (!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) : (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.submit(); }
    });
    input.addEventListener('focus', () => { if (isTouch) setTimeout(() => Thread.stick && Thread.scrollToBottom(false), 300); });
    form.addEventListener('submit', e => { e.preventDefault(); this.submit(); });
    this.plusBtn.addEventListener('click', () => this.openAttachMenu());
    this.micBtn.addEventListener('click', () => Voice.toggle());
    $('#fileImages').addEventListener('change', e => { Attachments.add(e.target.files); e.target.value = ''; });
    $('#fileDocs').addEventListener('change', e => { Attachments.add(e.target.files); e.target.value = ''; });
    $('#fileCapture').addEventListener('change', e => { Attachments.add(e.target.files); e.target.value = ''; });
    // paste images from clipboard
    input.addEventListener('paste', e => {
      const files = Array.from((e.clipboardData && e.clipboardData.files) || []);
      if (files.length) { e.preventDefault(); Attachments.add(files); }
    });
    new ResizeObserver(() => {
      const hgt = Math.ceil(this.form.parentElement.offsetHeight);
      root.style.setProperty('--composer-h', hgt + 'px');
      root.style.setProperty('--toast-b', (Router.page === 'chat' ? hgt + 12 : 24) + 'px');
      Thread.autoScroll();
    }).observe(this.form.parentElement);
    this.updateHints(); this.refresh();
  },
  updateHints() { this.input.enterKeyHint = Settings.get('enterToSend') ? 'send' : 'enter'; },
  autosize() {
    const i = this.input, max = Math.min(200, window.innerHeight * 0.32);
    i.style.height = 'auto';
    i.style.height = clamp(i.scrollHeight, 44, Math.max(44, max)) + 'px';
  },
  setText(t) { this.input.value = t; this.autosize(); this.refresh(); },
  setMic(on) { this.micBtn.dataset.on = String(on); this.micBtn.setAttribute('aria-pressed', String(on)); },
  refresh() {
    const has = this.input.value.trim().length > 0 || State.ui.attachments.length > 0;
    const gen = State.ui.generating;
    this.sendBtn.dataset.state = gen ? 'stop' : has ? 'ready' : 'idle';
    this.sendBtn.disabled = !gen && !has;
    this.sendBtn.setAttribute('aria-label', gen ? 'Stop generating' : 'Send message');
  },
  submit() {
    if (State.ui.generating) { Chat.stop(); return; }
    const text = this.input.value.trim();
    const atts = State.ui.attachments.slice();
    if (!text && !atts.length) return;
    if (Voice.active) Voice.stop();
    const o = GL.hooks.beforeSend ? GL.hooks.beforeSend(text, atts) : {};
    if (o && o.cancel) return;
    Chat.send(text, atts, o || {});
  },
  openAttachMenu() {
    if (GL.hooks.plusMenu) return GL.hooks.plusMenu();
    Menu.open(this.plusBtn, [
      { icon: 'image', label: 'Upload photos', onClick: () => $('#fileImages').click() },
      { icon: 'file', label: 'Upload files', onClick: () => $('#fileDocs').click() },
      { icon: 'camera', label: 'Take photo', onClick: () => $('#fileCapture').click() },
      { icon: 'scan', label: 'Camera', onClick: () => Camera.open() },
      { icon: 'mic', label: Voice.active ? 'Stop voice input' : 'Voice input', onClick: () => Voice.toggle() }
    ], { up: true, align: 'left' });
  }
};

/* ═══════════════════════════════════════════════════════════
   CHAT MANAGER (controller)
   ═══════════════════════════════════════════════════════════ */
const Chat = {
  gen: null,
  setGenerating(v) {
    State.ui.generating = v;
    Composer.refresh();
  },
  newChat({ focus = true } = {}) {
    this.stop();
    const cur = Chats.active();
    if (!(cur && !cur.messages.length)) State.activeId = Chats.create().id;
    Chats.pruneEmpty(State.activeId);
    Router.go('chat');
    Thread.show(Chats.active());
    Sidebar.render(); Sidebar.closeMobile(); Store.saveSoon();
    if (focus && !isTouch) Composer.input.focus();
  },
  open(id) {
    if (id !== State.activeId) {
      this.stop();
      State.activeId = id;
      Chats.pruneEmpty(id);
      Thread.show(Chats.active());
      Store.saveSoon();
    }
    Router.go('chat'); Sidebar.render();
  },
  send(text, atts, opts = {}) {
    let chat = Chats.active();
    if (!chat) { chat = Chats.create(); State.activeId = chat.id; }
    const msg = { id: uid(), role: 'user', text, ts: Date.now(), attachments: atts.map(a => ({ id: a.id, name: a.name, size: a.size, type: a.type, kind: a.kind, thumb: a.thumb })), x: opts.x };
    chat.messages.push(msg);
    if (chat.autoTitle && chat.messages.length === 1) chat.title = Chats.title(text, atts);
    chat.updated = Date.now();
    Attachments.release();
    Composer.setText('');
    Thread.syncEmpty(chat);
    Thread.append(msg);
    Thread.scrollToBottom(true);
    Sidebar.render(); Store.saveSoon();
    if (GL.hooks.afterUserMessage) { try { GL.hooks.afterUserMessage(chat, msg); } catch (e) {} }
    if (opts.x && opts.x.tool === 'agent' && GL.AgentRuntime && GL.CodeEngine && GL.CodeEngine.enabled()) {
      try { GL.AgentRuntime.prepareNotifications(); } catch (e) {}
    }
    this.generate(chat);
  },
  async generate(chat, opts = {}) {
    const ctrl = new AbortController();
    let ai = opts.replace, view;
    if (ai) { if (GL.hooks.beforeRegen) GL.hooks.beforeRegen(chat, ai); ai.text = ''; ai.x = undefined; ai.status = 'thinking'; ai.reaction = null; ai.ts = Date.now(); view = Thread.views.get(ai.id); view.mdEl.replaceChildren(); view.md.sigs = []; view.refreshX(); view.el.removeAttribute('data-xbusy'); view.syncReaction(); }
    else { ai = { id: uid(), role: 'ai', text: '', ts: Date.now(), status: 'thinking', reaction: null }; chat.messages.push(ai); view = Thread.append(ai); }
    view.setState('thinking');
    this.gen = { chatId: chat.id, msgId: ai.id, ctrl };
    this.setGenerating(true);
    Thread.scrollToBottom(true);
    try {
      const idx = chat.messages.indexOf(ai);
      const history = chat.messages.slice(0, idx);
      const thinkMs = 650 + Math.random() * 700;
      const ctx = { messages: history, signal: ctrl.signal, avoid: opts.avoid, chat, ai, view };
      view.setThink('Thinking...');
      let res, streamed = false;
      if (Provider.current.canStream && Provider.current.canStream(ctx)) {
        try {
          res = await Provider.current.stream(ctx, delta => {
            if (ctrl.signal.aborted) return;
            if (!ai.text) { view.setState('generating'); view.setThink('Writing response...'); }
            ai.text += delta; view.setText(ai.text); Thread.autoScroll();
          });
          streamed = true;
        } catch (streamErr) {
          if (streamErr && streamErr.name === 'AbortError') throw streamErr;
          // If nothing arrived, use the normal JSON contract; old backends do not expose SSE yet.
          if (ai.text) throw streamErr;
        }
      }
      if (!streamed) {
        [res] = await Promise.all([Provider.current.reply(ctx), sleep(thinkMs, ctrl.signal)]);
        if (ctrl.signal.aborted) throw abortErr();
        if (res.x) { ai.x = Object.assign(ai.x || {}, res.x); }
        view.el.removeAttribute('data-xbusy');
        view.setThink('Preparing response...');
        await new Promise(r => requestAnimationFrame(() => r()));
        view.setState('generating');
        view.setThink('Writing response...');
        await Typewriter.run(res.text, partial => { ai.text = partial; view.setText(partial); Thread.autoScroll(); }, ctrl.signal);
      } else {
        if (ctrl.signal.aborted) throw abortErr();
        view.el.removeAttribute('data-xbusy');
        if (res && typeof res.text === 'string' && res.text !== ai.text) { ai.text = res.text; view.setText(ai.text); }
      }
      view.setState('done'); view.refreshX();
      if (GL.hooks.afterAiMessage) { try { GL.hooks.afterAiMessage(chat, ai); } catch (e) {} }
    } catch (err) {
      view.el.removeAttribute('data-xbusy');
      if (err && err.name === 'AbortError') view.setState(ai.text || ai.x ? 'done' : 'stopped');
      else { view.setState('error'); if (err && err.userMessage) view.errText.textContent = err.userMessage; }
      view.refreshX();
    } finally {
      this.gen = null;
      this.setGenerating(false);
      chat.updated = Date.now();
      Thread.markLast(); Sidebar.render(); Store.saveSoon();
      Thread.autoScroll();
    }
  },
  stop() { if (this.gen) this.gen.ctrl.abort(); },
  regenerate(id) {
    if (State.ui.generating) return;
    const chat = Chats.active(); if (!chat) return;
    const m = chat.messages.find(x => x.id === id);
    if (!m || m.role !== 'ai') return;
    const idx = chat.messages.indexOf(m);
    chat.messages.slice(idx + 1).forEach(x => { const v = Thread.views.get(x.id); if (v) { v.el.remove(); Thread.views.delete(x.id); } });
    chat.messages.length = idx + 1;
    Voice.cancelSpeech(); this.speakingId = null;
    this.generate(chat, { replace: m, avoid: m.text });
  },
  copyMessage(id) {
    const chat = Chats.active(); const m = chat && chat.messages.find(x => x.id === id); if (!m) return;
    const v = Thread.views.get(id);
    Clip.copy(m.text).then(ok => {
      Toast.show(ok ? 'Copied' : 'Copy failed');
      if (ok && v) { const b = v.el.querySelector('.act-copy'); if (b) v.flash(b); }
    });
  },
  react(id, kind) {
    const chat = Chats.active(); const m = chat && chat.messages.find(x => x.id === id); if (!m) return;
    m.reaction = m.reaction === kind ? null : kind;
    const v = Thread.views.get(id); v.syncReaction();
    const b = kind === 'up' ? v.likeBtn : v.dislikeBtn;
    b.classList.remove('pop'); void b.offsetWidth; if (m.reaction) b.classList.add('pop');
    Store.saveSoon();
  },
  readAloud(id) {
    if (!Settings.get('readAloud')) return Toast.show('Read aloud is turned off in Settings');
    const chat = Chats.active(); const m = chat && chat.messages.find(x => x.id === id); if (!m) return;
    const prev = this.speakingId;
    if (prev) { Voice.cancelSpeech(); const pv = Thread.views.get(prev); if (pv) pv.setSpeaking(false); this.speakingId = null; if (prev === id) return; }
    const v = Thread.views.get(id);
    const ok = Voice.speak(m.text, () => { if (this.speakingId === id) this.speakingId = null; if (v) v.setSpeaking(false); });
    if (ok) { this.speakingId = id; v.setSpeaking(true); }
  },
  startEdit(id) {
    if (State.ui.generating) return Toast.show('Stop the current reply first');
    const v = Thread.views.get(id); if (v) v.enterEdit();
  },
  commitEdit(id, value) {
    const chat = Chats.active(); if (!chat) return false;
    const idx = chat.messages.findIndex(x => x.id === id); if (idx < 0) return false;
    const text = value.trim(), m = chat.messages[idx];
    if (!text && !(m.attachments && m.attachments.length)) { Toast.show('Message cannot be empty'); return false; }
    m.text = text;
    chat.messages.length = idx + 1;
    if (GL.hooks.afterUserMessage) { try { GL.hooks.afterUserMessage(chat, m); } catch (e) {} }
    if (idx === 0 && chat.autoTitle) chat.title = Chats.title(text, m.attachments || []);
    chat.updated = Date.now();
    Thread.show(chat); Sidebar.render(); Store.saveSoon();
    this.generate(chat);
    return true;
  },
  rename(id, title) {
    const c = Chats.get(id); if (!c) return;
    const t = title.replace(/\s+/g, ' ').trim().slice(0, 80);
    if (t && t !== c.title) { c.title = t; c.autoTitle = false; Store.saveSoon(); }
    Sidebar.render(); Topbar.update();
  },
  togglePin(id) {
    const c = Chats.get(id); if (!c) return;
    c.pinned = !c.pinned; Store.saveSoon(); Sidebar.render();
    Toast.show(c.pinned ? 'Chat pinned' : 'Chat unpinned');
  },
  toggleArchive(id) {
    const c = Chats.get(id); if (!c) return;
    c.archived = !c.archived; Store.saveSoon();
    const wasActive = id === State.activeId;
    if (c.archived && wasActive) this.newChat({ focus: false }); else Sidebar.render();
    Toast.show(c.archived ? 'Chat archived' : 'Chat restored', c.archived ? { action: 'Undo', onAction: () => { c.archived = false; Store.saveSoon(); Sidebar.render(); } } : {});
  },
  confirmDelete(id) {
    const c = Chats.get(id); if (!c) return;
    Modal.confirm('Delete chat?', '“' + c.title + '” and its saved memory will be permanently deleted from this device.', 'Delete', () => this.remove(id));
  },
  remove(id) {
    Sidebar.animateOut(id, () => {
      State.chats = State.chats.filter(c => c.id !== id);
      if (GL.ChatMemory) GL.ChatMemory.forgetChat(id);
      if (id === State.activeId) { State.activeId = null; this.newChat({ focus: false }); }
      else { Sidebar.render(); Store.saveSoon(); }
      Toast.show('Chat deleted');
    });
  },
  exportChat(id) {
    const c = Chats.get(id); if (!c) return;
    try {
      const url = URL.createObjectURL(new Blob([Chats.exportText(c)], { type: 'text/plain;charset=utf-8' }));
      const a = h('a', { href: url, download: (c.title.replace(/[^\p{L}\p{N}\-_ ]/gu, '').trim() || 'chat') + '.txt' });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) { Toast.show('Export is not supported here'); }
  },
  clearAll() {
    this.stop();
    State.chats = []; State.activeId = null;
    this.newChat({ focus: false }); Store.flush();
  }
};

/* ═══════════════════════════════════════════════════════════
   SIDEBAR CONTROLLER
   ═══════════════════════════════════════════════════════════ */
const Sidebar = {
  el: $('#sidebar'), list: $('#chatList'), empty: $('#chatEmpty'), mq: window.matchMedia('(max-width: 860px)'),
  seen: new Set(), first: true, _q: 0,
  init() {
    const search = $('#searchInput'), clear = $('#searchClear');
    search.addEventListener('input', () => {
      clearTimeout(this._q);
      this._q = setTimeout(() => { State.ui.search = search.value; clear.hidden = !search.value; this.render(); }, 120);
      clear.hidden = !search.value;
    });
    clear.addEventListener('click', () => { search.value = ''; State.ui.search = ''; clear.hidden = true; this.render(); search.focus(); });
    this.list.addEventListener('click', e => {
      const li = e.target.closest('.chat-item'); if (!li) return;
      const id = li.dataset.id;
      const more = e.target.closest('.ci-more');
      if (more) return this.openMenu(more, id);
      if (e.target.closest('.ci-main')) { Chat.open(id); this.closeMobile(); }
    });
    this.list.addEventListener('contextmenu', e => {
      const li = e.target.closest('.chat-item'); if (!li) return;
      e.preventDefault(); this.openMenu({ x: e.clientX, y: e.clientY }, li.dataset.id);
    });
    this.list.addEventListener('dblclick', e => {
      const t = e.target.closest('.ci-title'); if (!t || isTouch) return;
      this.startRename(t.closest('.chat-item').dataset.id);
    });
    $('#newChatBtn').addEventListener('click', () => Chat.newChat());
    $('#tbNew').addEventListener('click', () => Chat.newChat());
    $('#sbToggle').addEventListener('click', () => this.toggle());
    $('#sbClose').addEventListener('click', () => this.toggle());
    $('#scrim').addEventListener('click', () => this.closeMobile());
    $('#sbProfile').addEventListener('click', () => { Router.go('profile'); this.closeMobile(); });
    $('#sbSettings').addEventListener('click', () => { Router.go('settings'); this.closeMobile(); });
    this.mq.addEventListener('change', () => this.closeMobile());
    this.gestures();
    this.syncAria();
  },
  syncAria() {
    const open = this.mq.matches ? State.ui.sbMobile : Settings.get('sidebarOpen');
    $('#sbToggle').setAttribute('aria-expanded', String(!!open));
  },
  isOpen() { return this.mq.matches ? State.ui.sbMobile : Settings.get('sidebarOpen'); },
  open() { if (this.mq.matches) this.setMobile(true); else Settings.set('sidebarOpen', true); this.syncAria(); },
  toggle() {
    if (this.mq.matches) this.setMobile(!State.ui.sbMobile);
    else Settings.set('sidebarOpen', !Settings.get('sidebarOpen'));
    this.syncAria();
  },
  setMobile(v) { State.ui.sbMobile = v; root.dataset.sbMobile = v ? 'open' : 'closed'; this.syncAria(); },
  closeMobile() { if (State.ui.sbMobile) this.setMobile(false); },
  gestures() {
    const sb = this.el, scrim = $('#scrim');
    let sx = 0, sy = 0, dx = 0, drag = false, locked = null;
    sb.addEventListener('touchstart', e => {
      if (!this.mq.matches || !State.ui.sbMobile) return;
      const t = e.touches[0]; sx = t.clientX; sy = t.clientY; dx = 0; drag = true; locked = null;
    }, { passive: true });
    sb.addEventListener('touchmove', e => {
      if (!drag) return;
      const t = e.touches[0], mx = t.clientX - sx, my = t.clientY - sy;
      if (locked === null && (Math.abs(mx) > 10 || Math.abs(my) > 10)) {
        locked = Math.abs(mx) > Math.abs(my) * 1.4 && mx < 0;
        if (!locked) drag = false;
      }
      if (locked) {
        dx = Math.min(0, mx);
        sb.style.transition = 'none'; sb.style.transform = 'translate3d(' + dx + 'px,0,0)';
        scrim.style.transition = 'none'; scrim.style.opacity = String(clamp(1 + dx / sb.offsetWidth, 0, 1));
      }
    }, { passive: true });
    const end = () => {
      if (!locked) { drag = false; return; }
      const close = dx < -70;
      sb.style.transition = ''; scrim.style.transition = '';
      requestAnimationFrame(() => {
        sb.style.transform = ''; scrim.style.opacity = '';
        if (close) this.setMobile(false);
      });
      drag = false; locked = null;
    };
    sb.addEventListener('touchend', end); sb.addEventListener('touchcancel', end);
    // swipe from the left edge to open
    const main = $('#main'); let ex = 0, ey = 0, edge = false, done = false;
    main.addEventListener('touchstart', e => {
      const t = e.touches[0];
      edge = this.mq.matches && !State.ui.sbMobile && Router.page === 'chat' && t.clientX <= 18 && !Menu.el;
      ex = t.clientX; ey = t.clientY; done = false;
    }, { passive: true });
    main.addEventListener('touchmove', e => {
      if (!edge || done) return;
      const t = e.touches[0], mx = t.clientX - ex, my = Math.abs(t.clientY - ey);
      if (mx > 48 && mx > my * 1.6) { done = true; this.setMobile(true); }
    }, { passive: true });
  },
  /* ---- rendering ---- */
  chatItem(c, animate) {
    const active = c.id === State.activeId;
    return h('li', { class: 'chat-item' + (active ? ' active' : '') + (animate ? ' enter' : ''), data: { id: c.id } },
      h('button', { class: 'ci-main', type: 'button', 'aria-current': active ? 'true' : null },
        h('span', { class: 'ci-title', text: c.title }),
        h('span', { class: 'ci-meta' }, c.pinned ? icon('pin', 'xs') : null,
          h('span', { text: Chats.groupOf(c.updated) === 'Today' ? fmtTime(c.updated) : fmtDay(c.updated) }),
          c.archived ? h('span', { text: '· Archived' }) : null)),
      h('button', { class: 'ci-more icon-btn', type: 'button', 'aria-label': 'Chat actions', 'aria-haspopup': 'menu' }, icon('more')));
  },
  render() {
    const q = State.ui.search.trim().toLowerCase();
    const all = State.chats.filter(c => c.messages.length);
    const match = c => !q || c.title.toLowerCase().includes(q) || c.messages.some(m => m.text.toLowerCase().includes(q));
    const live = all.filter(c => !c.archived && match(c)).sort((a, b) => b.updated - a.updated);
    const archived = all.filter(c => c.archived && match(c)).sort((a, b) => b.updated - a.updated);
    const frag = document.createDocumentFragment();
    const anim = !this.first;
    const add = c => { frag.append(this.chatItem(c, anim && !this.seen.has(c.id))); this.seen.add(c.id); };
    const group = (label, items) => { if (!items.length) return; frag.append(h('li', { class: 'group-title', role: 'presentation', text: label })); items.forEach(add); };
    group('Pinned', live.filter(c => c.pinned));
    const rest = live.filter(c => !c.pinned);
    ['Today', 'Previous 7 Days', 'Older'].forEach(g => group(g, rest.filter(c => Chats.groupOf(c.updated) === g)));
    if (archived.length) {
      const open = State.ui.archivedOpen || !!q;
      frag.append(h('li', { role: 'presentation' }, h('button', {
        class: 'group-toggle', type: 'button', 'aria-expanded': String(open),
        onclick: () => { State.ui.archivedOpen = !State.ui.archivedOpen; this.render(); }
      }, icon('right', 'xs'), h('span', { text: 'Archived (' + archived.length + ')' }))));
      if (open) archived.forEach(add);
    }
    this.list.replaceChildren(frag);
    this.first = false;
    const none = !live.length && !archived.length;
    this.empty.hidden = !none;
    if (none) this.empty.textContent = all.length ? 'No chats found.' : 'No chats yet. Start a new conversation.';
    Topbar.update();
  },
  openMenu(anchor, id) {
    const c = Chats.get(id); if (!c) return;
    Menu.open(anchor, [
      { icon: 'edit', label: 'Rename', onClick: () => this.startRename(id) },
      { icon: 'pin', label: c.pinned ? 'Unpin' : 'Pin', onClick: () => Chat.togglePin(id) },
      { icon: 'archive', label: c.archived ? 'Unarchive' : 'Archive', onClick: () => Chat.toggleArchive(id) },
      'sep',
      { icon: 'trash', label: 'Delete', onClick: () => Chat.confirmDelete(id) }
    ], { align: this.mq.matches ? 'right' : 'left' });
  },
  startRename(id) {
    const li = this.list.querySelector('.chat-item[data-id="' + id + '"]');
    const c = Chats.get(id); if (!li || !c) return;
    const main = li.querySelector('.ci-main');
    const input = h('input', { class: 'ci-edit', type: 'text', maxlength: '80', 'aria-label': 'Chat name', enterkeyhint: 'done' });
    input.value = c.title;
    let finished = false;
    const finish = save => { if (finished) return; finished = true; if (save) Chat.rename(id, input.value); else this.render(); };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
    input.addEventListener('blur', () => finish(true));
    main.replaceWith(input);
    input.focus(); input.select();
  },
  animateOut(id, done) {
    const li = this.list.querySelector('.chat-item[data-id="' + id + '"]');
    if (!li) return done();
    li.classList.add('leaving');
    setTimeout(done, cssMs('--t') + 40);
  }
};

/* ═══════════════════════════════════════════════════════════
   PROFILE
   ═══════════════════════════════════════════════════════════ */
const Profile = {
  initials(name) { const p = name.trim().split(/\s+/).filter(Boolean); return ((p[0] || 'G')[0] + (p[1] ? p[1][0] : '')).toUpperCase(); },
  paintAvatar(el, p) {
    el.replaceChildren();
    if (p.avatar) el.append(h('img', { src: p.avatar, alt: '' })); else el.textContent = this.initials(p.name);
  },
  render() {
    const p = State.profile;
    $$('[data-avatar]').forEach(el => this.paintAvatar(el, p));
    $('#sbName').textContent = p.name;
    $('#pfName').textContent = p.name;
    $('#pfEmail').textContent = p.email || 'No email set';
    Welcome.refresh();
  },
  async fileToAvatar(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const S = 192, c = document.createElement('canvas'); c.width = c.height = S;
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, S, S);
      return c.toDataURL('image/jpeg', 0.84);
    } finally { URL.revokeObjectURL(url); }
  },
  edit() {
    let pending = State.profile.avatar;
    const preview = h('span', { class: 'avatar lg' });
    const nameIn = h('input', { id: 'pfNameIn', type: 'text', maxlength: '32', autocomplete: 'off', value: State.profile.name });
    const mailIn = h('input', { id: 'pfMailIn', type: 'email', maxlength: '80', autocomplete: 'off', inputmode: 'email', value: State.profile.email });
    const paint = () => this.paintAvatar(preview, { name: nameIn.value || 'Guest', avatar: pending });
    nameIn.addEventListener('input', paint);
    const pick = h('button', { class: 'btn ghost sm', type: 'button', text: 'Upload photo', onclick: () => $('#fileAvatar').click() });
    const rm = h('button', { class: 'btn ghost sm', type: 'button', text: 'Remove', onclick: () => { pending = null; paint(); } });
    const fi = $('#fileAvatar');
    const onFile = async () => {
      const f = fi.files && fi.files[0]; fi.value = '';
      if (!f) return;
      try { pending = await this.fileToAvatar(f); paint(); } catch (e) { Toast.show('Could not read this image'); }
    };
    fi.addEventListener('change', onFile);
    paint();
    Modal.open({
      title: 'Edit Profile',
      body: h('div', {},
        h('div', { class: 'av-edit' }, preview, h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, pick, rm)),
        h('div', { class: 'field' }, h('label', { for: 'pfNameIn', text: 'Username' }), nameIn),
        h('div', { class: 'field' }, h('label', { for: 'pfMailIn', text: 'Email (demo)' }), mailIn)),
      onClose: () => fi.removeEventListener('change', onFile),
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Save', kind: 'primary', onClick: () => {
          const name = nameIn.value.trim().slice(0, 32), mail = mailIn.value.trim();
          if (!name) { Toast.show('Username cannot be empty'); return false; }
          if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { Toast.show('Enter a valid email'); return false; }
          State.profile = { name, email: mail, avatar: pending };
          Store.saveProfile(); this.render(); Toast.show('Profile saved');
        } }
      ]
    });
  }
};

/* ═══════════════════════════════════════════════════════════
   SETTINGS UI
   ═══════════════════════════════════════════════════════════ */
const SETTINGS_SCHEMA = [
  { id: 'appearance', title: 'Appearance', rows: [
    { type: 'seg', key: 'theme', label: 'Theme', desc: 'Choose how GLASSES looks.', options: [['light', 'Light', 'sun'], ['dark', 'Dark', 'moon'], ['system', 'System', 'monitor']] } ] },
  { id: 'effects', title: 'Visual Effects', rows: [
    { type: 'switch', key: 'glass', label: 'Glass Effect', desc: 'Translucent glass surfaces with light reflections.' },
    { type: 'switch', key: 'smooth', label: 'Smooth Animations', desc: 'Animated transitions across the interface.' },
    { type: 'switch', key: 'reduceMotion', label: 'Reduced Motion', desc: 'Minimal movement. The thinking dots fade softly instead of bouncing.' },
    { type: 'seg', key: 'density', label: 'Interface Density', options: [['compact', 'Compact'], ['comfortable', 'Comfortable'], ['spacious', 'Spacious']] } ] },
  { id: 'chat', title: 'Chat Settings', rows: [
    { type: 'switch', key: 'enterToSend', label: 'Enter to Send', desc: 'Off: Enter adds a new line, Ctrl/Cmd+Enter sends.' },
    { type: 'switch', key: 'timestamps', label: 'Show Timestamps', desc: 'Display the time next to each message.' },
    { type: 'switch', key: 'autoScroll', label: 'Auto Scroll', desc: 'Follow new text as it appears.' },
    { type: 'switch', key: 'codeFormat', label: 'Code Formatting', desc: 'Styled code blocks with a copy button.' },
    { type: 'switch', key: 'agentNotify', label: 'Completion Notifications', desc: 'Notify you when a coding run finishes while GLASSES is in the background. The browser asks for permission first.' } ] },
  { id: 'voice', title: 'Voice', rows: [
    { type: 'switch', key: 'voiceInput', label: 'Voice Input', desc: 'Dictate messages with the microphone.' },
    { type: 'switch', key: 'readAloud', label: 'Read Aloud', desc: 'Let GLASSES read replies out loud.' },
    { type: 'range', key: 'voiceSpeed', label: 'Voice Speed', min: 0.6, max: 1.6, step: 0.1 },
    { type: 'seg', key: 'voiceLang', label: 'Voice Input Language', options: [['auto', 'Auto'], ['uk-UA', 'Українська'], ['en-US', 'English']] },
    { type: 'action', label: 'Preview Voice', desc: 'Play a short sample with the current speed.', button: 'Play', action: 'preview' } ] },
  { id: 'memory', title: 'Memory', rows: [
    { type: 'switch', key: 'memoryEnabled', label: 'Chat Memory', desc: 'Keep local notes from your chats and use relevant ones in new replies. Stored only on this device.' },
    { type: 'action', label: 'Memory Database', desc: 'Review or forget individual memories saved from earlier chats.', button: 'Open', action: 'viewMemory' },
    { type: 'action', label: 'Clear Memory', desc: 'Delete all saved memory from this device. Chats themselves stay.', button: 'Clear', action: 'clearMemory' } ] },
  { id: 'privacy', title: 'Privacy', rows: [
    { type: 'action', label: 'Clear Chat History', desc: 'Delete all chats and saved memory stored on this device.', button: 'Clear', action: 'clearChats' },
    { type: 'action', label: 'Clear Local Data', desc: 'Reset chats, memory, settings and profile.', button: 'Reset', action: 'clearData' } ] },
  { id: 'about', title: 'About', rows: [
    { type: 'info', label: 'GLASSES', value: 'Version 2.0' },
    { type: 'action', label: 'About the Project', button: 'Open', action: 'about' } ] }
];

const SettingsUI = {
  actions: {
    preview() {
      if (!Voice.canSpeak()) return Toast.show('Read aloud is not supported in this browser');
      Voice.speak('Привіт! Це GLASSES. Так звучить мій голос.');
    },
    clearChats() {
      Modal.confirm('Clear chat history?', 'All chats and saved memory will be permanently deleted from this device.', 'Clear', () => {
        Chat.clearAll();
        if (GL.ChatMemory) GL.ChatMemory.clear();
        Toast.show('Chat history and memory cleared');
      });
    },
    clearData() {
      Modal.confirm('Clear all local data?', 'Chats, memory, settings and your profile will be reset to defaults. This cannot be undone.', 'Reset', () => {
        Chat.stop(); Storage.clearAll();
        if (GL.ChatMemory) GL.ChatMemory.clear();
        State.chats = []; State.activeId = null;
        State.profile = { name: 'Guest', email: 'guest@glasses.demo', avatar: null };
        Settings.reset(); Profile.render(); Chat.newChat({ focus: false }); Toast.show('Local data cleared');
      });
    },
    viewMemory() {
      if (GL.ChatMemory) GL.ChatMemory.open();
      else Toast.show('Memory is unavailable in this browser');
    },
    clearMemory() {
      Modal.confirm('Clear all memory?', 'Saved notes from your chats will be deleted from this device. Chats themselves stay.', 'Clear', async () => {
        if (GL.ChatMemory) await GL.ChatMemory.clear();
        Toast.show('Memory cleared');
      });
    },
    about() { About.open(); }
  },
  render() {
    const rootEl = $('#settingsRoot');
    SETTINGS_SCHEMA.forEach(sec => {
      const card = h('div', { class: 'card' }, sec.rows.map(r => this.row(r)));
      rootEl.append(h('section', { id: 'sec-' + sec.id }, h('h3', { class: 'sec-title', text: sec.title }), card));
    });
    rootEl.append(h('p', { class: 'fine', text: 'GLASSES 2.0 · Frontend app + optional backend · Everything is stored locally in your browser.' }));
    Settings.syncUI();
  },
  text(r) { return h('span', { class: 'row-text' }, h('span', { class: 'row-label', text: r.label }), r.desc ? h('span', { class: 'row-desc', text: r.desc }) : null); },
  row(r) {
    if (r.type === 'switch') {
      return h('button', { class: 'row row-btn', type: 'button', role: 'switch', 'aria-checked': String(!!Settings.get(r.key)), data: { key: r.key }, onclick: () => Settings.set(r.key, !Settings.get(r.key)) },
        this.text(r), h('span', { class: 'switch', 'aria-hidden': 'true' }));
    }
    if (r.type === 'seg') {
      return h('div', { class: 'row' }, this.text(r),
        h('div', { class: 'seg', role: 'group', 'aria-label': r.label }, r.options.map(([v, l, ic]) =>
          h('button', { class: 'seg-btn', type: 'button', data: { key: r.key, value: v }, 'aria-pressed': String(Settings.get(r.key) === v), onclick: () => Settings.set(r.key, v) }, ic ? icon(ic, 'sm') : null, h('span', { text: l })))));
    }
    if (r.type === 'range') {
      const inp = h('input', { type: 'range', min: r.min, max: r.max, step: r.step, 'aria-label': r.label, data: { key: r.key } });
      inp.value = Settings.get(r.key);
      inp.addEventListener('input', () => Settings.set(r.key, parseFloat(inp.value)));
      return h('div', { class: 'row' }, this.text(r), inp, h('span', { class: 'row-val', id: 'val-' + r.key, text: Number(Settings.get(r.key)).toFixed(1) + '×' }));
    }
    if (r.type === 'action') {
      return h('div', { class: 'row' }, this.text(r), h('button', { class: 'btn ghost sm', type: 'button', text: r.button, data: { guard: '' }, onclick: () => this.actions[r.action]() }));
    }
    return h('div', { class: 'row' }, this.text(r), h('span', { class: 'row-val', text: r.value }));
  }
};

const About = {
  open() {
    Modal.open({
      title: 'About GLASSES',
      body: h('div', {},
        h('div', { style: 'width:120px;margin:0 0 14px;color:var(--text)' }, Logo.create('hero')),
        h('p', { text: 'GLASSES is a minimalist personal AI assistant. This is version 1.0 — a fully local frontend prototype built in a single HTML file.' }),
        h('p', { text: 'Replies are a local demonstration generated by simple rules, not a real neural network. The code has one clearly marked place (Provider) where a real AI API can be connected later.' }),
        h('p', { text: 'Things to try:' }),
        h('ul', {},
          h('li', {}, 'Ask about flexbox, debounce or fetch'),
          h('li', {}, 'Type an expression like ', h('code', { text: '(12 + 8) * 5' })),
          h('li', {}, 'Type ', h('code', { text: '/error' }), ' to see the error state'))),
      actions: [{ label: 'Close', kind: 'primary' }]
    });
  }
};

/* ═══════════════════════════════════════════════════════════
   ROUTER (chat / settings / profile)
   ═══════════════════════════════════════════════════════════ */
const Router = {
  page: 'chat',
  pages: ['chat', 'settings', 'profile'],
  fromHash() { const p = location.hash.replace('#', ''); return this.pages.includes(p) ? p : 'chat'; },
  go(page, opts = {}) {
    if (!this.pages.includes(page)) page = 'chat';
    const changed = page !== this.page;
    this.page = page; root.dataset.page = page;
    Menu.close(true);
    if (changed && opts.push !== false) {
      try { history.pushState({ p: page }, '', page === 'chat' ? '#' : '#' + page); } catch (e) {}
    }
    root.style.setProperty('--toast-b', (page === 'chat' ? (parseInt(getComputedStyle(root).getPropertyValue('--composer-h')) || 96) + 12 : 24) + 'px');
    if (page === 'settings') { Settings.syncUI(); $('#settingsScroll').scrollTop = opts.section ? $('#sec-' + opts.section).offsetTop - 70 : 0; }
    if (page === 'profile') { Profile.render(); $('#profileScroll').scrollTop = 0; }
    Sidebar.closeMobile();
  },
  back() {
    if (history.state && history.state.p && history.state.p !== 'chat') history.back();
    else this.go('chat', { push: false });
  },
  init() {
    window.addEventListener('popstate', () => this.go(this.fromHash(), { push: false }));
    $('#settingsBack').addEventListener('click', () => this.back());
    $('#profileBack').addEventListener('click', () => this.back());
    const bindScroll = (sc, head) => $(sc).addEventListener('scroll', e => $(head).classList.toggle('scrolled', e.target.scrollTop > 4), { passive: true });
    bindScroll('#settingsScroll', '#settingsHead'); bindScroll('#profileScroll', '#profileHead');
    $('#editProfileBtn').addEventListener('click', () => Profile.edit());
    $('#pfAppearance').addEventListener('click', () => this.go('settings', { section: 'appearance' }));
    $('#pfSettings').addEventListener('click', () => this.go('settings'));
    $('#pfAbout').addEventListener('click', () => About.open());
    const p = this.fromHash();
    if (p !== 'chat') this.go(p, { push: false }); else root.dataset.page = 'chat';
  }
};

/* ═══════════════════════════════════════════════════════════
   VIEWPORT (mobile keyboard & safe areas)
   ═══════════════════════════════════════════════════════════ */
const Viewport = {
  base: window.innerHeight, kb: false,
  init() {
    const vv = window.visualViewport, app = $('#app');
    const sync = () => {
      const hgt = vv ? vv.height : window.innerHeight, top = vv ? vv.offsetTop : 0;
      const ae = document.activeElement;
      const typing = ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT');
      if (!typing) this.base = hgt; else this.base = Math.max(this.base, hgt);
      root.style.setProperty('--app-h', hgt + 'px');
      app.style.transform = top > 0.5 ? 'translate3d(0,' + top + 'px,0)' : '';
      const kb = this.base - hgt > 150;
      root.classList.toggle('kb-open', kb);
      if (kb !== this.kb) { this.kb = kb; if (kb && Thread.stick) requestAnimationFrame(() => Thread.scrollToBottom(false)); }
      if (top > 0) window.scrollTo(0, 0);
    };
    if (vv) { vv.addEventListener('resize', sync); vv.addEventListener('scroll', sync); }
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', () => setTimeout(() => { this.base = (vv ? vv.height : window.innerHeight); sync(); }, 350));
    sync();
  }
};

/* ═══════════════════════════════════════════════════════════
   GLOBAL KEYBOARD SHORTCUTS
   ═══════════════════════════════════════════════════════════ */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (Menu.el) { Menu.close(); return; }
    if (Modal.closeTop()) return;
    if (Sidebar.mq.matches && State.ui.sbMobile) { Sidebar.closeMobile(); return; }
    if (Router.page !== 'chat') Router.back();
    return;
  }
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); Chat.newChat(); }
  else if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); Sidebar.open(); setTimeout(() => $('#searchInput').focus(), 60); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) Store.flush(); });
window.addEventListener('pagehide', () => { Store.flush(); Voice.cancelSpeech(); });
window.addEventListener('beforeunload', () => attUrls.forEach(u => { if (u) URL.revokeObjectURL(u); }));
$('#tbMore').addEventListener('click', () => Topbar.openMore());
if (Voice.canSpeak()) window.speechSynthesis.getVoices();

/* ═══════════════════════════════════════════════════════════
   INIT
   ═══════════════════════════════════════════════════════════ */
function init() {
  Logo.hydrate();
  AppIcon.install();
  Store.load();
  Settings.applyAll();
  Theme.mq.addEventListener('change', () => { if (Settings.get('theme') === 'system') Theme.apply(true); });
  DemoAI.load();
  Welcome.init();
  SettingsUI.render();
  Profile.render();
  Viewport.init();
  Composer.init();
  Thread.init();
  Sidebar.init();
  Router.init();
  Sidebar.render();
  Thread.show(Chats.active());
  Sidebar.syncAria();
  if (GL.hooks.afterInit) GL.hooks.afterInit();
}
Object.assign(GL, { $, $$, h, icon, uid, clamp, sleep, cssMs, fmtSize, fmtNum, isTouch, root, abortErr, Storage, Store, State, Settings, SettingsUI, SETTINGS_SCHEMA,
  Menu, Modal, Toast, Clip, Chat, Chats, Thread, Composer, Attachments, Camera, Voice, Provider, MessageView, Typewriter, Sidebar, Router, Theme, Logo, DemoAI, Welcome, attUrls, attFiles, makeThumb, Anim });
GL.init = init;
})();
