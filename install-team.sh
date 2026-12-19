#!/bin/bash
# Installs the team layout (runner + role descriptions) into a project. It does the mechanical steps only; the
# setup work (product input, adapting the role texts, Round 0 handoffs) is listed at the end. Existing files are
# never overwritten, except the runner scripts, which are refreshed on every run.
#
#   bash install-team.sh <project folder> ["Product Name"]
#
set -euo pipefail
ok() { printf '  ✓ %s\n' "$1"; }
skip() { printf '  · %s\n' "$1"; }
warn() { printf '  ! %s\n' "$1"; }

HERE="$(cd "$(dirname "$0")" && pwd)"
TEMPLATE="$HERE/template"
[ -d "$TEMPLATE" ] || { echo "Template not found: $TEMPLATE"; exit 1; }
[ $# -ge 1 ] || { sed -n '2,7p' "$0"; exit 1; }
REPO="$(cd "$1" && pwd)"
git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "Not a git repository: $REPO"; exit 1; }
PROJECT="$(basename "$REPO")"
PRODUCT="${2:-$PROJECT}"
TEAM="$REPO/docs/team"
echo "Team layout → $REPO (project: $PROJECT, product name: $PRODUCT)"

echo "1. Tools"
for c in node tmux gh git; do command -v "$c" >/dev/null 2>&1 && ok "$c" || warn "$c missing (brew install $c)"; done
CLAUDE_BIN="$(command -v claude 2>/dev/null || echo "$HOME/.local/bin/claude")"
[ -x "$CLAUDE_BIN" ] && ok "claude: $CLAUDE_BIN" || warn "claude not found (curl -fsSL https://claude.ai/install.sh | bash)"

echo "2. Folders and runner"
mkdir -p "$TEAM"/{handoffs,archive,inputs,release,runner}
cp "$TEMPLATE/runner/runner.mjs" "$TEMPLATE/runner/servers.mjs" "$TEMPLATE/runner/.gitignore" "$TEAM/runner/"
ok "runner.mjs, servers.mjs, .gitignore (refreshed on every run)"

esc() { printf '%s' "$1" | sed -e 's/[\\&#]/\\&/g'; } # literal text for the right-hand side of sed s#..#..#
copy_once() { # $1 path in the template, $2 target
  if [ -e "$2" ]; then skip "${2#"$REPO"/} already exists; left untouched"; else
    sed -e "s#<product>#$(esc "$PRODUCT")#g" -e "s#<project-name>#$(esc "$PRODUCT")#g" \
        -e "s#<project>#$(esc "$PROJECT")#g" "$1" > "$2" && ok "${2#"$REPO"/}"; fi
}
if [ -e "$TEAM/team.json" ]; then skip "docs/team/team.json already exists; left untouched"; else
  sed -e "s#<project-name>#$(esc "$PROJECT")#g" \
      -e "s#\"claude_command\": \"[^\"]*\"#\"claude_command\": \"$(esc "$CLAUDE_BIN")\"#" "$TEMPLATE/team.json" > "$TEAM/team.json"
  ok "docs/team/team.json (project, tmux session and claude path filled in; last_sprint 6 until the release goal settles it)"
fi
copy_once "$TEMPLATE/release/PROFILE_TEMPLATE.md" "$TEAM/release/PROFILE.md"
copy_once "$TEMPLATE/inputs/RELEASE_GOAL_TEMPLATE.md" "$TEAM/inputs/RELEASE_GOAL.md"

echo "3. Role descriptions and common rules"
for f in "$TEMPLATE"/roles/0[0-7]_*.md; do copy_once "$f" "$TEAM/$(basename "$f")"; done
warn "the role texts are templates: fill in the product, environment, ports and commands (placeholders look like <this>)"

echo "4. Repository"
VIS="$(cd "$REPO" && gh repo view --json visibility -q .visibility 2>/dev/null || echo "?")"
if [ "$VIS" = "PUBLIC" ]; then
  grep -qx "docs/team/" "$REPO/.git/info/exclude" 2>/dev/null || echo "docs/team/" >> "$REPO/.git/info/exclude"
  warn "the repository is PUBLIC: docs/team/ was added to .git/info/exclude so it stays out of commits"
else ok "repository visibility: $VIS"; fi
HP="$(git -C "$REPO" config core.hooksPath || true)"
if [ -n "$HP" ]; then warn "core.hooksPath=$HP: merge the pre-push check into the project's own hook (~/.claude/hooks/pre-push-check.sh)"
elif grep -q "pre-push-check.sh" "$REPO/.git/hooks/pre-push" 2>/dev/null; then ok "pre-push hook installed"
else warn "no pre-push hook: bash $HERE/setup.sh $REPO"; fi
[ -e "$REPO/.claude/launch.json" ] && ok ".claude/launch.json exists (servers.mjs uses it)" || warn "no .claude/launch.json: define the development servers there"

echo
echo "Next steps (a setup session with Claude; details: skill/team-setup/SKILL.md and docs/getting-started.md):"
echo "  a. inputs/PRODUCT_INPUT_<date>.md: the owner's decisions (IN-xx) and a code audit"
echo "  b. adapt role texts 00 to 05 to the project; evidence folder ../$PROJECT-evidence/"
echo "  c. Round 0 handoffs: handoffs/HANDOFF_<date>_advisor-tl.md and advisor-test.md (with headers)"
echo "  d. first launch: cd $REPO && $CLAUDE_BIN --remote-control --chrome  → accept the prompts → /exit"
echo "  e. node docs/team/runner/runner.mjs background && node docs/team/runner/runner.mjs autostart"
echo "  f. node docs/team/runner/runner.mjs advisor \"Write the release goal with me\""
