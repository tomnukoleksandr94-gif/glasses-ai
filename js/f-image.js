/* GLASSES AI — Image generation: provider architecture, DEMO placeholder renderer, chat card and Image Studio.
   IMPORTANT: Without a connected backend NO real image is generated. The demo provider draws a clearly labelled
   placeholder (watermarked "DEMO") so the whole UX can be built and tested. A real generator plugs into ImageProviders.api. */
(() => {
'use strict';
const { h, icon, $, Toast, Modal, Clip, uid, sleep, isTouch, Store } = GL;
const U = GL.U;

const RATIOS = { '1:1': [1024, 1024], '4:3': [1024, 768], '3:4': [768, 1024], '16:9': [1024, 576], '9:16': [576, 1024] };
const STYLES = {
  cinematic: { label: 'Cinematic', pal: ['#0b1220', '#1d3557', '#e63946', '#f4a261'] },
  illustration: { label: 'Illustration', pal: ['#fff1e6', '#ff6b6b', '#4ecdc4', '#ffd93d'] },
  minimal: { label: 'Minimal', pal: ['#f4f4f1', '#111111', '#8d8d89', '#d9d9d3'] },
  neon: { label: 'Neon', pal: ['#07040f', '#ff2bd6', '#2be7ff', '#7a4dff'] },
  watercolor: { label: 'Watercolor', pal: ['#fbf6ee', '#9ec5e8', '#f2b5c4', '#b9d9b0'] },
  photo: { label: 'Photographic', pal: ['#101010', '#6b7b8c', '#d0b48a', '#e9e4da'] }
};
const SAMPLE_PROMPTS = ['Футуристичний автомобіль на неоновій вулиці', 'Затишна кав\'ярня на дощовому ранку', 'Мінімалістичний логотип у вигляді окулярів', 'Гірське озеро на світанку'];

function hash(s) { let h1 = 1779033703 ^ s.length; for (let i = 0; i < s.length; i++) { h1 = Math.imul(h1 ^ s.charCodeAt(i), 3432918353); h1 = h1 << 13 | h1 >>> 19; } return () => { h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507); h1 = Math.imul(h1 ^ h1 >>> 13, 3266489909); return (h1 ^= h1 >>> 16) >>> 0; }; }
function rng(seedStr) { let a = hash(seedStr)(); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function wrap(ctx, text, maxW, maxLines) {
  const words = text.split(/\s+/), lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + '…'; }
  return lines;
}

/** Draws the DEMO placeholder. Deterministic for (prompt, style, ratio, seed). Returns a PNG data URL. */
function drawDemo({ prompt, style, ratio, seed }) {
  const [W, H] = RATIOS[ratio] || RATIOS['1:1'], st = STYLES[style] || STYLES.cinematic;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), r = rng(prompt + '|' + style + '|' + seed), [bg, c1, c2, c3] = st.pal;
  const g = x.createLinearGradient(0, 0, W * r(), H); g.addColorStop(0, bg); g.addColorStop(1, c1); x.fillStyle = g; x.fillRect(0, 0, W, H);
  const flat = style === 'minimal';
  for (let i = 0; i < (flat ? 4 : 9); i++) {
    const cx = r() * W, cy = r() * H, rad = (0.12 + r() * 0.32) * Math.max(W, H), col = [c1, c2, c3][i % 3];
    if (flat) { x.globalAlpha = 0.9; x.fillStyle = col; x.beginPath(); x.arc(cx, cy, rad * 0.5, 0, 7); x.fill(); }
    else { const rg = x.createRadialGradient(cx, cy, 0, cx, cy, rad); rg.addColorStop(0, col + 'cc'); rg.addColorStop(1, col + '00'); x.globalAlpha = style === 'watercolor' ? 0.75 : 0.85; x.fillStyle = rg; x.fillRect(0, 0, W, H); }
  }
  x.globalAlpha = 1;
  // subtle grid so it reads as a "placeholder" and not as artwork
  x.strokeStyle = 'rgba(255,255,255,.07)'; x.lineWidth = 1;
  for (let i = 0; i <= W; i += 64) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
  for (let i = 0; i <= H; i += 64) { x.beginPath(); x.moveTo(0, i); x.lineTo(W, i); x.stroke(); }
  // diagonal DEMO band
  x.save(); x.translate(W / 2, H / 2); x.rotate(-Math.atan2(H, W) * 0.55);
  x.font = '800 ' + Math.round(Math.min(W, H) * 0.2) + 'px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = 'rgba(255,255,255,.2)'; x.fillText('DEMO', 0, 0); x.strokeStyle = 'rgba(0,0,0,.18)'; x.lineWidth = 3; x.strokeText('DEMO', 0, 0); x.restore();
  // info panel
  const pad = Math.round(Math.min(W, H) * 0.045), fs = Math.max(18, Math.round(Math.min(W, H) * 0.034));
  x.font = '500 ' + fs + 'px system-ui,sans-serif';
  const lines = wrap(x, prompt, W - pad * 4, 3), ph = pad * 2 + fs * 1.5 * (lines.length + 1);
  x.fillStyle = 'rgba(8,8,8,.62)'; x.beginPath(); x.roundRect(pad, H - ph - pad, W - pad * 2, ph, pad * 0.7); x.fill();
  x.fillStyle = 'rgba(255,255,255,.62)'; x.font = '700 ' + Math.round(fs * 0.78) + 'px system-ui,sans-serif'; x.textAlign = 'left'; x.textBaseline = 'top';
  x.fillText('DEMO PLACEHOLDER · NOT AI-GENERATED · ' + (st.label.toUpperCase()) + ' · ' + ratio, pad * 2, H - ph - pad + pad);
  x.fillStyle = '#fff'; x.font = '500 ' + fs + 'px system-ui,sans-serif';
  lines.forEach((l, i) => x.fillText(l, pad * 2, H - ph - pad + pad + fs * 1.5 * (i + 1)));
  // top-left badge
  x.fillStyle = 'rgba(8,8,8,.7)'; x.beginPath(); x.roundRect(pad, pad, fs * 4.6, fs * 1.9, fs); x.fill();
  x.fillStyle = '#fff'; x.font = '700 ' + Math.round(fs * 0.85) + 'px system-ui,sans-serif'; x.textBaseline = 'middle'; x.fillText('DEMO', pad + fs * 1.1, pad + fs * 0.95);
  return c.toDataURL('image/png');
}

