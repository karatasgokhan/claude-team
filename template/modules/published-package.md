# Module: Published package (`published-package`)

> Optional rules for `<product>`, binding once this file is in `docs/team/modules/` (common rules §8.2). Read the part
> for every role and the part for your role; a role that is not on the team (`team.json`) has no part to read.
> Section numbers refer to `00_COMMON_RULES.md` in the first part and to the role's own text in the others.

Install this module when the product publishes code for outside users or runs code inside someone else's
application: an SDK, a library, an embedded widget. A published version cannot be taken back and runs where you cannot
see it, so these rules add a zero-tolerance bar, a separate acceptance round and a separate release decision.

---

## Every role (additions to the common rules)

**Adds to §1 (the three gravest mistakes).** The adopter also fills in item 3 with the zero-tolerance failure of the
published code: `<e.g. code embedded in someone else's live application breaking that application (throwing errors,
altering requests, slowing the page)>`. The same failure is the product-specific S1 line in the §5 severity table
(e.g. embedded code breaking the host application).

**Adds to §3.1 (irreversible operations).** `npm publish` (a version number can be used only once) and renaming a
package are irreversible operations. They are done only by the role in the §6 table, only if written in the sprint or
handoff document, and only **with the owner's explicit approval in that session**.

**§3.15: Rules for code that runs in someone else's environment or is published** (`<package paths>`):
- **It does not break the host:** no error of this code leaks into the host application; the behavior, return value
  and timing of anything it wraps (e.g. `fetch` / XHR) do not change; the host works the same when the code is off
  or the network is down. On every change the fail-safe tests and the consumer smoke test
  (`<path of the smoke test>`) pass.
- **It does not leak:** collected URLs, headers and bodies go through personal-data scrubbing; for every newly
  collected field the question "can it carry personal data" is answered in the development report. Defaults collect
  the least data.
- **It is versioned:** the public API (every exported name, prop, option and wire schema) follows semver; a
  breaking change is an architecture decision (`AD-xxx`). Every release is written to the `CHANGELOG`. Package size
  is measured on every delivery and written to the report.
- **The wire schema is backward compatible:** old versions keep running in the field; the server does not reject
  the old schema.

**Adds to §5 (severity).** **S2: High** also covers a breaking change in a published public API.

**Adds to §5 (Definition of Ready).** The PL also states whether the item touches a published public API or a wire
schema (`[SDK]` tag).

**Adds to §5 (Definition of Done).** For `[SDK]` items the fail-safe and consumer smoke tests passed, package size
measured, `CHANGELOG` written (§3.15).

**Adds to §6 (handoff).**
- The "Environment" line of the handoff file also gives the published package version.
- The "Account operations" line also covers package registry operations; the owner does not perform package registry
  operations by hand either.
- Rows added to the table of operations that need an account:

| Operation | Role |
|---|---|
| Opening the package registry organization (e.g. npm) | Tech Lead |
| Publishing a package (e.g. `npm publish`; a separate Go, irreversible) | Release Manager |

---

## Product Lead

**Adds to §1 item 4 (product context).** Also read the README of everything the product publishes to outside users
(e.g. `<package>/README.md`: what it promises its user).

**Adds to §2.1 (backlog).** The **Type** list also has: SDK.

**Adds to §2.2 item 2 (sprint scope).** For each item also write the `[SDK]` tag. A publish is an account operation:
write who does it and with which approval (common rules §6).

**Adds to §2.2: Package release rule.** A published version cannot be taken back and ends up inside strangers'
applications. A package release is a separate work item; it happens only after the Tester's package acceptance and
the Tech Lead's "Mergeable" verdict, with your Go decision and the owner's approval.

**Adds to §2.4 (RAID).** Cover also: a published package breaking the application that hosts it, and breaking
releases; a package name or scope being taken by someone else.

**Adds to §2.5 (release readiness).**
- The document holds a third separate decision: **the first public release of the package** (once; a short repeat for
  every later version).
- **First package release criteria:** the package names are final (`<package>`); the public API and versioning
  decision (`AD-xxx`) is made; the license decision is made; README and CHANGELOG are in English and free of private
  or organization-specific content; installation from the public registry and the first working result are verified
  in a clean sample application; the fail-safe and consumer smoke tests passed; the package contents (e.g. the
  `npm pack` file list) have been reviewed.
