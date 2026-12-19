/* GLASSES Code Engine — autonomous coding agent core.
   Runs entirely against the user's own project files in this app, on top of any OpenAI-compatible
   backend the user connected. It is a real multi-step tool loop: the model picks one tool per turn,
   the engine validates and executes it against a draft copy of the project, feeds the observation
   back, then runs real static checks before proposing the change. Nothing is written to the project
   until the user applies the diff (or AUTO mode with auto-apply enabled). */
(() => {
'use strict';
const { Storage, Toast } = GL;
const P = GL.Projects, U = GL.U;
const CFG = window.GLASSES_CONFIG || {};

/* ═══════════════════════════════════════════════════════════
   LIMITS & SECURITY
   ═══════════════════════════════════════════════════════════ */
const LIMITS = {
  maxFiles: 120, maxFileChars: 250000, maxTotalChars: 900000,
  maxSteps: { ask: 1, plan: 1, code: 10, auto: 18 },
  maxRepairRounds: 2, maxObservation: 3500, maxPromptFiles: 5, maxPromptFileChars: 5000,
  maxDiffLines: 1200, maxDiffFiles: 36, stepTimeoutMs: 150000
};

/* Thinking depth changes real limits and verification, not the wording of a label. */
const THINKING = {
  fast: { id: 'fast', label: 'Fast', hint: 'Small tasks: fewer steps and less context', steps: 8, repairs: 1, contextFiles: 3, contextChars: 4000, review: false, temp: 0.3 },
  balanced: { id: 'balanced', label: 'Balanced', hint: 'Normal projects: plan, checks and fixes', steps: 18, repairs: 2, contextFiles: 5, contextChars: 5000, review: false, temp: 0.25 },
  deep: { id: 'deep', label: 'Deep', hint: 'Large projects: more steps, wider context and a self-review before finishing', steps: 32, repairs: 3, contextFiles: 8, contextChars: 6500, review: true, temp: 0.2 }
};
const CODE_EXT = /\.(html?|css|js|mjs|cjs|jsx|ts|tsx|json|md|txt|py|java|c|h|cpp|hpp|php|sql|svg|xml|yml|yaml|toml|sh|env\.example)$/i;
const DENY_SEGMENT = /^(\.env(\..*)?|\.git|node_modules|\.ssh|\.aws|\.config)$/i;

const Security = {
  path(name) {
    if (typeof name !== 'string') throw new Error('File path must be a string');
    const raw = name.trim().replace(/\\/g, '/');
    if (!raw) throw new Error('File path is empty');
    if (raw.length > 120) throw new Error('File path is too long');
    if (raw.startsWith('/') || /^[a-z]:/i.test(raw) || raw.startsWith('~')) throw new Error('Absolute paths are not allowed');
    if (raw.includes('\0')) throw new Error('Invalid characters in path');
    const parts = raw.split('/');
    if (parts.some(s => !s || s === '.' || s === '..')) throw new Error('Path traversal is not allowed');
    if (parts.some(s => DENY_SEGMENT.test(s))) throw new Error('That path is protected: ' + raw);
    if (!/^[\w.\- /]+$/.test(raw)) throw new Error('File name contains unsupported characters');
    if (!CODE_EXT.test(raw)) throw new Error('This file type is not editable here: ' + raw);
    return raw;
  },
  content(text, label) {
    if (typeof text !== 'string') throw new Error((label || 'Content') + ' must be text');
    if (text.length > LIMITS.maxFileChars) throw new Error((label || 'Content') + ' is larger than the 200 KB limit');
    return text;
  }
};
const clip = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + '\n… [' + (s.length - n) + ' characters omitted]' : s; };
const oneLine = s => String(s || '').replace(/\s+/g, ' ').trim();
const ext = n => (U.extOf ? U.extOf(n) : (n.split('.').pop() || '')).toLowerCase();
const langOf = n => ({ html: 'HTML', htm: 'HTML', css: 'CSS', js: 'JS', mjs: 'JS', cjs: 'JS', jsx: 'JSX', ts: 'TS', tsx: 'TSX', json: 'JSON', md: 'Markdown', py: 'Python', java: 'Java', c: 'C', cpp: 'C++', php: 'PHP', sql: 'SQL', svg: 'SVG', xml: 'XML', yml: 'YAML', yaml: 'YAML', sh: 'Shell', txt: 'Text' }[ext(n)] || 'File');

/* ═══════════════════════════════════════════════════════════
   MODEL ROUTER (real backend models only — no invented names)
   ═══════════════════════════════════════════════════════════ */
const ModelRouter = {
  role(role) {
    const meta = (GL.Backend && GL.Backend.models) || {};
    const key = role === 'fast' ? 'fast' : role === 'code' ? 'code' : 'chat';
    return meta[key] || null;
  },
  describe(role) { return this.role(role) || 'backend default'; }
};

async function agentPost(body, signal) {
  const base = GL.Backend && GL.Backend.url;
  if (!base) throw Object.assign(new Error('No backend connected'), { userMessage: 'Connect an AI backend in Settings → AI Backend to use the coding agent.' });
  let r;
  try {
    r = await fetch(base + '/api/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    throw Object.assign(new Error('Backend unreachable'), { userMessage: 'The backend is unreachable. Check Settings → AI Backend.' });
  }
  if (r.status === 404) throw Object.assign(new Error('Agent endpoint missing'), { code: 404 });
  if (!r.ok) {
    let msg = 'Backend error (' + r.status + ')';
    try { const j = await r.json(); if (j.error) msg = j.error; } catch (e) {}
    throw Object.assign(new Error(msg), { userMessage: msg });
  }
  return r.json();
}

/* ═══════════════════════════════════════════════════════════
   PROJECT ANALYZER
   ═══════════════════════════════════════════════════════════ */
const IMPORT_RE = /(?:^|[^\w$.])(?:import\s+(?:[^'"]*?\s+from\s+)?|require\s*\(\s*|import\s*\(\s*)(['"])([^'"]+)\1/g;
const SYMBOL_RE = /(?:^|\n)\s*(?:export\s+)?(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g;

const Analyzer = {
  analyze(files) {
    const index = { files: [], totalChars: 0, languages: {}, imports: {}, frameworks: [], entry: null, package: null };
    for (const f of files) {
      const name = f.name, content = String(f.content || '');
      const lang = langOf(name);
      index.totalChars += content.length;
      index.languages[lang] = (index.languages[lang] || 0) + 1;
      index.files.push({ name, lang, chars: content.length, lines: content.split('\n').length });
      if (/\.(html?)$/i.test(name) && !index.entry) index.entry = name;
      if (/(^|\/)index\.html$/i.test(name)) index.entry = name;
      if (/\.(m?js|cjs|jsx|ts|tsx)$/i.test(name)) {
        const deps = [];
        let m; IMPORT_RE.lastIndex = 0;
        while ((m = IMPORT_RE.exec(content))) if (m[2].startsWith('.')) deps.push(m[2]);
        index.imports[name] = deps;
      }
      if (/package\.json$/i.test(name)) {
        try { const j = JSON.parse(content); index.package = { name: j.name, deps: Object.keys(j.dependencies || {}), devDeps: Object.keys(j.devDependencies || {}), scripts: Object.keys(j.scripts || {}) }; } catch (e) {}
      }
      const probe = content.slice(0, 4000);
      if (/from\s+['"]react['"]|require\(['"]react['"]\)/.test(probe)) index.frameworks.push('React');
      if (/from\s+['"]vue['"]|createApp\(/.test(probe)) index.frameworks.push('Vue');
      if (/from\s+['"]express['"]|require\(['"]express['"]\)/.test(probe)) index.frameworks.push('Express');
      if (/from\s+['"]svelte|svelte\/internal/.test(probe)) index.frameworks.push('Svelte');
      if (/\bflask\b|from django|fastapi/i.test(probe)) index.frameworks.push('Python web');
      if (/<canvas|requestAnimationFrame/.test(probe) && /\.(m?js)$/i.test(name)) index.frameworks.push('Canvas game');
    }
    index.frameworks = [...new Set(index.frameworks)].slice(0, 6);
    index.kind = !files.length ? 'empty' : index.entry ? 'web app' : (files.some(f => /\.py$/.test(f.name)) ? 'Python project' : 'source project');
    return index;
  },
  summary(index) {
    const lines = [];
    lines.push('Kind: ' + index.kind + (index.frameworks.length ? ' · ' + index.frameworks.join(', ') : ''));
    lines.push('Files: ' + index.files.length + ' · total ' + Math.round(index.totalChars / 1024) + ' KB');
    lines.push('File tree:');
    index.files.slice(0, 40).forEach(f => lines.push('  ' + f.name + ' — ' + f.lang + ', ' + f.lines + ' lines'));
    if (index.files.length > 40) lines.push('  … ' + (index.files.length - 40) + ' more files');
    if (index.package) lines.push('package.json: ' + (index.package.name || 'unnamed') + (index.package.deps.length ? ' · deps: ' + index.package.deps.slice(0, 10).join(', ') : '') + (index.package.scripts.length ? ' · scripts: ' + index.package.scripts.join(', ') : ''));
    const depCount = Object.entries(index.imports).reduce((n, [, v]) => n + v.length, 0);
    if (depCount) lines.push('Local imports: ' + depCount + ' across ' + Object.keys(index.imports).length + ' modules');
    return lines.join('\n');
  },
  /** Cheap keyword retrieval so the model only sees files that matter. */
  retrieve(files, task, index, limit = LIMITS.maxPromptFiles) {
    const words = [...new Set(String(task || '').toLowerCase().split(/[^\p{L}\p{N}_-]+/u).filter(w => w.length > 2 && !['the', 'and', 'for', 'with', 'that', 'this', 'створи', 'зроби', 'проєкт', 'сайт', 'мені', 'будь', 'ласка'].includes(w)))].slice(0, 24);
    const scored = files.map(f => {
      const name = f.name.toLowerCase(), body = String(f.content || '').toLowerCase();
      let score = 0;
      words.forEach(w => {
        if (name.includes(w)) score += 6;
        const at = body.indexOf(w);
        if (at >= 0) score += 1 + Math.min(3, (body.split(w).length - 1));
        if (at >= 0 && at < 400) score += 2;
      });
      if (/index\.html$/.test(name)) score += 3;
      if (/\.(css|js)$/.test(name)) score += 1;
      if (f.content.length < 300) score += 1;
      return { f, score };
    }).sort((a, b) => b.score - a.score);
    const picked = scored.filter(s => s.score > 0).slice(0, limit);
    if (!picked.length) return scored.slice(0, Math.min(3, scored.length));
    return picked;
  }
};

/* ═══════════════════════════════════════════════════════════
   DIFF (line based LCS with caps)
   ═══════════════════════════════════════════════════════════ */
function lineOps(a, b) {
  const A = String(a).split('\n'), B = String(b).split('\n');
  if (A.length > LIMITS.maxDiffLines || B.length > LIMITS.maxDiffLines) return null;
  const n = A.length, m = B.length;
  const dp = new Uint16Array((n + 1) * (m + 1));
  const w = m + 1;
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i * w + j] = A[i] === B[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
  const ops = []; let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { ops.push({ t: ' ', s: A[i] }); i++; j++; }
    else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) { ops.push({ t: '-', s: A[i] }); i++; }
    else { ops.push({ t: '+', s: B[j] }); j++; }
  }
  while (i < n) { ops.push({ t: '-', s: A[i++] }); }
  while (j < m) { ops.push({ t: '+', s: B[j++] }); }
  return ops;
}
function unified(ops, ctx = 2) {
  if (!ops) return { hunks: [], add: 0, del: 0, truncated: true };
  const keep = new Array(ops.length).fill(false);
  ops.forEach((o, k) => { if (o.t !== ' ') for (let d = -ctx; d <= ctx; d++) if (ops[k + d]) keep[k + d] = true; });
  const hunks = []; let add = 0, del = 0;
  ops.forEach(o => { if (o.t === '+') add++; else if (o.t === '-') del++; });
  for (let k = 0; k < ops.length; k++) {
    if (!keep[k]) continue;
    const start = k; let end = k;
    while (end + 1 < ops.length && keep[end + 1]) end++;
    const before = ops.slice(0, start);
    const oStart = before.filter(o => o.t !== '+').length + 1;
    const nStart = before.filter(o => o.t !== '-').length + 1;
    const body = ops.slice(start, end + 1);
    hunks.push({ header: '@@ -' + oStart + ',' + body.filter(o => o.t !== '+').length + ' +' + nStart + ',' + body.filter(o => o.t !== '-').length + ' @@', lines: body });
    k = end;
  }
  return { hunks, add, del, truncated: false };
}
function makeDiff(path, before, after) {
  const b = String(before == null ? '' : before), a = String(after == null ? '' : after);
  if (!b && a) {
    const lines = a.replace(/\n$/, '').split('\n');
    return { path, add: lines.length, del: 0, hunks: [{ header: '@@ -0,0 +1,' + lines.length + ' @@', lines: lines.map(s => ({ t: '+', s })) }], truncated: false };
  }
  if (b && !a) {
    const lines = b.replace(/\n$/, '').split('\n');
    return { path, add: 0, del: lines.length, hunks: [{ header: '@@ -1,' + lines.length + ' +0,0 @@', lines: lines.map(s => ({ t: '-', s })) }], truncated: false };
  }
  const res = unified(lineOps(b, a));
  return { path, add: res.add, del: res.del, hunks: res.hunks.slice(0, 40), truncated: res.truncated };
}

/* ═══════════════════════════════════════════════════════════
   DRAFT — the sandboxed working copy of the project
   ═══════════════════════════════════════════════════════════ */
class Draft {
  constructor(files) {
    this.orig = new Map();
    this.files = new Map();
    for (const f of files || []) {
      const name = String(f.name), content = String(f.content || '');
      this.orig.set(name, content); this.files.set(name, content);
    }
    this.touched = new Set();
    this.deleted = new Set();
    this.renamed = new Map();
  }
  has(n) { return this.files.has(n); }
  read(n) { return this.files.get(n); }
  list() { return [...this.files.keys()].sort(); }
  write(name, content) { this.files.set(name, content); this.touched.add(name); this.deleted.delete(name); }
  remove(name) { this.files.delete(name); this.deleted.add(name); this.touched.delete(name); }
  rename(from, to) { const c = this.files.get(from); if (c == null) throw new Error('File not found: ' + from); this.files.delete(from); this.files.set(to, c); this.deleted.add(from); this.touched.add(to); this.renamed.set(from, to); }
  changes() {
    const out = [];
    for (const name of this.list()) {
      const before = this.orig.get(name);
      const after = this.files.get(name);
      if (before === after) continue;
      out.push({ path: name, status: before == null ? 'added' : 'modified', diff: makeDiff(name, before == null ? '' : before, after) });
    }
    for (const name of this.deleted) {
      if (this.renamed.has(name)) continue;
      if (!this.orig.has(name)) continue;
      out.push({ path: name, status: 'deleted', diff: makeDiff(name, this.orig.get(name), '') });
    }
    return out.slice(0, LIMITS.maxDiffFiles);
  }
  toFiles() { return this.list().map(name => ({ name, content: this.files.get(name) })); }
}

/* ═══════════════════════════════════════════════════════════
   TOOLS
   ═══════════════════════════════════════════════════════════ */
const TOOL_DEFS = [
  { name: 'list_files', level: 'read', desc: 'List project files. Optional args: {dir} to filter by folder prefix.', schema: '{dir?: string}' },
  { name: 'read_file', level: 'read', desc: 'Read one file. Args: {path, start?, end?} — line numbers are 1-based and optional.', schema: '{path: string, start?: number, end?: number}' },
  { name: 'search_code', level: 'read', desc: 'Search file contents. Args: {query, glob?}. Returns matching lines with file and line number.', schema: '{query: string, glob?: string}' },
  { name: 'inspect_project', level: 'read', desc: 'Return the detected project structure, languages, frameworks, imports and entry file. Args: {}', schema: '{}' },
  { name: 'create_file', level: 'write', desc: 'Create a new file with full content. Args: {path, content}. Fails if the file already exists.', schema: '{path: string, content: string}' },
  { name: 'create_files', level: 'write', desc: 'Create up to 12 new files in one step. Args: {files: [{path, content}]}. Fails per file if it already exists; the result lists each outcome.', schema: '{files: {path: string, content: string}[]}' },
  { name: 'write_file', level: 'write', desc: 'Replace the full content of an existing file. Args: {path, content}. Prefer edit_file for small changes.', schema: '{path: string, content: string}' },
  { name: 'edit_file', level: 'write', desc: 'Replace an exact unique snippet inside a file. Args: {path, search, replace}. search must appear exactly once.', schema: '{path: string, search: string, replace: string}' },
  { name: 'delete_file', level: 'write', desc: 'Delete a file. Args: {path}.', schema: '{path: string}' },
  { name: 'rename_file', level: 'write', desc: 'Rename or move a file. Args: {path, newPath}.', schema: '{path: string, newPath: string}' },
  { name: 'run_checks', level: 'read', desc: 'Run the real static check suite (syntax, JSON, imports, HTML structure, links). Args: {}.', schema: '{}' },
  { name: 'run_command', level: 'exec', desc: 'Run a restricted syntax check in the server sandbox. Args: {kind} where kind is "js" or "python". Only available when the backend exposes it.', schema: '{kind: "js"|"python"}' },
  { name: 'finish', level: 'done', desc: 'Finish the task. Args: {summary: string, message: string}. summary is one line about what changed; message is the reply shown to the user in their language.', schema: '{summary: string, message: string}' }
];
const toolPrompt = TOOL_DEFS.map(t => '- ' + t.name + ' ' + t.schema + ' — ' + t.desc).join('\n');

function executeTool(name, args, ctx) {
  const a = args || {};
  const draft = ctx.draft, index = ctx.index;
  switch (name) {
    case 'list_files': {
      const dir = a.dir ? String(a.dir).replace(/\/+$/, '') : '';
      const files = draft.list().filter(n => !dir || n.startsWith(dir + '/'));
      return files.length ? files.map(n => n + ' (' + draft.read(n).split('\n').length + ' lines, ' + draft.read(n).length + ' chars)').join('\n') : 'No files.';
    }
    case 'read_file': {
      const p = Security.path(a.path);
      if (!draft.has(p)) return 'ERROR: file not found: ' + p + '. Existing files: ' + draft.list().slice(0, 30).join(', ');
      const content = draft.read(p);
      const lines = content.split('\n');
      let start = Math.max(1, parseInt(a.start, 10) || 1), end = Math.min(lines.length, parseInt(a.end, 10) || lines.length);
      if (end < start) end = Math.min(lines.length, start + 200);
      return 'FILE ' + p + ' (lines ' + start + '-' + end + ' of ' + lines.length + ')\n' + clip(lines.slice(start - 1, end).map((l, k) => (start + k) + '| ' + l).join('\n'), LIMITS.maxObservation);
    }
    case 'search_code': {
      const q = String(a.query || '').trim();
      if (!q) return 'ERROR: query is required';
      const glob = a.glob ? String(a.glob).replace(/[^\w.\-*\/]/g, '') : '';
      const rx = glob ? new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*').replace(/\?/g, '.') + '$') : null;
      const out = [];
      for (const n of draft.list()) {
        if (rx && !rx.test(n)) continue;
        const lines = draft.read(n).split('\n');
        for (let i = 0; i < lines.length && out.length < 40; i++) if (lines[i].toLowerCase().includes(q.toLowerCase())) out.push(n + ':' + (i + 1) + ': ' + lines[i].trim().slice(0, 160));
        if (out.length >= 40) break;
      }
      return out.length ? out.join('\n') : 'No matches for "' + q + '".';
    }
    case 'inspect_project':
      return Analyzer.summary(index);
    case 'create_file': {
      const p = Security.path(a.path);
      if (draft.has(p)) return 'ERROR: ' + p + ' already exists. Use write_file or edit_file.';
      draft.write(p, Security.content(a.content, 'content'));
      return 'Created ' + p + ' (' + String(a.content).split('\n').length + ' lines).';
    }
    case 'create_files': {
      const list = Array.isArray(a.files) ? a.files.slice(0, 12) : [];
      if (!list.length) return 'ERROR: files array is required';
      const made = [], failed = [];
      for (const f of list) {
        try {
          const p = Security.path(f && f.path);
          if (draft.has(p)) { failed.push(p + ': already exists'); continue; }
          draft.write(p, Security.content(f.content, p));
          made.push(p);
        } catch (e) { failed.push(String((f && f.path) || 'file') + ': ' + e.message); }
      }
      const lines = [];
      if (made.length) lines.push('Created ' + made.length + ' file(s): ' + made.join(', '));
      if (failed.length) lines.push('Not created: ' + failed.join('; '));
      return (made.length ? lines.join('\n') : 'ERROR: no files were created. ' + failed.join('; '));
    }
    case 'write_file': {
      const p = Security.path(a.path);
      if (!draft.has(p)) return 'ERROR: ' + p + ' does not exist. Use create_file.';
      draft.write(p, Security.content(a.content, 'content'));
      return 'Wrote ' + p + ' (' + String(a.content).split('\n').length + ' lines).';
    }
    case 'edit_file': {
      const p = Security.path(a.path);
      if (!draft.has(p)) return 'ERROR: file not found: ' + p;
      const search = String(a.search == null ? '' : a.search), replace = String(a.replace == null ? '' : a.replace);
      if (!search) return 'ERROR: search text is required';
      const content = draft.read(p);
      const at = content.indexOf(search);
      if (at < 0) {
        const norm = s => s.replace(/\r\n/g, '\n');
        if (norm(content).includes(norm(search))) return executeTool('edit_file', { path: p, search: norm(search), replace }, ctx);
        return 'ERROR: search text was not found in ' + p + '. Read the file and copy the exact text.';
      }
      if (content.indexOf(search, at + 1) >= 0) return 'ERROR: search text appears more than once in ' + p + '. Include more surrounding lines to make it unique.';
      draft.write(p, content.slice(0, at) + replace + content.slice(at + search.length));
      return 'Edited ' + p + ' (replaced ' + search.split('\n').length + ' line block).';
    }
    case 'delete_file': {
      const p = Security.path(a.path);
      if (!draft.has(p)) return 'ERROR: file not found: ' + p;
      draft.remove(p);
      return 'Deleted ' + p + '.';
    }
    case 'rename_file': {
      const from = Security.path(a.path), to = Security.path(a.newPath);
      if (!draft.has(from)) return 'ERROR: file not found: ' + from;
      if (draft.has(to)) return 'ERROR: ' + to + ' already exists.';
      draft.rename(from, to);
      return 'Renamed ' + from + ' → ' + to + '.';
    }
    case 'run_checks': {
      const res = Checks.run(draft.toFiles(), { runtime: false });
      ctx.lastChecks = res;
      return Checks.report(res);
    }
    case 'run_command':
      return 'ERROR: run_command must be executed by the engine, not the file layer.';
    case 'finish':
      return 'FINISH';
    default:
      return 'ERROR: unknown tool "' + name + '". Available: ' + TOOL_DEFS.map(t => t.name).join(', ');
  }
}

/* ═══════════════════════════════════════════════════════════
   CHECKS — real static analysis, honestly reported
   ═══════════════════════════════════════════════════════════ */
const Checks = {
  jsSyntax(code) {
    let src = String(code)
      .replace(/^\s*import\s+[^;\n]*?from\s*['"][^'"]+['"]\s*;?/gm, '')
      .replace(/^\s*import\s*['"][^'"]+['"]\s*;?/gm, '')
      .replace(/\bexport\s+default\s+/g, 'const __default__ = ')
      .replace(/\bexport\s+(?=(const|let|var|function|class|async|default))/g, '')
      .replace(/\bexport\s*\{[^}]*\}\s*(from\s*['"][^'"]+['"]\s*)?;?/g, '');
    try { new Function(src); return { ok: true }; }
    catch (e) {
      if (/import statement outside a module|Unexpected token 'export'|await is only valid|Cannot use import/i.test(e.message)) return { ok: true, note: 'ESM syntax accepted' };
      return { ok: false, message: e.message };
    }
  },
  htmlStructure(code) {
    const issues = [];
    if (!/<!doctype html|<html[\s>]/i.test(code)) issues.push('Missing <!DOCTYPE html> or <html> root');
    if (!/<body[\s>]/i.test(code)) issues.push('Missing <body>');
    const opens = (code.match(/<(div|section|main|header|footer|nav|ul|ol|form|table)\b/gi) || []).length;
    const closes = (code.match(/<\/(div|section|main|header|footer|nav|ul|ol|form|table)>/gi) || []).length;
    if (closes < opens - 1) issues.push('Possible unclosed block element (' + opens + ' opened, ' + closes + ' closed)');
    return issues;
  },
  cssBalance(code) {
    const open = (code.match(/{/g) || []).length, close = (code.match(/}/g) || []).length;
    return open === close ? [] : ['Unbalanced braces in CSS (' + open + ' { vs ' + close + ' })'];
  },
  linkCheck(files, name, content) {
    const issues = [], names = new Set(files.map(f => f.name));
    const refs = [];
    content.replace(/(?:href|src)\s*=\s*["']([^"'#?]+)["']/gi, (m, u) => { refs.push(u); return m; });
    refs.forEach(u => {
      if (/^(https?:|data:|mailto:|tel:|javascript:|#|\/\/)/i.test(u)) return;
      const clean = u.replace(/^\.\//, '').replace(/^\//, '');
      if (!names.has(clean)) issues.push('References missing local file "' + clean + '"');
    });
    return issues.slice(0, 5);
  },
  importCheck(files, name, content) {
    const issues = [], names = new Set(files.map(f => f.name));
    let m; IMPORT_RE.lastIndex = 0;
    while ((m = IMPORT_RE.exec(content))) {
      const spec = m[2];
      if (!spec.startsWith('.')) continue;
      const base = name.split('/').slice(0, -1).join('/');
      const joined = (base ? base + '/' : '') + spec.replace(/^\.\//, '');
      const candidates = [joined, joined + '.js', joined + '.mjs', joined + '.ts', joined + '.jsx', joined + '/index.js'];
      if (!candidates.some(c => names.has(c))) issues.push('Import "' + spec + '" does not resolve to a project file');
    }
    return issues.slice(0, 5);
  },
  run(files, opts = {}) {
    const items = [], names = new Set();
    const push = (name, ok, message, severity, tool) => items.push({ name, ok, message: message || '', severity: severity || (ok ? 'ok' : 'error'), tool: tool || 'static' });
    if (!files.length) { push('project', false, 'The project has no files yet.', 'error', 'structure'); return { ran: true, items, total: 1, passed: 0, failed: 1, ms: 0 }; }
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    for (const f of files) {
      if (names.has(f.name)) push(f.name, false, 'Duplicate file name', 'error', 'structure');
      names.add(f.name);
      if (!f.content.trim()) { push(f.name, false, 'File is empty', 'warn', 'structure'); continue; }
      const e = ext(f.name);
      if (['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx'].includes(e)) {
        if (e === 'ts' || e === 'tsx') { push(f.name, true, 'TypeScript is not type-checked in the browser', 'info', 'static'); }
        else { const r = Checks.jsSyntax(f.content); push(f.name, r.ok, r.message || r.note || 'Parsed', r.ok ? 'ok' : 'error', 'syntax'); }
        const imps = Checks.importCheck(files, f.name, f.content);
        imps.forEach(m => push(f.name, false, m, 'error', 'imports'));
      } else if (e === 'json') {
        try { JSON.parse(f.content); push(f.name, true, 'Valid JSON', 'ok', 'JSON.parse'); }
        catch (err) { push(f.name, false, 'Invalid JSON: ' + err.message, 'error', 'JSON.parse'); }
      } else if (e === 'css') {
        const b = Checks.cssBalance(f.content); b.forEach(m => push(f.name, false, m, 'error', 'css'));
        if (!b.length) push(f.name, true, 'Balanced CSS', 'ok', 'css');
      } else if (e === 'html' || e === 'htm') {
        const issues = Checks.htmlStructure(f.content);
        issues.forEach(m => push(f.name, false, m, 'error', 'html'));
        if (!issues.length) push(f.name, true, 'Document structure looks complete', 'ok', 'html');
        Checks.linkCheck(files, f.name, f.content).forEach(m => push(f.name, false, m, 'warn', 'links'));
      } else if (e === 'md' || e === 'txt') {
        push(f.name, true, 'Documentation file', 'info', 'static');
      } else if (e === 'py') {
        push(f.name, true, 'Python syntax needs the server sandbox', 'info', 'deferred');
      } else {
        push(f.name, true, langOf(f.name) + ' file present', 'info', 'static');
      }
    }
    if (files.some(f => /\.html?$/i.test(f.name)) && !files.some(f => /(^|\/)index\.html$/i.test(f.name))) push('project', false, 'No index.html entry point', 'warn', 'structure');
    const failed = items.filter(i => i.severity === 'error' && !i.ok).length;
    const warns = items.filter(i => i.severity === 'warn' && !i.ok).length;
    return { ran: true, items, total: items.length, passed: items.filter(i => i.ok).length, failed, warnings: warns, ms: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) };
  },
  report(res) {
    const bad = res.items.filter(i => !i.ok && (i.severity === 'error' || i.severity === 'warn'));
    if (!bad.length) return 'Checks passed: ' + res.passed + '/' + res.total + ' items, no errors.';
    return 'Checks: ' + res.failed + ' error(s), ' + (res.warnings || 0) + ' warning(s).\n' + bad.slice(0, 12).map(i => '- ' + i.name + ': ' + i.message).join('\n');
  },
  async runtime(files, signal) {
    try {
      if (!GL.Viewer || !GL.Viewer.buildDoc) return { skipped: true, message: 'Preview builder unavailable' };
      if (!files.some(f => /\.html?$/i.test(f.name))) return { skipped: true, message: 'Not a web project' };
      if (files.some(f => /(?:src|href)\s*=\s*["']https?:/i.test(f.content))) return { skipped: true, message: 'Skipped: external resources detected' };
      if (signal && signal.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
      const doc = GL.Viewer.buildDoc({ files });
      return await new Promise(resolve => {
        const errors = [];
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.setAttribute('aria-hidden', 'true');
        frame.style.cssText = 'position:fixed;left:-9999px;top:0;width:800px;height:600px;border:0;visibility:hidden';
        let done = false;
        const onMsg = e => {
          if (!e.data || e.data.glasses !== 'log' || !frame.contentWindow) return;
          if (e.source !== frame.contentWindow) return;
          if (e.data.level === 'error') errors.push(String(e.data.msg).slice(0, 400));
        };
        const finish = () => {
          if (done) return; done = true;
          clearTimeout(to);
          window.removeEventListener('message', onMsg);
          if (signal) signal.removeEventListener('abort', onAbort);
          frame.remove();
          resolve({ ok: !errors.length, errors: errors.slice(0, 5), message: errors.length ? errors[0] : 'No runtime errors in the first 1.5s' });
        };
        const onAbort = () => finish();
        const to = setTimeout(finish, 1500);
        window.addEventListener('message', onMsg);
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
        frame.srcdoc = doc;
        document.body.appendChild(frame);
      });
    } catch (e) {
      return { skipped: true, message: 'Runtime check failed to start: ' + e.message };
    }
  }
};

/* ═══════════════════════════════════════════════════════════
   MEMORY — per project notes and task checkpoints
   ═══════════════════════════════════════════════════════════ */
const Memory = {
  all() { return Storage.get('codeMemory', {}) || {}; },
  get(pid) { return (pid && this.all()[pid]) || null; },
  save(pid, data) {
    if (!pid) return;
    const all = this.all();
    all[pid] = Object.assign({ updated: Date.now() }, data);
    const ids = Object.keys(all);
    if (ids.length > 40) delete all[ids.sort((a, b) => (all[a].updated || 0) - (all[b].updated || 0))[0]];
    Storage.set('codeMemory', all);
  },
  note(pid, rec) {
    if (!pid) return;
    const cur = this.get(pid) || { notes: [] };
    const notes = (cur.notes || []).concat([{ ts: Date.now(), text: clip(oneLine(rec), 300) }]).slice(-12);
    this.save(pid, Object.assign({}, cur, { notes }));
  },
  context(pid) {
    const m = this.get(pid);
    if (!m) return '';
    const parts = [];
    if (m.summary) parts.push('Previous architecture summary: ' + m.summary);
    if (m.notes && m.notes.length) parts.push('Earlier decisions:\n' + m.notes.slice(-6).map(n => '- ' + n.text).join('\n'));
    if (m.lastCheck) parts.push('Last checks: ' + m.lastCheck);
    return parts.length ? '\n\nPROJECT MEMORY:\n' + clip(parts.join('\n'), 1800) : '';
  }
};

/* ═══════════════════════════════════════════════════════════
   MODES & SETTINGS
   ═══════════════════════════════════════════════════════════ */
const Modes = {
  defs: {
    ask: { label: 'Ask', hint: 'Explains code, never edits' },
    plan: { label: 'Plan', hint: 'Builds a plan, no file changes' },
    code: { label: 'Code', hint: 'Edits files, applies after review' },
    auto: { label: 'Auto', hint: 'Multi-step: edits, tests and fixes' }
  },
  get() { const m = Storage.get('codeMode', 'code'); return this.defs[m] ? m : 'code'; },
  set(m) { if (this.defs[m]) { Storage.set('codeMode', m); document.documentElement.dataset.codeMode = m; } },
  autoApply() { return !!Storage.get('codeAutoApply', false); }
};
const Thinking = {
  defs: THINKING,
  get() { const id = Storage.get('agentThinking', 'balanced'); return THINKING[id] ? id : 'balanced'; },
  set(id) { if (THINKING[id]) { Storage.set('agentThinking', id); document.documentElement.dataset.agentThinking = id; } },
  profile(id) { return THINKING[id] || THINKING.balanced; }
};

/* ═══════════════════════════════════════════════════════════
   PROMPTS
   ═══════════════════════════════════════════════════════════ */
const SYSTEM = () => `You are GLASSES Code Engine, an autonomous software engineer working inside a browser IDE on the user's own project files.
You plan, inspect, edit and verify real files through tools. You never invent file contents you have not read.

Reply with exactly ONE JSON object and nothing else. Two shapes:
{"thought":"one short sentence","action":{"tool":"<name>","args":{...}}}
{"thought":"one short sentence","action":{"tool":"finish","args":{"summary":"one line","message":"reply for the user"}}}

Tools:
${toolPrompt}

Rules:
1. Read a file before editing it. Use edit_file for targeted changes; create_file only for new files.
2. Keep every change minimal and consistent with the existing style, language and framework.
3. After any edit run run_checks. If checks report errors, fix them and check again.
4. Never claim something passed without a tool result proving it.
5. If the task needs no code change (a question), answer with finish and put the explanation in message.
6. message must be written in the user's language, concise, and state what actually changed.
7. No markdown fences around the JSON. No extra keys.`;

function statePrompt(run, step) {
  const parts = [];
  parts.push('TASK: ' + run.task);
  parts.push('MODE: ' + run.mode + ' (' + Modes.defs[run.mode].hint + ')');
  if (run.mode === 'auto') parts.push('DEPTH: ' + run.profile.label + ' — ' + run.profile.hint + '. Use batched file creation when scaffolding related files.');
  parts.push('STEP ' + step + ' of at most ' + run.maxSteps);
  parts.push('\nPROJECT INDEX:\n' + Analyzer.summary(run.index));
  const memory = Memory.context(run.projectId);
  if (memory) parts.push(memory);
  if (run.plan.length) parts.push('\nPLAN:\n' + run.plan.map((p, i) => (i + 1) + '. ' + p).join('\n'));
  const changes = run.draft.changes();
  parts.push('\nCHANGES SO FAR: ' + (changes.length ? changes.map(c => c.path + ' (' + c.status + ')').join(', ') : 'none'));
  if (run.fileCache.size) {
    const recent = [...run.fileCache.entries()].slice(-3);
    parts.push('\nFILES YOU HAVE READ (latest):\n' + recent.map(([n, c]) => '--- ' + n + ' ---\n' + clip(c, run.profile.contextChars)).join('\n'));
  } else if (run.seedFiles.length) {
    parts.push('\nRELEVANT PROJECT FILES:\n' + run.seedFiles.map(f => '--- ' + f.name + ' ---\n' + clip(f.content, run.profile.contextChars)).join('\n'));
  }
  if (run.observations.length) parts.push('\nRECENT TOOL RESULTS:\n' + clip(run.observations.slice(-4).map(o => '[' + o.tool + '] ' + o.text).join('\n\n'), 9000));
  if (run.lastChecks) parts.push('\nLAST CHECK RESULT: ' + clip(Checks.report(run.lastChecks), 2500));
  parts.push('\nDecide the single best next action. Respond with JSON only.');
  return parts.join('\n');
}

/* ═══════════════════════════════════════════════════════════
   EXECUTION — event surface used by the UI layer
   ═══════════════════════════════════════════════════════════ */
class Run {
  constructor(opts) {
    this.task = opts.task;
    this.mode = opts.mode;
    this.agent = !!opts.agent;
    this.thinking = THINKING[opts.thinking] ? opts.thinking : 'balanced';
    this.profile = THINKING[this.thinking];
    this.projectId = opts.project ? opts.project.id : null;
    this.project = opts.project || null;
    this.isNew = !opts.project;
    this.draft = new Draft(opts.project ? opts.project.files : []);
    this.index = Analyzer.analyze(opts.project ? opts.project.files : []);
    this.seedFiles = Analyzer.retrieve(opts.project ? opts.project.files : [], opts.task, this.index, this.profile.contextFiles).map(s => s.f);
    this.maxSteps = this.mode === 'auto' ? this.profile.steps : (LIMITS.maxSteps[this.mode] || 10);
    this.plan = [];
    this.observations = [];
    this.fileCache = new Map();
    this.lastChecks = null;
    this.changes = [];
    this.model = null;
    this.step = 0;
    this.status = 'running';
    this.summary = '';
    this.message = '';
    this.error = '';
    this.cancelled = false;
    this.activity = [];
    this.applied = false;
    this.timeline = [];
    this.t0 = Date.now();
  }
}

/* ═══════════════════════════════════════════════════════════
   ORCHESTRATOR
   ═══════════════════════════════════════════════════════════ */
const Engine = {
  live: new Map(),
  enabled() { return !!(GL.Backend && GL.Backend.url && GL.Backend.ready && GL.Backend.ready('chat')); },
  modes: Modes,

  clearBlock(ctx) {
    if (!ctx || !ctx.ai) return;
    if (ctx.ai.x) delete ctx.ai.x.agent;
    try { if (ctx.view && ctx.view.refreshX) ctx.view.refreshX(); } catch (e) {}
  },

  /** Public entry point. Returns { text } or { text, files } for the chat flow, or null to fall back. */
  async run({ task, chat, ai, view, signal, mode, forceNew, agent, thinking }) {
    const project = !forceNew && chat && chat.projectId ? P.get(chat.projectId) : null;
    const runMode = agent ? 'auto' : (mode || Modes.get());
    const run = new Run({ task, project, mode: runMode, agent: !!agent, thinking: thinking || (agent ? Thinking.get() : 'balanced') });
    this.live.set(run.t0, run);
    if (GL.AgentRuntime) { try { GL.AgentRuntime.start(run, chat, ai); } catch (e) {} }
    if (this.live.size > 12) this.live.delete(this.live.keys().next().value);
    ai.x = Object.assign(ai.x || {}, { agent: this.snapshot(run) });
    const paint = this.painter(run, ai, view);
    run.paint = paint; run.view = view;
    const status = (phase, label, kind) => this.event(run, paint, view, phase, label, kind);
    try {
      this.emit(run, paint, { phase: 'analyze', label: 'Analyzing project…', activity: { key: 'analyze', label: 'Analyzing project structure', state: 'run' } });
      run.timeline.push({ phase: 'analyze', t: Date.now() - run.t0 });
      run.index = Analyzer.analyze(run.draft.toFiles());
      await this.pause(signal, 260);
      this.completeActivity(run, paint, 'analyze');

      if (run.mode === 'ask') {
        this.emit(run, paint, { phase: 'answer', label: 'Analyzing your question…' });
        const text = await this.answer(run, signal);
        run.status = 'done'; run.message = text; run.summary = 'Answered without changing files';
        this.emit(run, paint, { phase: 'done', label: 'Completed', done: true });
        return { text };
      }

      if (run.mode === 'plan') {
        this.emit(run, paint, { phase: 'plan', label: 'Planning implementation…', activity: { key: 'plan', label: 'Planning changes', state: 'run' } });
        const plan = await this.makePlan(run, signal);
        run.plan = plan;
        run.status = 'done'; run.summary = 'Plan prepared, no files changed';
        this.completeActivity(run, paint, 'plan');
        this.emit(run, paint, { phase: 'done', label: 'Completed', done: true });
        return { text: this.planText(run) };
      }

      // CODE / AUTO agent loop
      this.emit(run, paint, { phase: 'plan', label: 'Planning implementation…', activity: { key: 'plan', label: 'Planning changes', state: 'run' } });
      run.plan = await this.makePlan(run, signal);
      this.completeActivity(run, paint, 'plan');

      let repair = 0;
      let finished = false;
      while (run.step < run.maxSteps && !finished) {
        if (signal && signal.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
        run.step++;
        this.emit(run, paint, { phase: 'think', label: 'Deciding the next action…' });
        let action;
        try {
          action = await this.nextAction(run, signal);
        } catch (e) {
          if (e && e.name === 'AbortError') throw e;
          if (e.code === 404) { run.detached = true; return null; } // old backend: fall back to legacy coding path
          throw e;
        }
        const tool = action.tool, args = action.args || {};
        if (action.thought) this.emit(run, paint, { thought: oneLine(action.thought) });
        if (tool === 'finish') {
          if (run.profile.review && (run.reviews || 0) < 2 && run.draft.changes().length) {
            run.reviews = (run.reviews || 0) + 1;
            this.emit(run, paint, { phase: 'review', label: 'Reviewing the result…', activity: { key: 'review', label: 'Self-review of the result', state: 'run' } });
            let issues = [];
            try { issues = await this.review(run, signal); }
            catch (e) {
              if (e && (e.name === 'AbortError' || e.code === 404)) throw e;
              this.completeActivity(run, paint, 'review', 'Review skipped');
            }
            if (issues.length) {
              this.failActivity(run, paint, 'review', issues.length + ' issue(s) found');
              this.addObservation(run, paint, 'self-review', 'SELF-REVIEW ISSUES — address them before finishing:\n' + issues.map(i => '- ' + i).join('\n'));
              continue;
            }
            if (!run.activity.some(a => a.key === 'review' && a.state === 'done')) this.completeActivity(run, paint, 'review', 'Passed');
          }
          run.summary = clip(String(args.summary || 'Completed'), 300);
          run.message = String(args.message || '').trim();
          finished = true;
          break;
        }
        const def = TOOL_DEFS.find(t => t.name === tool);
        if (!def) {
          this.addObservation(run, paint, 'engine', 'ERROR: unknown tool "' + tool + '".');
          this.failActivity(run, paint, 'step' + run.step, 'Unknown tool');
          continue;
        }
        if (run.mode === 'code' && def.level === 'exec') {
          this.addObservation(run, paint, 'engine', 'ERROR: command execution is not allowed in CODE mode. Use run_checks.');
          this.failActivity(run, paint, 'step' + run.step);
          continue;
        }
        const result = await this.runTool(run, paint, view, tool, args, signal);
        if (String(result.text).startsWith('ERROR')) this.failActivity(run, paint, 'step' + run.step, clip(oneLine(String(result.text).replace(/^ERROR:\s*/, '')), 70));
        else this.completeActivity(run, paint, 'step' + run.step);
        this.addObservation(run, paint, tool, result.text);
        if (result.checks) run.lastChecks = result.checks;
        if (result.changes) run.changes = result.changes;
      }
      if (!finished && run.step >= run.maxSteps) {
        run.message = run.message || 'Reached the step limit before finishing. Review the changes below.';
        run.summary = run.summary || 'Stopped at the step limit';
      }

      // verification: real static checks + optional runtime check
      this.emit(run, paint, { phase: 'verify', label: 'Running checks…', activity: { key: 'verify', label: 'Running checks', state: 'run' } });
      const files = run.draft.toFiles();
      let checks = Checks.run(files);
      run.lastChecks = checks;
      let attempts = 0, prevFailed = checks.failed;
      while (checks.failed > 0 && attempts < run.profile.repairs && run.mode !== 'code' && signal && !signal.aborted) {
        attempts++;
        this.emit(run, paint, { phase: 'fix', label: 'Fixing issues…', activity: { key: 'fix' + attempts, label: 'Fixing ' + checks.failed + ' issue(s)', state: 'run' } });
        const before = checks.failed;
        await this.repair(run, checks, signal);
        checks = Checks.run(run.draft.toFiles());
        run.lastChecks = checks;
        this.completeActivity(run, paint, 'fix' + attempts, checks.failed ? 'Still ' + checks.failed + ' issue(s)' : 'Fixed');
        if (checks.failed) this.failActivity(run, paint, 'fix' + attempts, checks.failed + ' issue(s) remain');
        if (checks.failed >= before) { run.repairStalled = true; break; }
        prevFailed = checks.failed;
      }
      if (run.mode === 'auto' && files.some(f => /\.html?$/i.test(f.name))) {
        const rt = await Checks.runtime(run.draft.toFiles(), signal);
        checks.runtime = rt;
        run.lastChecks = checks;
      }
      this.completeActivity(run, paint, 'verify');
      run.changes = run.draft.changes();
      run.status = 'done';
      if (!run.message) run.message = this.defaultMessage(run, project, checks);
      run.summary = run.summary || (run.changes.length ? run.changes.length + ' file(s) changed' : 'No file changes');
      // memory
      Memory.save(run.projectId, Object.assign({}, Memory.get(run.projectId) || {}, {
        summary: clip(Analyzer.summary(run.index), 700),
        lastCheck: checks.failed ? checks.failed + ' errors' : 'passed',
        notes: ((Memory.get(run.projectId) || {}).notes || []).concat([{ ts: Date.now(), text: clip(run.task, 200) }]).slice(-12)
      }));
      this.emit(run, paint, { phase: 'done', label: 'Completed', done: true });
      return this.result(run, chat, ai);
    } catch (e) {
      if (e && e.name === 'AbortError') {
        run.status = 'cancelled';
        run.message = run.message || 'Stopped. Nothing was applied to the project.';
        this.emit(run, paint, { phase: 'cancelled', label: 'Cancelled', cancelled: true });
        return { text: run.message };
      }
      run.status = 'error';
      run.error = e.userMessage || e.message || 'The coding agent failed';
      this.emit(run, paint, { phase: 'error', label: 'Error', error: run.error });
      throw e;
    } finally {
      if (GL.AgentRuntime) { try { GL.AgentRuntime.finish(run, chat, ai); } catch (e) {} }
    }
  },

  async pause(signal, ms) { await new Promise(r => setTimeout(r, ms)); if (signal && signal.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' }); },

  /** AI answers a question about the code: no tools except the files already retrieved. */
  async answer(run, signal) {
    const content = ['QUESTION: ' + run.task, 'PROJECT INDEX:\n' + Analyzer.summary(run.index)];
    if (run.seedFiles.length) content.push('RELEVANT FILES:\n' + run.seedFiles.map(f => '--- ' + f.name + ' ---\n' + clip(f.content, LIMITS.maxPromptFileChars)).join('\n'));
    content.push('Answer in the user\'s language, specifically and concretely. If you need a file that is not shown, say which file and what you need from it.');
    const j = await agentPost({ system: 'You are GLASSES Code Engine in ASK mode. Answer questions about the given code precisely. Never claim to have edited files. Do not use markdown fences unless quoting code.', messages: [{ role: 'user', content: content.join('\n\n') }], role: 'smart', temperature: 0.3, max_tokens: 2200 }, signal);
    run.model = j.model; return String(j.text || '').trim();
  },

  async makePlan(run, signal) {
    if (run.mode === 'ask') return [];
    const content = ['TASK: ' + run.task, 'PROJECT INDEX:\n' + Analyzer.summary(run.index)];
    if (run.seedFiles.length) content.push('RELEVANT FILES:\n' + run.seedFiles.map(f => '--- ' + f.name + ' ---\n' + clip(f.content, 4000)).join('\n'));
    content.push('Write a short implementation plan as 3-6 ordered steps, each one concrete action with file names. Reply with JSON only: {"plan":["step","step"],"approach":"one sentence"}');
    let j;
    try {
      j = await agentPost({ system: 'You are GLASSES Code Engine planning a change. Be concrete and concise. JSON only.', messages: [{ role: 'user', content: content.join('\n\n') }], role: 'smart', temperature: 0.3, max_tokens: 900, json: true }, signal);
    } catch (e) { if (e && e.name === 'AbortError') throw e; return []; }
    run.model = run.model || j.model;
    const parsed = parseJson(j.text);
    if (parsed && Array.isArray(parsed.plan)) return parsed.plan.slice(0, 6).map(s => clip(oneLine(s), 160));
    return [];
  },

  async nextAction(run, signal) {
    const content = statePrompt(run, run.step);
    const j = await agentPost({ system: SYSTEM(), messages: [{ role: 'user', content }], role: 'code', temperature: run.profile.temp, max_tokens: 6000, json: true }, run.signalRef || signal);
    run.model = run.model || j.model;
    let action = normalizeAction(parseJson(j.text));
    if (!action) {
      const bad = clip(String(j.text || '').trim(), 900);
      const correction = content + '\n\nYour previous reply was not a usable JSON action' + (bad ? '. It ended with:\n' + bad : '') +
        '\n\nReturn exactly one JSON object now: {"thought":"short","action":{"tool":"<tool name>","args":{...}}}. ' +
        'Keep this action small. If a file is large, create or edit only part of it in this step; do not return a file longer than about 12000 characters.';
      const retry = await agentPost({ system: SYSTEM(), messages: [{ role: 'user', content: correction }], role: 'code', temperature: 0.1, max_tokens: 6000, json: true }, signal);
      action = normalizeAction(parseJson(retry.text));
      if (!action) {
        const small = 'Choose exactly one next action for this task and return JSON only.\nTASK: ' + clip(run.task, 1200) +
          '\nMODE: ' + run.mode + '\nFILES: ' + run.draft.list().slice(0, 40).join(', ') +
          '\nReturn a small valid action. Valid tools: ' + TOOL_DEFS.map(t => t.name).join(', ') + '. If you cannot continue, use finish with an honest message.';
        const last = await agentPost({ system: SYSTEM(), messages: [{ role: 'user', content: small }], role: 'code', temperature: 0.1, max_tokens: 2200, json: true }, signal);
        action = normalizeAction(parseJson(last.text));
      }
      if (!action) throw Object.assign(new Error('The model did not return a valid action'), { userMessage: 'The model did not return a usable action after three attempts. This step was not applied. Review the current draft, try a shorter request, or switch the backend model.' });
    }
    return action;
  },

  async runTool(run, paint, view, tool, args, signal) {
    if (tool === 'run_command') {
      const kind = String(args.kind || 'js').toLowerCase();
      if (!GL.Backend.caps || !GL.Backend.caps.exec) return { text: 'ERROR: the backend sandbox is disabled (ENABLE_SANDBOX_EXEC). Use run_checks instead.' };
      if (!['js', 'python'].includes(kind)) return { text: 'ERROR: only kind "js" or "python" is supported.' };
      const files = run.draft.toFiles().filter(f => kind === 'js' ? /\.(m?js|cjs)$/i.test(f.name) : /\.py$/i.test(f.name));
      if (!files.length) return { text: 'No ' + (kind === 'js' ? 'JavaScript' : 'Python') + ' files to check.' };
      this.emit(run, paint, { phase: 'test', label: 'Running sandbox checks…', activity: { key: 'cmd' + run.step, label: 'Sandbox check (' + kind + ')', state: 'run' } });
      let j;
      try { j = await GL.CodeEngine.exec({ files: files.slice(0, 12), checks: [kind] }, signal); }
      catch (e) { return { text: 'ERROR: ' + (e.userMessage || e.message) }; }
      const bad = (j.results || []).filter(r => !r.ok && !r.skipped);
      return { text: (j.results || []).map(r => (r.ok ? 'OK ' : 'FAIL ') + r.file + (r.output ? ': ' + clip(r.output, 600) : '')).join('\n') || 'No results', checks: null };
    }
    try {
      if (tool === 'read_file') {
        this.emit(run, paint, { phase: 'read', label: 'Reading ' + (args.path || 'file') + '…', activity: { key: 'step' + run.step, label: 'Reading ' + (args.path || 'file'), state: 'run' } });
      } else if (tool === 'create_files') {
        this.emit(run, paint, { phase: 'write', label: 'Creating files…', activity: { key: 'step' + run.step, label: 'Creating ' + ((args.files && args.files.length) || 0) + ' files', state: 'run' } });
      } else if (['create_file', 'write_file', 'edit_file', 'delete_file', 'rename_file'].includes(tool)) {
        this.emit(run, paint, { phase: 'write', label: (tool === 'create_file' ? 'Creating ' : tool === 'edit_file' ? 'Editing ' : tool === 'delete_file' ? 'Deleting ' : tool === 'rename_file' ? 'Renaming ' : 'Updating ') + (args.path || args.newPath || 'file') + '…', activity: { key: 'step' + run.step, label: (tool === 'create_file' ? 'Creating ' : tool === 'edit_file' ? 'Editing ' : tool === 'delete_file' ? 'Deleting ' : tool === 'rename_file' ? 'Renaming ' : 'Updating ') + (args.path || args.newPath || 'file'), state: 'run' } });
      } else if (tool === 'run_checks') {
        this.emit(run, paint, { phase: 'test', label: 'Running checks…', activity: { key: 'step' + run.step, label: 'Running checks', state: 'run' } });
      } else if (tool === 'inspect_project') {
        this.emit(run, paint, { phase: 'analyze', label: 'Inspecting the project…', activity: { key: 'step' + run.step, label: 'Inspecting project structure', state: 'run' } });
      } else if (tool === 'search_code') {
        this.emit(run, paint, { phase: 'read', label: 'Searching the code…', activity: { key: 'step' + run.step, label: 'Searching "' + clip(String(args.query || ''), 40) + '"', state: 'run' } });
      } else if (tool === 'list_files') {
        this.emit(run, paint, { phase: 'read', label: 'Exploring file structure…', activity: { key: 'step' + run.step, label: 'Listing files', state: 'run' } });
      }
      const toolCtx = { draft: run.draft, index: run.index };
      const text = executeTool(tool, args, toolCtx);
      if (text === 'FINISH') return { text: 'Use the finish tool with summary and message.' };
      if (tool === 'read_file' && !text.startsWith('ERROR')) {
        try { const p = Security.path(args.path); run.fileCache.set(p, run.draft.read(p)); } catch (e) {}
      }
      const checks = tool === 'run_checks' ? toolCtx.lastChecks : null;
      const changes = ['create_file', 'write_file', 'edit_file', 'delete_file', 'rename_file'].includes(tool) ? run.draft.changes() : null;
      return { text, checks, changes };
    } catch (e) {
      return { text: 'ERROR: ' + (e.message || 'tool failed') };
    }
  },

  /** Strict critique of the produced result before finish. Only enabled in Deep depth. */
  async review(run, signal) {
    const changed = run.draft.changes().map(c => c.path).slice(0, 8);
    const blocks = changed.map(n => '--- ' + n + ' ---\n' + clip(run.draft.read(n), 2600));
    const content = [
      'TASK: ' + run.task,
      'PLAN:\n' + (run.plan.length ? run.plan.map((p, i) => (i + 1) + '. ' + p).join('\n') : 'none'),
      'CHANGED FILES: ' + (changed.length ? changed.join(', ') : 'none'),
      blocks.join('\n\n'),
      'Review the result against the task. Report only concrete, real problems that would make it incomplete, broken or inconsistent with the task. Do not invent issues and do not ask for style preferences. If it is complete, return an empty list.',
      'Respond with JSON only: {"issues":["..."]}'
    ].join('\n\n');
    const j = await agentPost({ system: 'You are a strict senior code reviewer. JSON only, no markdown.', messages: [{ role: 'user', content }], role: 'smart', temperature: 0.1, max_tokens: 800, json: true }, signal);
    const parsed = parseJson(j.text);
    const list = parsed && Array.isArray(parsed.issues) ? parsed.issues : [];
    return list.map(x => clip(oneLine(String(x)), 240)).filter(Boolean).slice(0, 6);
  },

  async repair(run, checks, signal) {
    const errors = checks.items.filter(i => !i.ok && i.severity === 'error').slice(0, 10).map(i => i.name + ': ' + i.message);
    const attempts = (run.repairAttempts || []).slice(-4);
    const content = ['TASK: ' + run.task, 'The checks found real errors. Read the affected file, fix the exact cause, then run_checks again.',
      'ERRORS:\n' + errors.join('\n'),
      attempts.length ? 'FAILED ATTEMPTS — do not repeat them:\n' + attempts.map(a => '- ' + a).join('\n') : '',
      'FILES:\n' + run.draft.list().map(n => n + ' (' + run.draft.read(n).split('\n').length + ' lines)').join('\n')].filter(Boolean);
    const relevant = Analyzer.retrieve(run.draft.toFiles(), errors.join(' '), run.index, 4);
    content.push(relevant.map(s => '--- ' + s.f.name + ' ---\n' + clip(s.f.content, 5000)).join('\n'));
    content.push('Respond with one JSON action.');
    let j;
    try { j = await agentPost({ system: SYSTEM(), messages: [{ role: 'user', content: content.join('\n\n') }], role: 'code', temperature: 0.2, max_tokens: 6000, json: true }, signal); }
    catch (e) { if (e && e.name === 'AbortError') throw e; return; }
    const action = normalizeAction(parseJson(j.text));
    if (!action || action.tool === 'finish') return;
    const tool = action.tool, args = action.args || {};
    if (['edit_file', 'write_file', 'create_file', 'delete_file', 'rename_file'].includes(tool)) {
      const res = await this.runTool(run, run.paint, null, tool, args, signal);
      if (String(res.text).startsWith('ERROR')) this.failActivity(run, run.paint, 'step' + run.step, clip(oneLine(String(res.text).replace(/^ERROR:\s*/, '')), 70));
      else this.completeActivity(run, run.paint, 'step' + run.step);
      this.addObservation(run, run.paint, tool, res.text);
      run.repairAttempts = (run.repairAttempts || []).concat([tool + ' ' + (args.path || '') + ' → ' + oneLine(res.text).slice(0, 120)]);
      if (String(res.text).startsWith('ERROR')) run.repairStalled = true;
    }
  },

  /** Applies a stored snapshot (after reload) or a live run. */
  applySnapshot(ag, chat) {
    const live = this.live.get(ag.id);
    if (live) { const p = this.apply(live, chat); if (p) { ag.applied = true; ag.projectId = p.id; } return p; }
    const files = ag.pending && Array.isArray(ag.pending.files) ? ag.pending.files : null;
    if (!files || !files.length) throw new Error('This draft is no longer available. Ask the agent to continue and it will re-check the project.');
    let proj = ag.projectId ? P.get(ag.projectId) : null;
    if (proj) {
      if (ag.pending.base != null && proj.version !== ag.pending.base) throw new Error('The project changed after this run. Ask the agent to redo the change against the current files.');
      P.update(proj, files, ag.summary || 'Code Engine change');
    } else {
      proj = P.create({ name: slugify(ag.title || 'project'), title: ag.title || 'Project', desc: ag.summary || 'Built by GLASSES Code Engine', kind: 'web', template: 'agent', files });
      if (chat) chat.projectId = proj.id;
    }
    ag.applied = true; ag.projectId = proj.id; ag.pending = null;
    document.dispatchEvent(new CustomEvent('glasses:project', { detail: proj.id }));
    return proj;
  },

  /** Applies the draft to the real project (creating or versioning it). */
  apply(run, chat) {
    if (!run || !run.draft) return null;
    const files = run.draft.toFiles();
    if (!files.length) return null;
    let proj = run.projectId ? P.get(run.projectId) : null;
    if (proj) P.update(proj, files, run.summary || 'Code Engine change');
    else {
      const title = this.titleFor(run.task);
      proj = P.create({ name: slugify(title), title, desc: run.summary || 'Built by GLASSES Code Engine', kind: 'web', template: 'agent', files });
      if (chat) chat.projectId = proj.id;
      run.projectId = proj.id; run.project = proj; run.isNew = false;
    }
    run.applied = true;
    document.dispatchEvent(new CustomEvent('glasses:project', { detail: proj.id }));
    return proj;
  },

  titleFor(task) { const t = oneLine(task).replace(/^(створи|зроби|напиши|згенеруй|create|build|make|write)\s+/i, ''); return (t || 'Project').slice(0, 48); },

  result(run, chat, ai) {
    const text = run.message || this.defaultMessage(run, run.project, run.lastChecks);
    ai.x = Object.assign(ai.x || {}, { agent: this.snapshot(run) });
    const out = { text };
    const files = run.draft.toFiles();
    if (files.length && (run.mode === 'code' || run.mode === 'auto')) {
      if (run.mode === 'auto' && Modes.autoApply() && (run.lastChecks ? run.lastChecks.failed === 0 : true)) {
        const proj = this.apply(run, chat);
        if (proj) { ai.x.agent.applied = true; ai.x.project = { id: proj.id, version: proj.version, base: run.isNew ? null : proj.version - 1, prev: null }; }
      }
    }
    ai.x.agent = this.snapshot(run);
    return out;
  },

  defaultMessage(run, project, checks) {
    const n = run.changes.length;
    const lang = /[а-яіїєґ]/i.test(run.task) ? 'ua' : 'en';
    const t = checks ? 'Checks: ' + (checks.failed ? checks.failed + ' error(s) need attention.' : 'all passed.') : '';
    if (!n) return lang === 'ua' ? 'Змін у файлах не знадобилося. ' + t : 'No file changes were needed. ' + t;
    const files = run.changes.map(c => '- `' + c.path + '` — ' + c.status).join('\n');
    return lang === 'ua'
      ? 'Готово: ' + n + ' файл(ів) змінено.\n\n' + files + '\n\n' + t + (run.applied ? '' : '\n\nПерегляньте diff нижче і натисніть **Apply changes**, щоб застосувати.')
      : 'Done: ' + n + ' file(s) changed.\n\n' + files + '\n\n' + t + (run.applied ? '' : '\n\nReview the diff below and press **Apply changes**.');
  },

  planText(run) {
    const ua = /[а-яіїєґ]/i.test(run.task);
    if (!run.plan.length) return ua ? 'План не вдалося скласти — backend повернув неочікувану відповідь.' : 'The plan could not be produced — the backend returned an unexpected reply.';
    return (ua ? 'План роботи (файли не змінено):' : 'Implementation plan (no files changed):') + '\n\n' + run.plan.map((p, i) => (i + 1) + '. ' + p).join('\n');
  },

  /* ── UI bridge ── */
  snapshot(run) {
    const changes = run.changes.length ? run.changes : (run.draft ? run.draft.changes() : []);
    let pending = null;
    if (changes.length && !run.applied) {
      const files = run.draft.toFiles();
      const size = files.reduce((n, f) => n + f.content.length, 0);
      if (size <= 150000) pending = { files, base: run.project ? run.project.version : null };
    }
    return {
      id: run.t0, mode: run.mode, agent: run.agent, thinking: run.thinking, status: run.status, phase: run.phase || '', label: run.label || '',
      model: run.model, plan: run.plan, activity: run.activity.filter(a => a.state !== 'note').slice(-30),
      changes: changes.map(c => ({ path: c.path, status: c.status, add: c.diff.add, del: c.diff.del, hunks: c.diff.hunks.map(h => ({ header: h.header, lines: h.lines.map(l => [l.t, l.s.slice(0, 400)]) })), truncated: c.diff.truncated })),
      tests: run.lastChecks ? { ran: true, failed: run.lastChecks.failed || 0, warnings: run.lastChecks.warnings || 0, passed: run.lastChecks.passed || 0, total: run.lastChecks.total || 0, items: run.lastChecks.items.filter(i => !i.ok).slice(0, 8), runtime: run.lastChecks.runtime || null } : null,
      summary: run.summary, message: run.message, error: run.error, applied: run.applied, steps: run.step, maxSteps: run.maxSteps,
      projectId: run.projectId, pending, title: this.titleFor(run.task), task: clip(run.task, 300),
      timeline: run.timeline
    };
  },
  painter(run, ai, view) {
    let pending = false, last = 0;
    return () => {
      const now = Date.now();
      const doPaint = () => {
        pending = false; last = Date.now();
        if (run.detached) return;
        ai.x = Object.assign(ai.x || {}, { agent: Engine.snapshot(run) });
        if (view) { try { view.refreshX(); } catch (e) {} }
      };
      if (now - last > 140) doPaint();
      else if (!pending) { pending = true; setTimeout(doPaint, 160); }
    };
  },
  emit(run, paint, ev) {
    if (ev.phase) run.phase = ev.phase;
    if (ev.label) { run.label = ev.label; if (run.view && run.view.setThink) run.view.setThink(ev.label); }
    if (ev.thought) { run.activity.push({ key: 'th' + Date.now(), label: ev.thought, state: 'note' }); }
    if (ev.activity) {
      const a = ev.activity;
      const cur = run.activity.find(x => x.key === a.key);
      if (cur) Object.assign(cur, a); else run.activity.push(Object.assign({ ts: Date.now() }, a));
    }
    if (ev.done || ev.error || ev.cancelled) {
      run.label = '';
      run.activity.forEach(a => { if (a.state === 'run') a.state = ev.error ? 'error' : 'done'; });
    }
    paint();
  },
  event(run, paint, view, phase, label, kind) { run.view = view; this.emit(run, paint, { phase, label }); },
  completeActivity(run, paint, key, detail) {
    const a = run.activity.find(x => x.key === key);
    if (a) { a.state = 'done'; if (detail) a.detail = clip(oneLine(detail), 90); }
    paint();
  },
  failActivity(run, paint, key, detail) {
    const a = run.activity.find(x => x.key === key);
    if (a) { a.state = 'error'; if (detail) a.detail = clip(oneLine(detail), 90); }
    paint();
  },
  addObservation(run, paint, tool, text) {
    run.observations.push({ tool, text: clip(text, LIMITS.maxObservation), ts: Date.now() });
    if (run.observations.length > 24) run.observations.shift();
    paint();
  },

  /** Restricted sandbox call, only used when the backend advertises exec. */
  async exec(body, signal) {
    const base = GL.Backend && GL.Backend.url;
    if (!base) throw new Error('No backend');
    const r = await fetch(base + '/api/exec', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
    if (!r.ok) { let m = 'Sandbox error (' + r.status + ')'; try { const j = await r.json(); if (j.error) m = j.error; } catch (e) {} throw Object.assign(new Error(m), { userMessage: m }); }
    return r.json();
  }
};

function firstJsonObject(text) {
  const s = String(text || '');
  for (let start = s.indexOf('{'); start >= 0; start = s.indexOf('{', start + 1)) {
    let depth = 0, quote = false, escape = false;
    for (let i = start; i < s.length; i++) {
      const c = s[i];
      if (quote) {
        if (escape) escape = false;
        else if (c === '\\') escape = true;
        else if (c === '"') quote = false;
        continue;
      }
      if (c === '"') { quote = true; continue; }
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) return s.slice(start, i + 1);
      }
    }
  }
  return '';
}
function parseJson(text) {
  const s = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try { return JSON.parse(s); } catch (e) {}
  for (let start = s.indexOf('{'), n = 0; start >= 0 && n < 40; start = s.indexOf('{', start + 1), n++) {
    const one = firstJsonObject(s.slice(start));
    if (one) { try { return JSON.parse(one); } catch (e) {} }
  }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) {} }
  return null;
}
const TOOL_NAMES = new Set(TOOL_DEFS.map(t => t.name));
const TOOL_ALIASES = {
  createfile: 'create_file', createfiles: 'create_files', writefile: 'write_file', editfile: 'edit_file',
  deletefile: 'delete_file', renamefile: 'rename_file', readfile: 'read_file', listfiles: 'list_files',
  searchcode: 'search_code', inspectproject: 'inspect_project', runchecks: 'run_checks', runcommand: 'run_command'
};
function normalizeAction(parsed, depth = 0) {
  if (!parsed || typeof parsed !== 'object' || depth > 3) return null;
  if (parsed.response && typeof parsed.response === 'object') { const inner = normalizeAction(parsed.response, depth + 1); if (inner) return inner; }
  if (parsed.result && typeof parsed.result === 'object') { const inner = normalizeAction(parsed.result, depth + 1); if (inner) return inner; }
  if (parsed.data && typeof parsed.data === 'object') { const inner = normalizeAction(parsed.data, depth + 1); if (inner) return inner; }
  let a = parsed.action, thought = parsed.thought || parsed.reasoning || '';
  if (typeof a === 'string' && /^\s*\{/.test(a)) { try { a = JSON.parse(a); } catch (e) {} }
  if (a && typeof a === 'object' && a.function && typeof a.function === 'object') a = a.function;
  if (parsed.function && typeof parsed.function === 'object') a = parsed.function;
  if (a && typeof a === 'object' && a.action && typeof a.action === 'string') {
    const args = a.args || a.arguments || a.parameters || a.input || {};
    a = { tool: a.action, args };
  }
  if (!a || typeof a !== 'object') {
    const name = typeof parsed.tool === 'string' ? parsed.tool : (typeof parsed.name === 'string' ? parsed.name : '');
    if (name) a = { tool: name, args: parsed.args || parsed.arguments || parsed.parameters || parsed.input || {} };
    else if (typeof parsed.action === 'string') a = { tool: parsed.action, args: parsed.args || parsed.arguments || parsed.parameters || {} };
    else return null;
  }
  let tool = a.tool || a.name || a.type || a.action;
  if (typeof tool !== 'string') return null;
  tool = tool.trim().replace(/^functions?\./i, '');
  const key = tool.toLowerCase().replace(/[\s-]+/g, '_');
  if (!TOOL_NAMES.has(key)) tool = TOOL_ALIASES[key.replace(/_/g, '')] || TOOL_ALIASES[key] || tool;
  else tool = key;
  if (!TOOL_NAMES.has(tool)) return null;
  let args = a.args || a.arguments || a.parameters || a.input || a.body || {};
  if (typeof args === 'string') { try { args = JSON.parse(args); } catch (e) { args = {}; } }
  if (!args || typeof args !== 'object' || Array.isArray(args)) args = {};
  return { tool, args, thought: typeof thought === 'string' ? thought : '' };
}
function slugify(s) { return String(s || 'project').toLowerCase().replace(/[^\w\u0400-\u04FF]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'project'; }

/* Chat integration: the coding router calls this before the legacy single-shot code path. */
GL.hooks.codeAgent = async (ctx, text, opts = {}) => {
  if (!Engine.enabled()) return null;
  try {
    const out = await Engine.run({ task: text, chat: ctx.chat, ai: ctx.ai, view: ctx.view, signal: ctx.signal, forceNew: !!opts.wantsCreate, agent: !!opts.agent, thinking: opts.agent ? Thinking.get() : 'balanced' });
    if (!out) { Engine.clearBlock(ctx); return null; }
    return out;
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    if (e && e.code === 404) { Engine.clearBlock(ctx); return null; }
    throw e;
  }
};

Engine.thinking = Thinking;
GL.CodeEngine = Engine;
GL.CodeAnalyzer = Analyzer;
GL.CodeChecks = Checks;
})();
