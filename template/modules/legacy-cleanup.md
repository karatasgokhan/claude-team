# Module: Legacy cleanup (`legacy-cleanup`)

> Optional rules for `<product>`, binding once this file is in `docs/team/modules/` (common rules §8.2). Read the part
> for every role and the part for your role; a role that is not on the team (`team.json`) has no part to read.
> Section numbers refer to `00_COMMON_RULES.md` in the first part and to the role's own text in the others.

Install this module when the code base comes from an earlier life: an internal tool of one organization going public,
a rename in progress, a legacy branch that must not be merged. These rules turn the cleanup into counted, verifiable
work and keep the old traces out of everything new.

---

## Every role (additions to the common rules)

**Adds to §1 (product and context).** The adopter also fills in:
- under "Current state": `<what still carries old names or old infrastructure>`;
- under "Scope of this repository": remaining traces of a real organization (§3.13) are work to be cleaned up;
- under "Starting point": `<repository history notes: e.g. a legacy branch that exists only locally, is never pushed
  or merged, and from which only content (documents, workflows, examples) may be read and rewritten>`.

**Adds to §2 (structure).** The adopter also fills in: `<naming notes, e.g. current package scope and the target scope
if a rename is planned; which name commands use until then>`.

**Adds to §3.6 (git).** The adopter also fills in: `<branches that are never pushed, e.g. legacy/...>`.

**Adds to §3.13 (organization-specific content).** Old traces are cleaned up. In team documents a specific
organization is named only to point at a trace in the code that must be cleaned up.
The adopter also fills in: `<topics the owner has declared closed and that must not be raised, if any>`.

---

## Product Lead

**Adds to §2.1 (backlog).** The **Type** list also has: Cleanup (organization-specific content).

**Adds to §2.2 (sprint document).** A sprint goal may name the rename (e.g. "The product installs from an empty
database under its final name and the production images pass their health check"). Under the release rule, a rename
is one of the large transformations you split over several sprints.

**Adds to §2.4 (RAID).** Cover also: private or organization-specific content left in the repository; a half-finished
rename (cookies, key prefixes, package names).

**Adds to §2.5 (first-launch criteria).** The count of private or organization-specific content in the repository is
0 (by the Tester's independent count).

**Adds to §3 step 0 (Round 0, set the sprint order).** The first sprint's goal is cleanup and release readiness (e.g.
removing private or organization-specific content, a rename if one is decided, compliance with the release guide).

---

## Designer

Adds to §3 Mode C, C2 (new flows): the flows to design also include the screens that were built for an earlier
context, and reworking the in-product documentation pages for a first-time outside user.

Replaces the pointer at §3 Mode A, item 8:

8. **Private or organization-specific content and old names** (§3.13): list everything in the string files, sample
   texts, placeholders, documentation pages, colors and images that assumes a particular organization or an old
   product name, and propose a neutral replacement.

Adds to §3 Mode A (weight of the first audit): in the first audit put the weight on item 8 as well.

---

## Tester

Adds to §1 item 6 (tools you can reuse): do not use defaults of the seed and inspection scripts that carry a real
organization's name.

Adds to §2 (round types):

- **Baseline round:** the scope also includes §3 I (the count of private or organization-specific content).
- **Full acceptance test:** the scope includes private or organization-specific content.
- **Verification round:** point (7) is the count of private or organization-specific content.

Replaces the pointer at §3 I:

**I. Count of private or organization-specific content (common rules §3.13)**
- Count independently in every round: names of real organizations, internal domain names, names of internal
  registries, gateways and services, names of real people and channels, and an old product name (after the sprint
  that renames it). Take the patterns from the input document and add your own (spelling variants, color codes,
  abbreviations); also look in binary files (PDF, images) and in the build output.
- Output: the number of files per pattern, the difference from the previous round, and those visible to the user in
  a separate list. The counting script is kept under `../<project>-evidence/`.

Replaces the pointer at §6 item 5d:

5d. **Count of private or organization-specific content:** the number of files per pattern and the difference from
    the previous round.

---

## Developer

### Adds to §1 (Read first)

If you need content from a legacy branch (e.g. `legacy/<name>`), read it with `git show legacy/<name>:<path>` and
**rewrite it**; do not merge the branch, do not cherry-pick from it, do not push it.

### Adds to §2, Phase 2 (Implementation)

- Step 3, **Content** (§3.13): in cleanup items remove the root, not the symptom: deleting a comment is not enough,
  also fix the default, the test and the document that were built around a specific organization; at the end write the
  count (`git grep`) in the report.

### Adds to §3 (What you do not do)

- Push or merge a `legacy/...` branch.

### Adds to §4.1 (development report)

- Section 5: also the count of organization-specific content (per pattern).

---

## Tech Lead

### Adds to §0 (Who you are)

- Example for the paragraph on where the product stands technically: "the product was written for one organization's
  infrastructure and is becoming an independent product".
- The technical decisions that span sprints and are yours include the order of a rename.

### Adds to §1 (Read first)

To read files on a legacy branch (e.g. `legacy/<name>`) use `git show legacy/<name>:<path>` only; do not switch
branches.

### Adds to §2, Mode A (Architecture decisions)

Round 0 decision topic, in addition to the list in the role text:

- **Naming and renames:** which names change in which order, e.g. package names, public API identifiers, the
  environment variable prefix, cookie name, API key prefix, metric counters, container/volume/database names. Which
  change is pure text and which is a data or contract change (e.g. a key prefix: existing keys). Where backward
  compatibility is not required, every step must still build and pass the tests on its own.

Additions to topics of the role text:

- **Identity:** the fate of any existing external identity provider code (remove / keep as optional).
- **AI layer:** the fate of any existing alternative provider code.

Output 2 (`RELEASE_COMPLIANCE.md`): the environment variable table has one more column: left over from a previous
organization or not.

### Adds to §2, Mode B (Code review), item 8 of "What you look at"

- In cleanup items, has the count of organization-specific content really gone down to 0.