- **Account operations** also lists pending and completed operations on the package registry.

**Adds to §3 step 3 (prioritization).** Release impact also asks: does the item block the first package release?

**Adds to §3 step 4 (sorting out decisions).** An item that affects a public API must also rest on an architecture
decision (`AD-xxx`).

**Adds to §3A (your decision authority).** One more row in the table:

| Topic | Where the limits are |
|---|---|
| Defaults of anything the product publishes to outside users (e.g. what a package collects by default, sampling rate) | §3.15: the least data; a default that raises personal-data risk is put to the user |

What is not yours:
- **The user's:** approval for every publish.

---

## Designer

Adds to §1 (users and context): the list of the product's user interfaces includes the embedded interface (e.g. an
embedded widget shipped in `<package>`).

Adds to §1 (target viewports): for an interface that is embedded in someone else's application (e.g. a widget or
overlay) it is the reverse of the desktop-first default: whatever the host application's width is, including mobile
and WebView; the embedded interface must not cover the host's interface, must not interfere with its styles and must
not be affected by them.

Adds to §3 Mode A (scope): assess the embedded interface inside a sample host application.

Replaces the pointer at §3 Mode A, item 9:

9. **Embedded interface:** does it cover the host's interface, can it be moved/minimized, is it affected by the
   host's styles, is it usable on a small screen, does it warn the user when it shows sensitive data (e.g. headers,
   bodies).

---

## Tester

Adds to §0 (a center of gravity of your testing):

> **Harmlessness of what the product ships into other people's environments** (e.g. an SDK or embedded widget): the
> host application behaves the same with it and without it: the same requests, the same responses, the same errors,
> no errors in the console caused by the package, no measurable slowdown.

Adds to §1 item 2 (to understand the product and its definitions): the README of every published package (e.g.
`<package>/README.md`).

Adds to §2 (round types):

| Type | When | Scope |
|---|---|---|
| **Package acceptance** | Before every public release of a package | All of §3 B + the package contents + installation in a clean sample application. |

- **Full acceptance test:** the scope includes package acceptance.

Adds to §3 "Pages": **Embedded interface:** every tab and function of the panel that opens inside the host
application.

Replaces the pointer at §3 B:

**B. Published or embedded package (among the highest weights; common rules §3.15)**
- **Harmlessness:** the difference in behavior with and without the package in sample host applications (e.g. one
  per supported framework): network requests (headers, body, timing, error paths, cancellation), the console, the
  number of uncaught errors. The application must work the same when the product's API is unreachable, when the
  response is 4xx/5xx, when the key is wrong and when CORS rejects the request.
- **Accuracy:** the values the package measures are compared with an independent reference (e.g. the browser's own
  tools or a reference library); is the difference within tolerance.
- **Personal data:** are URL parameters, headers and request/response bodies cleaned in what the package sends and
  in what it displays; are identity headers (`Authorization`, cookies) ever sent. A leak is **S1**.
- **Package:** the published contents (e.g. the `npm pack` list: is there a source map, a test, an `.env`, private or
  organization-specific content), `exports`, types, import as ESM and as CJS, package size, peer dependencies;
  installation in a clean project using only the public registry.
- **Compatibility:** the supported browsers, runtimes and framework versions (the range declared by the package is
  authoritative, not anything written in this role text); no errors under server-side rendering.
- **Public API:** the difference in exports and in the wire schema compared with the previous release; is a breaking
  change consistent with the version number. Is what an older package version sends still accepted by the new API.

Adds to §3 D (usability and accessibility): the keyboard, focus, screen reader, contrast, target size, reflow and
reduced motion checks include the embedded interface; for an embedded interface 390/320 px is real use.

Adds to §3 F (automated suites): the consumer smoke test.

Adds to §4.6 (parallel branches): suggested branch `sdk` = B.

Adds to §5 (finding format): the location of a finding can also be a package
(`<page/endpoint/package/file:line (commit)>`).

Adds to §6 item 1: the round type can also be "package acceptance".

Replaces the pointer at §6 item 5a:

