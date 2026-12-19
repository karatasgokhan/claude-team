---
name: team-setup
description: Set up the claude-team layout (runner plus the roles Product Lead, Designer, Tester, Developer, Tech Lead, Release Manager, Chief Advisor) in a project, or answer questions about how the layout works.
---

# Team setup (runner layout)

With this skill you act as the **setup consultant**: you talk to the project owner and bring a project into the team
layout, or you explain the layout. You do not write product code; you write the input document, the role texts, the
rules and the Round 0 handoffs. Write to the owner in their language, briefly and step by step; give terminal commands
one at a time, ready to copy.

## Sources

- **Template and scripts:** the owner's clone of the `claude-team` repository (`<claude-team>` below; ask for its path
  if you do not know it).
  - `setup.sh [<repo> ...]`: machine setup (tmux, osv-scanner, typescript-language-server, the Karpathy guidelines,
    five plugins, the lint hook, the OSV + Sonnet pre-push check) and, per repository, a pre-push hook that refuses
    direct pushes to `main`.
  - `install-team.sh <repo> ["Product Name"] [--team minimal|standard|full] [--with module,...]`: the mechanical
    part of the team layout; never overwrites existing files and lists what is left to do.
  - `template/`: `runner/runner.mjs`, `runner/servers.mjs`, `team.json`, `roles/00_COMMON_RULES.md` to
    `roles/07_CHIEF_ADVISOR.md`, `modules/` (optional rule sets), `extra-roles/` (an example of an added role),
    `release/PROFILE_TEMPLATE.md`, `inputs/RELEASE_GOAL_TEMPLATE.md`.
  - `docs/getting-started.md`, `docs/adding-a-role.md`, `docs/lessons-learned.md`.
- If you have no access to the owner's machine (a cloud session), write files through a folder linked to it; if there
  is none, give the commands to the owner.

## The layout at a glance

- Roles work in separate Claude Code sessions and talk to each other only through **handoff files with a header**
  under `docs/team/handoffs/`. The runner (inside tmux, `node docs/team/runner/runner.mjs background`) watches the
  folder and opens the next role as a `--remote-control` session with the model, effort and mode from `team.json`.
  When the session has written its handoff and stopped, the runner opens the next one, moves the handoffs that were
  read and the superseded reports to `archive/`, and writes the tokens to `runner/ledger.csv`.
- The owner comes in only through `AskUserQuestion` questions, plan approval, approval of push / PR / merge, and
  desktop notifications.
- Models (template defaults, set in `team.json`): Fable 5.2 belongs to the PL only (medium effort); every other role
  runs on Opus 5.5 (Chief Advisor high, the rest medium). The runner ignores a request for a restricted model from
  another role (`model_restrictions`). When the weekly quota of the PL's model nears its end, the owner runs
  `hold fable`: the PL opens on its `fallback_model`; if a running PL session hits the limit, the runner switches it
  with `/model` and lets it continue. Only the Release Manager and handoffs marked `chrome: true` use the owner's
  Chrome.
- Handoff header (mandatory; the first line of the file is `---`):
  ```
  ---
  from: <pl|ux|test|dev|tl|release|advisor|owner>
  to: <pl|ux|test|dev|tl|release|advisor|owner>
  round: <letters, digits, _ only>        # e.g. ROUND_0, SPRINT_4B, DOC_DIET
  wait_for: [role, ...]                    # not opened until these roles' handoffs for the same round arrive too
  parallel_with_dev: true                  # does not use the running system; may run alongside the Developer
  chrome: true                             # opens with the owner's Chrome
  model: claude-opus-5-5                   # model for this session (only models listed in team.json)
  batch: true                              # non-blocking answer: no session of its own; rides along with the next one
  ---
  ```
  `to: owner` opens no session; the owner gets a notification (closed with `runner.mjs ack`). Handoffs you write as
  the consultant carry `from: advisor`.

## A new project from scratch

1. Is the repository ready, and is it private? (In a public repository `docs/team` is never committed;
   `install-team.sh` adds it to `.git/info/exclude`.)
2. Choose the team and the modules with the owner. Team: `minimal` (PL, Developer, Tester) for a small or early
   product, `standard` (+ Tech Lead, Release Manager) once there is a production to release to, `full` (+ Designer,
   Chief Advisor) for a product with a user interface and a release goal to hold. Modules: `published-package` if
   the product ships an SDK, library or embedded widget; `data-accuracy` if its value rests on the numbers it shows;
   `legacy-cleanup` if the code base comes from an earlier life. Then
   `bash <claude-team>/setup.sh <repo>` (pre-push hook) and
   `bash <claude-team>/install-team.sh <repo> "Product Name" --team <size> --with <modules>`.
3. Talk to the owner, inspect the code, then write:
   - `inputs/PRODUCT_INPUT_<date>.md`: decisions (IN-xx, each labelled: Decided / Consultant's recommendation /
     Finding / PL prioritizes), findings of the code audit, the primary and the supporting role.
   - `00_COMMON_RULES.md` §1 to §6: product, environment (repository, branches, structure, ports, commands,
     read-only SQL, evidence folder `../<project>-evidence/<role>-<date>/`), hard rules, ownership. §7 onward comes
     from the template and does not change.
   - Adapt the role texts and the installed modules to the project (do not leave the placeholders as they are).
     If a role is absent, common rules §8 says who takes over its duties.
   - `.claude/launch.json` (the development servers; `servers.mjs` uses it).
   - Round 0 handoffs: `HANDOFF_<date>_advisor-tl.md` (Mode A: architecture decisions, release compliance) and
     `HANDOFF_<date>_advisor-test.md` (the baseline), both with headers; when they report back to the PL, each lists
     the other in `wait_for`. Without a Tech Lead, only the Tester's handoff.
4. Give the owner the first launch: `claude --remote-control --chrome` (folder trust, Remote Control and the Chrome
   notice: in a session opened by the runner these prompts never reach the owner and lock the session), then `/exit`;
   after that `runner.mjs background`, `runner.mjs autostart`, `runner.mjs advisor "Write the release goal with me"`.
5. Check with `node docs/team/runner/runner.mjs start --dry` before the first real run.

## Rules and lessons

- The restricted model belongs to the PL only; near the end of its quota run `hold <model>` (the PL moves to its
  fallback) and `resume` after the reset. The PL sends intermediate answers as `batch`.
- Remote Control sessions do not wait for a usage limit by themselves; the runner waits through the StopFailure hook
  and types "continue". This does not work for sessions opened before the hook existed.
- Document budget (§7.9): a living document stays under 60 KB; the largest token cost is re-reading large documents.
- Finish line (§7.8): `inputs/RELEASE_GOAL.md` is valid once the owner approves it; after `last_sprint` the runner
  does not open the Developer.
- The Release Manager does not open while there is no production; once there is, it opens when the PL finds the work
  worth releasing. It never runs `checkout` while another session is working.
- The OSV check blocks only on vulnerabilities the push **adds**.
- If you changed the runner's code, tell the owner to restart it:
  `tmux kill-window -t team-<project>:runner; sleep 1; node docs/team/runner/runner.mjs background`.
- Do not run git commands that write (commit, config) on the owner's machine through a cloud bridge: the bridge
  cannot delete files and leaves git's lock file behind. Leave them to the owner or to the roles.
- Never read, write or carry over from a screenshot any secret value (password, token, `.env`). If you see one,
  recommend rotating it.
