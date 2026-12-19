/* GLASSES AI backend — zero dependencies, Node >= 18.
   Serves the static app and proxies AI calls to any OpenAI-compatible API.
   The API key lives ONLY in environment variables on this server. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = +process.env.PORT || 8787;
const KEY = process.env.OPENAI_API_KEY || '';
const BASE = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
const IS_GEMINI = /googleapis\.com/.test(BASE);
const CHAT_MODEL = process.env.CHAT_MODEL || (IS_GEMINI ? 'gemini-3.5-flash-lite' : 'gpt-4o-mini');
const VISION_MODEL = process.env.VISION_MODEL || CHAT_MODEL;
const IMAGE_MODEL = process.env.IMAGE_MODEL || 'gpt-image-1';
const ENABLE_IMAGE = process.env.ENABLE_IMAGE !== '0';
// Free keyless image generation (Pollinations) is the default; set IMAGE_PROVIDER=openai to use the paid /images/generations endpoint.
const IMAGE_PROVIDER = (process.env.IMAGE_PROVIDER || 'pollinations').toLowerCase();
const ORIGINS = (process.env.ALLOWED_ORIGINS || '*').split(',').map(s => s.trim()).filter(Boolean);
const STATIC_DIR = path.resolve(process.env.STATIC_DIR || path.join(__dirname, '..'));
const MAX_BODY = 12 * 1024 * 1024;
const RATE = +process.env.RATE_PER_MIN || 30;

const SYS_CHAT = 'You are GLASSES, a concise, helpful assistant. Reply in the user\'s language (default Ukrainian). Never use emojis.';
const SYS_CODE = 'You are GLASSES Coding. Produce complete, working, dependency-free code. Respond ONLY with a JSON object: {"message": string (short summary in the user\'s language), "name": string (kebab-case project name), "title": string, "description": string, "files": [{"name": string, "content": string}]}. If existing files are provided, return the full updated content of every changed file. Never use emojis in UI.';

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
async function upstream(pathname, body) {
  const r = await fetch(BASE + pathname, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((j.error && j.error.message) || 'Upstream error ' + r.status), { code: 502 });
  return j;
}
const clean = msgs => (Array.isArray(msgs) ? msgs : []).slice(-30).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 20000) })).filter(m => m.content);

const routes = {
  async 'POST /api/chat'(b) {
    const j = await upstream('/chat/completions', { model: CHAT_MODEL, messages: [{ role: 'system', content: SYS_CHAT }, ...clean(b.messages)] });
    return { text: j.choices[0].message.content };
  },
  async 'POST /api/code'(b) {
    const ctx = Array.isArray(b.files) && b.files.length ? '\n\nCurrent project files:\n' + b.files.slice(0, 20).map(f => '--- ' + f.name + ' ---\n' + String(f.content || '').slice(0, 60000)).join('\n') : '';
    const j = await upstream('/chat/completions', { model: CHAT_MODEL, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: SYS_CODE + ctx }, ...clean(b.messages)] });
    let out; try { out = JSON.parse(j.choices[0].message.content); } catch (e) { return { message: j.choices[0].message.content, files: [] }; }
    return out;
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
  if (url.pathname === '/api/health') return send(res, 200, { ok: true, chat: !!KEY, vision: !!KEY, image: ENABLE_IMAGE && (IMAGE_PROVIDER === 'pollinations' || !!KEY), version: '2.0.0' });
  const handler = routes[req.method + ' ' + url.pathname];
  if (url.pathname.startsWith('/api/')) {
    if (!handler) return send(res, 404, { error: 'Not found' });
    const freeImage = url.pathname === '/api/image' && IMAGE_PROVIDER === 'pollinations' && ENABLE_IMAGE;
    if (!KEY && !freeImage) return send(res, 501, { error: 'AI is not configured on this server: set OPENAI_API_KEY (a free Gemini or Groq key works, see README).' });
    if (limited(req.socket.remoteAddress || 'x')) return send(res, 429, { error: 'Too many requests, try again in a minute.' });
    try { return send(res, 200, await handler(await readBody(req))); }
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
