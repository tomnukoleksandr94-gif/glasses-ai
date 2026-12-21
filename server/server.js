/* GLASSES AI backend — zero dependencies, Node >= 18.
   Serves the static app and proxies AI calls to any OpenAI-compatible API.
   The API key lives ONLY in environment variables on this server. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const crypto = require('crypto');
const Video = require('./video/manager');
const { createSecurity } = require('./lib/security');
const { createRegistry } = require('./lib/models');
const V = require('./lib/validate');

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
const DEFAULT_ORIGIN = 'https://tomnukoleksandr94-gif.github.io';
const ORIGINS = (process.env.ALLOWED_ORIGINS == null ? DEFAULT_ORIGIN : process.env.ALLOWED_ORIGINS).split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
const ALLOW_ANY_ORIGIN = ORIGINS.includes('*');
const STATIC_DIR = path.resolve(process.env.STATIC_DIR || path.join(__dirname, '..'));
const MAX_BODY = Math.min(20 * 1024 * 1024, Math.max(64 * 1024, +process.env.MAX_BODY_BYTES || 12 * 1024 * 1024));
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

const security = createSecurity();
const REGISTRY = createRegistry({
  ...process.env,
  CHAT_MODEL, FAST_MODEL, SMART_MODEL, CODE_MODEL, VISION_MODEL
});
const ROUTE_LIMITS = {
  'POST /api/chat': { bucket: 'chat', weight: 1, maxBody: Math.min(MAX_BODY, 1024 * 1024) },
  'POST /api/chat/stream': { bucket: 'chat', weight: 1, maxBody: Math.min(MAX_BODY, 1024 * 1024) },
  'POST /api/code': { bucket: 'code', weight: 3, maxBody: Math.min(MAX_BODY, 8 * 1024 * 1024) },
  'POST /api/agent': { bucket: 'agent', weight: 2, maxBody: Math.min(MAX_BODY, 8 * 1024 * 1024) },
  'POST /api/exec': { bucket: 'exec', weight: 1, maxBody: Math.min(MAX_BODY, 4 * 1024 * 1024) },
  'POST /api/vision': { bucket: 'vision', weight: 2, maxBody: MAX_BODY },
  'POST /api/image': { bucket: 'image', weight: 6, maxBody: Math.min(MAX_BODY, 256 * 1024) }
};
function requestId() { return crypto.randomUUID(); }
function log(level, fields) {
  const row = Object.assign({ at: new Date().toISOString(), level }, fields || {});
  const line = JSON.stringify(row);
  if (level === 'error') console.error(line); else console.log(line);
}
function sameOrigin(req, origin) {
  try {
    const u = new URL(origin);
    const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim();
    return u.host === String(req.headers.host || '') && (u.protocol === proto + ':' || (u.protocol === 'https:' && proto === 'https'));
  } catch (e) { return false; }
}
function cors(req, res) {
  const o = String(req.headers.origin || '').replace(/\/+$/, '');
  const allowed = !o || ALLOW_ANY_ORIGIN || ORIGINS.includes(o) || sameOrigin(req, o);
  if (ALLOW_ANY_ORIGIN) res.setHeader('Access-Control-Allow-Origin', '*');
  else if (o && allowed) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Expose-Headers', 'Retry-After, X-Request-Id');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  return allowed;
}
function send(res, code, obj, id) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (id) headers['X-Request-Id'] = id;
  res.writeHead(code, headers); res.end(JSON.stringify(obj));
}
function readBody(req, maxBytes = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', c => {
      n += c.length;
      if (n > maxBytes) { reject(Object.assign(new Error('Request too large'), { code: 413 })); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { const parsed = JSON.parse(raw); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not object'); resolve(parsed); }
      catch (e) { reject(Object.assign(new Error('Invalid JSON body'), { code: 400 })); }
    });
    req.on('error', reject);
  });
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function retryDelay(attempt) {
  const base = Math.min(6000, 350 * Math.pow(2, attempt));
  return Math.round(base * (0.5 + Math.random() * 0.5));
}
async function upstream(model, pathname, body, timeout = 120000) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(model.base + pathname, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + REGISTRY.keyFor(model) },
        body: JSON.stringify(body), signal: AbortSignal.timeout(timeout)
      });
      const j = await r.json().catch(() => ({}));
      const e = Array.isArray(j) ? j[0] : j;
      if (r.ok) return j;
      const message = (e && e.error && e.error.message) || 'Provider error ' + r.status;
      last = Object.assign(new Error(String(message).slice(0, 600)), { code: r.status === 429 ? 429 : 502, status: r.status });
      if (![429, 500, 502, 503, 504].includes(r.status)) throw Object.assign(last, { fatal: true });
    } catch (e) {
      if (e && e.fatal) throw e;
      if (e && e.code && e.code !== 502) { last = e; if (![429, 502, 503, 504].includes(e.code)) throw e; }
      else last = Object.assign(new Error(e && e.name === 'TimeoutError' ? 'Provider request timed out' : 'Provider network error'), { code: e && e.name === 'TimeoutError' ? 504 : 502 });
    }
    if (i < 2) await sleep(retryDelay(i));
  }
  throw last;
}
const clean = msgs => (Array.isArray(msgs) ? msgs : []).slice(-30).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 20000) })).filter(m => m.content);

async function chatComplete(messages, mode, requested, timeout = 120000) {
  const models = REGISTRY.resolve({ requested, capability: 'chat', role: mode === 'fast' ? 'fast' : 'smart' });
  let last;
  for (const model of models) {
    try {
      const response = await upstream(model, '/chat/completions', { model: model.model, messages }, timeout);
      return { response, model };
    } catch (e) { last = e; }
  }
  throw last;
}

function sseWrite(res, obj) {
  if (res.writableEnded || res.destroyed) return false;
  try { res.write('data: ' + JSON.stringify(obj) + '\n\n'); return true; } catch (e) { return false; }
}

async function streamUpstream(model, pathname, body, timeout, onDelta, externalSignal) {
  const timeoutSignal = AbortSignal.timeout(timeout);
  const signal = externalSignal && AbortSignal.any ? AbortSignal.any([timeoutSignal, externalSignal]) : timeoutSignal;
  const r = await fetch(model.base + pathname, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + REGISTRY.keyFor(model) }, body: JSON.stringify(body), signal });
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

function prepareChat(b) {
  const safeMessages = V.messages(b.messages, { max: 30, chars: 20000 });
  return {
    messages: [{ role: 'system', content: SYS_CHAT }, ...clean(safeMessages)],
    models: REGISTRY.resolve({ requested: b.model, capability: 'chat', role: b.mode === 'fast' ? 'fast' : 'smart' })
  };
}

async function streamChat(b, onDelta, signal, prepared) {
  const { messages, models } = prepared || prepareChat(b);
  let last;
  for (const model of models) {
    let started = false;
    try {
      const text = await streamUpstream(model, '/chat/completions', { model: model.model, stream: true, messages }, 120000, delta => { started = true; onDelta(delta); }, signal);
      return { text, model: model.model, modelId: model.id, providerModel: model };
    } catch (e) {
      last = e;
      if (started || (signal && signal.aborted)) throw e;
    }
  }
  throw last;
}

async function streamChatRoute(b, req, res, ctx) {
  const prepared = prepareChat(b);
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  if (res.flushHeaders) res.flushHeaders();
  const ac = new AbortController();
  const onClose = () => ac.abort();
  req.on('close', onClose);
  try {
    const out = await streamChat(b, delta => sseWrite(res, { text: delta }), ac.signal, prepared);
    sseWrite(res, { done: true, model: out.model, modelId: out.modelId, text: out.text });
  } catch (e) {
    if (!ac.signal.aborted) {
      log('error', { event: 'stream_error', requestId: ctx && ctx.requestId, message: e.message || 'Upstream error' });
      sseWrite(res, { error: e.message || 'Upstream error' });
    }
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

function trackUsage(ctx, bucket, model, usage) {
  if (!usage) return;
  const tokens = { input: usage.prompt_tokens || usage.input_tokens || 0, output: usage.completion_tokens || usage.output_tokens || 0 };
  const cost = REGISTRY.cost(model, usage);
  security.recordTokens(ctx.identity, bucket, tokens, cost);
}

const routes = {
  async 'POST /api/chat'(b, ctx) {
    const messages = V.messages(b.messages, { max: 30, chars: 20000 });
    const mode = b.mode === 'fast' ? 'fast' : 'smart';
    const out = await chatComplete([{ role: 'system', content: SYS_CHAT }, ...clean(messages)], mode, b.model);
    const j = out.response;
    const answer = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!String(answer || '').trim()) throw Object.assign(new Error('The model returned an empty reply'), { code: 502 });
    trackUsage(ctx, 'chat', out.model, j.usage);
    return { text: answer, model: j.model || out.model.model, modelId: out.model.id, usage: j.usage || null };
  },
  async 'POST /api/code'(b, ctx) {
    const messages = V.messages(b.messages, { max: 30, chars: 20000 });
    const projectFiles = V.files(b.files, { max: 20, chars: 60000 });
    const ctxText = projectFiles.length ? '\n\nCurrent project files:\n' + projectFiles.map(f => '--- ' + f.name + ' ---\n' + f.content).join('\n') : '';
    const msgs = [{ role: 'system', content: SYS_CODE() + ctxText }, ...clean(messages)];
    const models = REGISTRY.resolve({ requested: b.model, capability: 'code', role: 'code' });
    const ask = async m => {
      let j, model, err;
      for (const candidate of models) {
        try {
          j = await upstream(candidate, '/chat/completions', { model: candidate.model, response_format: { type: 'json_object' }, max_tokens: 16000, temperature: 0.9, messages: m }, 150000);
          model = candidate; break;
        } catch (e) {
          err = e;
          // Some OpenAI-compatible providers reject response_format. Retry the same model once without it.
          if (e && e.status && ![400, 422].includes(e.status)) continue;
          try {
            j = await upstream(candidate, '/chat/completions', { model: candidate.model, max_tokens: 16000, temperature: 0.9, messages: m }, 150000);
            model = candidate; break;
          } catch (e2) { err = e2; }
        }
      }
      if (!j) throw err;
      trackUsage(ctx, 'code', model, j.usage);
      const txt = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
      if (!txt.trim()) throw Object.assign(new Error('The coding model returned an empty reply'), { code: 502 });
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
  async 'POST /api/agent'(b, ctx) {
    const system = V.text(b.system, 'system', 24000);
    const body = V.messages(b.messages, { max: 8, chars: 48000 });
    const messages = [...(system ? [{ role: 'system', content: system }] : []), ...body.filter(m => m.role !== 'system')];
    const role = ['fast', 'smart', 'code'].includes(b.role) ? b.role : 'code';
    const temperature = Math.min(1.5, Math.max(0, Number(b.temperature) || 0.4));
    const maxTokens = V.int(b.max_tokens, 'max_tokens', 256, 16000, 4000);
    const models = REGISTRY.resolve({ requested: b.model, capability: 'agent', role });
    let last;
    for (const model of models) {
      try {
        const payload = { model: model.model, messages, temperature, max_tokens: maxTokens };
        let j;
        try {
          if (b.json) payload.response_format = { type: 'json_object' };
          j = await upstream(model, '/chat/completions', payload, 150000);
        } catch (e) {
          if (!b.json || !e.status || ![400, 422].includes(e.status)) throw e;
          delete payload.response_format;
          j = await upstream(model, '/chat/completions', payload, 150000);
        }
        const text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
        if (!String(text).trim()) { last = Object.assign(new Error('The model returned an empty reply'), { code: 502 }); continue; }
        trackUsage(ctx, 'agent', model, j.usage);
        return { text, model: j.model || model.model, modelId: model.id, role, usage: j.usage || null };
      } catch (e) { last = e; }
    }
    throw last;
  },
  async 'POST /api/exec'(b, ctx) {
    if (!SANDBOX_EXEC) throw Object.assign(new Error('The restricted check sandbox is disabled on this server. Set ENABLE_SANDBOX_EXEC=1 to allow syntax checks (node --check, python -m py_compile, JSON.parse). Build and install commands are never executed.'), { code: 501 });
    const files = V.files(b.files, { max: SANDBOX_MAX_FILES, chars: SANDBOX_MAX_FILE });
    return sandboxCheck({ files });
  },
  async 'POST /api/vision'(b, ctx) {
    const imgs = V.images(b.images);
    const question = V.text(b.question, 'question', 4000) || 'Describe this image.';
    const content = [{ type: 'text', text: question }, ...imgs.map(i => ({ type: 'image_url', image_url: { url: 'data:' + i.type + ';base64,' + i.data } }))];
    const models = REGISTRY.resolve({ requested: b.model, capability: 'vision', role: 'vision' });
    let last;
    for (const model of models) {
      try {
        const j = await upstream(model, '/chat/completions', { model: model.model, messages: [{ role: 'system', content: SYS_CHAT }, { role: 'user', content }] });
        const answer = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
        if (!answer.trim()) throw Object.assign(new Error('The vision model returned an empty reply'), { code: 502 });
        trackUsage(ctx, 'vision', model, j.usage);
        return { text: answer, model: j.model || model.model, modelId: model.id };
      } catch (e) { last = e; }
    }
    throw last;
  },
  async 'POST /api/image'(b, ctx) {
    const prompt = V.text(b.prompt, 'prompt', 1500, { required: true });
    const ratio = V.text(b.ratio, 'ratio', 12) || '1:1';
    if (!['1:1', '16:9', '4:3', '3:4', '9:16'].includes(ratio)) throw Object.assign(new Error('Unsupported aspect ratio'), { code: 400 });
    const style = V.text(b.style, 'style', 80);
    const seed = V.int(b.seed, 'seed', 0, 2147483647, Math.floor(Math.random() * 1e9));
    if (IMAGE_PROVIDER === 'pollinations') {
      const dims = { '1:1': [1024, 1024], '16:9': [1280, 720], '4:3': [1024, 768], '3:4': [768, 1024], '9:16': [720, 1280] }[ratio] || [1024, 1024];
      const q = new URLSearchParams({ width: dims[0], height: dims[1], nologo: 'true', seed: String(seed) });
      let r;
      try {
        r = await fetch('https://image.pollinations.ai/prompt/' + encodeURIComponent((style ? style + ' style. ' : '') + prompt) + '?' + q, { signal: AbortSignal.timeout(90000) });
      } catch (e) { throw Object.assign(new Error('The free image service did not answer in time. Try again shortly.'), { code: 504 }); }
      if (!r.ok || !(r.headers.get('content-type') || '').startsWith('image/')) {
        let m = 'Free image service is busy. Try again shortly.'; try { const j = await r.json(); if (j.error && j.error.message) m = j.error.message.replace(/, or get unlimited.*$/, '') + ' (free tier: 1 image per 45 seconds)'; } catch (e) {}
        throw Object.assign(new Error(m), { code: 429 });
      }
      return { image: 'data:' + r.headers.get('content-type') + ';base64,' + Buffer.from(await r.arrayBuffer()).toString('base64'), provider: 'pollinations' };
    }
    if (!KEY) throw Object.assign(new Error('The paid image provider is not configured on this server'), { code: 503 });
    const size = { '1:1': '1024x1024', '16:9': '1536x1024', '4:3': '1536x1024', '3:4': '1024x1536', '9:16': '1024x1536' }[ratio] || '1024x1024';
    const imageModel = { base: BASE, apiKeyEnv: 'OPENAI_API_KEY' };
    const j = await upstream(imageModel, '/images/generations', { model: IMAGE_MODEL, prompt: (style ? style + ' style. ' : '') + prompt, size, n: 1 });
    const d = j.data && j.data[0]; if (!d) throw Object.assign(new Error('No image returned'), { code: 502 });
    return { image: d.b64_json ? 'data:image/png;base64,' + d.b64_json : d.url, model: IMAGE_MODEL, provider: 'openai' };
  }
};
function configuredFor(cap) { return REGISTRY.all.some(m => m.capabilities.includes(cap) && REGISTRY.configured(m)); }

function createServer() {
  return http.createServer(async (req, res) => {
    const id = requestId();
    const started = Date.now();
    const allowedOrigin = cors(req, res);
    res.setHeader('X-Request-Id', id);
    if (req.method === 'OPTIONS') {
      if (!allowedOrigin && req.headers.origin) return send(res, 403, { error: 'Origin is not allowed', requestId: id }, id);
      res.writeHead(204); return res.end();
    }
    let url;
    try { url = new URL(req.url, 'http://x'); }
    catch (e) { return send(res, 400, { error: 'Invalid URL', requestId: id }, id); }
    const isApi = url.pathname.startsWith('/api/');
    if (isApi && !allowedOrigin && req.headers.origin) return send(res, 403, { error: 'Origin is not allowed', requestId: id }, id);
    if (isApi) res.setHeader('X-RateLimit-Limit', String(security.rateLimit));

    if (url.pathname === '/api/health') {
      const configured = {
        chat: configuredFor('chat'), stream: configuredFor('chat'), vision: configuredFor('vision'),
        agent: configuredFor('agent'), code: configuredFor('code')
      };
      return send(res, 200, {
        ok: true,
        ...configured,
        exec: SANDBOX_EXEC,
        image: ENABLE_IMAGE && (IMAGE_PROVIDER === 'pollinations' || !!KEY),
        video: Video.configured(), videoProvider: Video.configured() ? 'magichour' : null,
        models: { chat: SMART_MODEL, fast: FAST_MODEL, code: CODE_MODEL, vision: VISION_MODEL },
        modelStatus: 'Not probed. Open Model Center to run a real provider check.',
        limits: security.limits, version: '3.0.0'
      }, id);
    }

    if (url.pathname === '/api/models' && req.method === 'GET') {
      const identity = security.identityFor(req);
      const gate = security.limiter.take(identity.id);
      if (!gate.ok) { res.setHeader('Retry-After', String(gate.retryAfter)); return send(res, 429, { error: 'Too many requests, try again shortly.', requestId: id }, id); }
      const shouldProbe = /^(1|true|yes)$/i.test(url.searchParams.get('probe') || '');
      try {
        const health = shouldProbe ? await REGISTRY.health({ force: url.searchParams.get('force') === '1' }) : {};
        return send(res, 200, {
          ok: true,
          probed: shouldProbe,
          note: 'A model is marked available only when its provider answered and explicitly listed that model for the configured key.',
          models: REGISTRY.publicList(health),
          warning: REGISTRY.warning || null
        }, id);
      } catch (e) { return send(res, 502, { error: 'Could not check provider models', requestId: id }, id); }
    }

    if (url.pathname === '/api/usage' && req.method === 'GET') {
      const identity = security.identityFor(req);
      return send(res, 200, { ok: true, identity: identity.kind, usage: security.usageFor(identity), limits: security.limits }, id);
    }

    if (url.pathname.startsWith('/api/video/')) {
      const identity = security.identityFor(req);
      const gate = security.limiter.take(identity.id);
      if (!gate.ok) { res.setHeader('Retry-After', String(gate.retryAfter)); return send(res, 429, { error: 'Too many requests, try again shortly.', requestId: id }, id); }
      try {
        if (req.method === 'GET' && url.pathname === '/api/video/capabilities') return send(res, 200, Video.capabilities(), id);
        if (req.method === 'GET' && url.pathname === '/api/video/account') return send(res, 200, await Video.account(), id);
        const sm = req.method === 'GET' && /^\/api\/video\/status\/[^/]+$/.exec(url.pathname);
        if (sm) return send(res, 200, await Video.status(decodeURIComponent(url.pathname.slice('/api/video/status/'.length))), id);
        if (req.method === 'POST' && url.pathname === '/api/video/estimate') return send(res, 200, await Video.estimate(await readBody(req, 1024 * 1024)), id);
        if (req.method === 'POST' && (url.pathname === '/api/video/generate' || url.pathname === '/api/video/image-to-video')) {
          const q = security.consume(identity, 'video', 20);
          if (!q.ok) { res.setHeader('Retry-After', String(q.retryAfter || 3600)); return send(res, 429, { error: q.message, code: q.code, requestId: id }, id); }
          const body = await readBody(req, MAX_BODY);
          return send(res, 200, await Video.create({ ...body, mode: url.pathname === '/api/video/image-to-video' ? 'image' : 'text' }), id);
        }
        return send(res, 404, { error: 'Not found', requestId: id }, id);
      } catch (e) {
        log('error', { event: 'video_error', requestId: id, status: e.code || 500, message: e.message, ms: Date.now() - started });
        return send(res, e.code || 500, { error: e.message, requestId: id }, id);
      }
    }

    const routeKey = req.method + ' ' + url.pathname;
    const handler = routes[routeKey];
    const streamRoute = req.method === 'POST' && url.pathname === '/api/chat/stream';
    if (isApi) {
      if (!handler && !streamRoute) return send(res, 404, { error: 'Not found', requestId: id }, id);
      const identity = security.identityFor(req);
      const limit = security.limiter.take(identity.id);
      res.setHeader('X-RateLimit-Remaining', String(limit.remaining));
      if (!limit.ok) {
        res.setHeader('Retry-After', String(limit.retryAfter));
        log('warn', { event: 'rate_limited', requestId: id, route: routeKey, status: 429 });
        return send(res, 429, { error: 'Too many requests, try again shortly.', requestId: id }, id);
      }
      try {
        const limits = ROUTE_LIMITS[routeKey] || { bucket: 'api', weight: 1, maxBody: MAX_BODY };
        const body = await readBody(req, limits.maxBody);
        const q = security.consume(identity, limits.bucket, limits.weight);
        if (!q.ok) {
          res.setHeader('Retry-After', String(q.retryAfter || 3600));
          log('warn', { event: 'quota_limited', requestId: id, route: routeKey, code: q.code });
          return send(res, 429, { error: q.message, code: q.code, requestId: id }, id);
        }
        res.setHeader('X-Quota-Remaining', String(q.remainingUnits));
        const ctx = { identity, requestId: id, security, registry: REGISTRY };
        if (streamRoute) return await streamChatRoute(body, req, res, ctx);
        const out = await handler(body, ctx);
        log('info', { event: 'api_request', requestId: id, route: routeKey, status: 200, ms: Date.now() - started });
        return send(res, 200, out, id);
      } catch (e) {
        const code = Number(e && e.code) >= 400 && Number(e.code) <= 599 ? Number(e.code) : 500;
        log(code >= 500 ? 'error' : 'warn', { event: 'api_error', requestId: id, route: routeKey, status: code, message: e && e.message, ms: Date.now() - started });
        return send(res, code, { error: (e && e.message) || 'Server error', requestId: id }, id);
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed', requestId: id }, id);
    let p;
    try { p = decodeURIComponent(url.pathname); } catch (e) { return send(res, 400, { error: 'Invalid path', requestId: id }, id); }
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(STATIC_DIR, path.normalize(p));
    const rel = path.relative(STATIC_DIR, file);
    if (rel.startsWith('..') || /(^|[\\/])(server|tests|\.git|\.env|node_modules|data)/.test(rel) || path.isAbsolute(rel)) { res.writeHead(404); return res.end('Not found'); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }); res.end(data);
    });
  });
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, () => log('info', { event: 'server_start', port: PORT, configuredModels: REGISTRY.all.filter(m => REGISTRY.configured(m)).length, warning: REGISTRY.warning || null }));
  const stop = signal => { log('info', { event: 'server_stop', signal }); server.close(() => process.exit(0)); setTimeout(() => process.exit(1), 10000).unref(); };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}

module.exports = { createServer, routes, REGISTRY, security };
