/* GLASSES AI — request identity, quotas, rate limits and usage accounting.
   No third-party dependencies. State is kept in memory and mirrored to a JSON file
   so limits survive a normal restart when DATA_DIR points at persistent storage. */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

function positiveInt(value, fallback, min = 1) {
  const n = Number(value);
  return Number.isFinite(n) && n >= min ? Math.floor(n) : fallback;
}

function utcDay(date = new Date()) { return date.toISOString().slice(0, 10); }
function utcMonth(date = new Date()) { return date.toISOString().slice(0, 7); }

function trustedProxyMode() {
  const raw = String(process.env.TRUST_PROXY || '').trim().toLowerCase();
  if (raw === '1' || raw === 'true' || raw === 'yes') return true;
  if (raw === '0' || raw === 'false' || raw === 'no') return false;
  // Render and Fly place the app behind a trusted reverse proxy and expose these markers.
  return !!(process.env.RENDER || process.env.RENDER_SERVICE_ID || process.env.FLY_APP_NAME);
}

function normalizeIp(value) {
  let ip = String(value || '').trim();
  if (!ip) return '';
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (ip.startsWith('[') && ip.includes(']')) ip = ip.slice(1, ip.indexOf(']'));
  if (ip.includes('%')) ip = ip.split('%')[0];
  return ip.slice(0, 80);
}

/** Resolve the client address without blindly trusting a spoofable X-Forwarded-For header. */
function clientIp(req, { trustProxy = trustedProxyMode(), hops = 1 } = {}) {
  const direct = normalizeIp(req && req.socket && req.socket.remoteAddress);
  if (!trustProxy) return direct || 'unknown';
  const header = req && req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip']);
  if (!header) return direct || 'unknown';
  const list = String(header).split(',').map(normalizeIp).filter(Boolean);
  if (!list.length) return direct || 'unknown';
  // With one trusted hop, the right-most entry was appended by that proxy.
  const index = Math.max(0, list.length - Math.max(1, hops));
  return list[index] || direct || 'unknown';
}

function identityFor(req, options) {
  const ip = clientIp(req, options);
  const salt = process.env.QUOTA_SALT || 'glasses-public-quota-salt';
  const digest = crypto.createHash('sha256').update(salt + '|' + ip).digest('hex').slice(0, 32);
  return { id: 'anon_' + digest, ip, kind: 'anonymous' };
}

class SlidingWindow {
  constructor(limit, windowMs) { this.limit = limit; this.windowMs = windowMs; this.map = new Map(); }
  take(key, now = Date.now()) {
    const cutoff = now - this.windowMs;
    const list = (this.map.get(key) || []).filter(t => t > cutoff);
    if (list.length >= this.limit) {
      this.map.set(key, list);
      return { ok: false, retryAfter: Math.max(1, Math.ceil((list[0] + this.windowMs - now) / 1000)), remaining: 0 };
    }
    list.push(now);
    this.map.set(key, list);
    return { ok: true, remaining: Math.max(0, this.limit - list.length), retryAfter: 0 };
  }
  cleanup(now = Date.now()) {
    const cutoff = now - this.windowMs;
    for (const [key, list] of this.map) {
      const kept = list.filter(t => t > cutoff);
      if (kept.length) this.map.set(key, kept); else this.map.delete(key);
    }
  }
}

function emptyUsage() {
  return {
    day: { date: utcDay(), units: 0, requests: 0, tokensIn: 0, tokensOut: 0, costUsd: 0, byRoute: {} },
    month: { date: utcMonth(), units: 0, requests: 0, tokensIn: 0, tokensOut: 0, costUsd: 0, byRoute: {} }
  };
}

function roll(usage, now = new Date()) {
  const day = utcDay(now), month = utcMonth(now);
  if (!usage.day || usage.day.date !== day) usage.day = emptyUsage().day;
  if (!usage.month || usage.month.date !== month) usage.month = emptyUsage().month;
  return usage;
}

function makeUsageStore(dataDir) {
  const dir = path.resolve(dataDir || process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
  const file = path.join(dir, 'usage.json');
  let data = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
  } catch (e) {
    if (e.code !== 'ENOENT') console.error(JSON.stringify({ event: 'usage_load_failed', message: e.message }));
  }
  let writing = false, dirty = false;
  function persist() {
    if (writing) { dirty = true; return; }
    writing = true; dirty = false;
    const tmp = file + '.' + process.pid + '.tmp';
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch (e) {
      console.error(JSON.stringify({ event: 'usage_save_failed', message: e.message }));
    } finally {
      writing = false;
      if (dirty) setImmediate(persist);
    }
  }
  return {
    file, dir,
    get(id) { if (!data[id]) data[id] = emptyUsage(); return roll(data[id]); },
    save: persist,
    snapshot() { return data; }
  };
}

