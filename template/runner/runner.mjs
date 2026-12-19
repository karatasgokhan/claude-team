#!/usr/bin/env node
// Team runner: watches the handoff files and opens the next role's Claude Code session inside tmux.
// It never calls a model itself and has no dependencies. State: docs/team/runner/state.json.
//
//   node docs/team/runner/runner.mjs background          starts inside tmux (the terminal window can be closed)
//   node docs/team/runner/runner.mjs start [--dry]       runs the loop here (--dry: show what would open, then exit)
//   node docs/team/runner/runner.mjs status              sessions and waiting handoffs
//   node docs/team/runner/runner.mjs ledger              tokens per round and role
//   node docs/team/runner/runner.mjs retry <handoff>     re-queues an unfinished or corrected handoff
//   node docs/team/runner/runner.mjs advisor "topic"     calls the Chief Advisor (writes an owner → advisor handoff)
//   node docs/team/runner/runner.mjs hold [all|<model>]  no new sessions on that model; roles with a fallback use it
//   node docs/team/runner/runner.mjs resume              lifts holds and usage-limit waits
//   node docs/team/runner/runner.mjs ack [handoff ...]   marks handoffs addressed to you as read and archives them
//   node docs/team/runner/runner.mjs autostart [off]     starts the runner at login (macOS LaunchAgent)
//   node docs/team/runner/runner.mjs hook-stop           (Stop hook; not called by hand)
//   node docs/team/runner/runner.mjs hook-failure        (StopFailure hook: usage limit, API error)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)); // docs/team/runner
const TEAM = path.dirname(HERE);
const REPO = path.resolve(TEAM, '..', '..');
const HANDOFFS = path.join(TEAM, 'handoffs');
const ARCHIVE = path.join(TEAM, 'archive');
const STATE = path.join(HERE, 'state.json');
const EVENTS = path.join(HERE, 'events');
const SESSIONS = path.join(HERE, 'sessions');
const LEDGER = path.join(HERE, 'ledger.csv');
const PIDFILE = path.join(HERE, 'runner.pid');
const LEDGER_HEAD = 'date,round,role,model,session,handoffs,minutes,input,output,cache_write,cache_read\n';
const TICK_MS = 5000;
const SETTLE_MS = 5000; // a handoff file must be this old before it is read
const FOREVER = 8.64e15; // a hold set by the owner: stays until `resume`

const cfg = JSON.parse(fs.readFileSync(path.join(TEAM, 'team.json'), 'utf8'));
const TMUX = cfg.tmux_command || (fs.existsSync('/opt/homebrew/bin/tmux') ? '/opt/homebrew/bin/tmux' : 'tmux');
const CLAUDE = cfg.claude_command || 'claude';
const now = () => Date.now();
const today = () => new Date().toLocaleDateString('sv'); // YYYY-MM-DD, local time
const clock = (ms) => new Date(ms).toLocaleTimeString();
const log = (msg) => console.log(`[${clock(now())}] ${msg}`);
// Single-quoted for POSIX shells: nothing inside is expanded.
const sq = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;
const MODELS = [...new Set(Object.values(cfg.roles).flatMap((r) => [r.model, r.fallback_model]).filter(Boolean))];
const roleName = (key) => (cfg.roles[key] ? cfg.roles[key].name : key);
// A model reserved for some roles (team.json "model_restrictions", e.g. the most expensive model only for the PL).
const modelAllowed = (role, model) => !(cfg.model_restrictions || {})[model] || cfg.model_restrictions[model].includes(role);

function notify(msg) {
  log(`NOTICE: ${msg}`);
  if (process.platform !== 'darwin') return;
  try {
    const text = msg.replace(/["\\]/g, ' ');
    execFileSync('osascript', ['-e', `display notification "${text}" with title "Team runner" sound name "Glass"`],
      { stdio: 'ignore' });
  } catch {
    /* notification is best-effort */
  }
}

// ---------- state ----------

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE, 'utf8'));
    return { handoffs: s.handoffs || {}, sessions: s.sessions || {}, warnings: s.warnings || {}, limits: s.limits || {} };
  } catch {
    return { handoffs: {}, sessions: {}, warnings: {}, limits: {} };
  }
}

