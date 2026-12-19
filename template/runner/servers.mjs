#!/usr/bin/env node
// Development servers: sessions opened by the runner have no desktop preview tools, so this script starts and
// stops the servers defined in the project's `.claude/launch.json`.
//
//   node docs/team/runner/servers.mjs status
//   node docs/team/runner/servers.mjs start [name ...]    (no name: all)
//   node docs/team/runner/servers.mjs stop [name ...]
//   node docs/team/runner/servers.mjs log <name> [lines]
//
// Logs and pid files: docs/team/runner/servers/ (not committed).

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const DIR = path.join(HERE, 'servers');
const launch = JSON.parse(fs.readFileSync(path.join(REPO, '.claude', 'launch.json'), 'utf8'));
const configs = launch.configurations || [];

const pidFile = (name) => path.join(DIR, `${name}.pid`);
const logFile = (name) => path.join(DIR, `${name}.log`);

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function pidOf(name) {
  try {
    const pid = Number(fs.readFileSync(pidFile(name), 'utf8'));
    return pid && alive(pid) ? pid : 0;
  } catch {
    return 0;
  }
}

function portOpen(port) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host: '127.0.0.1' });
    sock.once('connect', () => { sock.destroy(); resolve(true); });
    sock.once('error', () => resolve(false));
    sock.setTimeout(1000, () => { sock.destroy(); resolve(false); });
  });
}

function pick(names) {
  if (!names.length) return configs;
  return names.map((n) => {
    const c = configs.find((x) => x.name === n);
    if (!c) throw new Error(`not in launch.json: ${n} (defined: ${configs.map((x) => x.name).join(', ')})`);
    return c;
  });
}

async function status() {
  for (const c of configs) {
    const pid = pidOf(c.name);
    const open = c.port ? await portOpen(c.port) : null;
    const owner = pid ? `this script (pid ${pid})` : open ? 'another process (a preview tool, or started by hand)' : '-';
    console.log(`${c.name.padEnd(14)} port ${String(c.port || '-').padEnd(6)} ${open ? 'OPEN  ' : 'closed'}  owner: ${owner}`);
  }
}

async function start(names) {
  fs.mkdirSync(DIR, { recursive: true });
  for (const c of pick(names)) {
    if (pidOf(c.name)) { console.log(`${c.name}: already running`); continue; }
    if (c.port && (await portOpen(c.port))) {
      console.log(`${c.name}: port ${c.port} belongs to another process; not started (ask the owner whose it is, do not kill it)`);
      continue;
    }
    const out = fs.openSync(logFile(c.name), 'a');
    fs.writeSync(out, `\n=== started ${new Date().toISOString()} ===\n`);
    const child = spawn(c.runtimeExecutable, c.runtimeArgs || [], {
      cwd: c.cwd ? path.resolve(REPO, c.cwd) : REPO,
      env: { ...process.env, ...(c.env || {}) },
      detached: true, // own process group: `stop` stops the whole tree
      stdio: ['ignore', out, out],
    });
    child.unref();
    fs.writeFileSync(pidFile(c.name), String(child.pid));
    process.stdout.write(`${c.name}: started (pid ${child.pid})`);
    if (c.port) {
      let ok = false;
      for (let i = 0; i < 90 && !ok; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        ok = await portOpen(c.port);
        if (!alive(child.pid)) break;
      }
      console.log(ok ? `, port ${c.port} open` : `, port ${c.port} did not open; log: ${logFile(c.name)}`);
    } else console.log('');
  }
}

async function stop(names) {
  for (const c of pick(names)) {
    const pid = pidOf(c.name);
    if (!pid) { console.log(`${c.name}: no running process started by this script`); continue; }
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      process.kill(pid, 'SIGTERM');
    }
    for (let i = 0; i < 20 && alive(pid); i++) await new Promise((r) => setTimeout(r, 500));
    if (alive(pid)) {
      try { process.kill(-pid, 'SIGKILL'); } catch { /* gone */ }
    }
    fs.rmSync(pidFile(c.name), { force: true });
    console.log(`${c.name}: stopped`);
  }
}

function showLog(name, lines = 60) {
  const f = logFile(name);
  if (!fs.existsSync(f)) return console.log(`no log: ${name}`);
  console.log(fs.readFileSync(f, 'utf8').split('\n').slice(-Number(lines)).join('\n'));
}

const [cmd, ...rest] = process.argv.slice(2);
try {
  if (cmd === 'status') await status();
  else if (cmd === 'start') await start(rest);
  else if (cmd === 'stop') await stop(rest);
  else if (cmd === 'log') showLog(rest[0], rest[1]);
  else console.log('Usage: servers.mjs status | start [name ...] | stop [name ...] | log <name> [lines]');
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
