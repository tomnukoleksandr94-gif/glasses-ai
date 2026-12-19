/* GLASSES AI backend — zero dependencies, Node >= 18.
   Serves the static app and proxies AI calls to any OpenAI-compatible API.
   The API key lives ONLY in environment variables on this server. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const Video = require('./video/manager');

const PORT = +process.env.PORT || 8787;
const KEY = process.env.OPENAI_API_KEY || '';
const BASE = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
const IS_GEMINI = /googleapis\.com/.test(BASE);
const CHAT_MODEL = process.env.CHAT_MODEL || (IS_GEMINI ? 'gemini-3.5-flash-lite' : 'gpt-4o-mini');
const FAST_MODEL = process.env.FAST_MODEL || CHAT_MODEL;
const SMART_MODEL = process.env.SMART_MODEL || CHAT_MODEL;
const CODE_MODEL = process.env.CODE_MODEL || CHAT_MODEL;
const VISION_MODEL = process.env.VISION_MODEL || CHAT_MODEL;
const IMAGE_MODEL = process.env.IMAGE_MODEL || 'gpt-image-1';
const ENABLE_IMAGE = process.env.ENABLE_IMAGE !== '0';
// Free keyless image generation (Pollinations) is the default; set IMAGE_PROVIDER=openai to use the paid /images/generations endpoint.
const IMAGE_PROVIDER = (process.env.IMAGE_PROVIDER || 'pollinations').toLowerCase();
const ORIGINS = (process.env.ALLOWED_ORIGINS || '*').split(',').map(s => s.trim()).filter(Boolean);
const STATIC_DIR = path.resolve(process.env.STATIC_DIR || path.join(__dirname, '..'));
const MAX_BODY = 12 * 1024 * 1024;
const RATE = +process.env.RATE_PER_MIN || 30;
// Code Engine: restricted syntax-check sandbox. Off by default; it never runs project build scripts,
// installs packages or arbitrary commands, and it never sees server secrets.
const SANDBOX_EXEC = process.env.ENABLE_SANDBOX_EXEC === '1';
const SANDBOX_TIMEOUT = Math.min(20000, Math.max(1500, +process.env.SANDBOX_TIMEOUT_MS || 8000));
const SANDBOX_MAX_FILES = 40;
const SANDBOX_MAX_FILE = 300 * 1024;

const SYS_CHAT = 'You are GLASSES, a concise, helpful assistant. Reply in the user\'s language (default Ukrainian). Never use emojis.';
const vm = require('vm');
const DIRECTIONS = ['editorial: large serif display type, asymmetric grid, generous whitespace, one bold accent colour', 'swiss/brutalist: strict grid, heavy sans-serif, high contrast, visible borders, raw confident layout', 'dark premium: deep neutral background, subtle gradients, glass panels, fine 1px borders, restrained accent', 'warm organic: earthy palette, rounded shapes, soft shadows, hand-crafted feel, playful micro-interactions', 'retro-futurism: monospace type, scanlines or grid, neon accent on dark, terminal-like details', 'bright playful: saturated colour blocks, chunky rounded type, bouncy animations', 'minimal monochrome: black and white, thin type, precise spacing, one surprising interaction', 'magazine/bento: bento-grid cards of varied sizes, mixed typography, image-free but richly composed with CSS/SVG art'];
const SYS_CODE = () => `You are GLASSES Coding, a senior engineer and product designer. You write complete, production-quality, original code. Never output generic templates or placeholder content.

Process: first think in the "plan" field, then write the files.
Rules:
1. Make real, working functionality: state, edge cases, keyboard and touch support, persistence in localStorage where it makes sense. No TODO comments, no stubs, no "lorem ipsum". Invent specific, believable content in the user's language.
2. Be original. Do NOT default to a hero + three feature cards + footer layout, and do not reuse the same structure between requests. Choose a concept that fits the request and a distinctive layout. Design direction for this request: ${DIRECTIONS[Math.floor(Math.random() * DIRECTIONS.length)]} (adapt it if the request clearly demands another style).
3. Web projects: semantic HTML5, CSS variables, responsive from 360px, prefers-reduced-motion, visible focus states, AA contrast, light/dark where natural. Split into index.html, style.css, script.js unless a single file is clearly better. No external dependencies, no CDN scripts, no emojis; draw icons and art with inline SVG or CSS. System font stacks only.
4. Games: requestAnimationFrame loop, delta-time, clear game states (menu, playing, paused, game over), score persistence, keyboard plus touch controls, scalable canvas, no memory leaks.
5. Python: Python 3.10+, standard library only unless asked, type hints, functions with docstrings, argparse or interactive loop, error handling, a main guard; include a short README.md with run instructions.
6. Other languages and Telegram Mini Apps: follow best practice of that platform and include run instructions.
7. If existing project files are given, modify them precisely: return the FULL updated content of every changed file and keep unrelated parts intact. Do not rewrite from scratch unless asked.
8. Code must be syntactically valid. Re-read it mentally before answering.

Respond ONLY with one JSON object, no markdown fences: {"plan": string (concept, audience, design direction, features, file list; max 120 words), "message": string (2-4 sentences for the user in the user's language: what you built, key features, how to run or open it), "name": string (kebab-case), "title": string, "description": string (one sentence), "files": [{"name": string, "content": string}]}`;

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.zip': 'application/zip' };

const hits = new Map();
function limited(ip) { const now = Date.now(), a = (hits.get(ip) || []).filter(t => now - t < 60000); a.push(now); hits.set(ip, a); return a.length > RATE; }
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some(t => now - t < 60000)) hits.delete(k); }, 60000).unref();

function cors(req, res) {
  const o = req.headers.origin;
  if (ORIGINS.includes('*')) res.setHeader('Access-Control-Allow-Origin', '*');
  else if (o && ORIGINS.includes(o)) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', c => { n += c.length; if (n > MAX_BODY) { reject(Object.assign(new Error('Request too large'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(Object.assign(new Error('Invalid JSON'), { code: 400 })); } });
    req.on('error', reject);
  });
}
async function upstream(pathname, body, timeout = 120000) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(BASE + pathname, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
      const j = await r.json().catch(() => ({}));
      const e = Array.isArray(j) ? j[0] : j;
      if (r.ok) return j;
      last = Object.assign(new Error((e && e.error && e.error.message) || 'Upstream error ' + r.status), { code: 502 });
      if (![429, 500, 503].includes(r.status)) throw last;
    } catch (e) { last = e.code ? e : Object.assign(new Error('Upstream timeout or network error'), { code: 504 }); if (last.code === 502 && !/demand|quota|Upstream error/.test(last.message) && i) throw last; }
    await new Promise(r => setTimeout(r, 1500 * (i + 1)));
  }
  throw last;
}
const clean = msgs => (Array.isArray(msgs) ? msgs : []).slice(-30).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 20000) })).filter(m => m.content);
const chatModels = mode => [...new Set([mode === 'fast' ? FAST_MODEL : SMART_MODEL, CHAT_MODEL].filter(Boolean))];

async function chatComplete(messages, mode, timeout = 120000) {
  let last;
  for (const model of chatModels(mode)) {
    try { return await upstream('/chat/completions', { model, messages }, timeout); }
    catch (e) { last = e; }
  }
  throw last;
}

function sseWrite(res, obj) {
  if (res.writableEnded || res.destroyed) return false;
  try { res.write('data: ' + JSON.stringify(obj) + '\n\n'); return true; } catch (e) { return false; }
}

async function streamUpstream(pathname, body, timeout, onDelta, externalSignal) {
  const timeoutSignal = AbortSignal.timeout(timeout);
  const signal = externalSignal && AbortSignal.any ? AbortSignal.any([timeoutSignal, externalSignal]) : timeoutSignal;
  const r = await fetch(BASE + pathname, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY }, body: JSON.stringify(body), signal });
  if (!r.ok) {
    let j = {}; try { j = await r.json(); } catch (e) {}
    const msg = (j && j.error && j.error.message) || 'Upstream error ' + r.status;
    throw Object.assign(new Error(msg), { code: 502 });
  }
  if (!r.body || typeof r.body.getReader !== 'function') throw Object.assign(new Error('Upstream stream is unavailable'), { code: 502 });
  const reader = r.body.getReader(), dec = new TextDecoder();
  let buf = '', full = '', finished = false;
  const handle = block => {
    const data = block.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n').trim();
    if (!data) return;
    if (data === '[DONE]') { finished = true; return; }
    let j; try { j = JSON.parse(data); } catch (e) { return; }
    const er = j && j.error;
    if (er) throw Object.assign(new Error(er.message || 'Upstream stream error'), { code: 502 });
    const delta = j && j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
    if (typeof delta === 'string' && delta) { full += delta; onDelta(delta); }
  };
  while (!finished) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    buf = buf.replace(/\r\n/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      handle(block);
      if (finished) break;
    }
  }
  if (!finished && buf.trim()) handle(buf);
  return full;
}

async function streamChat(b, onDelta, signal) {
  const messages = [{ role: 'system', content: SYS_CHAT }, ...clean(b.messages)];
  let last;
  for (const model of chatModels(b.mode)) {
    let started = false;
    try {
      const text = await streamUpstream('/chat/completions', { model, stream: true, messages }, 120000, delta => { started = true; onDelta(delta); }, signal);
      return { text, model };
    } catch (e) {
      last = e;
      if (started || (signal && signal.aborted)) throw e;
    }
  }
  throw last;
}

async function streamChatRoute(b, req, res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  if (res.flushHeaders) res.flushHeaders();
  const ac = new AbortController();
  const onClose = () => ac.abort();
  req.on('close', onClose);
  try {
    const out = await streamChat(b, delta => sseWrite(res, { text: delta }), ac.signal);
    sseWrite(res, { done: true, model: out.model, text: out.text });
  } catch (e) {
    if (!ac.signal.aborted) sseWrite(res, { error: e.message || 'Upstream error' });
  } finally {
    req.off('close', onClose);
    if (!res.writableEnded && !res.destroyed) res.end();
  }
}

function lint(out) {
  const p = [];
  if (!Array.isArray(out.files) || !out.files.length) return ['"files" must be a non-empty array'];
  for (const f of out.files) {
    if (!f || typeof f.name !== 'string' || typeof f.content !== 'string' || !f.content.trim()) { p.push('A file is missing name or content'); continue; }
    if (/\.(m?js)$/i.test(f.name)) { try { new vm.Script(f.content, { filename: f.name }); } catch (e) { if (!/import|export|await/.test(e.message)) p.push(f.name + ': JavaScript syntax error: ' + e.message); } }
    if (/\.json$/i.test(f.name)) { try { JSON.parse(f.content); } catch (e) { p.push(f.name + ': invalid JSON'); } }
    if (/\.html?$/i.test(f.name) && !/<html|<body|<!doctype/i.test(f.content)) p.push(f.name + ': not a complete HTML document');
    if (/TODO|lorem ipsum/i.test(f.content)) p.push(f.name + ': contains TODO or lorem ipsum placeholder text');
    if (f.content.length < 40) p.push(f.name + ': suspiciously short');
  }
  return p;
}
/* ═══════════ Code Engine helpers ═══════════ */
const ROLE_MODEL = role => ({ fast: FAST_MODEL, smart: SMART_MODEL, code: CODE_MODEL }[role] || CHAT_MODEL);