function saveState(state) {
  const tmp = `${STATE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, STATE);
}

// ---------- handoff headers ----------

// Front matter between the first two "---" lines: `key: value`, lists as `[a, b]`.
function parseHeader(file) {
  const text = fs.readFileSync(path.join(HANDOFFS, file), 'utf8');
  const m = text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const head = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.replace(/\s+#.*$/, '').match(/^\s*([a-z_]+)\s*:\s*(.*?)\s*$/);
    if (!kv) continue;
    let value = kv[2];
    if (/^\[.*\]$/.test(value)) value = value.slice(1, -1).split(',').map((v) => v.trim()).filter(Boolean);
    head[kv[1]] = value;
  }
  return head;
}

function validate(head) {
  if (!head) return 'no header (the first line of the file must be ---)';
  const known = Object.keys(cfg.roles);
  if (!head.from || ![...known, 'advisor', 'owner'].includes(head.from)) return `invalid from: ${head.from}`;
  if (!head.to || ![...known, 'owner'].includes(head.to)) return `invalid to: ${head.to}`;
  // Header values reach a shell script and tmux: allow only plain identifiers.
  if (!head.round || !/^[A-Za-z0-9_]{1,40}$/.test(head.round)) return `invalid round (letters, digits, _ only; 40 at most): ${head.round}`;
  for (const r of Array.isArray(head.wait_for) ? head.wait_for : []) if (!known.includes(r)) return `invalid wait_for: ${r}`;
  if (head.model && !MODELS.includes(head.model)) return `invalid model: ${head.model} (allowed: ${MODELS.join(', ')})`;
  return null;
}

function intake(state) {
  for (const file of fs.readdirSync(HANDOFFS).filter((f) => f.endsWith('.md')).sort()) {
    const mtime = fs.statSync(path.join(HANDOFFS, file)).mtimeMs;
    const known = state.handoffs[file];
    // A finished handoff is archived; the same name back in handoffs/ is a new handoff that reused the name.
    if (known && !(['done', 'read'].includes(known.status) && mtime > (known.seen || 0))) continue;
    if (now() - mtime < SETTLE_MS) continue;
    if (known) log(`${file} was rewritten; taken as a new handoff`);
    const head = parseHeader(file);
    const problem = validate(head);
    if (problem) {
      state.handoffs[file] = { status: 'skipped', reason: problem };
      notify(`${file} skipped: ${problem}`);
      continue;
    }
    state.handoffs[file] = {
      status: 'waiting',
      from: head.from,
      to: head.to,
      round: head.round,
      waitFor: Array.isArray(head.wait_for) ? head.wait_for : [],
      devParallel: head.parallel_with_dev === 'true',
      chrome: head.chrome === 'true',
      model: head.model && modelAllowed(head.to, head.model) ? head.model : null,
      batch: head.batch === 'true',
      seen: now(),
    };
    log(`new handoff: ${file} (${head.from} → ${head.to}, ${head.round})`);
    if (head.model && !modelAllowed(head.to, head.model)) {
      log(`${file}: ${head.model} is reserved for ${cfg.model_restrictions[head.model].map(roleName).join(', ')}; ${roleName(head.to)} opens on its own model`);
    }
  }
}

// ---------- tmux ----------

function tmux(...args) {
  return execFileSync(TMUX, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function liveWindows() {
  try {
    return new Set(tmux('list-windows', '-t', cfg.tmux_session, '-F', '#{window_id}').split('\n').filter(Boolean));
  } catch {
    return new Set();
  }
}

function hasTmuxSession() {
  try {
    tmux('has-session', '-t', cfg.tmux_session);
    return true;
  } catch {
    return false;
  }
}

function ensureTmuxSession() {
  if (!hasTmuxSession()) tmux('new-session', '-d', '-s', cfg.tmux_session, '-n', 'idle', '-c', REPO);
}

// ---------- scheduling ----------

// A session waiting for a usage limit still holds its role (and the system, for the developer).
const running = (state) => Object.entries(state.sessions).filter(([, s]) => ['running', 'limit'].includes(s.status));

function startedToday(state) {
  const d = today();
  return Object.values(state.sessions).filter((s) => new Date(s.started).toLocaleDateString('sv') === d).length;
}

function overDailyCap(state) {
  return cfg.daily_session_cap > 0 && startedToday(state) >= cfg.daily_session_cap;
}

// Waiting handoffs to the same role in the same round open one session together.
function groups(state) {
  const map = new Map();
  for (const [file, h] of Object.entries(state.handoffs)) {
    if (h.status !== 'waiting') continue;
    const key = `${h.to}|${h.round}`;
    if (!map.has(key)) map.set(key, { to: h.to, round: h.round, files: [] });
    map.get(key).files.push(file);
  }
  return [...map.values()].sort((a, b) =>
    Math.min(...a.files.map((f) => state.handoffs[f].seen)) - Math.min(...b.files.map((f) => state.handoffs[f].seen)));
}

// A handoff may ask for another model (`model:` in its header); otherwise the role's model from team.json.
// A role with a fallback ("fallback_model") opens on it while its own model is held or at its usage limit.
function groupModel(state, group) {
  const role = cfg.roles[group.to];
  const asked = group.files.map((f) => state.handoffs[f].model).filter((m) => m && modelAllowed(group.to, m));
  const model = asked.length ? asked[0] : role.model;
  if (role.fallback_model && activeLimit(state, model) && !activeLimit(state, role.fallback_model)) return role.fallback_model;
  return model;
}

// A usage limit pauses new sessions on that model (or on every model) until its reset.
function activeLimit(state, model) {
  for (const [key, until] of Object.entries(state.limits || {})) {
    if (until > now() && (key === '*' || key === model)) return until;
  }
  return 0;
}

// Why this group cannot start yet (null: it can). `code` lets the caller decide which waits deserve a notification.
function blocked(state, group) {
  const items = group.files.map((f) => state.handoffs[f]);
  const wait = (text, code) => ({ text, code });
  // Non-blocking answers wait for the role's next real session instead of opening one of their own.
  if (items.every((h) => h.batch)) return wait(`batch handoff: opens together with the next handoff to ${roleName(group.to)}`);
  // Hard stop: no development sprint past the release goal's limit until the owner updates it (RELEASE_GOAL).
  const sprintNo = String(group.round).match(/^SPRINT_(\d+)/);
  if (group.to === 'dev' && cfg.last_sprint && sprintNo && Number(sprintNo[1]) > cfg.last_sprint) {
    return wait(`last sprint limit (${cfg.last_sprint}): the Developer does not open for ${group.round}; the release goal must be updated`, 'last_sprint');
  }
  const from = new Set(items.map((h) => h.from));
  const waitFor = [...new Set(items.flatMap((h) => h.waitFor))].filter((r) => !from.has(r));
  if (waitFor.length) return wait(`waiting for a handoff from ${waitFor.map(roleName).join(', ')}`);
  const live = running(state);
  if (live.some(([, s]) => s.role === group.to)) return wait(`${roleName(group.to)} is already running`);
  const clash = cfg.conflicts_with_dev || [];
  const groupParallel = items.every((h) => h.devParallel);
  if (group.to === 'dev') {
    const other = live.find(([, s]) => clash.includes(s.role) && !s.devParallel);
    if (other) return wait(`the Developer does not open while ${roleName(other[1].role)} is running`);
  } else if (clash.includes(group.to) && !groupParallel && live.some(([, s]) => s.role === 'dev')) {
    return wait('the Developer is running');
  }
  const wantsChrome = cfg.roles[group.to].chrome || items.some((h) => h.chrome);
  const chromeUser = wantsChrome && live.find(([, s]) => s.chrome);
  if (chromeUser) return wait(`Chrome is in use by ${roleName(chromeUser[1].role)}`);
  const limitUntil = activeLimit(state, groupModel(state, group));
  if (limitUntil >= FOREVER) return wait('held by the owner (lift with: runner.mjs resume)');
  if (limitUntil) return wait(`usage limit: waiting until ${clock(limitUntil)}`);
  if (overDailyCap(state)) return wait(`daily session cap (${cfg.daily_session_cap}) reached`, 'daily_cap');
  return null;
}

function launch(state, group, dry) {
  const role = cfg.roles[group.to];
  const model = groupModel(state, group);
  const label = `${role.name} · ${group.round}`;
  const chrome = role.chrome || group.files.some((f) => state.handoffs[f].chrome);
  // Waiting non-blocking handoffs to the same role ride along with this session.
  for (const [f, h] of Object.entries(state.handoffs)) {
    if (h.status === 'waiting' && h.batch && h.to === group.to && !group.files.includes(f)) group.files.push(f);
  }
  if (dry) return log(`[dry] would open: ${label} (${model}, ${role.effort}, ${role.mode}) ← ${group.files.join(', ')}`);

  const id = randomUUID();
  const dir = path.join(SESSIONS, id);
  fs.mkdirSync(dir, { recursive: true });
  const list = group.files.map((f) => `- \`docs/team/handoffs/${f}\``).join('\n');
  const intro = role.file
    ? `\`docs/team/${role.file}\` is your role description; read it and \`docs/team/00_COMMON_RULES.md\` first.\n`
    : `Your task is in the handoff file below; read \`docs/team/00_COMMON_RULES.md\` first.\n`;
  // Optional modules (docs/team/modules/*.md) add rules for some kinds of product; a role reads the ones installed.
  const modulesDir = path.join(TEAM, 'modules');
  const modules = fs.existsSync(modulesDir) ? fs.readdirSync(modulesDir).filter((f) => f.endsWith('.md')).sort() : [];
  const extra = modules.length
    ? `These modules are binding additions to the common rules; read the part for every role and the part for your role: ${modules.map((f) => `\`docs/team/modules/${f}\``).join(', ')}.\n`
    : '';
  fs.writeFileSync(path.join(dir, 'prompt.txt'), `${intro}${extra}Then read these handoff files and continue from there:\n${list}\n`);
  const hook = `node ${sq(path.join(HERE, 'runner.mjs'))} hook-stop`;
  const hookFail = `node ${sq(path.join(HERE, 'runner.mjs'))} hook-failure`;
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify({
      hooks: {
        Stop: [{ hooks: [{ type: 'command', command: hook }] }],
        StopFailure: [{ hooks: [{ type: 'command', command: hookFail }] }],
      },
    }),
  );
  const args = [
    '--session-id', id,
    ...(cfg.remote_control ? ['--remote-control', label] : ['--name', label]),
    '--model', model,
    '--effort', role.effort,
    '--permission-mode', role.mode,
    '--settings', path.join(dir, 'settings.json'),
    // Sessions share one machine: the real Chrome would be driven by several roles at once, so roles open their
    // own headless Chrome. Only a role marked "chrome": true (the release manager) works in the owner's Chrome.
    // A handoff can ask for it too (`chrome: true`, e.g. the tester's live round behind an access gate).
    chrome ? '--chrome' : '--no-chrome',
  ];
  const quoted = args.map(sq).join(' ');
  // zsh + ~/.zshrc: the window gets the owner's PATH (nvm, yarn, docker) even when tmux was started elsewhere.
  fs.writeFileSync(
    path.join(dir, 'start.sh'),
    `#!/bin/zsh\n[ -f ~/.zshrc ] && source ~/.zshrc >/dev/null 2>&1\ncd ${sq(REPO)}\n` +
      `exec ${sq(CLAUDE)} ${quoted} "$(cat ${sq(path.join(dir, 'prompt.txt'))})"\n`,
  );

  ensureTmuxSession();
  const shell = fs.existsSync('/bin/zsh') ? 'zsh' : 'bash';
  const window = tmux('new-window', '-d', '-P', '-F', '#{window_id}', '-t', `${cfg.tmux_session}:`,
    '-n', `${group.to}-${group.round}`, `${shell} ${sq(path.join(dir, 'start.sh'))}`);
  state.sessions[id] = {
    role: group.to, round: group.round, model, handoffs: group.files, window,
    devParallel: group.files.every((f) => state.handoffs[f].devParallel),
    started: now(), status: 'running', lastEvent: 0, chrome,
  };
  for (const f of group.files) Object.assign(state.handoffs[f], { status: 'running', session: id });
  log(`opened: ${label} (${model}, ${role.effort}, ${role.mode}) ← ${group.files.join(', ')}`);
}

