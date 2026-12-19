/* GLASSES Code Engine — workspace UI.
   Renders the agent's real plan, live tool activity, check results and diffs inside the chat message,
   plus the ASK / PLAN / CODE / AUTO switcher in the coding toolbar. No simulated progress. */
(() => {
'use strict';
const { h, icon, Toast, Storage, Chats } = GL;
const Engine = GL.CodeEngine;

const openState = new Map(); // agentId:path -> expanded, survives re-renders

/* ═══════════ helpers ═══════════ */
const modeLabel = m => (Engine.modes.defs[m] || { label: 'Code' }).label;
const statusText = ag => {
  if (ag.status === 'running') return ag.label || 'Working...';
  if (ag.status === 'error') return ag.error || 'Failed';
  if (ag.status === 'cancelled') return 'Cancelled';
  if (ag.tests && ag.tests.ran && ag.tests.failed) return (ag.summary || 'Completed') + ' — ' + ag.tests.failed + ' check error' + (ag.tests.failed === 1 ? '' : 's');
  return ag.summary || 'Completed';
};
const stateIcon = s => s === 'done' ? icon('check', 'xs') : s === 'error' ? icon('alert', 'xs') : null;

function statLine(ag) {
  const n = (ag.changes || []).length;
  const parts = [];
  if (ag.agent && ag.thinking) {
    const th = Engine.thinking && Engine.thinking.defs[ag.thinking];
    if (th) parts.push(th.label);
  }
  if (ag.steps) parts.push(ag.steps + (ag.maxSteps ? '/' + ag.maxSteps : '') + ' steps');
  if (n) parts.push(n + ' file' + (n === 1 ? '' : 's'));
  if (ag.tests && ag.tests.ran) parts.push(ag.tests.failed ? ag.tests.failed + ' error' + (ag.tests.failed === 1 ? '' : 's') : 'checks passed');
  return parts.join(' · ');
}

/* ═══════════ sections ═══════════ */
function planNode(ag) {
  if (!ag.plan || !ag.plan.length) return null;
  return h('details', { class: 'ag-plan', open: true },
    h('summary', { class: 'ag-sum' }, icon('layers', 'xs'), h('span', { text: 'Plan' }), h('span', { class: 'ag-count', text: String(ag.plan.length) })),
    h('ol', { class: 'ag-steps' }, ag.plan.map(p => h('li', { text: p }))));
}

function activityNode(ag) {
  const items = (ag.activity || []).slice(-9);
  if (!items.length) return null;
  return h('div', { class: 'ag-activity', role: 'status', 'aria-live': 'polite' },
    items.map(a => h('div', { class: 'ag-a ag-a-' + (a.state || 'run') },
      h('span', { class: 'ag-ic' }, a.state === 'run' ? h('span', { class: 'ag-spin' }) : stateIcon(a.state)),
      h('span', { class: 'ag-a-l', text: a.label }),
      a.detail ? h('span', { class: 'ag-a-d', text: a.detail }) : null)));
}

function testsNode(ag) {
  const t = ag.tests;
  if (!t || !t.ran) return null;
  const bad = (t.items || []).filter(i => !i.ok);
  const rt = t.runtime;
  return h('div', { class: 'ag-tests' + (t.failed ? ' bad' : ' ok') },
    h('div', { class: 'ag-t-head' }, icon(t.failed ? 'alert' : 'check', 'xs'),
      h('span', { text: t.failed ? 'Checks found ' + t.failed + ' error' + (t.failed === 1 ? '' : 's') : 'Checks passed' }),
      h('span', { class: 'ag-t-meta', text: t.passed + '/' + t.total + (t.warnings ? ' · ' + t.warnings + ' warning' + (t.warnings === 1 ? '' : 's') : '') })),
    bad.length ? h('ul', { class: 'ag-t-list' }, bad.slice(0, 6).map(i => h('li', {}, h('b', { text: i.name }), h('span', { text: i.message || i.severity })))) : null,
    rt && !rt.skipped ? h('div', { class: 'ag-t-rt' }, icon(rt.ok ? 'check' : 'alert', 'xs'), h('span', { text: rt.ok ? 'Preview ran without runtime errors' : 'Runtime error: ' + (rt.errors && rt.errors[0] || rt.message) })) : null,
    rt && rt.skipped ? h('div', { class: 'ag-t-rt muted' }, h('span', { text: 'Runtime check skipped — ' + rt.message })) : null);
}

function diffNode(change, key) {
  const wrap = h('div', { class: 'ag-diff' });
  let shown = 0;
  for (const hk of change.hunks || []) {
    if (shown > 320) { wrap.append(h('div', { class: 'ag-diff-more', text: 'Diff truncated — open the file in the editor for the full version.' })); break; }
    wrap.append(h('div', { class: 'ag-hunk-head', text: hk.header }));
    for (const [t, s] of hk.lines) {
      if (shown++ > 320) break;
      const cls = t === '+' ? 'add' : t === '-' ? 'del' : 'ctx';
      wrap.append(h('div', { class: 'ag-line ag-' + cls }, h('span', { class: 'ag-sig', text: t === ' ' ? ' ' : t }), h('span', { class: 'ag-code', text: s || ' ' })));
    }
  }
  if (change.truncated) wrap.append(h('div', { class: 'ag-diff-more', text: 'Diff too large to show in full.' }));
  return wrap;
}

function changesNode(ag, view) {
  if (!ag.changes || !ag.changes.length) return null;
  const box = h('div', { class: 'ag-changes' });
  box.append(h('div', { class: 'ag-c-head' }, icon('filecode', 'xs'),
    h('span', { text: (ag.applied ? 'Applied changes' : 'Proposed changes') + ' · ' + ag.changes.length }),
    h('span', { class: 'ag-t-meta', text: ag.applied ? 'in project' : 'not applied yet' })));
  for (const c of ag.changes) {
    const key = ag.id + ':' + c.path;
    const open = openState.get(key) === true;
    const row = h('button', { class: 'ag-file', type: 'button', 'aria-expanded': String(open), onclick: () => { openState.set(key, !open); view.refreshX(); } },
      h('span', { class: 'ag-fname', text: c.path }),
      h('span', { class: 'ag-fstat' }, h('i', { class: 'ag-add', text: '+' + (c.add || 0) }), h('i', { class: 'ag-del', text: '-' + (c.del || 0) })),
      h('span', { class: 'ag-badge ' + c.status, text: c.status === 'added' ? 'new' : c.status === 'deleted' ? 'deleted' : 'edited' }),
      icon('chev', 'xs ag-chev'));
    box.append(row);
    if (open) box.append(diffNode(c, key));
  }
  return box;
}

function actionsNode(ag, view) {
  if (!ag.changes || !ag.changes.length) return null;
  const row = h('div', { class: 'ag-actions' });
  if (!ag.applied && !ag.dismissed && (ag.mode === 'code' || ag.mode === 'auto')) {
    row.append(h('button', {
      class: 'btn primary sm', type: 'button', text: (ag.tests && ag.tests.failed) ? 'Apply anyway' : 'Apply changes', 'data-guard': '',
      onclick: () => {
        try {
          const proj = Engine.applySnapshot(ag, Chats.active());
          if (proj) {
            ag.applied = true;
            view.msg.x.project = { id: proj.id, version: proj.version, base: proj.version - 1, prev: null };
            GL.Store && GL.Store.saveSoon && GL.Store.saveSoon();
            Toast.show('Applied to project');
            view.refreshX();
          }
        } catch (e) { Toast.show(e.message || 'Could not apply the changes'); }
      }
    }));
    row.append(h('button', {
      class: 'btn ghost sm', type: 'button', text: 'Dismiss', 'data-guard': '',
      onclick: () => { ag.dismissed = true; view.refreshX(); }
    }));
  }
  if (ag.applied && ag.projectId && GL.Projects.get(ag.projectId)) {
    row.append(h('button', { class: 'btn ghost sm', type: 'button', onclick: () => GL.Viewer.open(ag.projectId, {}) }, icon('code', 'xs'), h('span', { text: 'Open code' })));
    if (GL.Projects.get(ag.projectId).files.some(f => /\.html?$/.test(f.name))) row.append(h('button', { class: 'btn ghost sm', type: 'button', onclick: () => GL.Viewer.open(ag.projectId, { mode: 'preview' }) }, icon('play', 'xs'), h('span', { text: 'Preview' })));
  }
  if (ag.dismissed && !ag.applied) row.append(h('span', { class: 'ag-note', text: 'Dismissed — the project was not changed.' }));
  return row.childNodes.length ? row : null;
}

function agentNode(ag, view) {
  const head = h('div', { class: 'ag-head' },
    h('span', { class: 'ag-mode m-' + (ag.mode || 'code') }, icon(ag.agent ? 'bolt' : 'code', 'xs'), h('span', { text: ag.agent ? 'Agent' : modeLabel(ag.mode) + ' mode' })),
    h('span', { class: 'ag-status s-' + (ag.status || 'running') }, h('span', { class: 'ag-dot' }), h('span', { text: statusText(ag) })),
    ag.model ? h('span', { class: 'ag-model', title: 'Model reported by the backend', text: ag.model }) : null);
  const box = h('div', { class: 'agent-block ' + (ag.status || 'running') }, head);
  if (statLine(ag)) box.append(h('div', { class: 'ag-meta', text: statLine(ag) }));
  const plan = planNode(ag); if (plan) box.append(plan);
  const act = activityNode(ag); if (act) box.append(act);
  const tests = testsNode(ag); if (tests) box.append(tests);
  const changes = changesNode(ag, view); if (changes) box.append(changes);
  const actions = actionsNode(ag, view); if (actions) box.append(actions);
  if (ag.status === 'running') box.append(h('div', { class: 'ag-live' }, h('span', { class: 'ag-spin sm' }), h('span', { text: 'Real tool calls run as the model decides — nothing is faked.' })));
  return box;
}

/* ═══════════ chat integration ═══════════ */
const prevRenderX = GL.hooks.renderX;
GL.hooks.renderX = view => {
  if (prevRenderX) prevRenderX(view);
  const host = view.xEl;
  if (!host) return;
  host.querySelectorAll('.agent-block').forEach(n => n.remove());
  const ag = view.msg && view.msg.x && view.msg.x.agent;
  if (!ag) return;
  host.append(agentNode(ag, view));
};

/* ═══════════ toolbar: modes + engine status ═══════════ */
function modeBar() {
  const cur = Engine.modes.get();
  const group = h('div', { class: 'tb-seg ag-modes', role: 'radiogroup', 'aria-label': 'Coding agent mode' },
    Object.keys(Engine.modes.defs).map(m => h('button', {
      class: 'tb-pill' + (cur === m ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(cur === m),
      title: Engine.modes.defs[m].hint, text: Engine.modes.defs[m].label,
      onclick: () => { Engine.modes.set(m); GL.Tools.render(); if (m === 'plan' || m === 'ask') Toast.show(Engine.modes.defs[m].hint); }
    })));
  const bar = h('div', { class: 'ag-toolbar' }, group);
  const live = !!(GL.Backend && GL.Backend.url && GL.Backend.ready && GL.Backend.ready('chat'));
  bar.append(h('span', { class: 'tb-hint ag-hint', text: live ? 'Agent ready · ' + ((GL.Backend.models && GL.Backend.models.code) || 'backend model') : 'Local template engine — connect AI Backend for the agent' }));
  if (live && cur === 'auto') bar.append(autoBtn());
  return bar;
}
function autoBtn() {
  const on = Engine.modes.autoApply();
  return h('button', {
    class: 'tb-pill ag-auto' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on),
    'aria-label': on ? 'Auto-apply on' : 'Auto-apply off',
    title: 'Apply changes without review when all checks pass',
    onclick: () => { Storage.set('codeAutoApply', !on); GL.Tools.render(); }
  },
    h('span', { class: 'ag-auto-full', text: on ? 'Auto-apply on' : 'Auto-apply off' }),
    h('span', { class: 'ag-auto-short', text: 'Auto ' + (on ? 'on' : 'off') }));
}
/* Agent tab: autonomous run with a real thinking-depth choice. */
function thinkBar() {
  const cur = Engine.thinking.get();
  const group = h('div', { class: 'tb-seg ag-modes', role: 'radiogroup', 'aria-label': 'Agent thinking depth' },
    Object.keys(Engine.thinking.defs).map(m => h('button', {
      class: 'tb-pill' + (cur === m ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(cur === m),
      title: Engine.thinking.defs[m].hint, text: Engine.thinking.defs[m].label,
      onclick: () => { Engine.thinking.set(m); GL.Tools.render(); Toast.show(Engine.thinking.defs[m].label + ': ' + Engine.thinking.defs[m].hint); }
    })));
  const bar = h('div', { class: 'ag-toolbar' }, group);
  const live = !!(GL.Backend && GL.Backend.url && GL.Backend.ready && GL.Backend.ready('chat'));
  const prof = Engine.thinking.profile(cur);
  bar.append(h('span', { class: 'tb-hint ag-hint', text: live ? 'Up to ' + prof.steps + ' steps' + (prof.review ? ' · self-review' : '') : 'Agent needs an AI backend' }));
  if (live) bar.append(autoBtn());
  return bar;
}
const origRender = GL.Tools.render.bind(GL.Tools);
GL.Tools.render = function () {
  origRender();
  const t = GL.Tools.cur;
  if (t !== 'code' && t !== 'agent') return;
  const bar = GL.$('#toolBar');
  if (!bar || bar.hidden) return;
  bar.querySelectorAll('.tb-hint').forEach(n => n.remove());
  bar.append(t === 'agent' ? thinkBar() : modeBar());
};

document.documentElement.dataset.codeMode = Engine.modes.get();

/* expose for tests / debugging */
GL.CodeUI = { agentNode };
})();
