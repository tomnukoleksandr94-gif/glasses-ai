/* Magic Hour video provider.
   Official async API only: https://docs.magichour.ai/api-reference
   The API key is read from the server environment and never sent to the browser. */
'use strict';

const API = 'https://api.magichour.ai';
const KEY = () => process.env.MAGIC_HOUR_API_KEY || '';
const REQUEST_TIMEOUT = 30000;
const UPLOAD_TIMEOUT = 90000;

function fail(message, code) {
  const e = new Error(message);
  e.code = code || 500;
  return e;
}

function parseJson(text) {
  try { return JSON.parse(text || '{}'); } catch (e) { return {}; }
}

async function request(path, { method = 'GET', body, timeout = REQUEST_TIMEOUT } = {}) {
  if (!KEY()) throw fail('Magic Hour is not configured on the server.', 501);
  let r;
  try {
    r = await fetch(API + path, {
      method,
      headers: {
        Accept: 'application/json',
        Authorization: 'Bearer ' + KEY(),
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout)
    });
  } catch (e) {
    if (e && e.name === 'TimeoutError') throw fail('Magic Hour did not answer in time.', 504);
    throw fail('Could not reach Magic Hour.', 502);
  }
  const text = await r.text();
  const json = parseJson(text);
  if (!r.ok) {
    const msg = String(json.message || json.error || '').trim();
    if (r.status === 401 || r.status === 403) throw fail('Magic Hour rejected the server API key. Check MAGIC_HOUR_API_KEY.', 502);
    if (r.status === 402) throw fail(msg || 'Magic Hour requires more credits for this request.', 402);
    if (r.status === 429) throw fail(msg || 'Magic Hour rate limit reached. Try again shortly.', 429);
    if (r.status >= 500) throw fail(msg || 'Magic Hour is temporarily unavailable.', 502);
    throw fail(msg || ('Magic Hour rejected the request (' + r.status + ').'), 400);
  }
  return json;
}

function dataUrlParts(value) {
  const s = String(value || '');
  const m = /^data:(image\/(?:png|jpe?g|webp));base64,([a-z0-9+/=\s]+)$/i.exec(s);
  if (!m) throw fail('Image-to-video needs a PNG, JPEG or WebP data URL.', 400);
  const mime = m[1].toLowerCase().replace('image/jpg', 'image/jpeg');
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const bytes = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (!bytes.length) throw fail('The source image is empty.', 400);
  if (bytes.length > 8 * 1024 * 1024) throw fail('The source image must be 8 MB or smaller.', 413);
  return { mime, ext, bytes };
}

async function uploadImage(dataUrl) {
  const file = dataUrlParts(dataUrl);
  const created = await request('/v1/files/upload-urls', {
    method: 'POST',
    body: { items: [{ type: 'image', extension: file.ext }] }
  });
  const item = created && Array.isArray(created.items) ? created.items[0] : null;
  if (!item || !item.upload_url || !item.file_path) throw fail('Magic Hour did not return an upload URL.', 502);
  let put;
  try {
    put = await fetch(item.upload_url, {
      method: 'PUT',
      headers: { 'Content-Type': file.mime },
      body: file.bytes,
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT)
    });
  } catch (e) {
    if (e && e.name === 'TimeoutError') throw fail('Image upload to Magic Hour timed out.', 504);
    throw fail('Could not upload the source image to Magic Hour.', 502);
  }
  if (!put.ok) throw fail('Magic Hour rejected the source image upload.', 502);
  return item.file_path;
}

function providerError(json) {
  if (!json || !json.error) return null;
  return {
    code: json.error.code ? String(json.error.code) : '',
    message: json.error.message ? String(json.error.message) : 'Magic Hour could not render this video.'
  };
}

function mapStatus(json) {
  const downloads = Array.isArray(json && json.downloads) ? json.downloads.map(d => ({
    url: d && d.url ? String(d.url) : '',
    expiresAt: d && d.expires_at ? String(d.expires_at) : ''
  })).filter(d => d.url) : [];
  return {
    id: json && json.id ? String(json.id) : '',
    status: json && json.status ? String(json.status) : 'queued',
    downloads,
    error: providerError(json),
    creditsCharged: Number.isFinite(+json.credits_charged) ? +json.credits_charged : null,
    width: Number.isFinite(+json.width) ? +json.width : null,
    height: Number.isFinite(+json.height) ? +json.height : null,
    fps: Number.isFinite(+json.fps) ? +json.fps : null
  };
}

const MagicHour = {
  id: 'magichour',
  name: 'Magic Hour',
  docs: 'https://docs.magichour.ai/api-reference',
  configured() { return !!KEY() && process.env.ENABLE_VIDEO === '1'; },
  configReason() {
    if (!KEY()) return 'Set MAGIC_HOUR_API_KEY on the backend.';
    if (process.env.ENABLE_VIDEO !== '1') return 'Set ENABLE_VIDEO=1 on the backend to allow paid provider requests.';
    return '';
  },
  async account() {
    const j = await request('/v1/account');
    return {
      id: j.id ? String(j.id) : '',
      tier: j.tier ? String(j.tier) : '',
      credits: Number.isFinite(+j.credits) ? +j.credits : null
    };
  },
  async estimate({ mode, model, seconds, resolution, audio }) {
    const q = new URLSearchParams({
      tool: mode === 'image' ? 'image-to-video' : 'text-to-video',
      end_seconds: String(seconds),
      model,
      resolution,
      audio: audio ? 'true' : 'false'
    });
    const j = await request('/v1/estimate/video?' + q.toString());
    return { credits: Number.isFinite(+j.estimated_credits) ? +j.estimated_credits : null };
  },
  async createText({ prompt, model, resolution, seconds, aspectRatio, audio }) {
    const j = await request('/v1/text-to-video', {
      method: 'POST',
      body: {
        end_seconds: seconds,
        aspect_ratio: aspectRatio,
        model,
        resolution,
        audio: !!audio,
        style: { prompt }
      },
      timeout: 45000
    });
    return mapStatus(j);
  },
  async createImage({ prompt, model, resolution, seconds, audio, image }) {
    const imagePath = await uploadImage(image);
    const j = await request('/v1/image-to-video', {
      method: 'POST',
      body: {
        end_seconds: seconds,
        model,
        resolution,
        audio: !!audio,
        style: { prompt },
        assets: { image_file_path: imagePath }
      },
      timeout: 45000
    });
    return mapStatus(j);
  },
  async status(id) {
    const j = await request('/v1/video-projects/' + encodeURIComponent(id));
    return mapStatus(j);
  }
};

module.exports = MagicHour;
