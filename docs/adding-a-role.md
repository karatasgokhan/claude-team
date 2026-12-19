# Changing the team

The runner does not know the roles in advance. It reads them from `docs/team/team.json` in your project, so you can
remove a role you do not need or add one of your own.

## Team sizes

`install-team.sh` takes `--team`:

| Size | Roles |
|---|---|
| `minimal` | Product Lead, Developer, Tester |
| `standard` | minimal + Tech Lead, Release Manager |
| `full` (default) | standard + Designer, Chief Advisor |

When a role is absent, another role takes over its duties; the table is in `00_COMMON_RULES.md` §8. To grow the team
later, add the role's entry to `team.json` (copy it from `template/team.json`) and run `install-team.sh` again: it
copies the missing role file and leaves everything else untouched.

## Removing a role

1. Delete its entry under `roles` in `team.json`, and its key from `conflicts_with_dev` and `archive`.
2. Delete its role file from `docs/team/`.
3. Restart the runner.

A handoff addressed to a role that is not in `team.json` is skipped and reported to you.

## Adding your own role

The repository ships one example, a Security Reviewer (`template/extra-roles/08_SECURITY_REVIEWER.md`). The steps are
the same for any role.

**1. Pick a key.** Short, lowercase, letters only: it is what goes into `from:` and `to:` in handoff headers. The
keys `owner`, `dev`, `release` and `advisor` have a fixed meaning in the runner (see below); do not reuse them for
something else.

**2. Write the role file** in `docs/team/`, e.g. `08_SECURITY_REVIEWER.md`. Follow the shape of the existing ones:

- who you are (expertise, and the one thing this role is for)
- read first (common rules, the handoff, the documents this role needs)
- scope and method
- output: the report file and its name pattern, and who it hands off to
- what this role does not do

Keep it short. A role text is read in full at the start of every session of that role.

**3. Register it in `team.json`:**

```json
"roles": {
  "sec": { "name": "Security Reviewer", "file": "08_SECURITY_REVIEWER.md", "model": "claude-opus-5-5", "effort": "medium", "mode": "auto" }
},
"archive": {
  "sec": ["security/SECURITY_REVIEW_"]
}
```

- `mode` is the Claude Code permission mode the session opens in (`auto`, `plan`, ...).
- `archive` lists the name prefixes of the reports this role writes; the runner keeps the newest of each and moves
  the older ones to `archive/`.
- Add the key to `conflicts_with_dev` if the role uses the running system (the database, the development servers)
  and so must not run at the same time as the Developer. A role that only reads code does not need it.

**4. Tell the others it exists.** In `00_COMMON_RULES.md`: add the key to the header description in §7.1, the role's
folder and documents to the ownership layout in §4, and its finding prefix to the id list in §5. In the Product
Lead's role text, add when to hand off to it and what to do with its report.

**5. Restart the runner** and check with a dry run:

```bash
node docs/team/runner/runner.mjs start --dry
```

## What the runner assumes about keys

| Key | Fixed behavior |
|---|---|
| `owner` | Not a session. A handoff to `owner` notifies you; you close it with `ack`. |
| `dev` | Never runs together with a role in `conflicts_with_dev`; does not open for a sprint past `last_sprint`. |
| `release` | With `hold_after_release`, the project waits for `resume` after its session finishes. |
| `advisor` | The `advisor "topic"` command writes a handoff to it. |

Every other key is treated the same way: one session at a time per role, opened when a handoff arrives.

## One limit: a second developer

All roles share one working folder and one branch, and the runner lets a single `dev` session run at a time. Two
roles that both write code at the same moment would overwrite each other. Splitting development into two parallel
roles (for example backend and frontend) is therefore not supported; give one Developer both, or run them one after
the other as two rounds.
