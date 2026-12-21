/* GLASSES AI — Tool system, intent routing, coding mode, provider router, backend settings, PWA install */
(() => {
'use strict';
const { h, icon, $, Toast, Menu, Modal, Storage, Store, State, Chats, Chat, Composer, Attachments, Thread, Settings, SettingsUI, Camera, Voice, Provider, attFiles, sleep, uid } = GL;
const U = GL.U, P = GL.Projects, CG = GL.Codegen, Img = GL.Img;
const CFG = window.GLASSES_CONFIG || {};

/* ═══════════ Backend connection ═══════════ */
const Backend = GL.Backend = {
  url: '', caps: null, models: null, selectedModel: '', selectedCaps: [], status: 'none', catalog: null, usage: null,
  load() {
    const s = Storage.get('backend', null); this.url = (s && s.url) || '';
    const m = Storage.get('backendModel', '');
    if (m && typeof m === 'object') { this.selectedModel = String(m.id || ''); this.selectedCaps = Array.isArray(m.capabilities) ? m.capabilities.map(String) : []; }
    else { this.selectedModel = String(m || ''); this.selectedCaps = this.selectedModel ? ['chat', 'stream', 'agent', 'code', 'vision'] : []; }
  },
  save(url) { this.url = (url || '').trim().replace(/\/+$/, ''); Storage.set('backend', { url: this.url }); },
  saveModel(id) {
    this.selectedModel = String(id || '');
    const row = id ? (this.catalog || []).find(m => m.id === id) : null;
    this.selectedCaps = row ? (row.capabilities || []).map(String) : [];
    Storage.set('backendModel', id ? { id: this.selectedModel, capabilities: this.selectedCaps } : '');
  },
  ready(cap) { return !!(this.url && this.caps && this.caps[cap]); },
  async check(silent) {
    const base = this.url; this.caps = null; this.models = null;
    if (!base) { this.status = 'none'; this.sync(); return false; }
    this.status = 'checking'; this.sync();
    try {
      const r = await fetch(base + '/api/health', { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(); this.caps = { chat: !!j.chat, stream: !!j.stream, image: !!j.image, vision: !!j.vision, video: !!j.video }; this.models = j.models || null; this.status = 'ok';
      if (!silent) Toast.show('Backend connected');
    } catch (e) { this.status = 'error'; if (!silent) Toast.show('Could not reach the backend'); }
    this.sync(); return this.status === 'ok';
  },
  sync() {
    const el = $('#beStatus'); if (!el) return;
    const c = this.caps || {};
    const txt = { none: 'Not connected — running in DEMO mode', checking: 'Checking…', error: 'Unreachable — running in DEMO mode', ok: 'Connected · chat ' + (c.chat ? 'on' : 'off') + ' · images ' + (c.image ? 'on' : 'off') + ' · vision ' + (c.vision ? 'on' : 'off') + ' · video ' + (c.video ? 'on' : 'off') }[this.status];
    el.textContent = txt; el.dataset.s = this.status;
    document.documentElement.dataset.backend = this.status;
    document.dispatchEvent(new CustomEvent('glasses:backend', { detail: { status: this.status, caps: this.caps || {} } }));
  }
};
function withModel(path, body) {
  if (!Backend.selectedModel) return body;
  const capability = /^\/api\/vision(\/|$)/.test(path) ? 'vision' : /^\/api\/code(\/|$)/.test(path) ? 'code' : /^\/api\/agent(\/|$)/.test(path) ? 'agent' : /^\/api\/chat(\/|$)/.test(path) ? 'chat' : '';
  if (!capability || !Backend.selectedCaps.includes(capability)) return body;
  return Object.assign({}, body, { model: Backend.selectedModel });
}
async function backendGet(path, signal) {
  let r;
  try { r = await fetch(Backend.url + path, { cache: 'no-store', signal }); }
  catch (e) { throw Object.assign(e, { userMessage: 'Backend is unreachable. Check Settings → AI Backend.' }); }
  if (!r.ok) { let m = 'Backend error (' + r.status + ')'; try { const j = await r.json(); if (j.error) m = j.error; } catch (e) {} throw Object.assign(new Error(m), { userMessage: m }); }
  return r.json();
}
async function backendPost(path, body, signal) {
  body = withModel(path, body);
  let r;
  try { r = await fetch(Backend.url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, body: JSON.stringify(body) }); }
  catch (e) { if (e && e.name === 'AbortError') throw e; throw Object.assign(e, { userMessage: 'Backend is unreachable. Check Settings → AI Backend.' }); }
  if (!r.ok) { let m = 'Backend error (' + r.status + ')'; try { const j = await r.json(); if (j.error) m = j.error; } catch (e) {} throw Object.assign(new Error(m), { userMessage: m }); }
  return r.json();
}
async function backendStream(path, body, onDelta, signal) {
  body = withModel(path, body);
  let r;
  try { r = await fetch(Backend.url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' }, signal, body: JSON.stringify(body) }); }
  catch (e) { if (e && e.name === 'AbortError') throw e; throw Object.assign(e, { userMessage: 'Backend is unreachable. Check Settings → AI Backend.' }); }
  if (!r.ok) { let m = 'Backend error (' + r.status + ')'; try { const j = await r.json(); if (j.error) m = j.error; } catch (e) {} throw Object.assign(new Error(m), { userMessage: m }); }
  if (!r.body || typeof r.body.getReader !== 'function') throw Object.assign(new Error('Streaming is unavailable'), { userMessage: 'This browser cannot read the AI stream.' });
  const reader = r.body.getReader(), dec = new TextDecoder();
  let buf = '', full = '', finished = false;
  const handle = block => {
    const data = block.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n').trim();
    if (!data) return;
    let j; try { j = JSON.parse(data); } catch (e) { return; }
    if (j.error) throw Object.assign(new Error(j.error), { userMessage: j.error });
    if (typeof j.text === 'string' && j.text && !j.done) { full += j.text; onDelta(j.text); }
    if (j.done) { finished = true; if (!full && typeof j.text === 'string') full = j.text; }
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
  return { text: full };
}
const apiMessages = msgs => msgs.filter(m => m.text && m.text.trim()).map(m => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.text }));
async function chatApiMessages(ctx) {
  const out = apiMessages(ctx.messages);
  if (!out.length || !GL.ChatMemory || !ctx.chat) return out;
  const lastUser = [...ctx.messages].reverse().find(m => m.role === 'user' && m.text && m.text.trim());
  if (!lastUser) return out;
  try {
    const memory = await GL.ChatMemory.context(lastUser.text, ctx.chat.id);
    if (!memory) return out;
    const last = out[out.length - 1];
    out[out.length - 1] = { ...last, content: last.content + '\n\n' + memory };
  } catch (e) {}
  return out;
}

/* Chat provider registry. Tool providers stay in their modules; this manager owns plain chat selection. */
const ProviderManager = GL.ProviderManager = {
  items: [],
  register(p) {
    if (!p || !p.name || !Array.isArray(p.capabilities)) throw new Error('Invalid provider');
    this.items = this.items.filter(x => x.name !== p.name); this.items.push(p); return this;
  },
  candidates(cap, ctx) { return this.items.filter(p => p.capabilities.includes(cap) && (!p.available || p.available(ctx))); },
  pick(cap, ctx) { return this.candidates(cap, ctx)[0] || null; },
  canStream(ctx) { const p = this.pick('chat.stream', ctx); return !!(p && p.stream && (!p.canStream || p.canStream(ctx))); },
  async chat(ctx) {
    const p = this.pick('chat', ctx);
    if (!p) throw Object.assign(new Error('No chat provider available'), { userMessage: 'No chat provider is available.' });
    return p.reply(ctx);
  },
  async stream(ctx, onDelta) {
    const p = this.pick('chat.stream', ctx);
    if (!p || !p.stream || (p.canStream && !p.canStream(ctx))) throw new Error('Streaming is unavailable');
    return p.stream(ctx, onDelta);
  }
};
ProviderManager.register({
  name: 'backend', capabilities: ['chat', 'chat.stream'],
  available: () => Backend.ready('chat'),
  canStream: () => !!(Backend.caps && Backend.caps.stream),
  async reply(ctx) { const j = await backendPost('/api/chat', { messages: await chatApiMessages(ctx) }, ctx.signal); return { text: j.text || '…', model: j.model }; },
  async stream(ctx, onDelta) { return backendStream('/api/chat/stream', { messages: await chatApiMessages(ctx) }, onDelta, ctx.signal); }
});
ProviderManager.register({
  name: 'demo', capabilities: ['chat'],
  available: () => true,
  reply: ctx => Provider.demo.reply(ctx)
});

/* ═══════════ Tools ═══════════ */
const TOOLS = {
  image: { label: 'Create Image', icon: 'wand', ph: 'Опишіть зображення…' },
  vision: { label: 'Analyze Image', icon: 'eye', ph: 'Запитання про фото…' },
  code: { label: 'Coding', icon: 'code', ph: 'Що створити?' },
  agent: { label: 'Agent', icon: 'bolt', ph: 'Опишіть великий проєкт або складне завдання…' }
};
const DEFAULT_PH = Composer.input.placeholder || 'Повідомлення…';
const IMG_RE = /((створ|згенер|намал|зроб|генеру|make|create|generate|draw|render)[^\n]{0,40}(зображен|картинк|малюнок|малюнк|ілюстрац|арт\b|постер|аватар|обкладинк|image|picture|illustration|artwork|poster|wallpaper|\bphoto)|(намалюй|draw me|imagine)\b)/i;
const EDIT_RE = /(зміни|змін(?![а-яіїєґ])|поміняй|заміни|перероби|додай|додати|виправ|помилк|баг(?![а-яіїєґ])|оптиміз|поясни|продовж|переймен|зроби\s+(темн|світл|колір|акцент|більш)|change|modify|update|add\b|fix|bug|optimi[sz]e|explain|continue|rename|refactor|redesign|дизайн|акцент)/i;

const Tools = {
  cur: null, auto: false, img: { ratio: '1:1', style: 'cinematic' },
  set(tool, { auto = false, quiet = false } = {}) {
    if (this.cur === tool && this.auto === auto) { if (!tool || auto) return; }
    this.cur = tool || null; this.auto = !!auto && !!tool; State.ui.tool = this.cur;
    document.documentElement.dataset.tool = this.cur || '';
    Composer.input.placeholder = this.cur ? TOOLS[this.cur].ph : DEFAULT_PH;
    this.render();
    if (this.cur && !quiet && !auto) Toast.show('Tool: ' + TOOLS[this.cur].label);
  },
  render() {
    const bar = $('#toolBar'), t = this.cur;
    bar.replaceChildren();
    $('#visionBtn').classList.toggle('on', t === 'vision');
    if (!t) { bar.hidden = true; this.renderQuick(); return; }
    bar.hidden = false; bar.dataset.tool = t;
    const chip = h('span', { class: 'tool-chip' + (this.auto ? ' auto' : '') }, icon(TOOLS[t].icon, 'sm'), h('span', { text: TOOLS[t].label + (this.auto ? ' · auto' : '') }),
      h('button', { class: 'tc-x', type: 'button', 'aria-label': 'Exit ' + TOOLS[t].label + ' mode', onclick: () => this.set(null, { quiet: true }) }, icon('x', 'xs')));
    bar.append(chip);
    if (t === 'image') {
      bar.append(h('div', { class: 'tb-seg', role: 'radiogroup', 'aria-label': 'Aspect ratio' }, Object.keys(Img.RATIOS).map(r => h('button', { class: 'tb-pill', type: 'button', role: 'radio', 'aria-checked': String(this.img.ratio === r), text: r, onclick: () => { this.img.ratio = r; this.render(); } }))));
      bar.append(h('button', { class: 'tb-pill style', type: 'button', 'aria-haspopup': 'menu', onclick: e => Menu.open(e.currentTarget, Object.keys(Img.STYLES).map(s => ({ icon: 'wand', label: Img.STYLES[s].label, active: this.img.style === s, onClick: () => { this.img.style = s; this.render(); } })), { up: true, align: 'left' }) }, h('span', { text: Img.STYLES[this.img.style].label }), icon('chev', 'xs')));
      bar.append(h('button', { class: 'tb-pill studio', type: 'button', onclick: () => Img.Studio.open({ prompt: Composer.input.value.trim(), ratio: this.img.ratio, style: this.img.style }) }, icon('expand', 'xs'), h('span', { text: 'Studio' })));
    } else if (t === 'vision') {
      bar.append(h('button', { class: 'tb-pill', type: 'button', onclick: () => $('#fileImages').click() }, icon('upload', 'xs'), h('span', { text: 'Add image' })));
      bar.append(h('button', { class: 'tb-pill', type: 'button', onclick: () => Camera.open() }, icon('camera', 'xs'), h('span', { text: 'Camera' })));
      GL.Vision.EXAMPLES.forEach(q => bar.append(h('button', { class: 'tb-pill ex', type: 'button', text: q, onclick: () => { Composer.setText(q); Composer.input.focus(); } })));
    } else if (t === 'code') {
      bar.append(h('span', { class: 'tb-hint', text: 'Local template engine — connect a backend for real AI code' }));
    }
    this.renderQuick();
  },
  renderQuick() {
    const q = $('#quickRow'), chat = Chats.active(), p = chat && chat.projectId && P.get(chat.projectId);
    q.replaceChildren();
    if (!p || (this.cur && this.cur !== 'code' && this.cur !== 'agent')) { q.hidden = true; return; }
    q.hidden = false;
    q.append(h('span', { class: 'qr-name' }, icon('folder', 'xs'), h('span', { text: p.name })));
    const mk = (label, text, send) => h('button', { class: 'tb-pill', type: 'button', text: label, onclick: () => { if (State.ui.generating) return; const tl = Tools.cur === 'agent' ? 'agent' : 'code'; if (send) { Chat.send(text, [], { x: { tool: tl } }); } else { Tools.set(tl, { quiet: true }); Composer.setText(text); Composer.input.focus(); } } });
    [['Change design', 'Зміни дизайн: зроби акцентний колір ', false], ['Fix bug', 'Виправ помилки в проєкті', true], ['Add feature', 'Додай ', false], ['Optimize', 'Оптимізуй код', true], ['Explain code', 'Поясни код', true], ['Continue', 'Продовж роботу над проєктом', true]].forEach(a => q.append(mk(...a)));
  }
};
GL.Tools = Tools;

/* plus menu */
GL.hooks.plusMenu = () => {
  Menu.open(Composer.plusBtn, [
    { icon: 'wand', label: 'Create Image', active: Tools.cur === 'image', onClick: () => Tools.set(Tools.cur === 'image' ? null : 'image') },
    { icon: 'play', label: 'Video Studio', onClick: () => GL.VideoStudio && GL.VideoStudio.open() },
    { icon: 'eye', label: 'Analyze Image', active: Tools.cur === 'vision', onClick: () => { Tools.set('vision'); if (!State.ui.attachments.some(a => a.kind === 'image')) $('#fileImages').click(); } },
    { icon: 'code', label: 'Coding', active: Tools.cur === 'code', onClick: () => Tools.set(Tools.cur === 'code' ? null : 'code') },
    { icon: 'bolt', label: 'Agent', active: Tools.cur === 'agent', onClick: () => Tools.set(Tools.cur === 'agent' ? null : 'agent') },
    'sep',
    { icon: 'upload', label: 'Upload File', onClick: () => $('#fileDocs').click() },
    { icon: 'camera', label: 'Camera', onClick: () => Camera.open() },
    { icon: 'mic', label: Voice.active ? 'Stop voice input' : 'Voice Input', onClick: () => Voice.toggle() }
  ], { up: true, align: 'left' });
};
$('#visionBtn').addEventListener('click', () => { Tools.set('vision'); if (!State.ui.attachments.some(a => a.kind === 'image')) $('#fileImages').click(); });
if ($('#agentBtn')) $('#agentBtn').addEventListener('click', () => { Chat.newChat(); Tools.set('agent'); });
GL.hooks.onAttach = () => {
  const hasImg = State.ui.attachments.some(a => a.kind === 'image');
  if (hasImg && !Tools.cur) Tools.set('vision', { auto: true });
};
const origRemove = Attachments.remove.bind(Attachments);
Attachments.remove = id => { origRemove(id); if (Tools.auto && Tools.cur === 'vision' && !State.ui.attachments.some(a => a.kind === 'image')) Tools.set(null, { quiet: true }); };

/* tag above user messages */
GL.hooks.userTag = m => (m.x && m.x.tool && TOOLS[m.x.tool]) ? h('div', { class: 'msg-tag' }, icon(TOOLS[m.x.tool].icon, 'xs'), h('span', { text: TOOLS[m.x.tool].label })) : null;

/* intent → x.tool */
GL.hooks.beforeSend = (text, atts) => {
  let tool = Tools.cur, auto = false;
  const chat = Chats.active(), hasProj = !!(chat && chat.projectId && P.get(chat.projectId));
  const hasImg = atts.some(a => a.kind === 'image');
  if (!tool) {
    if (hasImg) tool = 'vision';
    else if (IMG_RE.test(text)) tool = 'image';
    else if ((CG.CREATE_RE.test(text) && CG.CODE_NOUN_RE.test(text)) || (hasProj && EDIT_RE.test(text) && text.length < 220) || atts.some(a => /\.(html?|css|js|json|py|md)$/i.test(a.name) && /поясни|виправ|зміни|додай|оптиміз|explain|fix|change|add/i.test(text))) tool = 'code';
    auto = !!tool;
  }
  if (tool === 'image' && !text.trim()) { Toast.show('Опишіть зображення текстом'); return { cancel: true }; }
  if (tool === 'vision' && !hasImg) { Toast.show('Додайте зображення для аналізу'); $('#fileImages').click(); return { cancel: true }; }
  const x = { tool: tool || undefined };
  if (tool === 'image') x.imageParams = Img.parseRequest(text, auto ? {} : Tools.img);
  if (auto) { Tools.set(tool, { auto: true }); Toast.show('Режим: ' + TOOLS[tool].label); }
  return { x: tool ? x : undefined };
};
const origSetGen = Chat.setGenerating.bind(Chat);
Chat.setGenerating = v => { origSetGen(v); if (!v && Tools.auto) Tools.set(null, { quiet: true }); };
const origShow = Thread.show.bind(Thread); let lastChat = null;
Thread.show = function (chat) { origShow(chat); const id = chat ? chat.id : null; if (id !== lastChat) { lastChat = id; if (Tools.cur) Tools.set(null, { quiet: true }); else Tools.renderQuick(); } else Tools.renderQuick(); };

/* ═══════════ Message extras renderer ═══════════ */
const STEP_LABELS = ['Understanding request', 'Planning', 'Writing code', 'Preparing files', 'Completed'];
function stepsNode(s, done) {
  const node = h('div', { class: 'steps' + (s.done ? ' finished' : ''), role: 'status', 'aria-live': 'polite' });
  STEP_LABELS.forEach((l, i) => {
    const state = i < s.idx || s.done ? 'done' : i === s.idx ? 'active' : 'todo';
    node.append(h('div', { class: 'step ' + state }, h('span', { class: 'step-dot' }, state === 'done' ? icon('check', 'xs') : null), h('span', { class: 'step-l', text: l })));
  });
  return node;
}
GL.hooks.renderX = view => {
  const x = view.msg.x, el = view.xEl; el.replaceChildren();
  if (!x) return;
  if (x.steps) el.append(stepsNode(x.steps));
  if (x.project) {
    const px = x.project;
    if (px.log && px.log.length) el.append(h('ul', { class: 'changes' }, px.log.map(l => h('li', {}, icon('check', 'xs'), h('span', { text: l })))));
    if (px.id && !px.hideCard) el.append(GL.UI.projectCard(px.id));
  }
  if (x.image) el.append(Img.chatCard(view));
  if (x.vision) el.append(GL.Vision.visionCard(view));
};

/* ═══════════ Coding mode ═══════════ */
const Code = {
  async steps(ctx, extra) {
    const { ai, view, signal } = ctx;
    ai.x = Object.assign(ai.x || {}, { steps: { idx: 0, done: false } }); view.el.dataset.xbusy = '1'; view.refreshX();
    for (let i = 0; i < 4; i++) { ai.x.steps.idx = i; view.refreshX(); await sleep(420 + Math.random() * 380, signal); if (extra && extra[i]) extra[i](); }
    ai.x.steps.idx = 4; ai.x.steps.done = true; view.refreshX();
  },
  async importFiles(userMsg) {
    const out = [];
    for (const a of (userMsg.attachments || [])) {
      const f = attFiles.get(a.id); if (!f || !/\.(html?|css|js|mjs|json|py|md|txt)$/i.test(f.name) || f.size > 400000) continue;
      try { out.push({ name: f.name.replace(/\s+/g, '-'), content: await f.text() }); } catch (e) {}
    }
    return out;
  },
  async reply(ctx, userMsg) {
    const { chat, ai } = ctx, text = (userMsg.text || '').trim(), ua = CG.hasCyr(text) || !/[a-z]/i.test(text);
    let proj = chat.projectId ? P.get(chat.projectId) : null;
    const imported = await this.importFiles(userMsg);
    const wantsCreate = CG.CREATE_RE.test(text) && CG.CODE_NOUN_RE.test(text);
    const prevProjectId = chat.projectId || null;

    const isAgent = !!(userMsg.x && userMsg.x.tool === 'agent');

    // ---- Code Engine agent (real multi-step tool loop) ----
    if (GL.hooks.codeAgent) {
      const out = await GL.hooks.codeAgent(ctx, text, { wantsCreate: wantsCreate && !!proj, agent: isAgent });
      if (out) return out;
    }
    if (isAgent) {
      return { text: 'Agent потребує підключеного AI backend із новим маршрутом `/api/agent`. Підключіть оновлений сервер у Settings → AI Backend або скористайтеся Coding для локального шаблонного режиму.' };
    }

    // ---- real AI backend (returns files in the same shape) ----
    if (Backend.ready('chat')) {
      await this.steps(ctx);
      const j = await backendPost('/api/code', { messages: apiMessages(ctx.messages), files: proj ? proj.files : imported }, ctx.signal);
      if (Array.isArray(j.files) && j.files.length) {
        const files = j.files.filter(f => f && f.name && typeof f.content === 'string').slice(0, 20).map(f => ({ name: String(f.name).replace(/[^\w.\-\/]/g, '-').slice(0, 60), content: f.content }));
        if (proj && !wantsCreate) { P.update(proj, files, j.message); ai.x.project = { id: proj.id, version: proj.version, base: proj.version - 1, prev: prevProjectId }; }
        else { proj = P.create({ name: j.name || 'project', title: j.title || 'Project', desc: j.description || '', kind: 'web', template: 'ai', files }); chat.projectId = proj.id; ai.x.project = { id: proj.id, version: 1, base: null, prev: prevProjectId }; }
        document.dispatchEvent(new CustomEvent('glasses:project', { detail: proj.id }));
      }
      return { text: j.message || 'Готово.' };
    }

    // ---- local template engine ----
    if (imported.length && !proj) {
      proj = P.create({ name: 'imported-project', title: imported[0].name, desc: (ua ? 'Імпортовано з вкладення (' : 'Imported from attachment (') + imported.length + ')', kind: 'web', template: 'imported', files: imported });
      chat.projectId = proj.id; ai.x = Object.assign(ai.x || {}, { project: { id: proj.id, version: 1, base: null, prev: prevProjectId } });
      await this.steps(ctx);
      ai.x.project = { id: proj.id, version: 1, base: null, prev: prevProjectId };
      const r = CG.editProject(proj, text || 'поясни код');
      return { text: (ua ? 'Файли імпортовано як проєкт **' + proj.title + '**.\n\n' : 'Files imported as project **' + proj.title + '**.\n\n') + (r.text || nextText(proj, ua)) };
    }
    if (proj && !wantsCreate) {
      const base = proj.version;
      await this.steps(ctx);
      const r = CG.editProject(proj, text);
      if (r.files) {
        P.update(proj, r.files, (r.log || []).join('; '));
        ai.x.project = { id: proj.id, version: proj.version, base, prev: prevProjectId, log: r.log };
        document.dispatchEvent(new CustomEvent('glasses:project', { detail: proj.id }));
        return { text: r.text || ((ua ? 'Оновив проєкт до версії **v' + proj.version + '**. Зміни:' : 'Updated the project to **v' + proj.version + '**. Changes:') + '\n\n' + (r.log || []).map(l => '- ' + l).join('\n') + '\n\n' + (ua ? 'Відкрийте Preview, щоб побачити результат.' : 'Open Preview to see the result.')) };
      }
      ai.x.project = { id: proj.id, version: proj.version, base: null, prev: prevProjectId, hideCard: r.intent === 'unknown' };
      if (r.text) return { text: r.text };
      return { text: ua ? 'Локальний редактор GLASSES розуміє такі команди: **змінити колір/тему/назву**, **додати** відгуки, FAQ, форму, кнопку «Вгору», анімацію, **виправити помилки**, **оптимізувати**, **пояснити код**, **продовжити**. Складніші зміни («зроби як у Stripe», нова логіка) потребують підключеного AI backend (Settings → AI Backend). Проєкт залишився без змін.' : 'The local editor understands: **change colour/theme/name**, **add** reviews, FAQ, form, back-to-top, animation, **fix bugs**, **optimise**, **explain**, **continue**. Anything more complex needs a connected AI backend (Settings → AI Backend). The project was not changed.' };
    }
    if (wantsCreate || (!proj && Tools.cur === 'code' && CG.CODE_NOUN_RE.test(text))) {
      const g = CG.generate(text);
      await this.steps(ctx);
      proj = P.create({ name: g.name, title: g.title, desc: g.desc, kind: g.kind, template: g.template, files: g.files });
      chat.projectId = proj.id; ai.x.project = { id: proj.id, version: 1, base: null, prev: prevProjectId };
      const L = g.lang === 'ua';
      const msg = [
        L ? `Створив проєкт **${g.title}** — ${proj.files.length === 1 ? 'файл' : proj.files.length + ' файл(и)'} у картці нижче.` : `Created **${g.title}** — ${proj.files.length === 1 ? 'one file' : proj.files.length + ' files'} in the card below.`, '',
        L ? 'Що всередині:' : 'What is inside:', ...proj.files.map(f => '- `' + f.name + '` — ' + U.kb(U.bytes(f.content))), '',
        U.langOf(proj.files[0].name) === 'py' && !P.isWeb(proj) ? (L ? 'Запуск: `python main.py`. Перегляд коду — кнопка **Open**.' : 'Run with `python main.py`. View the code with **Open**.') : (L ? '**Open** — редактор коду, **Preview** — запуск у безпечному sandbox (Desktop/Mobile), **Download** — файли або .zip.' : '**Open** — code editor, **Preview** — sandboxed live run (Desktop/Mobile), **Download** — files or .zip.'), '',
        L ? 'Згенеровано локальним шаблонним рушієм GLASSES (демо-режим, без нейромережі). ' + (g.exact ? '' : 'Точного шаблону для вашого запиту немає, тому я взяв найближчий каркас.') : 'Generated by the local GLASSES template engine (demo mode, no neural network). ' + (g.exact ? '' : 'There is no exact template for this request, so I used the closest scaffold.'),
        L ? 'Далі можна: змінити дизайн, додати функцію, виправити помилки, оптимізувати, пояснити код — кнопки над полем вводу.' : 'Next: change the design, add a feature, fix bugs, optimise or explain the code — use the buttons above the input.'
      ].join('\n');
      return { text: msg };
    }
    return Provider.demo.reply(ctx);
  }
};
function nextText(p, ua) { return CG.editProject(p, 'продовжити').text; }

/* ═══════════ Provider router ═══════════ */
const Router = {
  name: 'router',
  async reply(ctx) {
    const last = ctx.messages.slice().reverse().find(m => m.role === 'user') || { text: '', attachments: [] };
    const tool = last.x && last.x.tool;
    if (tool === 'image') {
      const params = Object.assign({}, last.x.imageParams || Img.parseRequest(last.text));
      if (ctx.avoid !== undefined) params.seed = Math.floor(Math.random() * 1e9);
      return Img.chatGenerate(ctx, params);
    }
    if (tool === 'vision') return GL.Vision.analyze({ ...ctx, userMsg: last });
    if (tool === 'code' || tool === 'agent') return Code.reply(ctx, last);
    return ProviderManager.chat(ctx);
  },
  canStream(ctx) {
    const last = ctx.messages.slice().reverse().find(m => m.role === 'user') || {};
    return !(last.x && last.x.tool) && ProviderManager.canStream(ctx);
  },
  stream(ctx, onDelta) { return ProviderManager.stream(ctx, onDelta); }
};
Provider.current = Router;

GL.hooks.beforeRegen = (chat, ai) => {
  const px = ai.x && ai.x.project; if (!px) return;
  const p = P.get(px.id); if (!p) return;
  if (px.base != null) { if (p.version === px.version) P.revertTo(p, px.base); }
  else { delete P.load()[px.id]; P.save(); if (chat.projectId === px.id) chat.projectId = px.prev || null; }
  document.dispatchEvent(new CustomEvent('glasses:project', { detail: px.id }));
};

/* ═══════════ Settings: AI Backend + App ═══════════ */
const origRender = SettingsUI.render.bind(SettingsUI);
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; const b = $('#installBtn'); if (b) b.hidden = false; });
window.addEventListener('appinstalled', () => { deferredInstall = null; Toast.show('GLASSES installed'); });
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
async function installApp() {
  if (isStandalone()) return Toast.show('Already running as an installed app');
  if (deferredInstall) { deferredInstall.prompt(); try { await deferredInstall.userChoice; } catch (e) {} deferredInstall = null; return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  Modal.open({ title: 'Install GLASSES', body: h('div', {}, h('p', { text: ios ? 'In Safari tap Share, then “Add to Home Screen”.' : 'Open the browser menu and choose “Install app” (Chrome / Edge) or “Add to Home screen”. The install option appears when the site is opened over HTTPS.' }), h('p', { text: 'GLASSES works offline after the first visit.' })), actions: [{ label: 'Got it', kind: 'primary' }] });
}
function modelCenterSection() {
  const list = h('div', { class: 'mc-list' }, h('p', { class: 'fine', text: 'Connect a backend to see its model registry.' }));
  const usage = h('div', { class: 'mc-usage', text: '' });
  const status = h('span', { class: 'row-desc', id: 'mcStatus', text: 'Not checked yet.' });
  let busy = false;
  const checkBtn = h('button', { class: 'btn ghost sm', type: 'button', text: 'Check providers', onclick: () => load(true) });
  const usageBtn = h('button', { class: 'btn ghost sm', type: 'button', text: 'Refresh usage', onclick: () => load(false) });
  function fmt(n) { return Number(n || 0).toLocaleString(); }
  function statusLabel(m) {
    if (!m.configured) return { text: 'Not configured', cls: 'off' };
    if (m.status === 'verified') return { text: 'Verified', cls: 'ok' };
    if (m.status === 'error') return { text: 'Check failed', cls: 'err' };
    if (m.status === 'unverified' && !m.checkedAt) return { text: 'Configured · not checked', cls: 'warn' };
    if (m.status === 'endpoint_ok' || m.status === 'unverified') return { text: 'Configured · not listed by provider', cls: 'warn' };
    return { text: 'Configured · not verified', cls: 'warn' };
  }
  function renderModels(rows) {
    list.replaceChildren();
    if (!rows || !rows.length) { list.append(h('p', { class: 'fine', text: 'No models are configured on this backend.' })); return; }
    const auto = h('button', { class: 'mc-row' + (!Backend.selectedModel ? ' selected' : ''), type: 'button', onclick: () => { Backend.saveModel(''); renderModels(rows); Toast.show('Automatic model routing selected'); } },
      h('span', { class: 'mc-main' }, h('span', { class: 'mc-name', text: 'Auto routing' }), h('span', { class: 'mc-meta', text: 'Fast, Balanced or Deep chooses the first configured model for the task.' })),
      h('span', { class: 'mc-state ' + (!Backend.selectedModel ? 'ok' : ''), text: !Backend.selectedModel ? 'Selected' : 'Use' }));
    list.append(auto);
    rows.forEach(m => {
      const st = statusLabel(m), selected = Backend.selectedModel === m.id;
      const state = h('span', { class: 'mc-state ' + st.cls, text: selected ? 'Selected' : st.text });
      const btn = h('button', { class: 'mc-row' + (selected ? ' selected' : ''), type: 'button', disabled: !m.configured, onclick: () => {
        Backend.saveModel(m.id); renderModels(rows); Toast.show('Model selected: ' + m.label);
      } }, h('span', { class: 'mc-main' },
        h('span', { class: 'mc-name', text: m.label }),
        h('span', { class: 'mc-meta', text: [m.providerLabel, m.model, (m.capabilities || []).join(' · ')].filter(Boolean).join(' — ') }),
        m.error ? h('span', { class: 'mc-error', text: m.error }) : null), state);
      if (!m.configured) btn.disabled = true;
      list.append(btn);
    });
  }
  function renderUsage(u) {
    if (!u || !u.usage) { usage.textContent = ''; return; }
    const d = u.usage.daily || {}, m = u.usage.monthly || {};
    usage.replaceChildren(
      h('div', { class: 'mc-use-row' }, h('span', { text: 'Today' }), h('strong', { text: fmt(d.units) + ' / ' + fmt(d.limit) + ' units' })),
      h('div', { class: 'mc-use-row' }, h('span', { text: 'This month' }), h('strong', { text: fmt(m.units) + ' / ' + fmt(m.limit) + ' units' })),
      h('div', { class: 'mc-use-row' }, h('span', { text: 'Tokens today' }), h('strong', { text: fmt((d.tokensIn || 0) + (d.tokensOut || 0)) })),
      h('div', { class: 'mc-use-row' }, h('span', { text: 'Estimated cost today' }), h('strong', { text: Number(d.costUsd) > 0 ? '$' + Number(d.costUsd).toFixed(4) : 'No pricing configured' })),
      h('p', { class: 'fine', text: 'Quota identity: anonymous client. Per-account quotas require the account system, which is not enabled yet. Daily reset: ' + (u.usage.reset ? new Date(u.usage.reset).toLocaleString() : 'unknown') + '.' })
    );
  }
  async function load(probe) {
    if (busy) return;
    if (!Backend.url) { status.textContent = 'Connect AI Backend first.'; return; }
    busy = true; checkBtn.disabled = true; usageBtn.disabled = true;
    status.textContent = probe ? 'Checking each provider for the selected model…' : 'Loading registry and usage…';
    try {
      const models = await backendGet('/api/models' + (probe ? '?probe=1' : ''));
      Backend.catalog = models.models || [];
      renderModels(Backend.catalog);
      status.textContent = probe ? 'Provider check finished. Only verified models are marked available.' : 'Registry loaded. Run Check providers for a real availability check.';
    } catch (e) { status.textContent = e.userMessage || e.message || 'Could not load models.'; }
    try { const u = await backendGet('/api/usage'); Backend.usage = u; renderUsage(u); }
    catch (e) { usage.replaceChildren(h('p', { class: 'fine', text: e.userMessage || 'Usage is unavailable.' })); }
    busy = false; checkBtn.disabled = false; usageBtn.disabled = false;
  }
  function loadWhenReady() {
    if (!Backend.url) return;
    document.removeEventListener('glasses:backend', loadWhenReady);
    load(false);
  }
  if (Backend.url) setTimeout(loadWhenReady, 0);
  else document.addEventListener('glasses:backend', loadWhenReady);
  return h('section', { id: 'sec-models' }, h('h3', { class: 'sec-title', text: 'Model Center' }),
    h('div', { class: 'card mc-card' },
      h('div', { class: 'row col' }, h('span', { class: 'row-text' }, h('span', { class: 'row-label', text: 'Models and availability' }), h('span', { class: 'row-desc', text: 'A model is available only when its provider answered and listed it for the configured key. Model names come from the server registry, never from the browser.' })), h('div', { class: 'be-actions' }, checkBtn, usageBtn), status),
      list,
      h('div', { class: 'mc-usage-head' }, h('span', { class: 'row-label', text: 'Usage' })),
      usage));
}

SettingsUI.render = function () {
  origRender();
  const rootEl = $('#settingsRoot'), anchor = $('#sec-privacy');
  const urlIn = h('input', { type: 'url', id: 'beUrl', class: 'be-in', placeholder: 'https://your-backend.example.com', inputmode: 'url', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Backend URL' }); urlIn.value = Backend.url;
  const save = h('button', { class: 'btn primary sm', type: 'button', text: 'Save & test', onclick: async () => { const v = urlIn.value.trim(); if (v && !/^https?:\/\//i.test(v)) return Toast.show('URL must start with http:// or https://'); Backend.save(v); await Backend.check(false); } });
  const clear = h('button', { class: 'btn ghost sm', type: 'button', text: 'Disconnect', onclick: () => { urlIn.value = ''; Backend.save(''); Backend.check(true); Toast.show('Disconnected — DEMO mode'); } });
  const be = h('section', { id: 'sec-backend' }, h('h3', { class: 'sec-title', text: 'AI Backend' }),
    h('div', { class: 'card' },
      h('div', { class: 'row col' }, h('span', { class: 'row-text' }, h('span', { class: 'row-label', text: 'Backend URL' }), h('span', { class: 'row-desc', text: 'Your own server (see /server in the repository). API keys stay on the server — never in this app.' })), urlIn, h('div', { class: 'be-actions' }, save, clear)),
      h('div', { class: 'row' }, h('span', { class: 'row-text' }, h('span', { class: 'row-label', text: 'Status' }), h('span', { class: 'row-desc', id: 'beStatus', text: '' })), h('span', { class: 'be-dot', 'aria-hidden': 'true' }))));
  const app = h('section', { id: 'sec-app' }, h('h3', { class: 'sec-title', text: 'Get the App' }),
    h('div', { class: 'card' },
      h('div', { class: 'row' }, h('span', { class: 'row-text' }, h('span', { class: 'row-label', text: 'Install GLASSES' }), h('span', { class: 'row-desc', text: 'Add to your home screen or desktop. Works offline.' })), h('button', { class: 'btn ghost sm', id: 'installBtn', type: 'button', text: 'Install', onclick: installApp })),
      CFG.zipUrl ? h('div', { class: 'row' }, h('span', { class: 'row-text' }, h('span', { class: 'row-label', text: 'Download offline copy' }), h('span', { class: 'row-desc', text: 'A .zip you can open without internet (open index.html).' })), h('a', { class: 'btn ghost sm', href: CFG.zipUrl, target: '_blank', rel: 'noopener', text: 'Download' })) : null,
      CFG.repoUrl ? h('div', { class: 'row' }, h('span', { class: 'row-text' }, h('span', { class: 'row-label', text: 'Source code' }), h('span', { class: 'row-desc', text: 'Open-source project on GitHub.' })), h('a', { class: 'btn ghost sm', href: CFG.repoUrl, target: '_blank', rel: 'noopener', text: 'Open' })) : null));
  const models = modelCenterSection();
  rootEl.insertBefore(be, anchor); rootEl.insertBefore(app, anchor); rootEl.insertBefore(models, anchor);
  Backend.sync();
};
// version text
GL.SETTINGS_SCHEMA && GL.SETTINGS_SCHEMA.forEach(s => { if (s.id === 'about') s.rows.forEach(r => { if (r.label === 'GLASSES' && r.value) r.value = 'Version 3.0'; }); });

/* PWA service worker */
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });

GL.hooks.afterInit = () => { Backend.load(); Backend.sync(); if (Backend.url) Backend.check(true); else if (/^https?:$/.test(location.protocol) && !/github\.io$/.test(location.hostname)) { fetch('/api/health', { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject()).then(j => { if (j && typeof j.chat !== 'undefined') { Backend.url = location.origin; Backend.caps = { chat: !!j.chat, stream: !!j.stream, image: !!j.image, vision: !!j.vision, video: !!j.video }; Backend.models = j.models || null; Backend.status = 'ok'; Backend.sync(); } }).catch(() => {}); } Tools.render(); if (isStandalone()) { const b = $('#installBtn'); if (b) b.hidden = true; } };
})();