/* ═══════════ Providers (single place to connect a real generator) ═══════════ */
const ImageProviders = {
  demo: {
    id: 'demo', demo: true,
    async generate(params, { signal, onStage } = {}) {
      const steps = ['Parsing prompt', 'Composing demo placeholder', 'Rendering'];
      for (let i = 0; i < steps.length; i++) { onStage && onStage(steps[i], i / steps.length); await sleep(520 + Math.random() * 380, signal); }
      return { src: drawDemo(params), demo: true };
    }
  },
  /** Real generator: your own backend (see /server). No API keys ever live in this file. */
  api: {
    id: 'api', demo: false,
    async generate(params, { signal, onStage } = {}) {
      onStage && onStage('Sending prompt to backend', 0.1);
      const r = await fetch(GL.Backend.url + '/api/image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, body: JSON.stringify({ prompt: params.prompt, style: STYLES[params.style].label, ratio: params.ratio, seed: params.seed }) });
      if (!r.ok) { let m = 'Image backend error (' + r.status + ')'; try { const j = await r.json(); if (j.error) m = j.error; } catch (e) {} throw Object.assign(new Error(m), { userMessage: m }); }
      const j = await r.json(); onStage && onStage('Receiving image', 0.9);
      const src = j.image || j.url; if (!src) throw Object.assign(new Error('No image in response'), { userMessage: 'The backend returned no image.' });
      return { src, demo: false, model: j.model };
    }
  },
  current() { return GL.Backend && GL.Backend.ready('image') ? this.api : this.demo; }
};

const dlName = (params, demo) => (demo ? 'glasses-demo-' : 'glasses-') + (params.prompt.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 28) || 'image-' + Date.now().toString(36)) + '.png';
async function toBlob(src) { const r = await fetch(src); return r.blob(); }
async function downloadImage(params, res) { try { const b = await toBlob(res.src); U.saveBlob(b, dlName(params, res.demo)); Toast.show(res.demo ? 'Downloaded demo placeholder' : 'Image downloaded'); } catch (e) { Toast.show('Download failed'); } }
async function shareImage(params, res) {
  try { const b = await toBlob(res.src), f = new File([b], dlName(params, res.demo), { type: b.type || 'image/png' }); U.shareFiles({ title: 'GLASSES image', text: params.prompt, blobs: [f] }); } catch (e) { Toast.show('Share failed'); }
}

