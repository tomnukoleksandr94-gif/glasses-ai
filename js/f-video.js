/* GLASSES AI — Video Studio.
   Real provider only. No demo video, GIF, slideshow or static-image substitute is ever shown.
   The browser never sees provider keys. Generation is an async provider job and is polled in short requests. */
(() => {
'use strict';
const { h, icon, $, Toast, Modal } = GL;
const U = GL.U;
const STATUS = {
  queued: 'Queued at the provider',
  rendering: 'Rendering at the provider',
  complete: 'Video ready',
  error: 'Provider could not render this video',
  canceled: 'Canceled at the provider',
  draft: 'Draft at the provider',
  submitting: 'Sending the generation request',
  timeout: 'Still rendering — status check stopped'
};
const MODE_LABEL = { text: 'Text to video', image: 'Image to video' };

function fmtCredits(n) { return Number.isFinite(+n) ? (+n).toLocaleString() : 'unknown'; }

const VideoStudio = {
  layer: null, el: null, caps: null, models: [], model: null, account: null,
  params: null, job: null, busy: null, pollTimer: null, pollStart: 0,
  history: [], prevFocus: null,

  open(init = {}) {
    if (this.el) this.close(true);
    this.layer = $('#layerViewer');
    this.caps = null; this.models = []; this.model = null; this.account = null; this.job = null; this.busy = null;
    this.params = { mode: init.mode === 'image' ? 'image' : 'text', prompt: String(init.prompt || ''), model: '', resolution: '480p', seconds: 5, aspectRatio: '16:9', audio: false, image: null };
    const el = this.el = h('div', { class: 'viewer studio', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Video Studio' });
    this.modeTag = h('span', { class: 'mode-tag', text: 'Checking provider…' });
    this.prompt = h('textarea', { class: 'st-prompt', rows: '4', maxlength: '2000', placeholder: 'Describe the video you want to create…', 'aria-label': 'Video description' });
    this.prompt.value = this.params.prompt;
    this.prompt.addEventListener('input', () => { this.params.prompt = this.prompt.value; this.clearCost(); this.sync(); });
    this.modeBox = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Video mode' });
    this.modelBox = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Video model' });
    this.paramBox = h('div', { class: 'vid-params' });
    this.note = h('div', { class: 'vid-note' });
    this.accountEl = h('div', { class: 'vid-account' });
    this.imagePreview = h('img', { alt: 'Selected source image', class: 'vid-source-img' });
    this.imageName = h('span', { class: 'vid-source-name', text: 'No image selected' });
    this.imageRow = h('div', { class: 'vid-source', hidden: true },
      h('div', { class: 'vid-source-head' }, icon('image', 'sm'), h('b', { text: 'Source image' })),
      this.imagePreview, this.imageName,
      h('div', { class: 'vid-source-actions' },
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => this.fileInput.click(), text: 'Choose image' }),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => this.clearImage(), text: 'Remove' })));
    this.fileInput = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true });
    this.fileInput.addEventListener('change', () => this.pickImage());
    this.imageRow.append(this.fileInput);
    this.genBtn = h('button', { class: 'btn primary st-gen', type: 'button', disabled: true, onclick: () => this.estimateAndConfirm() }, icon('play', 'sm'), h('span', { text: 'Generate' }));
    this.cost = h('p', { class: 'ig-note' }, icon('info', 'sm'), h('span', { text: 'The cost is checked before any credits are spent. Nothing is generated until you confirm.' }));
    this.out = h('div', { class: 'st-out vid-out' });
    this.hist = h('div', { class: 'st-hist vid-hist', hidden: true });
    const samples = h('div', { class: 'chips sm' }, ['Повільний обліт футуристичного міста вночі', 'Хвилі на скелястому березі на світанку', 'Кінематографічний політ над горами'].map(s =>
      h('button', { class: 'chip-btn ghost', type: 'button', text: s, onclick: () => { this.prompt.value = this.params.prompt = s; this.clearCost(); this.sync(); this.prompt.focus(); } })));
    el.append(
      h('header', { class: 'vw-head panel' },
        h('button', { class: 'icon-btn vw-ib vw-close', type: 'button', 'aria-label': 'Close Video Studio', onclick: () => this.close() }, icon('back')),
        h('div', { class: 'vw-title' }, h('b', { text: 'Video Studio' }), h('span', { text: 'Real AI video from a connected provider' })),
        h('div', { class: 'vw-acts' }, this.modeTag)),
      h('div', { class: 'st-body' },
        h('section', { class: 'st-ctl panel' },
          h('label', { class: 'st-lbl', text: 'Mode' }), this.modeBox,
          h('label', { class: 'st-lbl', text: 'Description' }), this.prompt, samples,
          this.imageRow,
          h('div', { class: 'st-lbl', text: 'Model' }), this.modelBox,
          this.paramBox, this.genBtn, this.cost, this.note, this.accountEl),
        h('section', { class: 'st-pv' }, this.out, this.hist)));
    this.layer.append(el); requestAnimationFrame(() => el.classList.add('in'));
    this.prevFocus = document.activeElement;
    this.renderModes(); this.renderParams(); this.renderHist(); this.renderOut(); this.sync();
    document.addEventListener('keydown', this.onKey = e => {
      if (e.key === 'Escape' && this.el && !GL.Menu.el && !document.querySelector('#layerModal .backdrop')) {
        e.stopImmediatePropagation(); this.close();
      }
    }, true);
    this.loadCaps();
    if (!init.prompt) this.prompt.focus({ preventScroll: true });
  },

  close(instant) {
    const el = this.el; if (!el) return;
    this.stopPoll();
    document.removeEventListener('keydown', this.onKey, true);
    this.el = null;
    if (instant) { el.remove(); return; }
    el.classList.remove('in'); el.classList.add('out');
    setTimeout(() => el.remove(), 260);
    if (this.prevFocus && this.prevFocus.isConnected) this.prevFocus.focus({ preventScroll: true });
  },

  async api(path, { method = 'GET', body } = {}) {
    const base = GL.Backend && GL.Backend.url;
    if (!base) throw Object.assign(new Error('Connect the AI Backend first.'), { userMessage: 'Connect the AI Backend in Settings first.' });
    let r;
    try {
      r = await fetch(base + path, {
        method,
        cache: 'no-store',
        headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout ? AbortSignal.timeout(method === 'POST' ? 120000 : 30000) : undefined
      });
    } catch (e) {
      if (e && e.name === 'TimeoutError') throw Object.assign(new Error('The provider request timed out.'), { userMessage: 'The provider request timed out.' });
      throw Object.assign(e, { userMessage: 'Backend is unreachable. Check Settings → AI Backend.' });
    }
    let j = {};
    try { j = await r.json(); } catch (e) {}
    if (!r.ok) throw Object.assign(new Error(j.error || ('Backend error (' + r.status + ')')), { userMessage: j.error || ('Backend error (' + r.status + ')') });
    return j;
  },

  async loadCaps() {
    try {
      const j = await this.api('/api/video/capabilities');
      if (!this.el) return;
      this.caps = j;
      this.models = Array.isArray(j.models) ? j.models : [];
      if (this.models.length) {
        const keep = this.models.find(m => m.id === this.params.model);
        this.model = keep || this.models[0];
        this.params.model = this.model.id;
        this.applyModel();
      }
      this.renderModes(); this.renderModels(); this.renderParams(); this.renderOut(); this.sync();
      if (j.configured) {
        this.modeTag.textContent = j.provider && j.provider.name ? j.provider.name + ' · 480p' : 'Provider connected';
        this.modeTag.classList.add('real');
        this.loadAccount();
      } else {
        this.modeTag.textContent = 'Setup required';
        this.modeTag.classList.remove('real');
      }
    } catch (e) {
      if (!this.el) return;
      this.caps = { configured: false, models: [], modes: { text: false, image: false }, reason: e.userMessage || 'Could not check the video provider.' };
      this.models = []; this.modeTag.textContent = 'Provider unavailable'; this.modeTag.classList.remove('real');
      this.renderModes(); this.renderModels(); this.renderParams(); this.renderOut(); this.sync();
    }
  },

  async loadAccount() {
    try {
      const j = await this.api('/api/video/account');
      if (!this.el) return;
      this.account = j;
      const bits = [];
      if (j.tier) bits.push(String(j.tier));
      if (Number.isFinite(+j.credits)) bits.push(fmtCredits(j.credits) + ' credits');
      this.accountEl.textContent = bits.length ? 'Provider account: ' + bits.join(' · ') : '';
    } catch (e) {
      if (this.el) this.accountEl.textContent = 'Provider account credits could not be read.';
    }
  },

  applyModel() {
    const m = this.model; if (!m) return;
    if (!m.resolutions.includes(this.params.resolution)) this.params.resolution = m.resolutions[0];
    if (m.duration.values) {
      if (!m.duration.values.includes(this.params.seconds)) this.params.seconds = m.duration.values[0];
    } else {
      this.params.seconds = Math.max(m.duration.min, Math.min(m.duration.max, Number(this.params.seconds) || m.duration.min));
    }
    if (!m.aspectRatios.includes(this.params.aspectRatio)) this.params.aspectRatio = m.aspectRatios[0];
    if (!m.audio) this.params.audio = false;
  },

  renderModes() {
    if (!this.modeBox) return;
    this.modeBox.replaceChildren(...Object.keys(MODE_LABEL).map(mode => {
      const supported = !!(this.caps && this.caps.configured && this.caps.modes && this.caps.modes[mode]);
      return h('button', {
        class: 'chip-btn', type: 'button', role: 'radio', 'aria-checked': String(this.params.mode === mode),
        disabled: !supported || !this.model, text: MODE_LABEL[mode],
        onclick: () => { if (!supported) return; this.params.mode = mode; this.clearCost(); this.renderParams(); this.sync(); }
      });
    }));
  },

  renderModels() {
    if (!this.modelBox) return;
    this.modelBox.replaceChildren(...this.models.map(m => h('button', {
      class: 'chip-btn', type: 'button', role: 'radio', 'aria-checked': String(this.model && m.id === this.model.id),
      text: m.label || m.id,
      onclick: () => { this.model = m; this.params.model = m.id; this.applyModel(); this.clearCost(); this.renderModels(); this.renderParams(); this.sync(); }
    })));
    this.modelBox.hidden = !this.models.length;
  },

  renderParams() {
    if (!this.paramBox) return;
    const m = this.model, p = this.params;
    this.paramBox.replaceChildren();
    if (!m) return;
    const lbl = text => h('div', { class: 'st-lbl', text });
    const resolution = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Resolution' },
      m.resolutions.map(r => h('button', { class: 'chip-btn', type: 'button', role: 'radio', 'aria-checked': String(r === p.resolution), text: r, onclick: () => { p.resolution = r; this.clearCost(); this.renderParams(); this.sync(); } })));
    this.paramBox.append(lbl('Resolution'), resolution);
    let duration;
    if (m.duration.values) {
      duration = h('select', { class: 'be-in vid-select', 'aria-label': 'Duration' }, m.duration.values.map(s => h('option', { value: String(s), text: s + ' seconds' })));
      duration.value = String(p.seconds);
      duration.addEventListener('change', () => { p.seconds = Number(duration.value); this.clearCost(); this.sync(); });
    } else {
      duration = h('input', { class: 'be-in vid-select', type: 'number', min: String(m.duration.min), max: String(m.duration.max), step: '1', value: String(p.seconds), inputmode: 'numeric', 'aria-label': 'Duration in seconds' });
      duration.addEventListener('change', () => {
        const v = Number(duration.value);
        p.seconds = Math.max(m.duration.min, Math.min(m.duration.max, Number.isFinite(v) ? Math.round(v) : m.duration.min));
        duration.value = String(p.seconds); this.clearCost(); this.sync();
      });
    }
    this.paramBox.append(lbl('Duration'), duration);
    if (p.mode === 'text') {
      const aspect = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Aspect ratio' },
        m.aspectRatios.map(a => h('button', { class: 'chip-btn', type: 'button', role: 'radio', 'aria-checked': String(a === p.aspectRatio), text: a, onclick: () => { p.aspectRatio = a; this.clearCost(); this.renderParams(); this.sync(); } })));
      this.paramBox.append(lbl('Aspect ratio'), aspect);
    }
    if (m.audio) {
      const audio = h('div', { class: 'chips' }, h('button', {
        class: 'chip-btn', type: 'button', role: 'switch', 'aria-checked': String(!!p.audio), text: p.audio ? 'Generated audio on' : 'Generated audio off',
        onclick: () => { p.audio = !p.audio; this.clearCost(); this.renderParams(); this.sync(); }
      }));
      this.paramBox.append(lbl('Audio'), audio);
    }
    this.imageRow.hidden = p.mode !== 'image';
    if (p.image) { this.imagePreview.src = p.image; this.imageName.textContent = 'Image ready to send'; }
    else { this.imagePreview.removeAttribute('src'); this.imageName.textContent = 'No image selected'; }
  },

  sync() {
    if (!this.el) return;
    const configured = !!(this.caps && this.caps.configured);
    const hasPrompt = !!this.params.prompt.trim();
    const hasImage = this.params.mode !== 'image' || !!this.params.image;
    const can = configured && !!this.model && hasPrompt && hasImage && !this.busy;
    this.genBtn.disabled = !can;
    this.genBtn.querySelector('span').textContent = this.busy === 'estimating' ? 'Checking cost…' : this.busy === 'generating' ? 'Generating…' : 'Generate';
    this.note.replaceChildren();
    if (!configured) {
      const reason = this.caps && this.caps.reason ? this.caps.reason : 'Connect a video provider on the backend.';
      this.note.append(h('p', { class: 'ig-note' }, icon('info', 'sm'), h('span', { text: reason })));
    } else if (!this.model) {
      this.note.append(h('p', { class: 'ig-note' }, icon('info', 'sm'), h('span', { text: 'No enabled 480p video model is available for this provider.' })));
    } else if (this.params.mode === 'image' && !this.params.image) {
      this.note.append(h('p', { class: 'ig-note' }, icon('image', 'sm'), h('span', { text: 'Choose a source image for image-to-video.' })));
    }
    if (this.modeBox) this.modeBox.querySelectorAll('.chip-btn').forEach(b => b.setAttribute('aria-checked', String(b.textContent === MODE_LABEL[this.params.mode])));
  },

  clearCost() { if (this.busy) return; this.job = null; this.renderOut(); },

  payload() {
    const p = this.params;
    const body = { mode: p.mode, model: p.model, prompt: p.prompt.trim(), resolution: p.resolution, seconds: Number(p.seconds), audio: !!p.audio };
    if (p.mode === 'text') body.aspectRatio = p.aspectRatio;
    else body.image = p.image;
    return body;
  },

  async estimateAndConfirm() {
    if (this.busy || !this.caps || !this.caps.configured) return;
    if (!this.params.prompt.trim()) return Toast.show('Describe the video first');
    if (this.params.mode === 'image' && !this.params.image) return Toast.show('Choose a source image');
    this.busy = 'estimating'; this.sync();
    try {
      const body = this.payload();
      const estimateBody = { ...body };
      if (estimateBody.mode === 'image') delete estimateBody.image;
      const j = await this.api('/api/video/estimate', { method: 'POST', body: estimateBody });
      if (!this.el) return;
      this.busy = null; this.sync();
      if (!Number.isFinite(+j.credits) || +j.credits < 1) throw new Error('The provider did not return a usable credit estimate.');
      this.confirm(j.credits, body);
    } catch (e) {
      this.busy = null; this.sync();
      if (this.el) Toast.show(e.userMessage || 'Could not check the video cost');
    }
  },

  confirm(credits, body) {
    Modal.open({
      title: 'Confirm real video generation',
      body: h('div', { class: 'vid-confirm' },
        h('p', { text: 'This sends a real request to Magic Hour. Only the 480p settings explicitly enabled by the server are available in this studio.' }),
        h('p', { class: 'ig-note' }, icon('alert', 'sm'), h('span', { text: 'Estimated cost: ' + fmtCredits(credits) + ' credits from the provider account connected to the server. GLASSES does not buy credits or change provider billing settings.' })),
        h('p', { text: 'If Auto Reload is enabled in the Magic Hour account, the provider may refill credits according to that account setting. The estimate does not check the plan balance and does not spend credits.' })),
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Generate · ' + fmtCredits(credits) + ' credits', kind: 'primary', onClick: () => this.start(body, credits) }
      ]
    });
  },

  async start(body, credits) {
    if (!this.el || this.busy) return;
    this.busy = 'generating'; this.sync();
    this.job = { status: 'submitting', prompt: body.prompt, mode: body.mode, model: body.model };
    this.renderOut();
    try {
      const path = body.mode === 'image' ? '/api/video/image-to-video' : '/api/video/generate';
      const j = await this.api(path, { method: 'POST', body: { ...body, maxCredits: credits } });
      if (!this.el) return;
      this.job = { ...this.job, ...j, prompt: body.prompt, mode: body.mode, model: body.model };
      this.renderOut(); this.sync();
      this.startPoll();
    } catch (e) {
      if (!this.el) return;
      this.busy = null;
      this.job = { status: 'error', error: { message: e.userMessage || 'Generation could not start.' }, prompt: body.prompt, mode: body.mode, model: body.model };
      this.renderOut(); this.sync();
    }
  },

  startPoll() {
    this.stopPoll();
    if (!this.job || !this.job.id) return;
    this.pollStart = Date.now();
    const tick = async () => {
      this.pollTimer = null;
      if (!this.el || !this.job || !this.job.id) return;
      try {
        const j = await this.api('/api/video/status/' + encodeURIComponent(this.job.id));
        if (!this.el) return;
        this.job = { ...this.job, ...j };
        this.renderOut();
        if (j.status === 'complete' || j.status === 'error' || j.status === 'canceled') {
          this.busy = null; this.sync();
          if (j.status === 'complete') this.addHistory();
          return;
        }
      } catch (e) {
        if (!this.el) return;
        this.busy = null;
        this.job = { ...this.job, status: 'error', error: { message: e.userMessage || 'Video status could not be checked.' } };
        this.renderOut(); this.sync(); return;
      }
      if (Date.now() - this.pollStart > 20 * 60 * 1000) {
        this.busy = null; this.job = { ...this.job, status: 'timeout' };
        this.renderOut(); this.sync(); return;
      }
      this.pollTimer = setTimeout(tick, 6000);
    };
    this.pollTimer = setTimeout(tick, 5000);
  },

  stopPoll() { if (this.pollTimer) { clearTimeout(this.pollTimer); this.pollTimer = null; } },

  renderOut() {
    if (!this.out) return;
    this.out.replaceChildren();
    if (!this.caps) {
      this.out.append(h('div', { class: 'st-empty' }, icon('play', 'lg'), h('p', { text: 'Checking video provider…' }), h('span', { text: 'The studio is checking which real models are available.' })));
      return;
    }
    if (!this.caps.configured) {
      this.out.append(h('div', { class: 'st-empty vid-setup' }, icon('alert', 'lg'), h('p', { text: 'Video provider is not connected' }), h('span', { text: this.caps.reason || 'Connect a real video provider on the backend.' }), h('span', { text: 'Generate stays disabled. This studio never substitutes a GIF, slideshow or static image for AI video.' })));
      return;
    }
    if (!this.job) {
      this.out.append(h('div', { class: 'st-empty' }, icon('play', 'lg'), h('p', { text: 'Your generated video will appear here' }), h('span', { text: 'Choose a model, describe the motion, then review the provider cost before generating.' })));
      return;
    }
    const j = this.job;
    if (j.status === 'complete') {
      const download = Array.isArray(j.downloads) ? j.downloads.find(d => d && d.url) : null;
      if (!download) {
        this.out.append(h('div', { class: 'ig-err' }, icon('alert', 'sm'), h('span', { text: 'The provider reported completion without a video download.' })));
        return;
      }
      const video = h('video', { class: 'vid-result', controls: true, playsinline: true, preload: 'metadata', src: download.url, 'aria-label': 'Generated video' });
      const link = h('a', { class: 'btn ghost sm', href: download.url, target: '_blank', rel: 'noopener', text: 'Open provider video' });
      const dl = h('button', { class: 'btn ghost sm', type: 'button', onclick: () => this.download(download.url), text: 'Download' });
      this.out.append(h('div', { class: 'vid-ready' }, video, h('div', { class: 'vid-meta' }, h('b', { text: 'Real provider video' }), h('span', { text: (j.model || '') + ' · ' + (MODE_LABEL[j.mode] || j.mode || '') })), h('div', { class: 'pc-actions' }, link, dl)));
      if (j.creditsCharged != null) this.out.append(h('p', { class: 'ig-note' }, icon('info', 'sm'), h('span', { text: 'Provider charged ' + fmtCredits(j.creditsCharged) + ' credits for this video.' })));
      return;
    }
    if (j.status === 'error' || j.status === 'canceled') {
      const message = j.error && j.error.message ? j.error.message : (j.status === 'canceled' ? 'The provider canceled this job.' : 'The provider could not render this video.');
      this.out.append(h('div', { class: 'ig-err' }, icon('alert', 'sm'), h('span', { text: message })));
      return;
    }
    const copy = STATUS[j.status] || ('Provider status: ' + j.status);
    this.out.append(h('div', { class: 'vid-status', role: 'status' },
      h('div', { class: 'vid-spin', 'aria-hidden': 'true' }), h('b', { text: copy }),
      h('span', { text: 'Job ' + (j.id || '…') + ' · updates every 6 seconds' }),
      h('p', { class: 'ig-note' }, icon('info', 'sm'), h('span', { text: 'The HTTP request is not kept open. GLASSES asks the provider for the latest job status in short requests. Closing this studio stops status checks; it does not cancel the provider job.' }))));
  },

  addHistory() {
    if (!this.job || !this.job.id) return;
    this.history = this.history.filter(x => x.id !== this.job.id);
    this.history.unshift({ id: this.job.id, prompt: this.job.prompt || 'Video', mode: this.job.mode, model: this.job.model });
    this.history.length = Math.min(this.history.length, 8);
    this.renderHist();
  },

  renderHist() {
    if (!this.hist) return;
    this.hist.hidden = !this.history.length;
    this.hist.replaceChildren(...this.history.map(item => h('button', {
      class: 'vid-hist-item', type: 'button', text: item.prompt,
      onclick: () => this.resume(item)
    })));
  },

  async resume(item) {
    if (this.busy || !item || !item.id) return;
    this.busy = 'checking'; this.sync();
    try {
      const j = await this.api('/api/video/status/' + encodeURIComponent(item.id));
      if (!this.el) return;
      this.job = { ...j, id: item.id, prompt: item.prompt, mode: item.mode, model: item.model };
      this.busy = null; this.renderOut(); this.sync();
    } catch (e) {
      if (!this.el) return;
      this.busy = null; this.job = { id: item.id, status: 'error', error: { message: e.userMessage || 'Could not refresh this video.' }, prompt: item.prompt, mode: item.mode, model: item.model };
      this.renderOut(); this.sync();
    }
  },

  async download(url) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const b = await r.blob();
      U.saveBlob(b, 'glasses-video-' + Date.now().toString(36) + '.mp4');
      Toast.show('Video downloaded');
    } catch (e) {
      window.open(url, '_blank', 'noopener');
      Toast.show('Opened the provider video link');
    }
  },

  async pickImage() {
    const file = this.fileInput.files && this.fileInput.files[0]; if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) return Toast.show('Choose a PNG, JPEG or WebP image');
    if (file.size > 20 * 1024 * 1024) return Toast.show('Choose an image under 20 MB');
    try {
      const data = await GL.makeThumb(file, 1280);
      if (!this.el) return;
      this.params.image = data; this.renderParams(); this.sync();
      Toast.show('Source image ready');
    } catch (e) { Toast.show('Could not read that image'); }
  },

  clearImage() {
    this.params.image = null;
    if (this.fileInput) this.fileInput.value = '';
    this.renderParams(); this.sync();
  }
};

GL.VideoStudio = VideoStudio;
})();
