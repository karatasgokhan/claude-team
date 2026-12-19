# Lessons learned

These are the things that went wrong while this layout was used on real projects, and the rule each one turned into.
They explain why the runner and the role texts look the way they do.

## Sessions

- **First-run prompts lock an unattended session.** Folder trust, Remote Control and the Chrome notice never reach
  you in a session the runner opened; the session just sits there. Open `claude --remote-control --chrome` once by
  hand in each project. The `--chrome` matters: the Chrome notice is a separate prompt.
- **Several roles cannot share one browser.** Roles open with `--no-chrome` and use their own headless Chrome or a
  Playwright script. Only the Release Manager, or a handoff marked `chrome: true`, gets your real Chrome, and only
  one such session runs at a time.
- **The Developer and the roles that use the running system collide.** They share one database and one set of
  servers. The runner never runs the Developer together with a role in `conflicts_with_dev`, unless the handoff says
  `parallel_with_dev: true` (work that only reads code or documents).
- **Remote Control sessions do not wait for a usage limit on their own.** The runner catches the failed turn through
  a StopFailure hook, reads the reset time from the error, waits, and types the continuation. If the role has a
  fallback model, it switches the session with `/model` instead of waiting.

## Tokens

- **The largest cost is re-reading large documents.** Every role reads the common rules and the status documents in
  every session. A living document stays under the budget (60 KB by default); the owning role moves the old part to
  the archive at sprint close. `status` lists the documents that are over.
- **Archive as you go.** The runner archives the handoffs a session read, and of each report kind keeps only the
  newest. Waiting for the end of a sprint left too much on the table to re-read.
- **Not every answer deserves a session.** A short, non-blocking answer is marked `batch: true` and rides along with
  the role's next real session.
- **The most expensive model goes to one role.** `model_restrictions` reserves it for the Product Lead; the runner
  ignores a request for it from anyone else. Near the end of its quota, `hold <model>` moves the Product Lead to its
  fallback.

## Process

- **A team without a finish line never finishes.** The Chief Advisor writes the release goal with you, and
  `last_sprint` makes the runner refuse to open the Developer past it.
- **"Go, but not released" is a real outcome.** The Product Lead closes a round in one of three ways: Go to the
  Release Manager, Go but hold the release, or No-Go back to the Developer.
- **Evidence does not belong in the repository.** A test script left under `docs/` broke the project's type check,
  and three roles reported the same alarm separately. Scripts, screenshots and other evidence live in a folder
  outside the repository; a handoff marks a known issue as already reported.
- **The owner should only do the owner's work.** Questions with options, plan approval, approval of push and merge,
  and typing secret values. Everything else, including the release steps in the hosting dashboard, is prepared and
  carried out by a role, with your approval at each checkpoint.
- **After a release, stop.** With `hold_after_release` the project waits for `resume`, so you look at production
  before the team starts the next round.

## Release

- **The Release Manager never touches a secret value.** It opens the field; you type the value. It never reads
  `.env`, never clicks "show", and never copies a value into a report or a screenshot.
- **The order of the steps is binding:** variables, database backup, merge, verification, removal of old variables.
- **A push to `main` is a deployment.** The local pre-push hook refuses it; `main` moves only through a merged pull
  request.
- **Block only on what the push adds.** The dependency scan compares the lockfile at the pushed commit with the
  lockfile at the base. Known vulnerabilities that were already there are reported as a count and do not block.

## Not yet proven

- Linux. The runner is plain Node and tmux, but notifications and autostart are macOS-only and nothing else was
  tested there.
- Large teams of humans. This was built for one owner and one repository.