/* ═══════════ Generating animation block ═══════════ */
function genBlock(params, stageText) {
  const [W, H] = RATIOS[params.ratio] || RATIOS['1:1'];
  const stage = h('span', { class: 'ig-stage', text: stageText || 'Preparing…' });
  const el = h('div', { class: 'ig-gen', style: 'aspect-ratio:' + W + '/' + H, role: 'status', 'aria-label': 'Generating image' },
    h('div', { class: 'ig-aurora', 'aria-hidden': 'true' }), h('div', { class: 'ig-grid', 'aria-hidden': 'true' }),
    h('div', { class: 'ig-gen-in' }, GL.Anim ? GL.Anim.orbs(false) : null, stage, h('div', { class: 'ig-bar' }, h('i'))));
  el.setStage = (t, p) => { stage.textContent = t; el.querySelector('.ig-bar i').style.width = Math.round(((p || 0) + 0.12) * 100) + '%'; };
  return el;
}

/* ═══════════ Chat card ═══════════ */
function chatCard(view) {
  const msg = view.msg, x = msg.x.image, root = h('div', { class: 'imgcard' });
  const params = () => ({ prompt: x.prompt, style: x.style, ratio: x.ratio, seed: x.seed });
  function render() {
    root.replaceChildren();
    if (x.status === 'generating') { root.append(x._gen = genBlock(x, x.stage)); return; }
    if (x.status === 'error') { root.append(h('div', { class: 'ig-err' }, icon('alert', 'sm'), h('span', { text: x.error || 'Generation failed' }), h('button', { class: 'pc-btn', type: 'button', onclick: () => regen(), text: 'Try again' }))); return; }
    let src = x.src;
    if (!src && x.demo !== false) src = drawDemo(params());
    if (!src) { root.append(h('div', { class: 'ig-err' }, icon('image', 'sm'), h('span', { text: 'The image was not stored on this device.' }), h('button', { class: 'pc-btn', type: 'button', onclick: () => regen(), text: 'Regenerate' }))); return; }
    const [W, H] = RATIOS[x.ratio] || RATIOS['1:1'], res = { src, demo: x.demo !== false };
    const fig = h('figure', { class: 'ig-fig' },
      h('button', { class: 'ig-img-btn', type: 'button', style: 'aspect-ratio:' + W + '/' + H, 'aria-label': 'Open image', onclick: () => GL.hooks.lightbox(src, x.prompt) }, h('img', { src, alt: x.prompt, class: 'ig-img' })),
      res.demo ? h('span', { class: 'ig-badge' }, 'DEMO') : h('span', { class: 'ig-badge real' }, 'AI'),
      h('figcaption', {}, h('b', { text: STYLES[x.style].label + ' · ' + x.ratio }), h('span', { text: x.prompt })));
    const act = (l, ic, fn) => h('button', { class: 'pc-btn', type: 'button', onclick: fn }, icon(ic, 'sm'), h('span', { text: l }));
    root.append(fig, h('div', { class: 'pc-actions' }, act('Download', 'download', () => downloadImage(params(), res)), act('Regenerate', 'refresh', () => regen()), act('Share', 'share', () => shareImage(params(), res)), act('Studio', 'wand', () => Studio.open(params()))));
    if (res.demo) root.append(h('p', { class: 'ig-note' }, icon('info', 'sm'), h('span', { text: 'DEMO mode: no image generator is connected, so this is a labelled placeholder, not an AI result. Connect a backend in Settings → AI Backend.' })));
  }
  async function regen() {
    if (GL.State.ui.generating) return Toast.show('Wait for the current reply to finish');
    x.seed = Math.floor(Math.random() * 1e9); x.status = 'generating'; x.stage = 'Preparing…'; render();
    try { const out = await ImageProviders.current().generate(params(), { onStage: (t, p) => x._gen && x._gen.setStage(t, p) }); x.src = out.src.length < 220000 ? out.src : undefined; x.demo = out.demo; x.status = 'done'; msg.x.image._mem = out.src; }
    catch (e) { x.status = 'error'; x.error = e.userMessage || 'Generation failed'; }
    render(); Store.saveSoon();
  }
  render(); return root;
}

