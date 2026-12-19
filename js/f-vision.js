/* GLASSES AI — Image analysis (Vision).
   Without a connected Vision backend GLASSES does NOT pretend to understand pictures. It reports only facts it can
   really measure in the browser (size, format, palette, brightness) and — on request — runs real OCR (Tesseract.js, loaded on demand). */
(() => {
'use strict';
const { h, icon, Toast, attFiles, attUrls, sleep } = GL;
const U = GL.U;

const EXAMPLES = ['Що зображено на фотографії?', 'Проаналізуй цей інтерфейс', 'Знайди помилки на скриншоті', 'Прочитай текст на зображенні', 'Поясни графік', 'Проаналізуй дизайн сайту'];
const OCR_RE = /(прочитай|читай|розпізнай|текст\s+на|що\s+написано|скопіюй\s+текст|ocr|read\s+(the\s+)?text|extract\s+text|transcribe)/i;

const hex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
function loadImage(file) {
  return new Promise((res, rej) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => res({ im, u }); im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('decode')); }; im.src = u; });
}
async function measure(file) {
  const { im, u } = await loadImage(file);
  try {
    const w = im.naturalWidth, hh = im.naturalHeight, k = Math.min(1, 160 / Math.max(w, hh));
    const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(hh * k));
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, cw, ch);
    const d = x.getImageData(0, 0, cw, ch).data, bins = new Map(); let sum = 0, sum2 = 0, n = 0, sat = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 16) continue;
      const r = d[i], g = d[i + 1], b = d[i + 2], l = 0.2126 * r + 0.7152 * g + 0.0722 * b; sum += l; sum2 += l * l; n++;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b); sat += mx ? (mx - mn) / mx : 0;
      const key = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5), e = bins.get(key) || [0, 0, 0, 0]; e[0]++; e[1] += r; e[2] += g; e[3] += b; bins.set(key, e);
    }
    const mean = sum / (n || 1), sd = Math.sqrt(Math.max(0, sum2 / (n || 1) - mean * mean));
    const sorted = [...bins.values()].sort((a, b) => b[0] - a[0]), pal = [];
    for (const e of sorted) { const c0 = [e[1] / e[0], e[2] / e[0], e[3] / e[0]]; if (pal.every(p => Math.hypot(p[0] - c0[0], p[1] - c0[1], p[2] - c0[2]) > 48)) pal.push(c0); if (pal.length >= 6) break; }
    return { name: file.name, type: file.type || 'unknown', size: file.size, w, h: hh, brightness: Math.round(mean / 255 * 100), contrast: Math.round(sd / 128 * 100), saturation: Math.round(sat / (n || 1) * 100), palette: pal.map(p => hex(...p)) };
  } finally { URL.revokeObjectURL(u); }
}
function ratioText(w, hh) { const g = (a, b) => b ? g(b, a % b) : a, d = g(w, hh), a = w / d, b = hh / d; return a < 40 && b < 40 ? a + ':' + b : (w / hh).toFixed(2) + ':1'; }

let tessLoad;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  return tessLoad || (tessLoad = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'; s.async = true; s.crossOrigin = 'anonymous';
    s.onload = () => res(window.Tesseract); s.onerror = () => { tessLoad = null; rej(new Error('Could not load the OCR engine (no internet?)')); }; document.head.append(s);
  }));
}
async function ocr(file, onProgress, signal) {
  const T = await loadTesseract();
  const worker = await T.createWorker('ukr+eng', 1, { logger: m => { if (m.status && typeof m.progress === 'number') onProgress && onProgress(m.status, m.progress); } });
  try { if (signal && signal.aborted) throw GL.abortErr(); const r = await worker.recognize(file); return (r.data.text || '').trim(); } finally { worker.terminate().catch(() => {}); }
}

async function toApiImage(file) {
  const { im, u } = await loadImage(file);
  try { const k = Math.min(1, 1568 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return { name: file.name, type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.86).split(',')[1] }; }
  finally { URL.revokeObjectURL(u); }
}

