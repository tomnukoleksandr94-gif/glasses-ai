/* GLASSES AI — shared utilities: files, ZIP, share, syntax highlighting, lightbox */
(() => {
'use strict';
const { h, icon, Toast, Clip, Modal, $ } = GL;

const MIME = { html: 'text/html', css: 'text/css', js: 'text/javascript', json: 'application/json', py: 'text/x-python', md: 'text/markdown', txt: 'text/plain', svg: 'image/svg+xml', png: 'image/png' };
const LANG_NAME = { html: 'HTML Document', css: 'CSS Stylesheet', js: 'JavaScript', json: 'JSON', py: 'Python Script', md: 'Markdown', txt: 'Plain Text', svg: 'SVG Image' };
const extOf = n => (/\.([a-z0-9]+)$/i.exec(n || '') || [, ''])[1].toLowerCase();
const langOf = n => ({ htm: 'html', html: 'html', css: 'css', js: 'js', mjs: 'js', json: 'json', py: 'py', md: 'md', markdown: 'md' })[extOf(n)] || 'txt';
const mimeOf = n => MIME[extOf(n)] || 'text/plain';
const bytes = s => new TextEncoder().encode(s).length;
const kb = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB' : (n / 1048576).toFixed(1) + ' MB';

/* ── download / share ─────────────────────────────────────── */
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name, style: 'display:none' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function downloadFile(name, content) {
  saveBlob(new Blob([content], { type: mimeOf(name) + ';charset=utf-8' }), name);
  Toast.show('Downloaded ' + name);
}

/** Minimal ZIP writer (store, no compression) — enough for source projects. */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function makeZip(files, folder) {
  const enc = new TextEncoder(), chunks = [], central = [];
  let offset = 0;
  const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  files.forEach(f => {
    const name = enc.encode((folder ? folder + '/' : '') + f.name), data = enc.encode(f.content), crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    chunks.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  });
  const csize = central.reduce((n, a) => n + a.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, csize, true); end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

/** Share files via Web Share API; falls back to a small dialog offering download / copy. */
async function shareFiles({ title, text, files, blobs }) {
  // files: [{name, content}] text files, or blobs: [File]
  const fileObjs = blobs || files.map(f => new File([f.content], f.name, { type: mimeOf(f.name) }));
  try {
    if (navigator.canShare && navigator.canShare({ files: fileObjs }) && navigator.share) {
      await navigator.share({ files: fileObjs, title, text });
      return true;
    }
  } catch (e) { if (e && e.name === 'AbortError') return false; }
  // fallback
  const body = h('div', {}, h('p', { text: 'Sharing files is not supported by this browser. You can download the file or copy its contents instead.' }));
  Modal.open({
    title: 'Share ' + (title || 'file'), body,
    actions: [
      { label: 'Close', kind: 'ghost' },
      ...(files ? [{ label: 'Copy', kind: 'ghost', onClick: async () => { Toast.show(await Clip.copy(files.map(f => files.length > 1 ? '/* ' + f.name + ' */\n' + f.content : f.content).join('\n\n')) ? 'Copied' : 'Copy failed'); } }] : []),
      { label: 'Download', kind: 'primary', onClick: () => { if (blobs) blobs.forEach(b => saveBlob(b, b.name)); else if (files.length === 1) downloadFile(files[0].name, files[0].content); else saveBlob(makeZip(files, ''), (title || 'project') + '.zip'); } }
    ]
  });
  return false;
}

/* ── syntax highlighting (own light tokenizer, no dependencies) ──────── */
const JS_KW = 'break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof let new of return static super switch this throw try typeof var void while with yield async await null undefined true false NaN Infinity'.split(' ');
const PY_KW = 'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield self print'.split(' ');
const kwRe = a => new RegExp('^(?:' + a.join('|') + ')$');
const JS_K = kwRe(JS_KW), PY_K = kwRe(PY_KW);

/* each rule: [regex(sticky-safe, no flags), class|fn] — scanned left-to-right at each index */
const RULES = {
  js: [[/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y, 'c'], [/`(?:\\[\s\S]|[^`\\])*(?:`|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/y, 's'], [/\b0x[\da-f]+\b|\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b/iy, 'n'], [/[A-Za-z_$][\w$]*/y, m => JS_K.test(m) ? 'k' : null, true], [/[A-Za-z_$][\w$]*(?=\s*\()/y, 'f']],
  py: [[/#[^\n]*/y, 'c'], [/"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|[rbfRBF]{0,2}"(?:\\.|[^"\\\n])*"?|[rbfRBF]{0,2}'(?:\\.|[^'\\\n])*'?/y, 's'], [/\b\d+(?:\.\d+)?\b/y, 'n'], [/@[A-Za-z_][\w.]*/y, 'f'], [/[A-Za-z_]\w*/y, m => PY_K.test(m) ? 'k' : null, true], [/[A-Za-z_]\w*(?=\s*\()/y, 'f']],
  css: [[/\/\*[\s\S]*?(?:\*\/|$)/y, 'c'], [/"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/y, 's'], [/@[\w-]+/y, 'k'], [/#[\da-f]{3,8}\b/iy, 'n'], [/-?\d*\.?\d+(?:px|rem|em|%|vh|vw|vmin|vmax|s|ms|deg|fr|ch)?\b/y, 'n'], [/--?[A-Za-z][\w-]*(?=\s*:)/y, 'a'], [/[a-z-]+(?=\s*:(?!:))/y, 'a'], [/[.#][A-Za-z_][\w-]*|::?[a-z-]+/y, 't']],
  json: [[/"(?:\\.|[^"\\\n])*"(?=\s*:)/y, 'a'], [/"(?:\\.|[^"\\\n])*"?/y, 's'], [/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/iy, 'n'], [/\b(?:true|false|null)\b/y, 'k']]
};
function scan(code, rules, out) {
  const n = code.length; let i = 0, plain = '';
  const flush = () => { if (plain) { out.push(['', plain]); plain = ''; } };
  outer: while (i < n) {
    for (const [re, cls, isFn] of rules) {
      re.lastIndex = i;
      const m = re.exec(code);
      if (m && m.index === i && m[0].length) {
        let c = cls;
        if (isFn) { c = cls(m[0]); if (!c) continue; }
        // identifier rule that returned no class must fall through to plain; handled by `continue`
        flush(); out.push([c, m[0]]); i += m[0].length; continue outer;
      }
    }
    // plain identifier: consume the whole word so keywords inside words aren't matched
    const w = /[A-Za-z_$][\w$]*/y; w.lastIndex = i; const wm = w.exec(code);
    if (wm && wm.index === i) { plain += wm[0]; i += wm[0].length; } else { plain += code[i++]; }
  }
  flush();
}
function tokHTML(code, out) {
  const re = /<!--[\s\S]*?(?:-->|$)|<(script|style)\b([^>]*)>([\s\S]*?)(?:<\/\1\s*>|$)|<\/?[A-Za-z][\w:-]*(?:\s+[^<>]*?)?\/?>|<![^>]*>|&[#\w]+;/gi;
  let last = 0, m;
  const text = t => { if (t) out.push(['', t]); };
  const tag = t => {
    const mm = /^(<\/?)([A-Za-z][\w:-]*)([\s\S]*?)(\/?>)$/.exec(t);
    if (!mm) return text(t);
    out.push(['p', mm[1]], ['t', mm[2]]);
    const attrs = mm[3], ar = /([^\s=\/]+)(\s*=\s*)?("[^"]*"|'[^']*'|[^\s"'>]+)?|(\s+)/g; let am, pos = 0;
    while ((am = ar.exec(attrs))) {
      if (am[4]) { out.push(['', am[4]]); continue; }
      out.push(['a', am[1]]); if (am[2]) out.push(['p', am[2]]); if (am[3]) out.push(['s', am[3]]);
    }
    out.push(['p', mm[4]]);
  };
  while ((m = re.exec(code))) {
    text(code.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('<!--')) out.push(['c', t]);
    else if (m[1]) {
      const open = '<' + t.slice(1, 1 + m[1].length) + m[2] + '>';
      tag(open);
      tokenize(m[3], m[1].toLowerCase() === 'script' ? 'js' : 'css', out);
      const close = t.slice(open.length + m[3].length); if (close) tag(close);
    } else if (t.startsWith('<!')) out.push(['c', t]);
    else if (t[0] === '&') out.push(['n', t]);
    else tag(t);
    last = m.index + t.length;
  }
  text(code.slice(last));
}
function tokMD(code, out) {
  const lines = code.split('\n'); let fence = false;
  lines.forEach((ln, i) => {
    const nl = i < lines.length - 1 ? '\n' : '';
    if (/^\s*(```|~~~)/.test(ln)) { fence = !fence; out.push(['c', ln + nl]); return; }
    if (fence) { out.push(['s', ln + nl]); return; }
    if (/^#{1,6}\s/.test(ln)) { out.push(['k', ln + nl]); return; }
    if (/^\s*>/.test(ln)) { out.push(['c', ln + nl]); return; }
    const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\([^)\n]+\))|^(\s*(?:[-*+]|\d+\.)\s)/g; let l = 0, m;
    while ((m = re.exec(ln))) {
      if (m.index > l) out.push(['', ln.slice(l, m.index)]);
      out.push([m[1] ? 's' : m[2] ? 'k' : m[3] ? 'f' : 'n', m[0]]); l = m.index + m[0].length;
    }
    out.push(['', ln.slice(l) + nl]);
  });
}
function tokenize(code, lang, out = []) {
  if (lang === 'html') tokHTML(code, out);
  else if (lang === 'md') tokMD(code, out);
  else if (RULES[lang]) scan(code, RULES[lang], out);
  else out.push(['', code]);
  return out;
}
/** Returns an array of DocumentFragments, one per line. */
function highlightLines(code, lang) {
  if (code.length > 400000) lang = 'txt';
  const toks = tokenize(code, lang), lines = [document.createDocumentFragment()];
  toks.forEach(([cls, text]) => {
    text.split('\n').forEach((part, i) => {
      if (i) lines.push(document.createDocumentFragment());
      if (!part) return;
      const cur = lines[lines.length - 1];
      if (cls) { const s = document.createElement('span'); s.className = 'tk tk-' + cls; s.textContent = part; cur.append(s); }
      else cur.append(part);
    });
  });
  return lines;
}

/* ── lightbox ───────────────────────────────────────────────── */
function lightbox(url, name) {
  const img = h('img', { class: 'lb-img', src: url, alt: name || 'Image' });
  Modal.open({ cls: 'lb-modal', body: h('div', { class: 'lb' }, img, h('div', { class: 'lb-name', text: name || '' })), actions: [{ label: 'Close', kind: 'ghost' }] });
}
GL.hooks.lightbox = lightbox;

GL.U = { MIME, LANG_NAME, extOf, langOf, mimeOf, bytes, kb, saveBlob, downloadFile, makeZip, shareFiles, highlightLines, tokenize, lightbox };
})();
