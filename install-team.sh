#!/bin/bash
# Installs the team layout (runner + role descriptions) into a project. It does the mechanical steps only; the
# setup work (product input, adapting the role texts, Round 0 handoffs) is listed at the end. Existing files are
# never overwritten, except the runner scripts, which are refreshed on every run.
#
#   bash install-team.sh <project folder> ["Product Name"] [--team minimal|standard|full] [--with module,module]
#
#   --team   minimal: Product Lead, Developer, Tester · standard: + Tech Lead, Release Manager
#            full (default): + Designer, Chief Advisor. Only used when docs/team/team.json does not exist yet.
#   --with   optional modules from template/modules/: published-package, data-accuracy, legacy-cleanup
#
set -euo pipefail
ok() { printf '  ✓ %s\n' "$1"; }
skip() { printf '  · %s\n' "$1"; }
warn() { printf '  ! %s\n' "$1"; }
usage() { sed -n '2,11p' "$0"; exit 1; }

HERE="$(cd "$(dirname "$0")" && pwd)"
TEMPLATE="$HERE/template"
[ -d "$TEMPLATE" ] || { echo "Template not found: $TEMPLATE"; exit 1; }

TEAM_SIZE=full
MODULES=""
ARGS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --team) [ $# -ge 2 ] || usage; TEAM_SIZE="$2"; shift 2 ;;
    --with) [ $# -ge 2 ] || usage; MODULES="$2"; shift 2 ;;
    --*) echo "Unknown option: $1"; usage ;;
    *) ARGS+=("$1"); shift ;;
  esac
done
[ ${#ARGS[@]} -ge 1 ] || usage
case "$TEAM_SIZE" in
  minimal) ROLES="pl dev test" ;;
  standard) ROLES="pl dev test tl release" ;;
  full) ROLES="pl ux test dev tl release advisor" ;;
  *) echo "Unknown team: $TEAM_SIZE (minimal, standard or full)"; exit 1 ;;
esac
for m in ${MODULES//,/ }; do
  [ -f "$TEMPLATE/modules/$m.md" ] || { echo "Unknown module: $m (available: $(cd "$TEMPLATE/modules" && ls *.md | sed 's/\.md$//' | tr '\n' ' '))"; exit 1; }
done

REPO="$(cd "${ARGS[0]}" && pwd)"
git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "Not a git repository: $REPO"; exit 1; }
PROJECT="$(basename "$REPO")"
PRODUCT="${ARGS[1]:-$PROJECT}"
TEAM="$REPO/docs/team"
echo "Team layout → $REPO (project: $PROJECT, product name: $PRODUCT)"

echo "1. Tools"
for c in node tmux gh git; do command -v "$c" >/dev/null 2>&1 && ok "$c" || warn "$c missing (brew install $c)"; done
command -v node >/dev/null 2>&1 || { echo "node is required."; exit 1; }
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
if [ -e "$TEAM/team.json" ]; then skip "docs/team/team.json already exists; left untouched (--team ignored)"; else
  # The template lists the full team; keep only the roles of the chosen size.
  sed -e "s#<project-name>#$(esc "$PROJECT")#g" "$TEMPLATE/team.json" | node -e '
    const [claude, ...keep] = process.argv.slice(1);
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const cfg = JSON.parse(s);
      const pick = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => keep.includes(k)));
      cfg.claude_command = claude;
      cfg.roles = pick(cfg.roles);
      cfg.archive = pick(cfg.archive);
      cfg.conflicts_with_dev = cfg.conflicts_with_dev.filter((k) => keep.includes(k));
      if (!cfg.roles.release) delete cfg.hold_after_release;
      // One role per line, like the template.
      const roles = Object.entries(cfg.roles).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v).replace(/":/g, "\": ").replace(/,"/g, ", \"")}`).join(",\n");
      const out = JSON.stringify({ ...cfg, roles: "@ROLES@" }, null, 2).replace("\"@ROLES@\"", `{\n${roles}\n  }`);
      process.stdout.write(out + "\n");
    });' "$CLAUDE_BIN" $ROLES > "$TEAM/team.json"
  ok "docs/team/team.json ($TEAM_SIZE team: $ROLES; last_sprint 6 until the release goal settles it)"
fi
# Role keys and their files come from the installed team.json, so a re-run follows what the project actually uses.
ROLE_FILES="$(node -e 'const c = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); console.log(Object.values(c.roles).map((r) => r.file).filter(Boolean).join("\n"))' "$TEAM/team.json")"
HAS() { node -e 'const c = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); process.exit(c.roles[process.argv[2]] ? 0 : 1)' "$TEAM/team.json" "$1"; }
HAS release && copy_once "$TEMPLATE/release/PROFILE_TEMPLATE.md" "$TEAM/release/PROFILE.md"
copy_once "$TEMPLATE/inputs/RELEASE_GOAL_TEMPLATE.md" "$TEAM/inputs/RELEASE_GOAL.md"

echo "3. Role descriptions and common rules"
copy_once "$TEMPLATE/roles/00_COMMON_RULES.md" "$TEAM/00_COMMON_RULES.md"
while IFS= read -r f; do
  [ -n "$f" ] || continue
  if [ -f "$TEMPLATE/roles/$f" ]; then copy_once "$TEMPLATE/roles/$f" "$TEAM/$f"
  elif [ -f "$TEMPLATE/extra-roles/$f" ]; then copy_once "$TEMPLATE/extra-roles/$f" "$TEAM/$f"
  elif [ -e "$TEAM/$f" ]; then skip "docs/team/$f (your own role)"
  else warn "docs/team/$f is listed in team.json but does not exist (see docs/adding-a-role.md)"; fi
done <<EOF
$ROLE_FILES
EOF
warn "the role texts are templates: fill in the product, environment, ports and commands (placeholders look like <this>)"

if [ -n "$MODULES" ]; then
  echo "   Modules"
  mkdir -p "$TEAM/modules"
  for m in ${MODULES//,/ }; do copy_once "$TEMPLATE/modules/$m.md" "$TEAM/modules/$m.md"; done
fi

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
echo "  b. adapt the role texts to the project; evidence folder ../$PROJECT-evidence/"
if HAS tl; then echo "  c. Round 0 handoffs: handoffs/HANDOFF_<date>_advisor-tl.md and advisor-test.md (with headers)"
else echo "  c. Round 0 handoff: handoffs/HANDOFF_<date>_advisor-test.md (the baseline; with a header)"; fi
echo "  d. first launch: cd $REPO && $CLAUDE_BIN --remote-control --chrome  → accept the prompts → /exit"
echo "  e. node docs/team/runner/runner.mjs background && node docs/team/runner/runner.mjs autostart"
HAS advisor && echo "  f. node docs/team/runner/runner.mjs advisor \"Write the release goal with me\"" || true
