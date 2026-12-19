#!/bin/bash
# git pre-push: dependency scan when a lockfile changed, then a security review of the pushed diff.
# Blocks the push on a finding. Skip once with: git push --no-verify
#
# Dependency scan: blocks only on vulnerabilities the push ADDS — the lockfile at the pushed commit is compared with
# the lockfile at the base (the remote branch, or its merge-base with origin/main for a new branch). Known
# vulnerabilities that are already on the base are reported as a count and do not block.
# PRE_PUSH_SKIP_REVIEW=1 skips the review step (for testing the scan alone).
ZERO=0000000000000000000000000000000000000000
status=0
tmp=$(mktemp -d "${TMPDIR:-/tmp}/pre-push.XXXXXX")
trap 'rm -rf "$tmp"' EXIT

# Prints "package|vulnerability-id" lines for one lockfile (empty when there is nothing or the scan failed).
scan_ids() { # $1 = lockfile path on disk
  local out
  out=$(osv-scanner scan source --lockfile "$1" --format json 2>/dev/null)
  [ -z "$out" ] && return 2
  printf '%s' "$out" | node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      let j; try { j = JSON.parse(s); } catch { process.exit(2); }
      const ids = new Set();
      for (const r of j.results || []) for (const p of r.packages || []) {
        const name = (p.package && p.package.name) || "?";
        const groups = (p.groups || []).map((g) => [...(g.ids || [])].sort()[0]).filter(Boolean);
        const list = groups.length ? groups : (p.vulnerabilities || []).map((v) => v.id);
        for (const id of list) ids.add(`${name}|${id}`);
      }
      process.stdout.write([...ids].sort().join("\n") + (ids.size ? "\n" : ""));
    });'
}

while read -r _local_ref local_sha _remote_ref remote_sha; do
  [ "$local_sha" = "$ZERO" ] && continue # branch delete
  if [ "$remote_sha" = "$ZERO" ]; then
    base=$(git merge-base "$local_sha" origin/HEAD 2>/dev/null || git merge-base "$local_sha" origin/main 2>/dev/null)
  else
    base=$remote_sha
  fi
  [ -z "$base" ] && continue

  if command -v osv-scanner >/dev/null 2>&1 && command -v node >/dev/null 2>&1; then
    for lock in $(git diff --name-only "$base" "$local_sha" | grep -E '(^|/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$'); do
      name=$(basename "$lock")
      mkdir -p "$tmp/head" "$tmp/base"
      rm -f "$tmp/head/$name" "$tmp/base/$name"
      git show "$local_sha:$lock" > "$tmp/head/$name" 2>/dev/null || continue # lockfile deleted by the push
      head_ids=$(scan_ids "$tmp/head/$name") || { echo "pre-push: osv-scanner could not read $lock; scan skipped (push not blocked)."; continue; }
      base_ids=""
      if git show "$base:$lock" > "$tmp/base/$name" 2>/dev/null; then
        base_ids=$(scan_ids "$tmp/base/$name") || base_ids=""
      fi
      new=$(comm -13 <(printf '%s\n' "$base_ids" | sed '/^$/d' | sort -u) <(printf '%s\n' "$head_ids" | sed '/^$/d' | sort -u))
      n_head=$(printf '%s\n' "$head_ids" | sed '/^$/d' | wc -l | tr -d ' ')
      n_base=$(printf '%s\n' "$base_ids" | sed '/^$/d' | wc -l | tr -d ' ')
      n_new=$(printf '%s\n' "$new" | sed '/^$/d' | wc -l | tr -d ' ')
      echo "pre-push: osv-scanner → $lock: $n_base known vulnerabilities on the base, $n_head in this push; newly added: $n_new"
      if [ "$n_new" -gt 0 ]; then
        echo "pre-push: vulnerabilities added by this push (package|id):"
        printf '%s\n' "$new" | sed '/^$/d' | sed 's/^/  /'
        status=1
      fi
    done
  fi

  if [ "${PRE_PUSH_SKIP_REVIEW:-0}" != "1" ] && command -v claude >/dev/null 2>&1; then
    diff=$(git diff "$base" "$local_sha" -- . ':(exclude)*.lock' ':(exclude)package-lock.json' ':(exclude)pnpm-lock.yaml' | head -c 150000)
    [ -z "$diff" ] && continue
    echo "pre-push: security review (Sonnet)…"
    out=$(printf '%s' "$diff" | claude -p --model sonnet "Review this git diff for security vulnerabilities: injection, XSS, SSRF, IDOR, authentication or authorization bypass, hardcoded secrets, path traversal, unsafe deserialization. Report only findings you are highly confident are real and serious, each with file, line and a one-line fix. The first line of your answer must be exactly PASS or BLOCK." 2>/dev/null)
    if [ -z "$out" ]; then
      echo "pre-push: the review did not run (claude gave no answer); push not blocked."
    else
      echo "$out"
      [ "$(printf '%s' "$out" | head -1 | tr -d '[:space:]')" = "BLOCK" ] && status=1
    fi
  fi
done
[ $status -ne 0 ] && echo "Push blocked. Fix the findings, or skip on purpose with: git push --no-verify"
exit $status
