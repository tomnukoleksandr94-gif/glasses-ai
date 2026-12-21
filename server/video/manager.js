/* GLASSES Video Provider Manager.
   One explicit provider is active at a time. The browser never receives provider keys.
   Only free-tier Magic Hour models at 480p are exposed by default, so the UI cannot
   accidentally select a paid model or a higher resolution. */
'use strict';

const MagicHour = require('./providers/magichour');

const PROVIDERS = [MagicHour];

/* Verified against Magic Hour's current model reference on 2026-12-19.
   These are the models documented by the provider for the 480p configuration enabled here. */
const MODELS = [
  {
    id: 'ltx-2.5',
    label: 'LTX 2.5',
    provider: 'magichour',
    freePlan: true,
    resolutions: ['480p'],
    duration: { min: 1, max: 60 },
    aspectRatios: ['16:9', '9:16', '1:1'],
    audio: true,
    modes: ['text', 'image'],
    creditsPerSecond480p: 24
  },
  {
    id: 'minimax-h3',
    label: 'MiniMax H3',
    provider: 'magichour',
    freePlan: true,
    resolutions: ['480p'],
    duration: { min: 1, max: 30 },
    aspectRatios: ['16:9', '9:16', '1:1'],
    audio: true,
    modes: ['text', 'image'],
    creditsPerSecond480p: 24
  },
  {
    id: 'wan-2.2',
    label: 'Wan 2.2',
    provider: 'magichour',
    freePlan: true,
    resolutions: ['480p'],
    duration: { values: [3, 4, 5, 6, 7, 8, 9, 10, 15] },
    aspectRatios: ['16:9', '9:16', '1:1'],
    audio: false,
    modes: ['text', 'image'],
    creditsPerSecond480p: 24
  }
];

function fail(message, code) {
  const e = new Error(message);
  e.code = code || 400;
  return e;
}

function active() {
  return PROVIDERS.find(p => p.configured()) || null;
}

function modelById(id) {
  return MODELS.find(m => m.id === id) || null;
}

function capabilities() {
  const provider = active();
  if (!provider) {
    const reason = PROVIDERS.map(p => p.configReason && p.configReason()).filter(Boolean)[0] ||
      'No video provider is configured on the backend.';
    return {
      ok: true,
      configured: false,
      provider: null,
      modes: { text: false, image: false },
      models: [],
      freeTierOnly: true,
      reason
    };
  }
  return {
    ok: true,
    configured: true,
    provider: { id: provider.id, name: provider.name, docs: provider.docs },
    modes: { text: true, image: true },
    models: MODELS.filter(m => m.provider === provider.id),
    freeTierOnly: true,
    notes: [
      'Only the 480p models explicitly enabled by this server are available. Higher resolutions and other models are intentionally not exposed.',
      'A generation consumes Magic Hour credits from the account connected to the server. GLASSES never purchases credits or changes provider billing settings.',
      'If Auto Reload is enabled in the Magic Hour account, Magic Hour may refill credits according to that account setting.'
    ]
  };
}

function providerOrThrow() {
  const provider = active();
  if (!provider) {
    const reason = PROVIDERS.map(p => p.configReason && p.configReason()).filter(Boolean)[0] ||
      'No video provider is configured on the backend.';
    throw fail(reason, 501);
  }
  return provider;
}

function validate(body, requireImage = true) {
  const mode = body && body.mode === 'image' ? 'image' : body && body.mode === 'text' ? 'text' : '';
  if (!mode) throw fail('mode must be text or image.', 400);
  const model = modelById(body.model);
  if (!model) throw fail('Choose a supported video model.', 400);
  if (!model.modes.includes(mode)) throw fail('This model does not support the selected mode.', 400);
  const prompt = String(body.prompt || '').trim();
  if (!prompt) throw fail('Describe the video first.', 400);
  if (prompt.length > 10000) throw fail('The prompt is too long for this model.', 400);
  const resolution = String(body.resolution || '480p');
  if (!model.resolutions.includes(resolution)) throw fail('Only ' + model.resolutions.join(', ') + ' is enabled for this model.', 400);
  const seconds = Number(body.seconds);
  if (!Number.isInteger(seconds)) throw fail('Duration must be a whole number of seconds.', 400);
  if (model.duration.values) {
    if (!model.duration.values.includes(seconds)) throw fail('Use one of the durations supported by this model.', 400);
  } else if (seconds < model.duration.min || seconds > model.duration.max) {
    throw fail('Duration must be between ' + model.duration.min + ' and ' + model.duration.max + ' seconds for this model.', 400);
  }
  const audio = !!body.audio;
  if (audio && !model.audio) throw fail('This model does not support generated audio.', 400);
  let aspectRatio = '';
  if (mode === 'text') {
    aspectRatio = String(body.aspectRatio || '');
    if (!model.aspectRatios.includes(aspectRatio)) throw fail('Choose a supported aspect ratio.', 400);
  }
  let image = '';
  if (mode === 'image') {
    image = String(body.image || '');
    if (requireImage && !image) throw fail('Choose a source image for image-to-video.', 400);
  }
  const maxCredits = Number(body.maxCredits);
  if (!Number.isInteger(maxCredits) || maxCredits < 1) throw fail('Confirm the estimated credit cost before generating.', 400);
  return { mode, model, prompt, resolution, seconds, audio, aspectRatio, image, maxCredits };
}

function providerInput(v) {
  return { ...v, model: v.model.id };
}

async function estimate(body) {
  const v = validate({ ...body, maxCredits: body && body.maxCredits != null ? body.maxCredits : 1 }, false);
  const provider = providerOrThrow();
  const out = await provider.estimate(providerInput(v));
  if (!Number.isInteger(out.credits) || out.credits < 1) throw fail('The provider did not return a usable credit estimate.', 502);
  return {
    ok: true,
    provider: provider.id,
    model: v.model.id,
    mode: v.mode,
    seconds: v.seconds,
    resolution: v.resolution,
    audio: v.audio,
    credits: out.credits
  };
}

async function create(body) {
  const v = validate(body);
  const provider = providerOrThrow();
  const price = await provider.estimate(providerInput(v));
  if (!Number.isInteger(price.credits) || price.credits < 1) throw fail('The provider did not return a usable credit estimate.', 502);
  if (price.credits > v.maxCredits) {
    throw fail('Estimated cost is ' + price.credits + ' credits, above the confirmed limit of ' + v.maxCredits + '. Check the cost again before generating.', 409);
  }
  const job = v.mode === 'image'
    ? await provider.createImage(providerInput(v))
    : await provider.createText(providerInput(v));
  if (!job.id) throw fail('The provider did not return a video job ID.', 502);
  return {
    ok: true,
    provider: provider.id,
    id: job.id,
    status: job.status || 'queued',
    estimatedCredits: price.credits,
    creditsCharged: job.creditsCharged,
    width: job.width,
    height: job.height,
    fps: job.fps
  };
}

async function status(id) {
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(String(id || ''))) throw fail('Invalid video job ID.', 400);
  const provider = providerOrThrow();
  const job = await provider.status(id);
  if (!job.id) job.id = String(id);
  return { ok: true, provider: provider.id, ...job };
}

async function account() {
  const provider = providerOrThrow();
  const out = await provider.account();
  return { ok: true, provider: provider.id, ...out };
}

module.exports = { capabilities, estimate, create, status, account, configured: () => !!active(), models: MODELS };
