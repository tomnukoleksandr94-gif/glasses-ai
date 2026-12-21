/* GLASSES AI — provider and model registry.
   Models are listed as "verified" only after their provider's model endpoint answers
   successfully and names that model. A configured key alone is not called available. */
'use strict';

const DEFAULT_BASES = {
  openai: 'https://api.openai.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta/openai',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1'
};

const PROVIDER_LABELS = {
  openai: 'OpenAI', google: 'Google Gemini', anthropic: 'Anthropic Claude',
  groq: 'Groq', openrouter: 'OpenRouter', custom: 'OpenAI-compatible'
};

function cleanBase(value) {
  const s = String(value || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\//i.test(s) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(s)) throw new Error('Provider base URL must use HTTPS (HTTP is allowed only for localhost testing)');
  return s;
}
function providerFromBase(base) {
  const s = String(base || '').toLowerCase();
  if (/generativelanguage\.googleapis\.com|googleapis\.com/.test(s)) return 'google';
  if (/api\.openai\.com/.test(s)) return 'openai';
  if (/api\.groq\.com/.test(s)) return 'groq';
  if (/openrouter\.ai/.test(s)) return 'openrouter';
  if (/api\.anthropic\.com/.test(s)) return 'anthropic';
  return 'custom';
}
function splitCsv(value) { return String(value || '').split(',').map(s => s.trim()).filter(Boolean); }
function bool(value, fallback = false) { return value == null ? fallback : /^(1|true|yes)$/i.test(String(value)); }
function slug(value) { return String(value || '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90); }

function normalizeModel(raw, fallbackProvider) {
  if (!raw || typeof raw !== 'object') throw new Error('A model entry must be an object');
  const model = String(raw.model || raw.name || '').trim();
  if (!model || model.length > 160) throw new Error('Each model needs a valid model name');
  const provider = slug(raw.provider || fallbackProvider || 'custom') || 'custom';
  const base = cleanBase(raw.baseUrl || raw.base || DEFAULT_BASES[provider]);
  const apiKeyEnv = String(raw.apiKeyEnv || (provider === 'openai' ? 'OPENAI_API_KEY' : ''));
  if (apiKeyEnv && !/^[A-Z][A-Z0-9_]{1,80}$/.test(apiKeyEnv)) throw new Error('apiKeyEnv must be an environment variable name');
  const capabilities = Array.isArray(raw.capabilities)
    ? raw.capabilities.map(x => String(x)).filter(x => /^(chat|stream|code|agent|vision)$/.test(x))
    : ['chat', 'stream'];
  const pricing = raw.pricing && typeof raw.pricing === 'object' ? {
    input: Math.max(0, Number(raw.pricing.input) || 0),
    output: Math.max(0, Number(raw.pricing.output) || 0),
    unit: 'usd_per_million_tokens'
  } : null;
  return {
    id: slug(raw.id) || (provider + ':' + slug(model)),
    label: String(raw.label || model).slice(0, 120),
    provider, providerLabel: PROVIDER_LABELS[provider] || provider,
    base, apiKeyEnv, model,
    capabilities: [...new Set(capabilities)],
    maxContext: Number(raw.maxContext) >= 1024 ? Math.floor(Number(raw.maxContext)) : null,
    maxOutput: Number(raw.maxOutput) >= 1 ? Math.floor(Number(raw.maxOutput)) : null,
    pricing,
    roles: Array.isArray(raw.roles) ? raw.roles.map(String).filter(x => /^(fast|smart|code|vision)$/.test(x)) : [],
    source: raw.source || 'registry'
  };
}

function defaultModels(env) {
  const base = cleanBase(env.OPENAI_BASE_URL || DEFAULT_BASES.openai);
  const provider = providerFromBase(base);
  const names = [
    ['CHAT_MODEL', 'smart'], ['FAST_MODEL', 'fast'], ['SMART_MODEL', 'smart'],
    ['CODE_MODEL', 'code'], ['VISION_MODEL', 'vision']
  ];
  const byName = new Map();
  for (const [key, role] of names) {
    const name = String(env[key] || '').trim(); if (!name) continue;
    if (!byName.has(name)) byName.set(name, { name, roles: new Set(), caps: new Set(['chat', 'stream']) });
    const m = byName.get(name); m.roles.add(role); m.caps.add('agent');
    if (role === 'vision') m.caps.add('vision');
    if (role === 'code') m.caps.add('code');
  }
  return [...byName.values()].map(m => normalizeModel({
    id: provider + ':' + slug(m.name), label: m.name, provider, baseUrl: base,
    apiKeyEnv: 'OPENAI_API_KEY', model: m.name, capabilities: [...m.caps], roles: [...m.roles], source: 'environment'
  }, provider));
}

function parseRegistry(env) {
  if (!String(env.MODEL_REGISTRY_JSON || '').trim()) return [];
  let rows;
  try { rows = JSON.parse(env.MODEL_REGISTRY_JSON); }
  catch (e) { throw new Error('MODEL_REGISTRY_JSON is not valid JSON: ' + e.message); }
  if (!Array.isArray(rows)) throw new Error('MODEL_REGISTRY_JSON must be an array');
  return rows.slice(0, 40).map(r => normalizeModel(r));
}

function publicModel(m, health) {
  const h = health && health[m.id] ? health[m.id] : { status: 'unverified', checkedAt: null, latencyMs: null, error: null };
  return {
    id: m.id, label: m.label, provider: m.provider, providerLabel: m.providerLabel,
    model: m.model, capabilities: m.capabilities, roles: m.roles,
    maxContext: m.maxContext, maxOutput: m.maxOutput,
    pricing: m.pricing, source: m.source,
    configured: !!process.env[m.apiKeyEnv || ''],
    status: h.status,
    available: h.status === 'verified',
    checkedAt: h.checkedAt, latencyMs: h.latencyMs,
    error: h.error ? String(h.error).slice(0, 300) : null
  };
}

function createRegistry(env = process.env, options = {}) {
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 6000);
  let defaults = [];
  let extras = [];
  let warning = '';
  try { defaults = defaultModels(env); } catch (e) { warning = e.message; }
  try { extras = parseRegistry(env); } catch (e) { warning = e.message; }
  const all = [];
  const seen = new Set();
  for (const m of [...extras, ...defaults]) {
    if (seen.has(m.id)) continue;
    seen.add(m.id); all.push(m);
  }
  if (!all.length && warning) console.error(JSON.stringify({ event: 'model_registry_error', message: warning }));
  const cache = new Map();
  const cacheMs = Math.max(10000, Number(options.cacheMs) || 5 * 60 * 1000);

  function keyFor(m) { return m.apiKeyEnv ? String(env[m.apiKeyEnv] || '') : ''; }
  function get(id) { return all.find(m => m.id === id) || null; }
  function configured(m) { return !!keyFor(m) || /pollinations/i.test(m.base); }

  async function probe(m) {
    if (!configured(m)) return { status: 'unconfigured', checkedAt: new Date().toISOString(), latencyMs: null, error: 'Provider API key is not configured' };
    const started = Date.now();
    try {
      const r = await fetch(m.base + '/models', {
        headers: { Authorization: 'Bearer ' + keyFor(m) },
        signal: AbortSignal.timeout(timeoutMs)
      });
      const ms = Date.now() - started;
      const body = await r.json().catch(() => null);
      if (!r.ok) return { status: 'error', checkedAt: new Date().toISOString(), latencyMs: ms, error: 'Provider returned HTTP ' + r.status };
      const rows = body && Array.isArray(body.data) ? body.data : Array.isArray(body) ? body : [];
      const ids = rows.map(x => String((x && (x.id || x.name)) || '').replace(/^models\//, ''));
      if (!ids.length) return { status: 'endpoint_ok', checkedAt: new Date().toISOString(), latencyMs: ms, error: 'Provider answered, but did not return a usable model list' };
      const found = ids.includes(m.model);
      return {
        status: found ? 'verified' : 'unverified',
        checkedAt: new Date().toISOString(), latencyMs: ms,
        error: found ? null : 'The provider did not list this model for the configured key'
      };
    } catch (e) {
      return { status: 'error', checkedAt: new Date().toISOString(), latencyMs: Date.now() - started, error: e && e.name === 'TimeoutError' ? 'Provider health check timed out' : 'Provider health check failed' };
    }
  }

  async function health({ force = false, ids = null } = {}) {
    const out = {};
    const targets = ids ? all.filter(m => ids.includes(m.id)) : all;
    await Promise.all(targets.map(async m => {
      const cached = cache.get(m.id);
      if (!force && cached && Date.now() - cached.at < cacheMs) { out[m.id] = cached.value; return; }
      const value = await probe(m);
      cache.set(m.id, { at: Date.now(), value });
      out[m.id] = value;
    }));
    return out;
  }

  function publicList(h = {}) { return all.map(m => publicModel(m, h)); }

  function resolve({ requested, capability = 'chat', role = 'smart' } = {}) {
    const cap = String(capability || 'chat');
    if (!/^(chat|stream|code|agent|vision)$/.test(cap)) throw Object.assign(new Error('Unknown capability'), { code: 400 });
    let pool = all.filter(m => m.capabilities.includes(cap) && configured(m));
    if (!pool.length) throw Object.assign(new Error('No model is configured for ' + cap), { code: 503 });
    if (requested) {
      const wanted = get(String(requested));
      if (!wanted) throw Object.assign(new Error('Unknown model: ' + String(requested).slice(0, 120)), { code: 400 });
      if (!wanted.capabilities.includes(cap)) throw Object.assign(new Error('The selected model does not support ' + cap), { code: 400 });
      if (!configured(wanted)) throw Object.assign(new Error('The selected model is not configured on this server'), { code: 503 });
      pool = [wanted, ...pool.filter(m => m.id !== wanted.id)];
    } else {
      const preferred = pool.find(m => m.roles.includes(role));
      if (preferred) pool = [preferred, ...pool.filter(m => m.id !== preferred.id)];
    }
    return pool;
  }

  function cost(model, usage) {
    if (!model.pricing || !usage) return 0;
    const input = Math.max(0, Number(usage.prompt_tokens || usage.input_tokens) || 0);
    const output = Math.max(0, Number(usage.completion_tokens || usage.output_tokens) || 0);
    return +(((input / 1e6) * model.pricing.input) + ((output / 1e6) * model.pricing.output)).toFixed(6);
  }

  return { all, get, configured, probe, health, publicList, resolve, cost, keyFor, warning };
}

module.exports = { createRegistry, normalizeModel, publicModel, providerFromBase, DEFAULT_BASES };