/* run inside Chat.generate (called by the router) */
async function chatGenerate(ctx, params) {
  const { ai, view, signal } = ctx;
  const prov = ImageProviders.current();
  ai.x = Object.assign(ai.x || {}, { image: { ...params, status: 'generating', demo: prov.demo, stage: 'Preparing…' } });
  view.el.dataset.xbusy = '1'; view.refreshX();
  const gen = ai.x.image._gen;
  try {
    const out = await prov.generate(params, { signal, onStage: (t, p) => { const g = ai.x.image._gen; g && g.setStage(t, p); } });
    Object.assign(ai.x.image, { status: 'done', demo: out.demo, src: out.src.length < 220000 ? out.src : undefined });
    return { text: out.demo ? 'Демонстраційний режим: генератор зображень ще не підключено, тому нижче — **позначений плейсхолдер**, а не результат нейромережі. Формат, стиль і запит збережено — після підключення backend (Settings → AI Backend) тут з\'явиться справжнє зображення.' : 'Готово. Зображення створено вашим підключеним генератором.' };
  } catch (e) {
    if (e && e.name === 'AbortError') { ai.x.image.status = 'error'; ai.x.image.error = 'Generation stopped'; throw e; }
    ai.x.image.status = 'error'; ai.x.image.error = e.userMessage || 'Generation failed'; view.refreshX();
    return { text: 'Не вдалося створити зображення: ' + (e.userMessage || 'помилка backend') + '.' };
  }
}

/* parse a free-text request into params */
function parseRequest(text, defaults = {}) {
  let t = text.trim(), ratio = defaults.ratio || '1:1', style = defaults.style || 'cinematic';
  const rm = /\b(16\s*[:х×x]\s*9|9\s*[:х×x]\s*16|4\s*[:х×x]\s*3|3\s*[:х×x]\s*4|1\s*[:х×x]\s*1)\b/.exec(t);
  if (rm) { ratio = rm[1].replace(/\s/g, '').replace(/[х×x]/, ':'); t = t.replace(rm[0], ''); }
  else if (/горизонтальн|широк|landscape|wide/i.test(t)) ratio = '16:9'; else if (/вертикальн|portrait|stories/i.test(t)) ratio = '9:16';
  const map = [[/неон|neon|кіберпанк|cyberpunk/i, 'neon'], [/акварел|watercolo/i, 'watercolor'], [/мінімал|minimal/i, 'minimal'], [/ілюстрац|мульт|illustrat|cartoon/i, 'illustration'], [/фото|photo|реалістич|realistic/i, 'photo'], [/кінематогр|cinematic|кіно/i, 'cinematic']];
  for (const [re, s] of map) if (re.test(text)) { style = s; break; }
  let prompt = t.replace(/^(будь\s+ласка[,\s]+)?(створи|створити|згенеруй|згенерувати|намалюй|зроби|зробити|generate|create|draw|make)\s+(мені\s+)?(зображення|картинку|малюнок|ілюстрацію|фото|image|picture|illustration|a picture of|an image of)?\s*(of|про|з|із)?\s*/i, '').replace(/^[:\-–—,\s]+/, '').trim();
  if (!prompt) prompt = text.trim();
  return { prompt: prompt.slice(0, 400), style, ratio, seed: Math.floor(Math.random() * 1e9) };
}

