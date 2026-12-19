#!/usr/bin/env node
// PostToolUse hook: formats and lints the file Claude just edited, using the project's own Prettier and ESLint.
// Does nothing in projects without them. Lint errors go back to Claude (exit 2).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

let file = '';
try {
  file = JSON.parse(fs.readFileSync(0, 'utf8')).tool_input?.file_path || '';
} catch {}
if (!/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(file) || !fs.existsSync(file)) process.exit(0);

// Nearest ancestor that has the tool installed and configured.
function findRoot(bin, configPattern, packageKey) {
  for (let dir = path.dirname(file); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (!fs.existsSync(path.join(dir, 'node_modules', '.bin', bin))) continue;
    if (fs.readdirSync(dir).some((name) => configPattern.test(name))) return dir;
    try {
      if (JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))[packageKey]) return dir;
    } catch {}
  }
  return null;
}
const run = (root, bin, args) =>
  spawnSync(path.join(root, 'node_modules', '.bin', bin), args, { cwd: root, encoding: 'utf8', timeout: 60000 });

const prettierRoot = findRoot('prettier', /^(\.prettierrc|prettier\.config\.)/, 'prettier');
if (prettierRoot) run(prettierRoot, 'prettier', ['--write', file]);

const eslintRoot = findRoot('eslint', /^(eslint\.config\.|\.eslintrc)/, 'eslintConfig');
if (!eslintRoot) process.exit(0);
const result = run(eslintRoot, 'eslint', ['--fix', file]);
if (result.status === 1) {
  process.stderr.write(`ESLint errors in ${file}:\n${result.stdout}${result.stderr}`);
  process.exit(2);
}