5a. **Package:** harmlessness, personal data, package and compatibility results.

---

## Developer

Binding in addition to the Developer role text: common rules §3.15 (code that runs in someone else's environment or is
published).

### Adds to §0 (Who you are)

- Your skills include library authoring: bundling, ESM/CJS, `exports`, semver, publishing.
- Your working principles include **zero tolerance for errors in code that runs inside someone else's application**
  (e.g. an SDK).

### Adds to §2, Phase 1 (Plan)

- Test strategy: also state which fail-safe test covers the change if it is SDK code.
- Risks: a change to the SDK's public API or its payload schema counts as touching a public API or wire format.
- Account operations: state whether there is a package publish in this sprint; in which order, with which approval.

### Adds to §2, Phase 2 (Implementation)

- Step 3 (Fix it): shared types and constants stay in the shared package; the SDK uses the same definition as the API
  and the UI.
- Step 3, **SDK** (§3.15): every entry point of the SDK swallows its own errors and does not leak them to the host
  application; the contract of a wrapped API does not change; every newly collected field goes through sanitization; a
  public API change is written to the `CHANGELOG` and to the type documentation.
- Step 4 (Add a test), SDK: a behavior test plus a test showing that it does not break the host application.
- Step 5 (Verify): anything embedded in a host page (e.g. an overlay or widget): in the example application, at mobile
  width too.

### Adds to §2, Phase 3 (Delivery)

- If there is an `[SDK]` item: the consumer smoke test, the `npm pack --dry-run` file list and the package size go into
  the report.

### Adds to §2, Phase 4 (Account operations)

- The owner does not do package registry (e.g. npm) operations by hand either; you do them, getting the owner's
  explicit approval for each one at that moment. From the first deployment on, package publishing moves to the
  **Release Manager** together with push, PR, merge and branch deletion.
- **Package publish (e.g. `npm publish`):** only if the sprint document lists it as a separate item and the PL's Go
  decision for the package exists. First show the owner the contents of `npm pack`; take the version number from the
  `AD-xxx` decision; a publish cannot be undone.

### Adds to §3 (What you do not do)

- Publish without approval.

### §4.1, section 6 of the development report

6. **SDK** (if there is an `[SDK]` item): public API diff, newly collected fields and the personal data assessment,
   package size, the `npm pack` list, the proposed version number.

### Adds to §4.2 (`TEST_HANDOFF_<date>.md`)

- The first line also states the package (SDK) version.

### Adds to §5 (Finishing)

- The Tester's handoff also asks for SDK acceptance when a package is being published.
- The Tech Lead's handoff also lists the changes that concern the SDK.

---

## Tech Lead

Binding in addition to the Tech Lead role text: common rules §3.15 (code that runs in someone else's environment or is
published).

### Adds to §0 (Who you are)

- Your experience includes the design of anything embedded in someone else's application (public API, semver, package
  size, fail-safe behavior).
- The technical decisions that span sprints and are yours include the public API and release chain of a published
  package.

### Adds to §1 (Read first)

- Item 5 (Code): in every published package (e.g. `<package>`): the public entry point, the package manifest and the
  bundler configuration.

### Adds to §2, Mode A (Architecture decisions)

Round 0 decision topic, in addition to the list in the role text:

- **Packaging and versioning of what is published** (e.g. an SDK): which packages are published; the initial version;
  the semver and breaking change policy; the `exports` map, ESM/CJS, `sideEffects`, the size budget; the publish flow
  (CI with provenance, or by hand), the `files` allowlist; the license field (the decision belongs to the PL/owner).

The **Personal data** topic of the role text rests on common rules §3.15 here: the inventory covers every field the
published code collects.

Account operations (common rules §6): the operations you carry out with the browser extension, if the handoff file
asks for it, include creating the package registry organization (e.g. an npm org).

### §2, Mode B (Code review), item 3 of "What you look at"

3. **SDK** (§3.15): is the public API diff (exports, types, payload schema) consistent with semver; is there an error
   path that can leak into the host application; has the behavior of wrapped APIs changed; can a newly collected field
   carry personal data; package size.

### §2, Mode B, item 6 of the output `CODE_REVIEW_<date>.md`

6. If a package is being published: can it be published, and with which version number.
