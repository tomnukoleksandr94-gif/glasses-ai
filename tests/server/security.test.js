'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { clientIp, createSecurity, SlidingWindow } = require('../../server/lib/security');

test('proxy headers are ignored unless a trusted proxy is enabled', () => {
  const req = { socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.2' } };
  assert.equal(clientIp(req, { trustProxy: false }), '127.0.0.1');
  assert.equal(clientIp(req, { trustProxy: true, hops: 1 }), '10.0.0.2');
});

test('sliding window reports retry time after the limit', () => {
  const w = new SlidingWindow(2, 60000);
  assert.equal(w.take('a', 1000).ok, true);
  assert.equal(w.take('a', 2000).ok, true);
  const blocked = w.take('a', 3000);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfter >= 58);
  assert.equal(w.take('a', 70000).ok, true);
});

test('daily usage survives a security instance restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glasses-security-test-'));
  try {
    const identity = { id: 'anon_test', kind: 'anonymous' };
    const first = createSecurity({ dataDir: dir, dailyUnits: 10, monthlyUnits: 20, ratePerMin: 50 });
    assert.equal(first.consume(identity, 'chat', 3).ok, true);
    const second = createSecurity({ dataDir: dir, dailyUnits: 10, monthlyUnits: 20, ratePerMin: 50 });
    const usage = second.usageFor(identity);
    assert.equal(usage.daily.units, 3);
    assert.equal(usage.daily.remaining, 7);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