function createSecurity(options = {}) {
  const now = options.now || (() => Date.now());
  const rateLimit = positiveInt(options.ratePerMin || process.env.RATE_PER_MIN, 30, 1);
  const dailyUnits = positiveInt(options.dailyUnits || process.env.QUOTA_DAILY_UNITS, 1000, 1);
  const monthlyUnits = positiveInt(options.monthlyUnits || process.env.QUOTA_MONTHLY_UNITS, 12000, 1);
  const dailyImages = positiveInt(options.dailyImages || process.env.QUOTA_DAILY_IMAGES, 40, 1);
  const dailyVideo = positiveInt(options.dailyVideo || process.env.QUOTA_DAILY_VIDEO, 10, 1);
  const limiter = new SlidingWindow(rateLimit, MINUTE);
  const usage = makeUsageStore(options.dataDir);
  const timer = setInterval(() => limiter.cleanup(), MINUTE);
  if (timer.unref) timer.unref();

  function check(identity, bucket, weight = 1) {
    const stamp = new Date(now());
    const row = usage.get(identity.id);
    const day = roll(row, stamp).day, month = row.month;
    if (day.units + weight > dailyUnits) return { ok: false, code: 'daily_quota', message: 'Daily usage limit reached. It resets at 00:00 UTC.', retryAfter: secondsToUtcMidnight(stamp) };
    if (month.units + weight > monthlyUnits) return { ok: false, code: 'monthly_quota', message: 'Monthly usage limit reached.', retryAfter: 3600 };
    if (bucket === 'image' && (day.byRoute.image?.requests || 0) >= dailyImages) return { ok: false, code: 'daily_image_quota', message: 'Daily image generation limit reached.', retryAfter: secondsToUtcMidnight(stamp) };
    if (bucket === 'video' && (day.byRoute.video?.requests || 0) >= dailyVideo) return { ok: false, code: 'daily_video_quota', message: 'Daily video generation limit reached.', retryAfter: secondsToUtcMidnight(stamp) };
    return { ok: true, remainingUnits: Math.max(0, dailyUnits - day.units - weight), dailyLimit: dailyUnits, monthlyLimit: monthlyUnits };
  }

  function consume(identity, bucket, weight = 1) {
    const gate = check(identity, bucket, weight);
    if (!gate.ok) { return gate; }
    const stamp = new Date(now());
    const row = usage.get(identity.id);
    for (const period of [row.day, row.month]) {
      period.units += weight;
      period.requests += 1;
      if (!period.byRoute[bucket]) period.byRoute[bucket] = { requests: 0, units: 0 };
      period.byRoute[bucket].requests += 1;
      period.byRoute[bucket].units += weight;
    }
    usage.save();
    return gate;
  }

  function recordTokens(identity, bucket, tokens = {}, costUsd = 0) {
    const row = usage.get(identity.id);
    const tin = Math.max(0, Number(tokens.input) || 0), tout = Math.max(0, Number(tokens.output) || 0);
    const cost = Math.max(0, Number(costUsd) || 0);
    if (!tin && !tout && !cost) return;
    for (const period of [row.day, row.month]) {
      period.tokensIn += tin; period.tokensOut += tout; period.costUsd = +(period.costUsd + cost).toFixed(6);
      const route = period.byRoute[bucket] || (period.byRoute[bucket] = { requests: 0, units: 0 });
      route.tokensIn = (route.tokensIn || 0) + tin;
      route.tokensOut = (route.tokensOut || 0) + tout;
      route.costUsd = +((route.costUsd || 0) + cost).toFixed(6);
    }
    usage.save();
  }

  function usageFor(identity) {
    const row = usage.get(identity.id);
    return {
      daily: { ...row.day, limit: dailyUnits, remaining: Math.max(0, dailyUnits - row.day.units) },
      monthly: { ...row.month, limit: monthlyUnits, remaining: Math.max(0, monthlyUnits - row.month.units) },
      imageDailyLimit: dailyImages,
      videoDailyLimit: dailyVideo,
      reset: new Date(Date.UTC(new Date(now()).getUTCFullYear(), new Date(now()).getUTCMonth(), new Date(now()).getUTCDate() + 1)).toISOString()
    };
  }

  return { limiter, usage, check, consume, recordTokens, usageFor, identityFor, clientIp, rateLimit, limits: { dailyUnits, monthlyUnits, dailyImages, dailyVideo } };
}

function secondsToUtcMidnight(date) {
  const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - date.getTime()) / 1000));
}

module.exports = { createSecurity, clientIp, identityFor, trustedProxyMode, normalizeIp, SlidingWindow, utcDay, utcMonth };
