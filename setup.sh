#!/bin/bash
# Machine setup for claude-team. Safe to re-run: every step checks before it changes anything.
#   bash setup.sh                 global setup (once per machine)
#   bash setup.sh <repo> [...]    + pre-push check in the given repositories (once per project)
#
# What it changes (see README, "Machine setup"):
#   - installs tmux and osv-scanner (Homebrew) and typescript-language-server (npm), if missing
#   - appends the Karpathy coding guidelines to ~/.claude/CLAUDE.md (a backup is kept)
#   - installs five Claude Code plugins at user scope
#   - copies two hooks to ~/.claude/hooks and registers the lint hook in ~/.claude/settings.json (a backup is kept)
#   - with <repo>: installs a local pre-push hook there (refuses direct pushes to main, runs the security check)
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
CLAUDE_DIR="$HOME/.claude"
HOOKS="$CLAUDE_DIR/hooks"
KARPATHY_URL="https://raw.githubusercontent.com/multica-ai/andrej-karpathy-skills/2c606141936f1eeef17fa3043a72095b4765b9c2/CLAUDE.md"
STAMP=$(date +%Y%m%d-%H%M%S)
ok()   { echo "  ✓ $*"; }
skip() { echo "  – $*"; }
warn() { echo "  ! $*"; }
has()  { command -v "$1" >/dev/null 2>&1; }
mkdir -p "$HOOKS"

echo "1. Tools"
for tool in tmux osv-scanner; do
  if has "$tool"; then skip "$tool already installed"
  elif has brew; then brew install "$tool" >/dev/null 2>&1 && ok "$tool installed" || warn "could not install $tool: brew install $tool"
  else warn "no Homebrew; install by hand: $tool"; fi
done
if has typescript-language-server; then skip "typescript-language-server already installed"
elif has npm; then npm install -g typescript-language-server typescript >/dev/null 2>&1 && ok "typescript-language-server installed" || warn "could not install: npm install -g typescript-language-server typescript"
else warn "no npm; the typescript-lsp plugin does not work without the language server"; fi

echo "2. Karpathy guidelines → ~/.claude/CLAUDE.md"
if grep -q "Behavioral guidelines to reduce common LLM coding mistakes" "$CLAUDE_DIR/CLAUDE.md" 2>/dev/null; then
  skip "already there"
elif TEXT=$(curl -fsSL "$KARPATHY_URL") && [ -n "$TEXT" ]; then
  [ -f "$CLAUDE_DIR/CLAUDE.md" ] && cp "$CLAUDE_DIR/CLAUDE.md" "$CLAUDE_DIR/CLAUDE.md.backup-$STAMP"
  # Drop the file's own "# CLAUDE.md" title so it nests under any existing content.
  { [ -s "$CLAUDE_DIR/CLAUDE.md" ] && echo; echo "$TEXT" | sed '1{/^# CLAUDE.md$/d;}'; } >> "$CLAUDE_DIR/CLAUDE.md"
  ok "added"
else warn "could not download: $KARPATHY_URL"; fi

echo "3. Plugins (user scope)"
if has claude; then
  claude plugin marketplace add anthropics/claude-plugins-official >/dev/null 2>&1
  INSTALLED=$(claude plugin list 2>/dev/null)
  for plugin in typescript-lsp security-guidance claude-md-management hookify context7; do
    if echo "$INSTALLED" | grep -q "$plugin"; then skip "$plugin already installed"
    elif claude plugin install "$plugin@claude-plugins-official" >/dev/null 2>&1; then ok "$plugin"
    else warn "could not install $plugin; inside Claude Code: /plugin install $plugin@claude-plugins-official"; fi
  done
else warn "no claude command; plugins skipped"; fi

echo "4. Hook scripts → ~/.claude/hooks"
cp "$HERE/hooks/lint-changed.mjs" "$HERE/hooks/pre-push-check.sh" "$HOOKS/" \
  && chmod +x "$HOOKS/lint-changed.mjs" "$HOOKS/pre-push-check.sh" \
  && ok "lint-changed.mjs, pre-push-check.sh" || warn "could not copy the hooks from $HERE/hooks"

echo "5. ~/.claude/settings.json"
if has node; then
  node - "$CLAUDE_DIR/settings.json" "$STAMP" <<'JS' && ok "security review setting and lint hook (backup: settings.json.backup-*)" || warn "could not update settings.json (it may be invalid JSON)"
const fs = require('fs');
const file = process.argv[2];
const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
const settings = before ? JSON.parse(before) : {};
// security-guidance: keep the free pattern warnings, turn off the per-turn and per-commit LLM reviews.
settings.env = { ...settings.env, ENABLE_CODE_SECURITY_REVIEW: '0' };
const command = 'node "$HOME/.claude/hooks/lint-changed.mjs"';
settings.hooks = settings.hooks || {};
const post = (settings.hooks.PostToolUse = settings.hooks.PostToolUse || []);
if (!JSON.stringify(post).includes('lint-changed.mjs')) {
  post.push({ matcher: 'Edit|Write|MultiEdit', hooks: [{ type: 'command', command }] });
}
const after = JSON.stringify(settings, null, 2) + '\n';
if (after !== before) {
  if (before) fs.writeFileSync(`${file}.backup-${process.argv[3]}`, before);
  fs.writeFileSync(file, after);
}
JS
else warn "no node; settings.json skipped"; fi

if [ $# -gt 0 ]; then
  echo "6. Pre-push check in repositories"
  for repo in "$@"; do
    name=$(basename "$repo")
    if ! git -C "$repo" rev-parse --git-dir >/dev/null 2>&1; then warn "$name: not a git repository"; continue; fi
    if [ -n "$(git -C "$repo" config core.hooksPath)" ]; then
      warn "$name: core.hooksPath is set (Husky etc.); add by hand: exec \"\$HOME/.claude/hooks/pre-push-check.sh\" \"\$@\""
      continue
    fi
    target="$(git -C "$repo" rev-parse --absolute-git-dir)/hooks/pre-push"
    if [ -e "$target" ]; then
      grep -q "pre-push-check.sh" "$target" && skip "$name: already there" || warn "$name: another pre-push hook exists; left untouched"
      continue
    fi
    cat > "$target" <<'HOOK'
#!/bin/sh
# Local hook (not part of the repository).
# 1) Refuses a direct push to main: main moves only through a merged pull request (a push to main deploys).
# 2) Runs the machine-wide security check (~/.claude/hooks/pre-push-check.sh). Skipped if missing.
# To bypass on purpose: git push --no-verify
input=$(cat)
while read -r local_ref local_sha remote_ref remote_sha; do
  if [ "$remote_ref" = "refs/heads/main" ]; then
    echo "pre-push: push to main refused: it would deploy to production." >&2
    echo "pre-push: push the branch under its own name and open a pull request:" >&2
    echo "pre-push:   git push -u origin HEAD" >&2
    exit 1
  fi
done <<HOOK_INPUT
$input
HOOK_INPUT
check="$HOME/.claude/hooks/pre-push-check.sh"
if [ -x "$check" ]; then
  printf '%s\n' "$input" | "$check" "$@" || exit 1
fi
exit 0
HOOK
    chmod +x "$target" && ok "$name"
  done
fi
echo "Done. Restart any open Claude Code sessions."