/* ═══════════ Image Studio ═══════════ */
const Studio = {
  layer: null, el: null, params: null, res: null, history: [],
  open(init = {}) {
    if (this.el) this.close(true);
    this.layer = $('#layerViewer');
    const p = this.params = { prompt: init.prompt || '', style: init.style || 'cinematic', ratio: init.ratio || '1:1', seed: init.seed || Math.floor(Math.random() * 1e9) };
    const prov = ImageProviders.current();
    const el = this.el = h('div', { class: 'viewer studio', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Image Studio' });
    this.prompt = h('textarea', { class: 'st-prompt', rows: '4', placeholder: 'Describe the image you want…', 'aria-label': 'Image description', maxlength: '400' }); this.prompt.value = p.prompt;
    this.prompt.addEventListener('input', () => { p.prompt = this.prompt.value; this.sync(); });
    this.prompt.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.generate(true); } });
    this.ratioBox = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Aspect ratio' }, Object.keys(RATIOS).map(r => {
      const [w, hh] = RATIOS[r], k = 18 / Math.max(w, hh);
      return h('button', { class: 'chip-btn', type: 'button', role: 'radio', 'aria-checked': String(r === p.ratio), data: { v: r }, onclick: () => { p.ratio = r; this.sync(); } },
        h('i', { class: 'ratio-ico', style: 'width:' + Math.round(w * k) + 'px;height:' + Math.round(hh * k) + 'px' }), h('span', { text: r }));
    }));
    this.styleBox = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Style' }, Object.keys(STYLES).map(s => h('button', { class: 'chip-btn', type: 'button', role: 'radio', 'aria-checked': String(s === p.style), data: { v: s }, onclick: () => { p.style = s; this.sync(); }, text: STYLES[s].label })));
    this.genBtn = h('button', { class: 'btn primary st-gen', type: 'button', onclick: () => this.generate(true) }, icon('wand', 'sm'), h('span', { text: 'Generate' }));
    this.samples = h('div', { class: 'chips sm' }, SAMPLE_PROMPTS.map(s => h('button', { class: 'chip-btn ghost', type: 'button', text: s, onclick: () => { this.prompt.value = p.prompt = s; this.sync(); this.prompt.focus(); } })));
    this.out = h('div', { class: 'st-out' });
    this.actions = h('div', { class: 'pc-actions st-actions', hidden: true });
    this.hist = h('div', { class: 'st-hist', hidden: true });
    const modeTag = h('span', { class: 'mode-tag' + (prov.demo ? '' : ' real'), text: prov.demo ? 'DEMO mode' : 'Backend connected' });
    el.append(
      h('header', { class: 'vw-head panel' }, h('button', { class: 'icon-btn vw-ib vw-close', type: 'button', 'aria-label': 'Close Image Studio', onclick: () => this.close() }, icon('back')), h('div', { class: 'vw-title' }, h('b', { text: 'Image Studio' }), h('span', { text: 'Create images from a description' })), h('div', { class: 'vw-acts' }, modeTag)),
      h('div', { class: 'st-body' },
        h('section', { class: 'st-ctl panel' },
          h('label', { class: 'st-lbl', text: 'Description' }), this.prompt, this.samples,
          h('div', { class: 'st-lbl', text: 'Aspect ratio' }), this.ratioBox,
          h('div', { class: 'st-lbl', text: 'Style' }), this.styleBox, this.genBtn,
          prov.demo ? h('p', { class: 'ig-note' }, icon('info', 'sm'), h('span', { text: 'DEMO: no image API is connected. Results are labelled placeholders, never presented as real AI output. The provider layer is ready for a real generator.' })) : null),
        h('section', { class: 'st-pv' }, this.out, this.actions, this.hist)));
    this.layer.append(el); requestAnimationFrame(() => el.classList.add('in'));
    this.prevFocus = document.activeElement;
    this.renderEmpty(); this.sync();
    document.addEventListener('keydown', this.onKey = e => { if (e.key === 'Escape' && this.el && !GL.Menu.el && !document.querySelector('#layerModal .backdrop')) { e.stopImmediatePropagation(); this.close(); } }, true);
    if (init.prompt && init.autostart) this.generate(true); else this.prompt.focus({ preventScroll: true });
  },
  close(instant) {
    const el = this.el; if (!el) return;
    if (this.abort) this.abort.abort();
    document.removeEventListener('keydown', this.onKey, true);
    this.el = null; if (instant) { el.remove(); return; }
    el.classList.remove('in'); el.classList.add('out'); setTimeout(() => el.remove(), 260);
    if (this.prevFocus && this.prevFocus.isConnected) this.prevFocus.focus({ preventScroll: true });
  },
  sync() {
    const p = this.params;
    this.ratioBox.querySelectorAll('.chip-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === p.ratio)));
    this.styleBox.querySelectorAll('.chip-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === p.style)));
    this.genBtn.disabled = !p.prompt.trim() || !!this.busy;
  },
  renderEmpty() { this.out.replaceChildren(h('div', { class: 'st-empty' }, icon('image', 'lg'), h('p', { text: 'Your image will appear here' }), h('span', { text: 'Write a description, choose ratio and style, then press Generate.' }))); },
  async generate(fresh) {
    const p = this.params; if (!p.prompt.trim() || this.busy) return;
    if (fresh) p.seed = Math.floor(Math.random() * 1e9);
    this.busy = true; this.sync(); this.actions.hidden = true;
    const g = genBlock(p, 'Preparing…'); this.out.replaceChildren(g); this.genBtn.querySelector('span').textContent = 'Generating…';
    this.abort = new AbortController();
    const prov = ImageProviders.current();
    try {
      const res = await prov.generate({ ...p }, { signal: this.abort.signal, onStage: (t, pr) => g.setStage(t, pr) });
      this.res = res; this.showResult(res);
      this.history.unshift({ params: { ...p }, res }); this.history.length = Math.min(this.history.length, 8); this.renderHist();
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      this.out.replaceChildren(h('div', { class: 'ig-err' }, icon('alert', 'sm'), h('span', { text: e.userMessage || 'Generation failed' })));
    } finally { this.busy = false; if (this.el) { this.genBtn.querySelector('span').textContent = 'Generate'; this.sync(); } }
  },
  showResult(res) {
    const p = this.params, [W, H] = RATIOS[p.ratio];
    this.out.replaceChildren(h('figure', { class: 'ig-fig big' },
      h('button', { class: 'ig-img-btn', type: 'button', style: 'aspect-ratio:' + W + '/' + H, 'aria-label': 'Open full size', onclick: () => GL.hooks.lightbox(res.src, p.prompt) }, h('img', { src: res.src, alt: p.prompt, class: 'ig-img' })),
      res.demo ? h('span', { class: 'ig-badge' }, 'DEMO') : h('span', { class: 'ig-badge real' }, 'AI')));
    const act = (l, ic, fn) => h('button', { class: 'pc-btn', type: 'button', onclick: fn }, icon(ic, 'sm'), h('span', { text: l }));
    this.actions.replaceChildren(act('Download Image', 'download', () => downloadImage({ ...p }, res)), act('Regenerate', 'refresh', () => this.generate(true)), act('Share', 'share', () => shareImage({ ...p }, res)), act('Send to chat', 'compose', () => this.toChat(res)));
    this.actions.hidden = false;
  },
  toChat() {
    const p = { ...this.params }; this.close();
    GL.Chat.send(p.prompt, [], { x: { tool: 'image', imageParams: p } });
  },
  renderHist() {
    this.hist.hidden = !this.history.length;
    this.hist.replaceChildren(...this.history.map(it => h('button', { class: 'hist-thumb', type: 'button', 'aria-label': 'Show ' + it.params.prompt, onclick: () => { Object.assign(this.params, it.params); this.prompt.value = it.params.prompt; this.sync(); this.res = it.res; this.showResult(it.res); } }, h('img', { src: it.res.src, alt: '' }))));
  }
};

GL.Img = { RATIOS, STYLES, ImageProviders, drawDemo, chatCard, chatGenerate, parseRequest, Studio };
})();