function runAllowed(cmd, args, cwd) {
  return new Promise(resolve => {
    const started = Date.now();
    execFile(cmd, args, {
      cwd, timeout: SANDBOX_TIMEOUT, maxBuffer: 256 * 1024, windowsHide: true,
      env: { PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin', NODE_ENV: 'production', HOME: cwd }
    }, (err, stdout, stderr) => {
      const out = (String(stdout || '') + String(stderr || '')).replace(new RegExp(cwd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '<sandbox>').trim();
      resolve({ ok: !err, code: err && typeof err.code === 'number' ? err.code : err ? 1 : 0, output: out.slice(0, 3000), ms: Date.now() - started });
    });
  });
}

/** Static syntax checks inside a throwaway temp directory. Files arrive from the client, nothing is executed except the compiler. */
async function sandboxCheck(body) {
  const files = (Array.isArray(body.files) ? body.files : []).slice(0, SANDBOX_MAX_FILES)
    .filter(f => f && typeof f.name === 'string' && typeof f.content === 'string');
  if (!files.length) throw Object.assign(new Error('No files to check'), { code: 400 });
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'glasses-check-'));
  const results = [];
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const ext = path.extname(f.name).toLowerCase();
      if (f.content.length > SANDBOX_MAX_FILE) { results.push({ file: f.name, ok: false, skipped: true, tool: 'size', output: 'File exceeds the 300 KB sandbox limit.' }); continue; }
      const safe = 'f' + i + (/^\.(m?js|cjs|py|json)$/.test(ext) ? ext : '.txt');
      await fs.promises.writeFile(path.join(dir, safe), f.content);
      if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
        const r = await runAllowed(process.execPath, ['--check', safe], dir);
        const esm = /Cannot use import statement outside a module|Unexpected token 'export'|import statement outside a module/.test(r.output);
        results.push({ file: f.name, ok: r.ok || esm, tool: 'node --check', output: esm ? 'Parsed as an ES module (import/export accepted).' : r.output });
      } else if (ext === '.json') {
        try { JSON.parse(f.content); results.push({ file: f.name, ok: true, tool: 'JSON.parse', output: '' }); }
        catch (e) { results.push({ file: f.name, ok: false, tool: 'JSON.parse', output: e.message }); }
      } else if (ext === '.py') {
        const r = await runAllowed('python3', ['-m', 'py_compile', safe], dir);
        results.push({ file: f.name, ok: r.ok, tool: 'python3 -m py_compile', output: r.output });
      }
    }
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  return { results, sandbox: 'process-level temp directory', timeoutMs: SANDBOX_TIMEOUT };
}

