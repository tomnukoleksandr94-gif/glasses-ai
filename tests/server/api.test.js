'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

function mockProvider() {
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      calls.push({ url: req.url, body: body ? JSON.parse(body) : null });
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/v1/models') {
        return res.end(JSON.stringify({ object: 'list', data: [{ id: 'gpt-4o-mini' }, { id: 'good-model' }] }));
      }
      if (req.url === '/v1/chat/completions') {
        const payload = body ? JSON.parse(body) : {};
        if (payload.model === 'bad-model') { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: 'bad model rejected' } })); }
        if (payload.stream) {
          res.setHeader('Content-Type', 'text/event-stream');
          res.write('data: ' + JSON.stringify({ model: payload.model, choices: [{ delta: { content: 'ok from ' } }] }) + '\n\n');
          res.write('data: ' + JSON.stringify({ model: payload.model, choices: [{ delta: { content: payload.model } }] }) + '\n\n');
          res.write('data: [DONE]\n\n');
          return res.end();
        }
        return res.end(JSON.stringify({
          id: 'x', model: payload.model,
          choices: [{ message: { role: 'assistant', content: 'ok from ' + payload.model } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
        }));
      }
      res.statusCode = 404; res.end('{}');
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, calls })));
}

async function waitReady(base, child, logs) {
  for (let i = 0; i < 80; i++) {
    if (child.exitCode != null) throw new Error('server exited early: ' + logs.join(''));
    try { const r = await fetch(base + '/api/health'); if (r.ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not become ready: ' + logs.join(''));
}

async function startApp(envExtra = {}) {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glasses-api-test-'));
  const logs = [];
  const child = spawn(process.execPath, ['server/server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port), STATIC_DIR: ROOT, DATA_DIR: dataDir,
      ALLOWED_ORIGINS: 'https://tomnukoleksandr94-gif.github.io',
      OPENAI_API_KEY: 'test-key', OPENAI_BASE_URL: '', CHAT_MODEL: '',
      RATE_PER_MIN: '100', QUOTA_DAILY_UNITS: '1000', QUOTA_MONTHLY_UNITS: '5000',
      ...envExtra
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', d => logs.push(String(d)));
  child.stderr.on('data', d => logs.push(String(d)));
  const base = 'http://127.0.0.1:' + port;
  await waitReady(base, child, logs);
  return {
    base, child, logs, dataDir,
    async close() {
      child.kill('SIGTERM');
      await new Promise(r => { if (child.exitCode != null) return r(); child.once('exit', r); setTimeout(r, 2000); });
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  };
}

test('health and CORS expose only configured, unverified capabilities', async () => {
  const mock = await mockProvider();
  const app = await startApp({ OPENAI_BASE_URL: 'http://127.0.0.1:' + mock.port + '/v1', CHAT_MODEL: 'gpt-4o-mini' });
  try {
    const h = await fetch(app.base + '/api/health', { headers: { Origin: 'https://tomnukoleksandr94-gif.github.io' } });
    assert.equal(h.status, 200);
    assert.equal(h.headers.get('access-control-allow-origin'), 'https://tomnukoleksandr94-gif.github.io');
    const health = await h.json();
    assert.equal(health.chat, true);
    assert.equal(health.version, '3.0.0');
    assert.match(health.modelStatus, /Not probed/);

    const blocked = await fetch(app.base + '/api/health', { headers: { Origin: 'https://evil.example' } });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.headers.get('access-control-allow-origin'), null);
  } finally { await app.close(); await new Promise(r => mock.server.close(r)); }
});

test('Model Center probe verifies real provider names and does not expose keys', async () => {
  const mock = await mockProvider();
  const app = await startApp({ OPENAI_BASE_URL: 'http://127.0.0.1:' + mock.port + '/v1', CHAT_MODEL: 'gpt-4o-mini' });
  try {
    const r = await fetch(app.base + '/api/models?probe=1');
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.probed, true);
    const model = j.models.find(m => m.model === 'gpt-4o-mini');
    assert.ok(model);
    assert.equal(model.status, 'verified');
    assert.equal(model.available, true);
    assert.equal(typeof model.latencyMs, 'number');
    const serialized = JSON.stringify(j);
    assert.ok(!serialized.includes('test-key'));
    assert.ok(!serialized.includes(mock.port + '/v1'));
  } finally { await app.close(); await new Promise(r => mock.server.close(r)); }
});

test('chat validates input, records usage and falls back to a working model', async () => {
  const mock = await mockProvider();
  const registry = JSON.stringify([{
    id: 'backup', label: 'Backup', provider: 'custom', baseUrl: 'http://127.0.0.1:' + mock.port + '/v1',
    model: 'good-model', apiKeyEnv: 'OPENAI_API_KEY', capabilities: ['chat', 'stream', 'agent', 'code']
  }]);
  const app = await startApp({ OPENAI_BASE_URL: 'http://127.0.0.1:' + mock.port + '/v1', CHAT_MODEL: 'bad-model', MODEL_REGISTRY_JSON: registry });
  try {
    const bad = await fetch(app.base + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [] }) });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /messages/);

    const badStream = await fetch(app.base + '/api/chat/stream', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [] }) });
    assert.equal(badStream.status, 400);
    assert.match((await badStream.json()).error, /messages/);

    const r = await fetch(app.base + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }] }) });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.model, 'good-model');
    assert.match(j.text, /ok from good-model/);

    const stream = await fetch(app.base + '/api/chat/stream', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }] }) });
    assert.equal(stream.status, 200);
    const streamText = await stream.text();
    assert.match(streamText, /"done":true/);
    assert.match(streamText, /ok from good-model/);

    const usage = await (await fetch(app.base + '/api/usage')).json();
    assert.ok(usage.usage.daily.units >= 2);
    assert.ok(usage.usage.daily.tokensIn >= 10);
    assert.ok(usage.usage.daily.tokensOut >= 5);
  } finally { await app.close(); await new Promise(r => mock.server.close(r)); }
});

test('rate limit and daily quota are enforced per client', async () => {
  const mock = await mockProvider();
  const limited = await startApp({ OPENAI_BASE_URL: 'http://127.0.0.1:' + mock.port + '/v1', CHAT_MODEL: 'gpt-4o-mini', RATE_PER_MIN: '2' });
  try {
    const send = () => fetch(limited.base + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }] }) });
    assert.equal((await send()).status, 200);
    assert.equal((await send()).status, 200);
    const third = await send();
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) >= 1);
  } finally { await limited.close(); }

  const quota = await startApp({ OPENAI_BASE_URL: 'http://127.0.0.1:' + mock.port + '/v1', CHAT_MODEL: 'gpt-4o-mini', QUOTA_DAILY_UNITS: '1' });
  try {
    const send = () => fetch(quota.base + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }] }) });
    assert.equal((await send()).status, 200);
    const second = await send();
    assert.equal(second.status, 429);
    assert.equal((await second.json()).code, 'daily_quota');
  } finally { await quota.close(); await new Promise(r => mock.server.close(r)); }
});