// ---------- finishing ----------

// Handoff files this role wrote since its session started (settled, with a valid header).
function outgoing(session) {
  return fs.readdirSync(HANDOFFS).filter((f) => f.endsWith('.md')).filter((f) => {
    const st = fs.statSync(path.join(HANDOFFS, f));
    if (st.mtimeMs < session.started || now() - st.mtimeMs < SETTLE_MS) return false;
    const head = parseHeader(f);
    return head && head.from === session.role;
  });
}

function transcriptPath(id, event) {
  if (event && event.transcript_path && fs.existsSync(event.transcript_path)) return event.transcript_path;
  const slug = REPO.replace(/[^a-zA-Z0-9]/g, '-');
  return path.join(os.homedir(), '.claude', 'projects', slug, `${id}.jsonl`);
}

function countTokens(file) {
  const t = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };
  if (!file || !fs.existsSync(file)) return t;
  const seen = new Set();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.includes('"usage"')) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    const msg = rec.message;
    if (rec.type !== 'assistant' || !msg || !msg.usage) continue;
    if (msg.id && seen.has(msg.id)) continue; // one response may be split over several lines
    if (msg.id) seen.add(msg.id);
    t.input += msg.usage.input_tokens || 0;
    t.output += msg.usage.output_tokens || 0;
    t.cacheWrite += msg.usage.cache_creation_input_tokens || 0;
    t.cacheRead += msg.usage.cache_read_input_tokens || 0;
  }
  return t;
}