const routes = {
  async 'POST /api/chat'(b) {
    const j = await chatComplete([{ role: 'system', content: SYS_CHAT }, ...clean(b.messages)], b.mode);
    return { text: j.choices[0].message.content, model: j.model };
  },
  async 'POST /api/code'(b) {
    const ctx = Array.isArray(b.files) && b.files.length ? '\n\nCurrent project files:\n' + b.files.slice(0, 20).map(f => '--- ' + f.name + ' ---\n' + String(f.content || '').slice(0, 60000)).join('\n') : '';
    const msgs = [{ role: 'system', content: SYS_CODE() + ctx }, ...clean(b.messages)];
    const ask = async m => {
      let j, err;
      for (const model of [...new Set([CODE_MODEL, CHAT_MODEL])]) {
        try { j = await upstream('/chat/completions', { model, response_format: { type: 'json_object' }, max_tokens: 16000, temperature: 0.9, messages: m }, 150000); break; } catch (e) { err = e; }
      }
      if (!j) throw err;
      const txt = j.choices[0].message.content || '';
      try { return { txt, out: JSON.parse(txt.replace(/^```(?:json)?\s*|\s*```$/g, '')) }; } catch (e) { return { txt, out: null }; }
    };
    let { txt, out } = await ask(msgs);
    let problems = out ? lint(out) : ['The reply was not valid JSON matching the required schema'];
    for (let attempt = 0; attempt < 2 && problems.length; attempt++) {
      ({ txt, out } = await ask([...msgs, { role: 'assistant', content: txt }, { role: 'user', content: 'Fix these problems and return the complete JSON object again:\n- ' + problems.join('\n- ') }]));
      problems = out ? lint(out) : ['The reply was not valid JSON matching the required schema'];
    }
    if (!out) return { message: txt, files: [] };
    if (out.plan) delete out.plan;
    return out;
  },
  async 'POST /api/agent'(b) {
    const system = String(b.system || '').slice(0, 24000);
    const body = (Array.isArray(b.messages) ? b.messages : []).slice(-8)
      .map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 48000) }))
      .filter(m => m.content);
    const messages = [...(system ? [{ role: 'system', content: system }] : []), ...body];
    const role = ['fast', 'smart', 'code'].includes(b.role) ? b.role : 'code';
    const models = [...new Set([ROLE_MODEL(role), SMART_MODEL, CHAT_MODEL].filter(Boolean))];
    let last;
    for (const model of models) {
      try {
        const payload = {
          model, messages,
          temperature: typeof b.temperature === 'number' ? Math.min(1.5, Math.max(0, b.temperature)) : 0.4,
          max_tokens: Math.min(16000, Math.max(256, +b.max_tokens || 4000))
        };
        let j;
        try {
          if (b.json) payload.response_format = { type: 'json_object' };
          j = await upstream('/chat/completions', payload, 150000);
        } catch (e) {
          if (!b.json) throw e;
          // Some OpenAI-compatible providers reject response_format; retry the same model without it.
          delete payload.response_format;
          j = await upstream('/chat/completions', payload, 150000);
        }
        const text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
        if (!String(text).trim()) { last = Object.assign(new Error('The model returned an empty reply'), { code: 502 }); continue; }
        return { text, model: j.model || model, role, usage: j.usage || null };
      } catch (e) { last = e; }
    }
    throw last;
  },
  async 'POST /api/exec'(b) {
    if (!SANDBOX_EXEC) throw Object.assign(new Error('The restricted check sandbox is disabled on this server. Set ENABLE_SANDBOX_EXEC=1 to allow syntax checks (node --check, python -m py_compile, JSON.parse). Build and install commands are never executed.'), { code: 501 });
    return sandboxCheck(b);
  },
  async 'POST /api/vision'(b) {
    const imgs = (Array.isArray(b.images) ? b.images : []).slice(0, 4).filter(i => i && typeof i.data === 'string');
    if (!imgs.length) throw Object.assign(new Error('No images'), { code: 400 });
    const content = [{ type: 'text', text: String(b.question || 'Describe this image.').slice(0, 4000) }, ...imgs.map(i => ({ type: 'image_url', image_url: { url: 'data:' + (i.type || 'image/jpeg') + ';base64,' + i.data } }))];
    const j = await upstream('/chat/completions', { model: VISION_MODEL, messages: [{ role: 'system', content: SYS_CHAT }, { role: 'user', content }] });
    return { text: j.choices[0].message.content };
  },
  async 'POST /api/image'(b) {
    const prompt = String(b.prompt || '').slice(0, 1500); if (!prompt) throw Object.assign(new Error('Empty prompt'), { code: 400 });
    const size = { '1:1': '1024x1024', '16:9': '1536x1024', '4:3': '1536x1024', '3:4': '1024x1536', '9:16': '1024x1536' }[b.ratio] || '1024x1024';
    if (IMAGE_PROVIDER === 'pollinations') {
      const dims = { '1:1': [1024, 1024], '16:9': [1280, 720], '4:3': [1024, 768], '3:4': [768, 1024], '9:16': [720, 1280] }[b.ratio] || [1024, 1024];
      const q = new URLSearchParams({ width: dims[0], height: dims[1], nologo: 'true', seed: String(+b.seed || Math.floor(Math.random() * 1e9)) });
      const r = await fetch('https://image.pollinations.ai/prompt/' + encodeURIComponent((b.style ? b.style + ' style. ' : '') + prompt) + '?' + q, { signal: AbortSignal.timeout(90000) });
      if (!r.ok || !(r.headers.get('content-type') || '').startsWith('image/')) {
        let m = 'Free image service is busy, try again'; try { const j = await r.json(); if (j.error && j.error.message) m = j.error.message.replace(/, or get unlimited.*$/, '') + ' (free tier: 1 image per 45 seconds)'; } catch (e) {}
        throw Object.assign(new Error(m), { code: 429 });
      }
      return { image: 'data:' + r.headers.get('content-type') + ';base64,' + Buffer.from(await r.arrayBuffer()).toString('base64') };
    }
    const j = await upstream('/images/generations', { model: IMAGE_MODEL, prompt: (b.style ? b.style + ' style. ' : '') + prompt, size, n: 1 });
    const d = j.data && j.data[0]; if (!d) throw new Error('No image returned');
    return { image: d.b64_json ? 'data:image/png;base64,' + d.b64_json : d.url };
  }
};

