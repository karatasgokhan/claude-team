# claude-team

Run a small software team of Claude Code sessions on your own repository: a Product Lead, a Developer and a Tester,
and if you want them a Tech Lead, a Release Manager, a Designer and a Chief Advisor. Each role is a separate session
with its own instructions. They talk to each other only through handoff files, and a small runner opens the next session when a
handoff arrives. You stay the project owner: you answer questions, approve plans and approve every push and merge.

No framework and no dependencies: one Node script, tmux, and Markdown files in your repository.

<!-- Add a screenshot or a short GIF of the tmux session here: docs/images/runner.png -->

## How it works

```
                 handoffs/HANDOFF_<date>_<from>-<to>.md
                 ┌───────────────────────────────────────┐
                 ▼                                       │
  Product Lead ──► Designer ──► Developer ──► Tester ────┤
       ▲                            │                    │
       │                            └────► Tech Lead ────┤
       │                                                 │
       ├──► Release Manager (push, PR, merge, verify) ───┘
       │
  Chief Advisor (release goal, scope, when to stop)        you: questions, plan approval, push / merge approval
```

1. A role finishes its work, writes its report, and writes a handoff file addressed to the next role. The handoff has
   a small header (`from`, `to`, `round`).
2. The runner sees the file, checks that the next role may start (no clash with a running session, no usage limit,
   all the handoffs it waits for have arrived) and opens that role in a new tmux window as a Claude Code session with
   the model, effort and permission mode set in `team.json`.
3. When that session stops and has written its own handoff, the runner records its token usage, archives the handoffs
   it read and the reports it superseded, and opens the next role.
4. When a session stops without a handoff (a plan to approve, a question for you), or a handoff is addressed to
   `owner`, you get a desktop notification. With Remote Control you can answer from your phone.

The runner never calls a model itself. It only starts sessions, watches files and keeps the books.

## What you get

- **Role descriptions** (`template/roles/`): common rules plus seven roles, written as binding operating
  instructions with report formats, severity scale, definition of ready and done, and ownership of every document.
- **A team you size yourself**: three roles, five or all seven, and a documented way to add your own
  ([docs/adding-a-role.md](docs/adding-a-role.md), with a Security Reviewer as the example).
- **Optional modules** (`template/modules/`): extra rules for products that publish a package or SDK, products whose
  value rests on the numbers they show, and code bases with a past to clean up. The core stays lean without them.
- **The runner** (`template/runner/runner.mjs`): scheduling, a token ledger per round and role, automatic archiving,
  usage-limit handling (waits for the reset, or moves the session to a fallback model), a daily session cap, a
  "last sprint" stop tied to a release goal, a document budget warning, and autostart at login.
- **A server helper** (`template/runner/servers.mjs`): starts and stops the development servers defined in
  `.claude/launch.json`, because sessions opened by the runner have no desktop preview tools.
- **Safety by design**: the Developer works in plan mode; nobody pushes to `main`; the Release Manager never touches
  a secret value and asks for approval at every checkpoint; a pre-push hook scans new dependencies (OSV) and reviews
  the pushed diff.
- **A setup skill** (`skill/team-setup/`): lets a Claude session act as your setup consultant and adapt the role texts
  to your project.

## Requirements

