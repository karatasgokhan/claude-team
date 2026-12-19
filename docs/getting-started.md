# Getting started

This walkthrough takes a project from nothing to its first running round. Plan for about an hour, most of it spent
on step 3.

## 1. Install the layout

```bash
bash claude-team/install-team.sh /path/to/your-project "Product Name"
```

Add `--team minimal` or `--team standard` for a smaller team, and `--with <module,...>` for the optional modules
(`published-package`, `data-accuracy`, `legacy-cleanup`); the README lists when each one fits. You can grow the team
later, see [adding-a-role.md](adding-a-role.md).

The script creates `docs/team/` in your project:

```
docs/team/
  00_COMMON_RULES.md ... 07_CHIEF_ADVISOR.md   role texts (templates; only the roles of your team)
  modules/                                      optional rule sets, if you asked for any with --with
  team.json                                     models, effort, modes, scheduling rules
  handoffs/                                     where roles write to each other
  archive/                                      read handoffs and superseded reports
  inputs/RELEASE_GOAL.md                        what "done" means for this release
  release/PROFILE.md                            fixed facts about how the project is released (names only, no secrets)
  runner/                                       runner.mjs, servers.mjs, local state (not committed)
```

It never overwrites an existing file, so it is safe to run again; only the two runner scripts are refreshed.

## 2. Define the development servers

Sessions opened by the runner start and stop your servers through `servers.mjs`, which reads `.claude/launch.json`
in your project root:

```json
{
  "version": "0.0.1",
  "configurations": [
    { "name": "web", "runtimeExecutable": "npm", "runtimeArgs": ["run", "dev"], "port": 3000 }
  ]
}
```

## 3. Adapt the role texts

The role texts are written as templates. Placeholders look like `<this>`. At minimum fill in:

- `00_COMMON_RULES.md` §1 (product and context) and §2 (environment: repository, branches, ports, commands,
  evidence folder). §3 to §7 are general and can stay as they are.
- The persona and reading list at the top of each role file.
- `team.json`: models your plan includes, and `last_sprint`.

The quickest way is to let Claude do it. Copy the setup skill once:

```bash
mkdir -p ~/.claude/skills && cp -r claude-team/skill/team-setup ~/.claude/skills/
```

Then open Claude Code in your project and ask it to set up the team with the `team-setup` skill. It will interview
you, read the code, write `inputs/PRODUCT_INPUT_<date>.md`, adapt the role texts and write the Round 0 handoffs.

## 4. Write the first handoffs (Round 0)

If you did not use the skill, write them by hand. A typical Round 0 asks the Tech Lead for the architecture baseline
and the Tester for a quality baseline, and both report back to the Product Lead (in a minimal team there is no Tech
Lead: write only the Tester's handoff, without `wait_for`):

`docs/team/handoffs/HANDOFF_2026-12-19_advisor-tl.md`

```
---
from: advisor
to: tl
round: ROUND_0
---
# Handoff: setup consultant → Tech Lead

Your task: Mode A. Record the architecture decisions that exist in the code today and what blocks a release.
When you finish: hand off to the PL with `wait_for: [test]`.
```

Write a second one to `test` the same way (`wait_for: [tl]` on its way back). The Product Lead then opens once, with
both reports in hand, and plans the first sprint.

## 5. First launch by hand

A session opened by the runner cannot answer first-run prompts. Clear them once:

```bash
claude --remote-control --chrome
```

Accept folder trust, Remote Control and the Chrome notice, then type `/exit`.

## 6. Start the runner

```bash
node docs/team/runner/runner.mjs start --dry
```

The dry run prints which role would open for which handoffs, and why anything waits. If it looks right:

```bash
node docs/team/runner/runner.mjs background
```

```bash
tmux attach -t team-<project>
```

Optional: start it at every login.

```bash
node docs/team/runner/runner.mjs autostart
```

## 7. Set the finish line

A team without a finish line keeps finding work. Ask the Chief Advisor to write the release goal with you (without
a Chief Advisor in the team, fill in `inputs/RELEASE_GOAL.md` with the Product Lead instead):

```bash
node docs/team/runner/runner.mjs advisor "Write the release goal with me"
```

The result is `inputs/RELEASE_GOAL.md`. Once you approve it, set `last_sprint` in `team.json` to match: the runner
will not open the Developer for a later sprint until you change it.

## Day to day

- You are notified when a role needs you. Everything else runs without you.
- `status` tells you what is running and why each waiting handoff waits.
- `ledger` tells you what each round cost.
- Something stuck? Fix the handoff file and run `retry <handoff>`.
- Near the end of a model's weekly quota: `hold <model>`; after the reset: `resume`.
- After you change `runner.mjs` or `team.json`, restart the runner:
  `tmux kill-window -t team-<project>:runner; sleep 1; node docs/team/runner/runner.mjs background`.