/** Entry used by the router. ctx.userMsg holds the question + attachments. */
async function analyze(ctx) {
  const { ai, view, signal, userMsg } = ctx, q = (userMsg.text || '').trim();
  const files = (userMsg.attachments || []).filter(a => a.kind === 'image').map(a => attFiles.get(a.id)).filter(Boolean);
  if (!(userMsg.attachments || []).some(a => a.kind === 'image')) return { text: 'Додайте зображення (кнопка + → Analyze Image, камера або вставка з буфера), і я його опрацюю разом із вашим запитанням.' };
  if (!files.length) return { text: 'Файл зображення більше недоступний у пам\'яті браузера (сторінку було перезавантажено). Додайте його знову, щоб повторити аналіз.' };

  // 1) real Vision backend
  if (GL.Backend.ready('vision')) {
    const imgs = await Promise.all(files.map(toApiImage));
    const r = await fetch(GL.Backend.url + '/api/vision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, body: JSON.stringify({ question: q || 'Describe this image.', images: imgs }) });
    if (!r.ok) { let m = 'Vision backend error (' + r.status + ')'; try { const j = await r.json(); if (j.error) m = j.error; } catch (e) {} throw Object.assign(new Error(m), { userMessage: m }); }
    const j = await r.json(); return { text: j.text || 'Порожня відповідь від Vision backend.', x: { vision: { api: true } } };
  }
  // 2) honest local analysis
  const items = [];
  for (const f of files) { try { items.push(await measure(f)); } catch (e) { items.push({ name: f.name, error: true }); } }
  ai.x = Object.assign(ai.x || {}, { vision: { items, ocr: null } });
  let text = '';
  const wantsOcr = OCR_RE.test(q);
  const lines = [];
  lines.push('**Vision API не підключено**, тому я не можу достовірно сказати, що саме зображено, і не вигадуватиму опис. Нижче — те, що браузер справді може виміряти локально:');
  lines.push('');
  items.forEach((it, i) => { if (it.error) { lines.push('- ' + it.name + ': не вдалося прочитати зображення'); return; } lines.push(`- **${it.name}** — ${it.w}×${it.h}px (${ratioText(it.w, it.h)}), ${U.kb(it.size)}, ${it.type}. Яскравість ${it.brightness}%, контраст ${it.contrast}%, насиченість ${it.saturation}%.`); });
  if (wantsOcr) {
    lines.push('', '**Розпізнавання тексту (OCR, Tesseract — працює у вашому браузері):**');
    ai.x.vision.ocrState = 'running'; view.el.dataset.xbusy = '1'; view.refreshX();
    try {
      const out = [];
      for (const f of files) { out.push(await ocr(f, (s, p) => { ai.x.vision.progress = Math.round(p * 100); const el = view.xEl.querySelector('.vs-ocr'); if (el) el.textContent = 'OCR: ' + s + ' ' + ai.x.vision.progress + '%'; }, signal)); }
      ai.x.vision.ocr = out; ai.x.vision.ocrState = 'done';
      out.forEach((t, i) => { lines.push('', files.length > 1 ? '**' + (items[i] ? items[i].name : '') + '**' : '', t ? '```\n' + t + '\n```' : 'Текст не знайдено або він надто нечіткий.'); });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      ai.x.vision.ocrState = 'error'; lines.push('', 'OCR недоступний: ' + (e.message || 'помилка') + '. Для розпізнавання потрібне інтернет-з\'єднання, щоб один раз завантажити движок.');
    }
  } else {
    lines.push('', 'Щоб відповідати на питання про вміст (опис, помилки на скриншоті, пояснення графіка), підключіть Vision API через backend: Settings → AI Backend. Якщо потрібен лише текст з картинки — напишіть «прочитай текст на зображенні».');
  }
  return { text: lines.filter((l, i) => !(l === '' && lines[i - 1] === '')).join('\n'), x: { vision: ai.x.vision } };
}

/* result card (palette + facts) */
function visionCard(view) {
  const v = view.msg.x.vision, root = h('div', { class: 'viscard' });
  if (v.api) return root;
  (v.items || []).filter(i => !i.error).forEach(it => {
    root.append(h('div', { class: 'vs-item' },
      h('div', { class: 'vs-pal', role: 'img', 'aria-label': 'Dominant colours' }, (it.palette || []).map(c => h('button', { class: 'sw', type: 'button', style: 'background:' + c, title: c + ' — click to copy', 'aria-label': 'Copy ' + c, onclick: () => GL.Clip.copy(c).then(() => Toast.show('Copied ' + c)) }))),
      h('div', { class: 'vs-meter' }, [['Brightness', it.brightness], ['Contrast', it.contrast], ['Saturation', it.saturation]].map(([l, n]) => h('div', { class: 'mt' }, h('span', { text: l }), h('i', {}, h('b', { style: 'width:' + Math.min(100, n) + '%' })), h('em', { text: n + '%' }))))));
  });
  if (v.ocrState === 'running') root.append(h('div', { class: 'vs-ocr', text: 'OCR: starting…' }));
  root.append(h('p', { class: 'ig-note' }, icon('info', 'sm'), h('span', { text: 'Local measurements only — not an AI interpretation of the picture.' })));
  return root;
}

GL.Vision = { analyze, visionCard, EXAMPLES, OCR_RE };
})();