function readEvent(id) {
  try {
    return JSON.parse(fs.readFileSync(path.join(EVENTS, `${id}.json`), 'utf8'));
  } catch {
    return null;
  }
}

function readFailure(id) {
  try {
    return JSON.parse(fs.readFileSync(path.join(EVENTS, `${id}.failure.json`), 'utf8'));
  } catch {
    return null;
  }
}

const RETRY_MIN = 60; // when the reset time cannot be read from the error text
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// "… resets 3:45pm", "resets Wed 7am", "resets Dec 9, 7:00am", "resets 15:45" → epoch ms (local time), or 0.
function parseReset(text) {
  const m = String(text || '').match(
    /resets?\s+(?:at\s+)?(?:(sun|mon|tue|wed|thu|fri|sat)[a-z]*,?\s+)?(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i,
  );
  if (!m) return 0;
  let hour = Number(m[4]);
  const minute = Number(m[5] || 0);
  const ampm = (m[6] || '').toLowerCase();
  if (ampm === 'pm' && hour < 12) hour += 12;
  if (ampm === 'am' && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return 0;
  const t = new Date();
  t.setSeconds(0, 0);
  t.setHours(hour, minute);
  if (m[2]) {
    t.setMonth(MONTHS.indexOf(m[2].toLowerCase()), Number(m[3]));
    if (t.getTime() < now() - 3600e3) t.setFullYear(t.getFullYear() + 1);
  } else if (m[1]) {
    const ahead = (WEEKDAYS.indexOf(m[1].toLowerCase()) - t.getDay() + 7) % 7;
    t.setDate(t.getDate() + ahead);
    if (t.getTime() <= now()) t.setDate(t.getDate() + 7);
  } else if (t.getTime() <= now()) {
    t.setDate(t.getDate() + 1);
  }
  return t.getTime();
}

// Which models the limit covers: a model-specific weekly limit names its family; otherwise all.
function limitScope(text, sessionModel) {
  const t = String(text || '').toLowerCase();
  for (const family of ['fable', 'opus', 'sonnet', 'haiku']) {
    if (t.includes(family)) return MODELS.filter((m) => m.includes(family)).length ? MODELS.filter((m) => m.includes(family)) : [sessionModel];
  }
  return ['*'];
}

const RESUME_TEXT = 'The usage limit has reset. Continue where you left off; remember to write the handoff file last.';
const SWITCH_TEXT = (from, to) =>
  `${from} reached its usage limit; the model was switched to ${to}. Continue where you left off; remember to write the handoff file last.`;

function resumeSession(session, text = RESUME_TEXT) {
  tmux('send-keys', '-t', session.window, '-l', text);
  tmux('send-keys', '-t', session.window, 'Enter');
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// A running session moves to its role's fallback model (`/model`) and goes on, instead of waiting for the reset.
function switchModel(session, to) {
  tmux('send-keys', '-t', session.window, '-l', `/model ${to}`);
  tmux('send-keys', '-t', session.window, 'Enter');
  pause(2000);
  resumeSession(session, SWITCH_TEXT(session.model, to));
}

// The turn ended on an API error. Remote Control sessions don't wait for a usage limit on their own,
// so the runner waits and types the continuation.
function handleFailure(state, id, session, fail) {
  const label = `${roleName(session.role)} · ${session.round}`;
  const text = `${fail.message || ''} ${fail.details || ''}`;
  if (fail.error === 'rate_limit') {
    const reset = parseReset(text);
    const at = (reset || now() + RETRY_MIN * 60e3) + 2 * 60e3;
    const scope = limitScope(text, session.model);
    for (const key of scope) state.limits[key] = Math.max(state.limits[key] || 0, at);
    const fallback = (cfg.roles[session.role] || {}).fallback_model;
    if (fallback && fallback !== session.model && scope.includes(session.model) && !activeLimit(state, fallback)) {
      try {
        const from = session.model;
        switchModel(session, fallback);
        Object.assign(session, { model: fallback, status: 'running' });
        notify(`${label}: ${from} reached its limit; continuing on ${fallback}`);
        return;
      } catch (err) {
        log(`could not switch model: ${label} (${err.message.split('\n')[0]})`);
      }
    }
    Object.assign(session, { status: 'limit', resumeAt: at, limitMessage: fail.message || fail.error });
    const when = new Date(at).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    notify(`${label}: usage limit (${fail.message || 'rate_limit'}). Will be resumed at ${when}${reset ? '' : ' (reset time unreadable; will retry)'}`);
  } else if (['server_error', 'unknown', 'max_output_tokens'].includes(fail.error) && (session.errorRetries || 0) < 3) {
    session.errorRetries = (session.errorRetries || 0) + 1;
    Object.assign(session, { status: 'limit', resumeAt: now() + 5 * 60e3, limitMessage: fail.error });
    log(`${label}: API error (${fail.error}); resuming in 5 min (attempt ${session.errorRetries}/3)`);
  } else {
    notify(`${label} stopped on an API error (${fail.error}): ${fail.message || ''}. Check the session.`);
  }
}

function archiveFile(rel) {
  const from = path.join(TEAM, rel);
  if (!fs.existsSync(from)) return false; // already moved (e.g. by the PL at sprint close)
  const to = path.join(ARCHIVE, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, fs.existsSync(to) ? to.replace(/\.md$/, `_${now()}.md`) : to);
  return true;
}

// "X_2026-12-05.md" < "X_2026-12-05_2.md" < "X_2026-12-05_10.md"
function reportKey(name) {
  const m = name.match(/_(\d{4}-\d{2}-\d{2})(?:_(\d+))?\.md$/);
  return m ? `${m[1]}#${String(m[2] || 1).padStart(4, '0')}` : name;
}

// The handoffs this session read go to archive/handoffs/; of each report kind this role writes, only the newest stays.
function rollArchive(session) {
  const moved = [];
  for (const f of session.handoffs) if (archiveFile(path.join('handoffs', f))) moved.push(f);
  for (const prefix of (cfg.archive && cfg.archive[session.role]) || []) {
    const dir = path.join(TEAM, path.dirname(prefix));
    if (!fs.existsSync(dir)) continue;
    const base = path.basename(prefix);
    const files = fs.readdirSync(dir).filter((f) => f.startsWith(base) && f.endsWith('.md'))
      .sort((a, b) => reportKey(a).localeCompare(reportKey(b)));
    for (const f of files.slice(0, -1)) if (archiveFile(path.join(path.dirname(prefix), f))) moved.push(f);
  }
  if (moved.length) log(`archived: ${moved.join(', ')}`);
}

function finish(state, id, session, event) {
  session.status = 'done';
  session.finished = now();
  session.closeAt = now() + (cfg.close_delay_sec || 600) * 1000;
  session.tokens = countTokens(transcriptPath(id, event));
  for (const f of session.handoffs) state.handoffs[f].status = 'done';
  const t = session.tokens;
  if (!fs.existsSync(LEDGER)) fs.writeFileSync(LEDGER, LEDGER_HEAD);
  fs.appendFileSync(LEDGER, [
    today(), session.round, session.role, session.model, id, session.handoffs.join(' '),
    Math.round((session.finished - session.started) / 60000), t.input, t.output, t.cacheWrite, t.cacheRead,
  ].join(',') + '\n');
  log(`done: ${roleName(session.role)} · ${session.round} (output ${t.output}, input ${t.input + t.cacheWrite}, cache read ${t.cacheRead} tokens)`);
  try {
    rollArchive(session);
  } catch (err) {
    log(`archive error: ${err.message}`);
  }
  // Optional rule (team.json "hold_after_release"): after a release the project waits until `resume`.
  if (cfg.hold_after_release && session.role === 'release') {
    state.limits['*'] = FOREVER;
    notify(`${roleName('release')} · ${session.round} finished; the project is on hold after the release. To continue: runner.mjs resume`);
  }
}

function checkSessions(state) {
  const windows = liveWindows();
  for (const [id, session] of Object.entries(state.sessions)) {
    const event = readEvent(id);
    const label = `${roleName(session.role)} · ${session.round}`;
    const fail = readFailure(id);
    if (fail && fail.time > (session.lastFailure || 0) && ['running', 'limit'].includes(session.status)) {
      session.lastFailure = fail.time;
      handleFailure(state, id, session, fail);
    }
    if (session.status === 'limit') {
      if (!windows.has(session.window)) {
        session.status = 'unfinished';
        for (const f of session.handoffs) state.handoffs[f].status = 'unfinished';
        notify(`${label} closed while waiting for a limit. To continue: runner.mjs retry <handoff>`);
      } else if (now() >= session.resumeAt) {
        session.resumeCount = (session.resumeCount || 0) + 1;
        if (session.resumeCount > 6) {
          session.status = 'running';
          notify(`${label}: resumed 6 times and still stops. Check the session.`);
        } else {
          try {
            resumeSession(session);
            session.status = 'running';
            log(`resumed: ${label}`);
          } catch (err) {
            log(`could not resume: ${label} (${err.message.split('\n')[0]})`);
          }
        }
      }
      continue;
    }
    if (session.status === 'running') {
      const alive = windows.has(session.window);
      const newEvent = event && event.time > (session.lastEvent || 0);
      if (!alive || newEvent) {
        if (newEvent) session.lastEvent = event.time;
        if (outgoing(session).length) {
          finish(state, id, session, event);
        } else if (!alive) {
          session.status = 'unfinished';
          for (const f of session.handoffs) state.handoffs[f].status = 'unfinished';
          notify(`${label} closed without writing a handoff. To continue: runner.mjs retry <handoff>`);
        } else {
          // The role stopped without a handoff: it waits for the owner (plan approval, a question in chat).
          notify(`${label} stopped without a handoff: it may be waiting for you`);
        }
      }
    } else if (session.status === 'done' && !session.closed) {
      // The owner kept talking to a finished session: give it more time before the window is closed.
      if (event && event.time > session.lastEvent) {
        session.lastEvent = event.time;
        session.closeAt = now() + (cfg.close_delay_sec || 600) * 1000;
      }
      if (!windows.has(session.window)) {
        session.closed = now();
      } else if (now() >= session.closeAt) {
        try {
          tmux('kill-window', '-t', session.window);
        } catch {
          /* already gone */
        }
        session.closed = now();
        log(`window closed: ${label}`);
      }
    }
  }
}

function tick(state, dry) {
  intake(state);
  if (!dry) checkSessions(state);
  for (const group of groups(state)) {
    if (group.to === 'owner') {
      if (dry) {
        log(`[dry] handoff to the owner: ${group.files.join(', ')}`);
        continue;
      }
      for (const f of group.files) state.handoffs[f].status = 'owner';
      notify(`Handoff for you: ${group.files.join(', ')} (after reading: runner.mjs ack)`);
      continue;
    }
    const reason = blocked(state, group);
    if (reason) {
      if (dry) log(`[dry] waits: ${roleName(group.to)} · ${group.round}: ${reason.text}`);
      else if (reason.code === 'daily_cap' && state.warnings.dailyCap !== today()) {
        state.warnings.dailyCap = today();
        notify(reason.text);
      } else if (reason.code === 'last_sprint' && state.warnings.lastSprint !== group.round) {
        state.warnings.lastSprint = group.round;
        notify(`${reason.text}. Talk to the Chief Advisor: runner.mjs advisor "<topic>"`);
      }
      continue;
    }
    try {
      launch(state, group, dry);
    } catch (err) {
      for (const f of group.files) state.handoffs[f].status = 'error';
      notify(`could not open ${roleName(group.to)}: ${err.message.split('\n')[0]}`);
    }
  }
}

// ---------- commands ----------

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// A pid from the pid file is ours only if that process is still this runner (pids are reused after a reboot).
function pidIsRunner(pid) {
  if (!pid || !pidAlive(pid)) return false;
  try {
    return execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' }).includes('runner.mjs');
  } catch {
    return true; // cannot tell: be safe, assume it is running
  }
}

function cmdStart(dry) {
  for (const dir of [HANDOFFS, EVENTS, SESSIONS]) fs.mkdirSync(dir, { recursive: true });
  const state = loadState();
  if (dry) {
    tick(state, true);
    return;
  }
  if (fs.existsSync(PIDFILE)) {
    const pid = Number(fs.readFileSync(PIDFILE, 'utf8'));
    if (pid && pid !== process.pid && pidIsRunner(pid)) {
      console.error(`The runner is already running (pid ${pid}).`);
      process.exit(1);
    }
  }
  fs.writeFileSync(PIDFILE, String(process.pid));
  const cleanup = () => {
    try {
      if (Number(fs.readFileSync(PIDFILE, 'utf8')) === process.pid) fs.unlinkSync(PIDFILE);
    } catch {
      /* ignore */
    }
    process.exit(0);
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
  log(`runner started: ${REPO} (tmux: ${cfg.tmux_session})`);
  const loop = () => {
    const s = loadState(); // re-read: `retry` may have changed it
    try {
      tick(s, false);
    } catch (err) {
      log(`error: ${err.stack || err.message}`);
    }
    saveState(s);
  };
  loop();
  setInterval(loop, TICK_MS);
}

function fallbackNote(key) {
  return Object.values(cfg.roles).filter((r) => r.model === key && r.fallback_model)
    .map((r) => ` (${r.name} opens on ${r.fallback_model} meanwhile)`).join('');
}

function cmdStatus() {
  const state = loadState();
  const pid = fs.existsSync(PIDFILE) ? Number(fs.readFileSync(PIDFILE, 'utf8')) : 0;
  console.log(`Runner: ${pid && pidAlive(pid) ? `running (pid ${pid})` : 'not running'}`);
  for (const [key, until] of Object.entries(state.limits || {})) {
    const what = key === '*' ? 'all models' : key;
    if (until >= FOREVER) console.log(`On hold (${what}): no new sessions${fallbackNote(key)}. To lift: runner.mjs resume`);
    else if (until > now()) console.log(`Usage limit (${what}): no new sessions until ${new Date(until).toLocaleString()}${fallbackNote(key)}`);
  }
  // Living documents over budget (re-read by every role, every session: the biggest token cost).
  const budget = (cfg.doc_budget_kb || 60) * 1024;
  const living = ['.', 'architecture', 'sprints'].flatMap((d) => {
    const dir = path.join(TEAM, d);
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => path.join(d, f)) : [];
  });
  const over = living.map((f) => [f, fs.statSync(path.join(TEAM, f)).size]).filter(([, n]) => n > budget);
  if (over.length) {
    console.log(`Documents over budget (${budget / 1024} KB); the owning role archives the old part at sprint close (common rules §7.9):`);
    for (const [f, n] of over.sort((x, y) => y[1] - x[1])) console.log(`  ${Math.round(n / 1024)} KB  ${f.replace(/^\.\//, '')}`);
  }
  console.log('\nSessions:');
  for (const [id, s] of Object.entries(state.sessions).sort((a, b) => a[1].started - b[1].started)) {
    const t = new Date(s.started).toLocaleString();
    console.log(`  ${s.status.padEnd(10)} ${roleName(s.role)} · ${s.round}  (${t}, ${id.slice(0, 8)}) ← ${s.handoffs.join(', ')}`);
  }
  console.log('\nHandoffs (not finished):');
  for (const [f, h] of Object.entries(state.handoffs)) {
    if (h.status === 'done' || h.status === 'read') continue;
    console.log(`  ${h.status.padEnd(10)} ${f}${h.reason ? `: ${h.reason}` : ''}`);
    if (h.status === 'waiting') {
      const g = groups(state).find((x) => x.files.includes(f));
      const r = g && g.to !== 'owner' ? blocked(state, g) : null;
      if (r) console.log(`             waiting because: ${r.text}`);
    }
  }
}

function cmdLedger() {
  if (!fs.existsSync(LEDGER)) return console.log('The ledger is empty.');
  const rows = fs.readFileSync(LEDGER, 'utf8').trim().split('\n').slice(1).map((l) => l.split(','));
  const sum = new Map();
  const blank = () => ({ n: 0, min: 0, input: 0, output: 0, write: 0, read: 0 });
  const total = blank();
  for (const r of rows) {
    const key = `${r[1]} · ${roleName(r[2])} (${r[3]})`;
    const s = sum.get(key) || blank();
    const add = (o) => {
      o.n += 1; o.min += +r[6]; o.input += +r[7]; o.output += +r[8]; o.write += +r[9]; o.read += +r[10];
    };
    add(s);
    add(total);
    sum.set(key, s);
  }
  const f = (n) => n.toLocaleString('en-US');
  console.log('round · role (model) | sessions | min | input | output | cache write | cache read');
  for (const [k, s] of sum) console.log(`${k} | ${s.n} | ${s.min} | ${f(s.input)} | ${f(s.output)} | ${f(s.write)} | ${f(s.read)}`);
  console.log(`TOTAL | ${total.n} | ${total.min} | ${f(total.input)} | ${f(total.output)} | ${f(total.write)} | ${f(total.read)}`);
}

function cmdRetry(file) {
  const state = loadState();
  const name = path.basename(file || '');
  const h = state.handoffs[name];
  if (!h) return console.error(`Not on record: ${name}`);
  if (h.status === 'skipped') {
    delete state.handoffs[name]; // re-read the header on the next tick
  } else {
    if (h.session && state.sessions[h.session] && ['running', 'limit'].includes(state.sessions[h.session].status)) {
      return console.error('The session of this handoff is still running.');
    }
    // A finished handoff was moved to archive/handoffs/ when its session ended; bring it back.
    const archived = path.join(ARCHIVE, 'handoffs', name);
    if (!fs.existsSync(path.join(HANDOFFS, name)) && fs.existsSync(archived)) fs.renameSync(archived, path.join(HANDOFFS, name));
    Object.assign(h, { status: 'waiting', seen: now() });
    delete h.session;
  }
  saveState(state);
  console.log(`Queued: ${name}`);
}

// Stop hook: Claude Code passes the session as JSON on stdin after each finished turn.
function cmdHookStop() {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
    if (!input.session_id) return;
    fs.mkdirSync(EVENTS, { recursive: true });
    fs.writeFileSync(path.join(EVENTS, `${input.session_id}.json`),
      JSON.stringify({ time: now(), transcript_path: input.transcript_path || null }));
  } catch {
    /* never block the session */
  }
}

// StopFailure hook: the turn ended on an API error (usage limit, overload…). Never blocks the session.
function cmdHookFailure() {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
    if (!input.session_id) return;
    fs.mkdirSync(EVENTS, { recursive: true });
    fs.writeFileSync(path.join(EVENTS, `${input.session_id}.failure.json`), JSON.stringify({
      time: now(), error: input.error || 'unknown', details: input.error_details || '',
      message: input.last_assistant_message || '',
    }));
  } catch {
    /* never block the session */
  }
}

// The owner pauses new sessions on a model (or on all) until `resume`: uses the same mechanism as a usage limit.
// The argument is a model id from team.json or a part of one ("fable" matches "claude-fable-5-2").
function cmdHold(arg) {
  const key = !arg || arg === 'all' ? '*' : MODELS.find((m) => m === arg) || MODELS.find((m) => m.includes(arg));
  if (!key) return console.error(`Unknown model: ${arg} (allowed: all, ${MODELS.join(', ')})`);
  const state = loadState();
  state.limits[key] = FOREVER;
  saveState(state);
  const fallbacks = Object.values(cfg.roles).filter((r) => r.model === key && r.fallback_model)
    .map((r) => ` ${r.name} opens on ${r.fallback_model} meanwhile.`).join('');
  console.log(`On hold: ${key === '*' ? 'all models' : key}. Running sessions continue; no new sessions open.${fallbacks} To lift: runner.mjs resume`);
}

function cmdResume() {
  const state = loadState();
  state.limits = {};
  saveState(state);
  console.log('Holds and usage-limit waits cleared; the runner opens the waiting handoffs.');
}

// The owner has read the handoffs addressed to them: archive them (all, or the named ones).
function cmdAck(names) {
  const state = loadState();
  const targets = Object.entries(state.handoffs)
    .filter(([f, h]) => h.status === 'owner' && (!names.length || names.map((n) => path.basename(n)).includes(f)))
    .map(([f]) => f);
  if (!targets.length) return console.log('No unread handoffs for the owner.');
  for (const f of targets) {
    archiveFile(path.join('handoffs', f));
    state.handoffs[f].status = 'read';
    console.log(`archived: ${f}`);
  }
  saveState(state);
}

// Starts the runner at login (macOS LaunchAgent). The agent only runs `background`, a no-op when already running.
function cmdAutostart(arg) {
  if (process.platform !== 'darwin') return console.error('macOS only.');
  const label = `com.claude-team.runner.${(cfg.project || path.basename(REPO)).replace(/[^A-Za-z0-9.-]/g, '-')}`;
  const plist = path.join(os.homedir(), 'Library', 'LaunchAgents', `${label}.plist`);
  const uid = process.getuid();
  const launchctl = (...args) => {
    try {
      execFileSync('launchctl', args, { stdio: 'ignore' });
    } catch {
      /* not loaded yet / already loaded */
    }
  };
  if (arg === 'off') {
    launchctl('bootout', `gui/${uid}/${label}`);
    fs.rmSync(plist, { force: true });
    return console.log(`Autostart is off (${label}).`);
  }
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const tmuxDir = path.dirname(TMUX.includes('/') ? TMUX : '/opt/homebrew/bin/tmux');
  const claudeDir = CLAUDE.includes('/') ? [path.dirname(CLAUDE)] : [path.join(os.homedir(), '.local', 'bin')];
  const envPath = [path.dirname(process.execPath), tmuxDir, ...claudeDir, '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':');
  fs.mkdirSync(path.dirname(plist), { recursive: true });
  fs.writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${esc(label)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${esc(process.execPath)}</string>
    <string>${esc(path.join(HERE, 'runner.mjs'))}</string>
    <string>background</string>
  </array>
  <key>WorkingDirectory</key><string>${esc(REPO)}</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${esc(envPath)}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>${esc(path.join(HERE, 'autostart.log'))}</string>
  <key>StandardErrorPath</key><string>${esc(path.join(HERE, 'autostart.log'))}</string>
</dict>
</plist>
`);
  launchctl('bootout', `gui/${uid}/${label}`);
  launchctl('bootstrap', `gui/${uid}`, plist);
  console.log(`Autostart is on: the runner starts in tmux at every login (${label}). To turn it off: runner.mjs autostart off`);
}

// The owner asks for the Chief Advisor: writes a handoff to `advisor`; the running runner opens the session.
function cmdAdvisor(words) {
  if (!cfg.roles.advisor) return console.error('team.json has no advisor role.');
  let model = null;
  const i = words.indexOf('--model');
  if (i >= 0) {
    model = words[i + 1];
    words.splice(i, 2);
    if (!MODELS.includes(model)) return console.error(`Unknown model: ${model} (allowed: ${MODELS.join(', ')})`);
    if (!modelAllowed('advisor', model)) return console.error(`${model} is reserved for ${cfg.model_restrictions[model].map(roleName).join(', ')}.`);
  }
  const topic = words.join(' ').trim() || 'Review the release goal (inputs/RELEASE_GOAL.md) with me.';
  const d = today();
  let name = `HANDOFF_${d}_owner-advisor.md`;
  for (let n = 2; fs.existsSync(path.join(HANDOFFS, name)) || fs.existsSync(path.join(ARCHIVE, 'handoffs', name)); n++) {
    name = `HANDOFF_${d}_owner-advisor_${n}.md`;
  }
  const head = ['---', 'from: owner', 'to: advisor', `round: PLAN_${d.replace(/-/g, '')}`];
  if (model) head.push(`model: ${model}`);
  head.push('---');
  fs.mkdirSync(HANDOFFS, { recursive: true });
  fs.writeFileSync(path.join(HANDOFFS, name), `${head.join('\n')}
# Handoff: project owner → Chief Advisor · ${d}

**Topic:** ${topic}

First read your role description (\`docs/team/${cfg.roles.advisor.file || '07_CHIEF_ADVISOR.md'}\`), the inputs under \`inputs/\` and
\`inputs/RELEASE_GOAL.md\`; from the status documents take only what you need. Then talk to me: ask your questions one
at a time, with options. Write the result into the document, get my approval, and hand what affects the team to the PL.
`);
  const held = activeLimit(loadState(), model || cfg.roles.advisor.model);
  console.log(held
    ? `Written: docs/team/handoffs/${name}. The runner is waiting right now (${held >= FOREVER ? 'on hold' : `usage limit until ${clock(held)}`}); the Chief Advisor opens once that is lifted (runner.mjs resume).`
    : `Written: docs/team/handoffs/${name}. If the runner is running, the Chief Advisor opens within a few seconds.`);
}

function cmdBackground() {
  const script = path.join(HERE, 'runner.mjs');
  // After a reboot the pid file is stale (the number may even belong to another process): also require the window.
  const runnerWindow = () => {
    try {
      return tmux('list-windows', '-t', cfg.tmux_session, '-F', '#{window_name}').split('\n').includes('runner');
    } catch {
      return false;
    }
  };
  if (fs.existsSync(PIDFILE) && pidIsRunner(Number(fs.readFileSync(PIDFILE, 'utf8'))) && runnerWindow()) {
    return console.log(`The runner is already running. To watch: tmux attach -t ${cfg.tmux_session}`);
  }
  const cmd = `cd ${sq(REPO)} && node ${sq(script)} start; echo 'The runner stopped.'; read`;
  const shell = fs.existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/bash';
  const full = `${shell} -c ${sq(`[ -f ~/.zshrc ] && source ~/.zshrc >/dev/null 2>&1; ${cmd}`)}`;
  if (hasTmuxSession()) {
    tmux('new-window', '-d', '-t', `${cfg.tmux_session}:`, '-n', 'runner', full);
  } else {
    tmux('new-session', '-d', '-s', cfg.tmux_session, '-n', 'runner', '-c', REPO, full);
  }
  console.log(`The runner started inside tmux (session: ${cfg.tmux_session}). To watch: tmux attach -t ${cfg.tmux_session}`);
}

const [command, arg] = process.argv.slice(2);
if (command === 'start') cmdStart(arg === '--dry');
else if (command === 'background') cmdBackground();
else if (command === 'status') cmdStatus();
else if (command === 'ledger') cmdLedger();
else if (command === 'retry') cmdRetry(arg);
else if (command === 'hook-stop') cmdHookStop();
else if (command === 'hook-failure') cmdHookFailure();
else if (command === 'advisor') cmdAdvisor(process.argv.slice(3));
else if (command === 'hold') cmdHold(arg);
else if (command === 'ack') cmdAck(process.argv.slice(3));
else if (command === 'autostart') cmdAutostart(arg);
else if (command === 'resume') cmdResume();
else console.log('Usage: runner.mjs background | start [--dry] | status | ledger | retry <handoff file> | advisor ["topic"] [--model <model>] | hold [all|<model>] | resume | ack [handoff ...] | autostart [off]');