http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/health') return send(res, 200, { ok: true, chat: !!KEY, stream: !!KEY, vision: !!KEY, agent: !!KEY, exec: SANDBOX_EXEC, image: ENABLE_IMAGE && (IMAGE_PROVIDER === 'pollinations' || !!KEY), video: Video.configured(), videoProvider: Video.configured() ? 'magichour' : null, models: { chat: SMART_MODEL, fast: FAST_MODEL, code: CODE_MODEL, vision: VISION_MODEL }, version: '2.2.0' });
  if (url.pathname.startsWith('/api/video/')) {
    if (limited(req.socket.remoteAddress || 'x')) return send(res, 429, { error: 'Too many requests, try again in a minute.' });
    try {
      if (req.method === 'GET' && url.pathname === '/api/video/capabilities') return send(res, 200, Video.capabilities());
      if (req.method === 'GET' && url.pathname === '/api/video/account') return send(res, 200, await Video.account());
      const sm = req.method === 'GET' && /^\/api\/video\/status\/[^/]+$/.exec(url.pathname);
      if (sm) return send(res, 200, await Video.status(decodeURIComponent(url.pathname.slice('/api/video/status/'.length))));
      if (req.method === 'POST' && url.pathname === '/api/video/estimate') return send(res, 200, await Video.estimate(await readBody(req)));
      if (req.method === 'POST' && (url.pathname === '/api/video/generate' || url.pathname === '/api/video/image-to-video')) {
        const body = await readBody(req);
        return send(res, 200, await Video.create({ ...body, mode: url.pathname === '/api/video/image-to-video' ? 'image' : 'text' }));
      }
      return send(res, 404, { error: 'Not found' });
    } catch (e) {
      console.error('Video: ' + e.message);
      return send(res, e.code || 500, { error: e.message });
    }
  }
  const handler = routes[req.method + ' ' + url.pathname];
  const streamRoute = req.method === 'POST' && url.pathname === '/api/chat/stream';
  if (url.pathname.startsWith('/api/')) {
    if (!handler && !streamRoute) return send(res, 404, { error: 'Not found' });
    const freeImage = url.pathname === '/api/image' && IMAGE_PROVIDER === 'pollinations' && ENABLE_IMAGE;
    if (!KEY && !freeImage) return send(res, 501, { error: 'AI is not configured on this server: set OPENAI_API_KEY (a free Gemini or Groq key works, see README).' });
    if (limited(req.socket.remoteAddress || 'x')) return send(res, 429, { error: 'Too many requests, try again in a minute.' });
    try {
      const body = await readBody(req);
      if (streamRoute) return await streamChatRoute(body, req, res);
      return send(res, 200, await handler(body));
    }
    catch (e) { console.error(e.message); return send(res, e.code || 500, { error: e.message }); }
  }
  // static files
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' });
  let p = decodeURIComponent(url.pathname); if (p.endsWith('/')) p += 'index.html';
  const file = path.join(STATIC_DIR, path.normalize(p));
  const rel = path.relative(STATIC_DIR, file);
  if (rel.startsWith('..') || /(^|[\\/])(server|\.git|\.env)/.test(rel) || path.isAbsolute(rel)) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(data);
  });
}).listen(PORT, () => console.log('GLASSES backend on :' + PORT + (KEY ? '' : ' (no OPENAI_API_KEY: demo mode)')));
