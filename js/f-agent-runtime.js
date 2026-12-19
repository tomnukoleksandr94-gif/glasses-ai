/* GLASSES agent runtime — durable runs and completion notifications.
   A browser tab can be suspended or closed at any time. This module stores the
   current run before work starts, clears it only after the run really ends, and
   resumes an interrupted run when the app is opened again with a working backend.
   It never claims that a task kept running while the browser process was gone. */
(() => {
'use strict';
  const { Storage, Store, State, Chats, Chat, Settings, Toast } = GL;
  const KEY = 'agentActiveRun';
  const MAX_AGE = 6 * 60 * 60 * 1000;
  const MAX_RESUMES = 2;
  const MAX_TASK = 20000;
  let started = false;
  let resumeStarted = false;
  let pausedId = null;

  const read = () => {
    const v = Storage.get(KEY, null);
    return v && typeof v === 'object' && v.id && v.chatId && v.aiId ? v : null;
  };
  const write = rec => Storage.set(KEY, rec);
  const clear = id => {
    const cur = read();
    if (!id || !cur || String(cur.id) === String(id)) Storage.set(KEY, null);
  };
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const notificationAllowed = () => Settings.get('agentNotify') !== false;
  const canNotify = () => notificationAllowed() && typeof window.Notification !== 'undefined' && Notification.permission === 'granted';

  function aiFor(rec) {
    const chat = Chats.get(rec.chatId);
    if (!chat) return null;
    const ai = chat.messages.find(m => m.id === rec.aiId && m.role === 'ai');
    return ai ? { chat, ai } : null;
  }

  function markRun(rec, text, status) {
    const found = aiFor(rec);
    if (!found) return;
    const { chat, ai } = found;
    const prev = ai.x && ai.x.agent && typeof ai.x.agent === 'object' ? ai.x.agent : {};
    ai.status = 'error';
    ai.x = Object.assign({}, ai.x, {
      agent: Object.assign({
        id: rec.id, mode: rec.mode || 'code', agent: !!rec.agent, thinking: rec.thinking,
        status: status || 'error', phase: '', label: '', activity: [], changes: [], plan: [],
        summary: 'Interrupted', error: text, steps: 0, maxSteps: 0
      }, prev, {
        status: status || 'error', phase: '', label: '', error: text,
        summary: prev.summary || 'Interrupted', activity: (prev.activity || []).map(a => a.state === 'run' ? Object.assign({}, a, { state: 'error' }) : a)
      })
    });
    try { Store.flush(); } catch (e) {}
    if (State.activeId === chat.id && GL.Thread) {
      const view = GL.Thread.views && GL.Thread.views.get(ai.id);
      if (view && view.refreshX) { try { view.refreshX(); } catch (e) {} }
    }
  }

  function pauseNotice(rec, text) {
    if (pausedId === rec.id) return;
    pausedId = rec.id;
    markRun(rec, text, 'error');
    Toast.show(text);
  }

  async function showNotification(title, body, data) {
    const opts = {
      body: clip(body, 220) || 'Завдання завершено.',
      icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
      tag: data && data.tag || 'glasses-agent', data: data || {}, renotify: false
    };
    try {
      if ('serviceWorker' in navigator) {
        const reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise((_, reject) => setTimeout(() => reject(new Error('Service worker timeout')), 2500))
        ]);
        if (reg && reg.showNotification) { await reg.showNotification(title, opts); return true; }
      }
    } catch (e) {}
    try { new Notification(title, opts); return true; } catch (e) { return false; }
  }

  function finish(run, chat, ai) {
    const cur = read();
    if (cur && String(cur.id) === String(run.t0)) Storage.set(KEY, null);
    if (!chat || !ai || !run || !canNotify()) return;
    if (document.visibilityState === 'visible' && document.hasFocus()) return;
    if (run.status === 'done') {
      const title = run.agent ? 'GLASSES: агент завершив роботу' : 'GLASSES: Coding завершено';
      showNotification(title, run.message || run.summary || 'Завдання виконано.', {
        chatId: String(chat.id), tag: 'glasses-agent-' + run.t0,
        url: './?agentChat=' + encodeURIComponent(chat.id) + '#chat'
      }).catch(() => {});
    } else if (run.status === 'error') {
      showNotification('GLASSES: агент зупинився', run.error || 'Потрібна увага. Відкрийте застосунок, щоб переглянути деталі.', {
        chatId: String(chat.id), tag: 'glasses-agent-' + run.t0,
        url: './?agentChat=' + encodeURIComponent(chat.id) + '#chat'
      }).catch(() => {});
    }
  }

  function start(run, chat, ai) {
    if (!run || !chat || !ai) return;
    const prev = read();
    const same = prev && String(prev.chatId) === String(chat.id) && String(prev.aiId) === String(ai.id);
    const task = String(run.task || '');
    const rec = {
      id: run.t0, chatId: String(chat.id), aiId: String(ai.id),
      task: task.length <= MAX_TASK ? task : '',
      agent: !!run.agent, thinking: run.thinking, mode: run.mode,
      ts: Date.now(), attempts: same ? Math.max(0, +prev.attempts || 0) : 0,
      resuming: !!same
    };
    if (write(rec) !== false) { try { Store.flush(); } catch (e) {} }
  }

  async function prepareNotifications() {
    if (!notificationAllowed() || typeof window.Notification === 'undefined' || Notification.permission !== 'default') return;
    try {
      const p = await Notification.requestPermission();
      if (p === 'granted') Toast.show('Сповіщення про завершення увімкнено');
    } catch (e) {}
  }

  async function tryResume() {
    if (resumeStarted) return;
    const rec = read();
    if (!rec) return;
    if (!(GL.Backend && GL.Backend.ready && GL.Backend.ready('chat'))) return;
    resumeStarted = true;
    const reset = () => { resumeStarted = false; };

    if (!rec.task) { clear(rec.id); markRun(rec, 'Завдання було завеликим для відновлення. Надішліть коротший запит.', 'error'); reset(); return; }
    if (Date.now() - (+rec.ts || 0) > MAX_AGE) {
      clear(rec.id);
      markRun(rec, 'Перерване завдання застаріле (понад 6 годин). Надішліть його знову.', 'error');
      reset(); return;
    }
    if ((+rec.attempts || 0) >= MAX_RESUMES) {
      clear(rec.id);
      markRun(rec, 'Завдання переривалося кілька разів. Автоматичне відновлення зупинено, щоб не повторювати його нескінченно.', 'error');
      reset(); return;
    }
    const found = aiFor(rec);
    if (!found) { clear(rec.id); reset(); return; }
    const { chat, ai } = found;
    if (State.ui.generating) { reset(); setTimeout(tryResume, 4000); return; }

    rec.attempts = (+rec.attempts || 0) + 1;
    rec.ts = Date.now();
    rec.resuming = true;
    if (write(rec) === false) { reset(); return; }

    try {
      if (rec.thinking && GL.CodeEngine && GL.CodeEngine.thinking) GL.CodeEngine.thinking.set(rec.thinking);
      if (rec.mode && GL.CodeEngine && GL.CodeEngine.modes) GL.CodeEngine.modes.set(rec.mode);
      if (State.activeId !== chat.id) Chat.open(chat.id);
      if (!(GL.Thread && GL.Thread.views && GL.Thread.views.get(ai.id))) { try { GL.Thread.show(chat); } catch (e) {} }
      Toast.show('Продовжую перерване завдання агента…');
      await new Promise(r => requestAnimationFrame(() => r()));
      await Chat.generate(chat, { replace: ai });
    } catch (e) {
      reset();
    }
  }

  function backendChanged(e) {
    const status = e && e.detail && e.detail.status;
    if (status === 'ok') { tryResume(); return; }
    if (status === 'error' || (status === 'none' && !(GL.Backend && GL.Backend.url))) {
      const rec = read();
      if (rec && !State.ui.generating) pauseNotice(rec, 'Завдання агента призупинено. Підключіть AI Backend, щоб продовжити.');
    }
  }

  function openNotificationChat(chatId) {
    if (!chatId || !Chats.get(String(chatId))) return;
    try { Chat.open(String(chatId)); } catch (e) {}
  }

  function consumeUrlTarget() {
    try {
      const u = new URL(location.href);
      const id = u.searchParams.get('agentChat');
      if (!id) return;
      openNotificationChat(id);
      u.searchParams.delete('agentChat');
      history.replaceState(history.state, '', u.pathname + (u.search || '') + u.hash);
    } catch (e) {}
  }

  const AgentRuntime = GL.AgentRuntime = {
    start, finish, prepareNotifications, tryResume,
    state: read,
    clear: () => Storage.set(KEY, null),
    notificationSupported: () => typeof window.Notification !== 'undefined'
  };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', e => {
      const d = e.data || {};
      if (d.type === 'glasses:agent-notification') openNotificationChat(d.chatId);
    });
  }
  document.addEventListener('glasses:backend', backendChanged);

  const prevInit = GL.hooks.afterInit;
  GL.hooks.afterInit = () => {
    let initError = null;
    try { if (prevInit) prevInit(); } catch (e) { initError = e; }
    if (!started) {
      started = true;
      setTimeout(() => { consumeUrlTarget(); tryResume().catch(() => {}); }, 2200);
      setTimeout(() => {
        const rec = read();
        if (rec && !(GL.Backend && GL.Backend.ready && GL.Backend.ready('chat')) && !State.ui.generating) {
          pauseNotice(rec, 'Завдання агента призупинено. Підключіть AI Backend, щоб продовжити.');
        }
      }, 9000);
    }
    if (initError) throw initError;
  };
})();
