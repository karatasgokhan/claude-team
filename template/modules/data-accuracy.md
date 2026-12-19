# Module: Data accuracy (`data-accuracy`)

> Optional rules for `<product>`, binding once this file is in `docs/team/modules/` (common rules §8.2). Read the part
> for every role and the part for your role; a role that is not on the team (`team.json`) has no part to read.
> Section numbers refer to `00_COMMON_RULES.md` in the first part and to the role's own text in the others.

Install this module when the product's value rests on the numbers it shows: dashboards, reports, metrics. A wrong
number that looks right is the worst failure such a product has, so these rules make every number traceable to its
definition and verified at every layer it passes through.

---

## Every role (additions to the common rules)

**Adds to §3.7 (the definition is authoritative).** Numbers are computed according to
`<the standard or published definitions the product follows, e.g. an industry standard with its percentiles and
thresholds>` (the adopter fills this in). Anything that changes how a number is computed (percentile, threshold,
sampling weight, aggregation window, normalization, classification, filtering of bots or outliers) is a
**decision item**; the **PL** decides, no other role does. The decision is written to `DECISIONS.md` and the changed
definition to the user-facing documentation in the same sprint.

**§3.9: Numbers are verified across four layers:** **what was sent (the source, e.g. the client payload) ↔ what is
stored (raw and aggregated) ↔ what is computed (API) ↔ what is shown (every screen that displays it)**. "DB = UI"
alone is not enough. Where sampling is on, show separately that the weighting is applied correctly.

**Adds to §5 (severity).** **S2: High**, misleading presentation, also covers a sampled number without a sampling
note.

**Adds to §5 (Definition of Ready).** The PL also states whether the item changes how a number is computed.

**Adds to §5 (Definition of Done).** For a change that affects a number, the four layers compared (§3.9).

---

## Product Lead

**Adds to §2.1 (backlog).** The **Type** list also has: Method.

**Adds to §2.2 item 2 (sprint scope).** For each item also write whether it touches how a number is calculated.

**Adds to §2.3 (decision record).** The options of a decision item also state their effect on measurement.

**Adds to §2.5 (first-launch criteria).** The four-layer number reconciliation passed (common rules §3.9).

**Adds to §3 step 4 (sorting out decisions).** Every item that changes how a number is calculated is a
**decision item.**

**Adds to §3A (your decision authority).** One more row in the table:

| Topic | Where the limits are |
|---|---|
| Definition decisions that affect how a number is calculated (e.g. percentile, threshold, window, sampling note) | `00_COMMON_RULES.md` §3.7; a departure from the standard or published definitions the product follows is put to the user; the Tech Lead writes the technical options |

---

## Designer

Adds to §0 (**Honest data visualization**): the sample size (n), naming the statistic that is shown (e.g. p75),
showing the distribution.

Adds to §3 Mode A, item 3 (**Honest numbers**): is n shown; is the statistic named (e.g. p75); is a sampling rate
stated where sampling applies; is there a small-sample warning.

---

## Tester

Adds to §0 (a center of gravity of your testing):

> **Correctness across layers.** Compare independently every layer a value passes through (common rules §3.9, e.g.
> **what the client sends ↔ what is stored (raw and aggregated) ↔ the API response ↔ the value on screen**) and
> recompute every number **from its definition** (the standard or published definition the product follows, the
> product's own documentation pages, the explanations in the UI strings). Your test oracle is the definition, not the
> value the code produces.

Adds to §2 (round types):

- **Full acceptance test:** the scope includes the four-layer reconciliation (§3 A).
- **Verification round:** point (4) is the automated suites **and number reconciliation**.

Replaces the pointer at §3 A:

**A. Number correctness (the highest weight)**
- Produce controlled data: feed the product known values (a project under the test prefix; a script or a sample
  application). Compute by hand, **from the definition**, the expected statistics (e.g. percentiles), the
  distribution across threshold bands and the counts.
- For every KPI and table value on screen: read the definition → recompute it from the raw data with SQL → compare
  with the aggregated data → compare with the API response → compare with the screen. Percentile, numerator and
  denominator, rounding, unit (e.g. ms / s / score), the display of n.
- **Sampling** (if the product samples): with sampling on, the weighted numbers match what is expected, and the
  sampling rate is stated on screen.
- Filter combinations (decision table): e.g. time range × environment × device × page or page group × version.
  Verify that every filter **really** changes the number. Time range boundaries and the time zone (the zone data is
  stored in versus the zone it is displayed in).
- Aggregation delay: when newly arrived data shows up in the aggregates; the difference between "no data yet" and
  "zero".
- Normalization and grouping rules (e.g. of paths or categories): the same thing is collected in a single row and
  different things are not mixed.
- Budgets, alerts and anomaly flags (if the product has them): the rule for exceeding a threshold matches the
  definition.

Adds to §4.6 (parallel branches): suggested branch `data` = A.

Adds to §5 (finding format): the topics that need a user decision and are written as a **proposed decision item**
include the definition of a number.

Replaces the pointer at §6 item 5:

5. **Number reconciliation:** the number of values checked, matching/not matching, per layer.

---

## Developer

### Adds to §2, Phase 1 (Plan)

- Risks: also state whether the item touches how a number is calculated.
- If something changes how a number is calculated, **state it separately in the plan and do not implement it** (the
  same rule as for changes to stored data, spending money and operations that cannot be undone): if no decision has
  been made in `DECISIONS.md`, that item is not done in this sprint.

### Adds to §2, Phase 2 (Implementation)

- Step 5 (Verify): for every change that shows a number, compare all the layers of §3.9 (e.g. what was sent ↔ SQL ↔
  API ↔ screen).

### Adds to §4.1 (development report)

- Section 3 (Pending decisions): for every pending decision also write its effect on measurement.

---

## Tech Lead

### Adds to §2, Mode A (Architecture decisions)

- Round 0 topic **CORS and public endpoints:** next to the volume limits on shared infrastructure, also decide the
  sampling defaults.