- macOS (notifications and autostart are macOS-only; the runner itself is plain Node and tmux, but Linux is untested)
- [Claude Code](https://claude.com/claude-code) with a paid plan, signed in on the machine
- Node.js 18 or newer, tmux, git, and the GitHub CLI (`gh`)
- A git repository you want the team to work on

The template's default models are Fable 5.2 for the Product Lead and Opus 5.5 for everyone else. Change them in
`team.json` to whatever your plan includes.

## Quick start

```bash
git clone https://github.com/karatasgokhan/claude-team.git
```

Optional machine setup (read "Machine setup" below first; it changes your global Claude Code configuration):

```bash
bash claude-team/setup.sh /path/to/your-project
```

Install the team layout into your project:

```bash
bash claude-team/install-team.sh /path/to/your-project "Product Name"
```

Or start smaller, and add the modules that fit your product:

```bash
bash claude-team/install-team.sh /path/to/your-project "Product Name" --team minimal --with data-accuracy
```

| `--team` | Roles |
|---|---|
| `minimal` | Product Lead, Developer, Tester |
| `standard` | minimal + Tech Lead, Release Manager |
| `full` (default) | standard + Designer, Chief Advisor |

| `--with` | Install it when |
|---|---|
| `published-package` | the product publishes code for outside users or runs inside someone else's application (SDK, library, widget) |
| `data-accuracy` | the product's value rests on the numbers it shows (dashboards, reports, metrics) |
| `legacy-cleanup` | the code base has an earlier life to clean up (an internal tool going public, a rename in progress) |

This creates `docs/team/` in your project with the runner, `team.json` and the role texts. Nothing existing is
overwritten. The role texts are templates: sections 1 and 2 of `00_COMMON_RULES.md` (product and environment) and the
placeholders in the role files must be filled in for your project. The fastest way is to let Claude do it with the
setup skill; see [docs/getting-started.md](docs/getting-started.md) for the full walkthrough.

Then, from your project root:

```bash
node docs/team/runner/runner.mjs start --dry
```

```bash
node docs/team/runner/runner.mjs background
```

## Handoff files

A handoff is a Markdown file in `docs/team/handoffs/` whose first lines are a header:

```
---
from: pl
to: dev
round: SPRINT_2
wait_for: [ux]              # optional: do not open until the Designer's handoff for this round is here too
parallel_with_dev: true     # optional: this work does not use the running system; may run alongside the Developer
chrome: true                # optional: open with your own Chrome (e.g. a live check behind an access gate)
model: claude-opus-5-5      # optional: another model for this session (must be listed in team.json)
batch: true                 # optional: non-blocking answer; rides along with the role's next session
---
# Handoff: Product Lead → Developer · 2026-12-19
...
```

Roles are the keys in your `team.json` (`pl`, `ux`, `test`, `dev`, `tl`, `release`, `advisor` in the full team)
plus `owner`. Handoffs to the same role in the same
round open one session together. A handoff to `owner` opens nothing; you are notified and close it with `ack`.

## Commands

Run from your project root.

| Command | What it does |
|---|---|
| `node docs/team/runner/runner.mjs start --dry` | Shows what would open; opens nothing |
| `node docs/team/runner/runner.mjs background` | Starts the runner inside tmux; the terminal can be closed |
| `node docs/team/runner/runner.mjs status` | Sessions, waiting handoffs and why each one waits |
| `node docs/team/runner/runner.mjs ledger` | Tokens per round and role |
| `node docs/team/runner/runner.mjs retry <handoff>` | Re-queues an unfinished or corrected handoff |
| `node docs/team/runner/runner.mjs advisor "topic"` | Calls the Chief Advisor |
| `node docs/team/runner/runner.mjs hold [all\|<model>]` | No new sessions on that model, e.g. `hold fable`; a role with a fallback model opens on it |
| `node docs/team/runner/runner.mjs resume` | Lifts holds and usage-limit waits |
| `node docs/team/runner/runner.mjs ack [handoff ...]` | Marks handoffs addressed to you as read and archives them |
| `node docs/team/runner/runner.mjs autostart [off]` | Starts the runner at login (macOS LaunchAgent) |
| `node docs/team/runner/servers.mjs status \| start \| stop \| log <name>` | Development servers from `.claude/launch.json` |
| `tmux attach -t team-<project>` | Watch the sessions (Ctrl+B N: next window, Ctrl+B D: detach) |

## Configuration: `team.json`

| Key | Meaning |
|---|---|
| `project`, `tmux_session` | Names; filled in by `install-team.sh` |
| `claude_command` | Path to the `claude` binary |
| `remote_control` | Open sessions with `--remote-control`, so you can answer from the Claude app |
| `roles.<key>` | `name`, `file` (role text), `model`, optional `fallback_model`, `effort`, `mode` (permission mode), optional `chrome` |
| `model_restrictions` | Models reserved for some roles, e.g. `{ "claude-fable-5-2": ["pl"] }` |
| `conflicts_with_dev` | Roles that never run at the same time as the Developer (they share the running system) |
| `archive` | Per role, the report name prefixes of which only the newest stays; older ones move to `archive/` |
| `close_delay_sec` | How long a finished session's window stays open |
| `daily_session_cap` | Sessions per day; 0 turns the cap off |
| `last_sprint` | The Developer does not open for a sprint past this number until you update the release goal |
| `doc_budget_kb` | `status` warns about living documents larger than this |
| `hold_after_release` | After the Release Manager finishes, nothing opens until `resume` |

## Machine setup

`setup.sh` is optional and opinionated. It is what the role texts assume, but the runner works without it. It:

- installs tmux and osv-scanner with Homebrew, and typescript-language-server with npm, if they are missing
- appends the [Karpathy coding guidelines](https://github.com/multica-ai/andrej-karpathy-skills) to
  `~/.claude/CLAUDE.md` (downloaded from that repository at a pinned commit; a backup of your file is kept)
- installs five Claude Code plugins at user scope: typescript-lsp, security-guidance, claude-md-management, hookify,
  context7
- copies two hooks to `~/.claude/hooks` and registers the first in `~/.claude/settings.json` (a backup is kept):
  a lint hook that runs your project's own Prettier and ESLint on each file Claude edits, and a pre-push check
- for each repository you pass: installs a local pre-push hook that refuses direct pushes to `main` and runs the
  check, which blocks on vulnerabilities the push **adds** to a lockfile (osv-scanner) and on serious findings in a
  security review of the pushed diff (`claude -p --model sonnet`)

Read the script before you run it. Skip a blocked push on purpose with `git push --no-verify`.

## Limits and honest notes

- Built and used by one person on a handful of projects. Expect rough edges.
- The roles spend real tokens. Start with `start --dry`, keep `daily_session_cap` low, and read the ledger.
- The role texts are long and strict on purpose. They are a starting point; adapt them to your product and remove
  what you do not need.
- In a public repository, `install-team.sh` keeps `docs/team/` out of your commits (`.git/info/exclude`): handoffs
  and reports describe your product's weaknesses in detail.
- A session opened by the runner cannot answer first-run prompts (folder trust, Remote Control, Chrome). Open
  `claude --remote-control --chrome` once by hand in the project and accept them before you start the runner.

More in [docs/lessons-learned.md](docs/lessons-learned.md).

## License

[MIT](LICENSE)
