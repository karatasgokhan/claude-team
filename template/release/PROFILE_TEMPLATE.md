# Release profile: <project-name>

> The project's unchanging release information. The Release Manager fills it in with the owner at the first release;
> after that, only what changes is updated.
> **No secret values are written here** (password, key, token, connection string, email). Only names and places.
> File path: `docs/team/release/PROFILE.md`.

## Repository

| Topic | Value |
|---|---|
| Local folder | `<absolute path to the repository>` |
| GitHub | `<owner>/<repo>` (private / public) |
| Main branch | `main`: merge = going to production (once releases have started) |
| Merge | By PR, "Create a merge commit" |
| Branch protection | yes / no |

## Production

| Topic | Value |
|---|---|
| Address | `https://<subdomain>.<domain>` |
| DNS | `<DNS provider, e.g. Cloudflare>`; is there a wildcard record; when a specific record is added, the A record for the same name is added too |
| Access gate | `<access provider, e.g. Cloudflare Access>`: yes / no; exceptions (paths) |
| Server | `<hosting provider and server size>`, shared / dedicated |
| Management | `<deployment platform, e.g. Coolify, Vercel, Render>`, project name: `<...>` |
| Maintenance windows | `<times and time zone, or "none">`: if one is less than 30 minutes away, do not start a build |

## Applications (on the deployment platform)

| Application | What | Build | Health endpoint |
|---|---|---|---|
| `<project>-web` | | `<build method, e.g. Dockerfile / Nixpacks>` | `<e.g. /api/health>` |
| `<project>-api` | | | |

## Services

| Service | Shared? | Note |
|---|---|---|
| `<database, e.g. PostgreSQL>` | `<e.g. shared server, separate database <...>>` | other databases are not touched |
| `<queue or cache, e.g. Redis>` | | |

## Variables (names only)

| Name | Application | Build-time flag | Secret | Note |
|---|---|---|---|---|

## Database backup and rollback

- Backup method (before a release with a migration):
- Rollback: redeploy the previous merge commit; the database is not rolled back.

## Known pitfalls

-
