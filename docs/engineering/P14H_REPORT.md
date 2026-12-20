# Phase 14H · final product quality gate

**Status: one audit-and-correction cycle, implemented and verified offline and by replay on real public pages. No Gateway request was made in this phase. The ledger is unchanged at 85 of 87 (AD-57). Final live acceptance needs the owner's approval of the proposal in section 10. Defensible score: 13/15, up from a baseline of 12/15.** The work ran under AD-58 on `phase-7-context`. Nothing was pushed or merged.

[Decision AD-58](../decisions/LOCK.md) · [Registry](../tasks/REGISTRY.md) · [Handoff](../handoffs/CURRENT.md) · [P14G report](P14G_REPORT.md)

> **Evidence labels.**
>
> - **Live:** a real model run, recorded under `docs/design/showcase/`.
> - **Replay:** the real application on the real public page. Capture, retrieval, the coordinator, validation and rendering are real, but the plan and program come from a local script (`MORPH_REPLAY_FILE`, development builds only).
> - **Fixture:** a local test page.
> - **Capture:** a real page read locally, with no model.

## 1. Baseline (before any change)

Method:

- The development build was launched in a clean, isolated profile (`h1-baseline`): first launch, new tab, palette, a real Wikipedia page, Morph, narrow window and Settings.
- Every recorded live result was inspected: 13 live runs, 9 completed and 4 failed (Reddit, TMDB, and the Pluto and Hacker News reruns).
- The Kyoto Explorer/Planner pair (live), the workspace fixtures and the replay suites were reviewed.

| Criterion     |  Baseline | Evidence                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------- | --------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Usefulness    |         4 | **Live:** the same Kyoto page gives an Explorer for "understand" and a Planner for "plan", and both are faithful and useful. However, 4 of 13 recorded live runs failed. A first result takes 25–40 s. Results do not survive a restart.                                                                                                                                                     |
| Interface fit |         4 | **Live:** the Planner offered "Temples and Parks" as a placeable destination. The GitHub result led with a full-width card reading only "25 · Captured issues · Count over 25 captured records". All four live explainer pages share one composition (noted in P14F). **Fixture:** two pages of one site would get indistinguishable comparison columns, because both were labelled by host. |
| Polish        |         4 | **Clean profile:** when Morph cannot run, it shows "Morph is unavailable here" even when the cause is a global pause, with no action back to Original. Statistics and scope notes said "captured records", "Not computable from the captured values" and "Not in the captured page". The shell, themes, motion and keyboard paths are otherwise sound and covered by tests.                  |
| **Total**     | **12/15** |                                                                                                                                                                                                                                                                                                                                                                                              |

## 2. Objection-resolution register

| #   | Objection                                                            | Evidence                                                                   | Criterion                 | Root cause                                                                                                                                | Correction                                                                                                                                                                                                                                                                                                                                                                                                                  | Verification                                                                                                                                                              | Remaining limitation                                                                                                                                      | Status                     |
| --- | -------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| 1   | A category ("Temples and Parks") was a placeable Planner destination | Live B, `showcase/p14g/b-kyoto-plan`                                       | Interface fit             | Nothing distinguished entities from categories. The policy's own planning example used generic names ("Tropical hall", "Growers market"). | **Rule `planner-entity`:** a placeable item's title must share a word its cited evidence capitalizes (a proper name), ignoring diacritics and possessives. **Library `morph-v6`:** optional Planner `notes` for groups, categories and tips, shown under "Good to know" and never placeable. **Policy `morph-design-v6`:** named-item example and plan rule. The repair hint tells the model to move categories into notes. | Unit tests: the live item is rejected, named items pass (Sentō/Sento, Kinkaku-ji). **Replay** on real Kyoto: the note is not placeable.                                   | A heuristic guard, not proof that an item is visitable: an activity titled only in lower case is rejected and must name its place. Not yet verified live. | Resolved offline           |
| 2   | The Planner could only assign a day                                  | Live B                                                                     | Usefulness                | No ordering or bulk control                                                                                                               | Move up and down within a day (disabled at the ends), Clear plan, and Undo clear until the next placement (Apple design review: `undo-and-redo.md`). Placement and order stay on the device, and every item keeps its citations.                                                                                                                                                                                            | **Replay** E2E on real Kyoto: reorder, citations preserved, clear, undo restores the same order                                                                           | Plans are not saved across restarts                                                                                                                       | Resolved                   |
| 3   | A count-only Stat as the headline, in developer wording              | Live GitHub, `showcase/github/corrected`                                   | Interface fit, Polish     | The Stat description did not discourage bare counts, and the copy said "Count over 25 captured records"                                   | Stat description: "a figure the user needs… not a bare item count". Copy: "Counted across the 25 items Morph read", "A sample of 4 of the 30 records Morph read", "The page has more than Morph read", "Can't be computed from the values on this page", "Not in what Morph read".                                                                                                                                          | Unit and E2E (`p14f-statistics`, `p14d-experience`)                                                                                                                       | Model compliance with the description is not verified live                                                                                                | Resolved offline           |
| 4   | A dead end when Morph cannot run                                     | Clean profile `h1-05`                                                      | Polish                    | One generic title and no action                                                                                                           | Each case has its own title: "Morph isn't set up", "Morph is paused", "Morph works on public pages" or "Morph can't start right now". The explanation is unchanged, and a "Show Original" button switches back.                                                                                                                                                                                                             | E2E `shell.spec`: heading and button, which returns to Original                                                                                                           | —                                                                                                                                                         | Resolved                   |
| 5   | Two sources from one site look identical in a comparison             | Fixture workspace: both columns read "S1 · 127.0.0.1" and "S2 · 127.0.0.1" | Usefulness, Polish        | Columns, "Only in" headings and source tabs used the host                                                                                 | `sourceName`: the page title without its site suffix (" - Wikipedia"). It falls back to the full title if shortening would make two sources collide, then to the host. The host stays in the tooltip.                                                                                                                                                                                                                       | Unit tests (same-site and collision cases). Workspace E2E with refreshed screenshots.                                                                                     | —                                                                                                                                                         | Resolved                   |
| 6   | The commonest live generation rejection gave the repair no location  | Live A's first generation: `parserError: number`                           | Usefulness (success rate) | The `number` rule rejected without naming the component prop                                                                              | The rejection now reads `number@Component.prop`, which is in the identifier-only label contract. The bounded repair is told which prop stated a number its cited passages lack, and how to fix it.                                                                                                                                                                                                                          | Unit tests: detail and hint                                                                                                                                               | The effect on the live success rate is unmeasured                                                                                                         | Resolved offline           |
| 7   | State regressions F–J were unverified during generation              | Brief section 11                                                           | Polish                    | Existing tests covered capture, not running generations                                                                                   | New `p14h-state` suite on real Wikipedia (replay). Each test requires its own generation to complete, never a restored earlier result.                                                                                                                                                                                                                                                                                      | 5/5: tab switching, rapid commands (one dispatch, with superseded starts ending while capturing), theme, tab close (no completion, no restart) and the workspace composer | The first draft passed on restored results; the defect was caught and the test was rewritten (section 6)                                                  | Resolved                   |
| 8   | Pluto's reversed scientific distinction                              | P14F live                                                                  | Interface fit             | Paraphrase dropped a negation                                                                                                             | P14F `negation` rule and policy (unchanged)                                                                                                                                                                                                                                                                                                                                                                                 | Regression test with the captured passage                                                                                                                                 | **Not verified live:** both Pluto reruns were rejected by validation, so nothing wrong was shown                                                          | Resolved offline (earlier) |
| 9   | Hacker News sample framed as the page                                | P14F live                                                                  | Interface fit             | Prose ranked a sample                                                                                                                     | P14F `sample-scope` rule, plus Stat and Ranking computed locally over every record (unchanged)                                                                                                                                                                                                                                                                                                                              | Unit and `p14f-statistics` E2E                                                                                                                                            | Not verified live                                                                                                                                         | Resolved offline (earlier) |
| 10  | IKEA prices "799   00", missing currency                             | P14G judging                                                               | Interface fit             | Prices typeset in pieces                                                                                                                  | P14G value runs and label alignment (unchanged)                                                                                                                                                                                                                                                                                                                                                                             | **Capture** on the real IKEA page: 15/15 whole prices with "$"                                                                                                            | The only live IKEA run predates the fix; live is proposed in section 10                                                                                   | Resolved by capture        |
| 11  | Product-to-image association                                         | P14F                                                                       | Interface fit             | Images detached from records                                                                                                              | P14F record-bound images: a component using a product photo must cite its record (unchanged)                                                                                                                                                                                                                                                                                                                                | Unit tests. The live IKEA cards show the matching product photos.                                                                                                         | —                                                                                                                                                         | Resolved                   |
| 12  | Partial evidence presented as complete                               | P14F, P14G                                                                 | Interface fit             | —                                                                                                                                         | Scope notes, Coverage and `partial-capture` disclosures (kept, now in plain words)                                                                                                                                                                                                                                                                                                                                          | E2E                                                                                                                                                                       | —                                                                                                                                                         | Resolved                   |
| 13  | Explainer pages share one composition                                | P14F: Pluto, Kyoto, MDN and arXiv                                          | Interface fit             | Default policy example                                                                                                                    | P14G task-driven policy (unchanged here)                                                                                                                                                                                                                                                                                                                                                                                    | **Live** Kyoto A and B differ                                                                                                                                             | Automatic starts still derive "understand" for most articles and produce similar explainers                                                               | Partly resolved            |
| 14  | Live success rate                                                    | 9 of 13 recorded live runs completed (2 of 2 in P14G)                      | Usefulness                | Validation rejections (coverage, text, argument, number) and provider failures                                                            | Rows 1 and 6, plus the P14G prop-level hints                                                                                                                                                                                                                                                                                                                                                                                | —                                                                                                                                                                         | **Unmeasured** after these changes. This is the biggest open risk.                                                                                        | Open: needs live runs      |
| 15  | Results do not survive a restart                                     | `morph.ts`: reuse is in memory, per session                                | Usefulness                | No persisted result store                                                                                                                 | None. Persisting validated programs would need a new store, which is out of scope for one cycle.                                                                                                                                                                                                                                                                                                                            | —                                                                                                                                                                         | Reopening a page after a restart costs a new generation                                                                                                   | Open: documented           |
| 16  | Original stays pressed while a workspace fills the canvas            | Workspace screenshots                                                      | Polish                    | The toolbar reflects the tab's mode, not the canvas                                                                                       | None. Changing mode semantics risks the P14G state fixes.                                                                                                                                                                                                                                                                                                                                                                   | —                                                                                                                                                                         | Minor ambiguity                                                                                                                                           | Open: documented           |
| 17  | Lint warnings                                                        | `biome check`                                                              | Polish                    | Existing CSS and style warnings                                                                                                           | None                                                                                                                                                                                                                                                                                                                                                                                                                        | 0 errors                                                                                                                                                                  | Warnings remain (section 8)                                                                                                                               | Open: documented           |

## 3. Implementation

| Commit                 | Change                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `de2eb78`              | AD-58 recorded before any implementation                                                                      |
| Planner (four commits) | `planner-entity` rule; `notes`, reordering and clearing (`morph-v6`); policy `morph-design-v6`; real-page E2E |
| Number detail          | `number@Component.prop` and its repair hint                                                                   |
| Plain statistics       | Stat, Ranking, scope and coverage copy; the bare-count guidance                                               |
| Unavailable state      | A title per case and "Show Original"                                                                          |
| `p14h-state`           | Regressions F–J during generation, with a generic replay fixture                                              |
| `0965507`              | Comparison sources named by page title                                                                        |
| `9f50bde`              | Undo clear in the Planner                                                                                     |

Kept unchanged: the architecture, the models, the dependencies, strict validation, the official parser, the bounded repair (one attempt), the security controls and the shell design. The design-policy prompt grew to 29,117 bytes with two sources, against a test bound raised from 29,000 to 29,200 with the measurement recorded.

## 4. Live and offline evidence

- **Live, reused (P14G, AD-57):**
  - Kyoto A: an Explorer, completed in 3 claims, with 10 switches costing 0 claims.
  - Kyoto B: a Planner chosen by the model, completed in 2 claims.
  - These were not rerun, as the brief directs.
- **Replay on real public pages:**
  - `p14g-objectives` (Kyoto, including the Planner notes, reordering and clearing)
  - `p14g-state` (Photosynthesis)
  - `p14d-replay`
  - `p14h-state` (Photosynthesis and Chlorophyll)
- **Capture:** IKEA prices (P14G).
- **Fixture:** workspace comparison, statistics and experience components.

## 5. Performance (measured; no optimization made)

| Measure                                          | Value                                                                                | Source             |
| ------------------------------------------------ | ------------------------------------------------------------------------------------ | ------------------ |
| Window, shell, API ready (median of 3)           | 328, 444 and 459 ms                                                                  | `performance.spec` |
| Tab switch (median and p95 of 24)                | 3 and 8 ms                                                                           | `performance.spec` |
| Native view resize (median and p95)              | 2 and 16 ms                                                                          | `performance.spec` |
| 800 generated records: stream to complete        | 1,129 ms. Renderer max frame gap 19 ms, 0 frames over 50 ms; main loop max gap 7 ms. | `performance.spec` |
| Local search over a collection (median and p95)  | 32 and 78 ms                                                                         | `performance.spec` |
| Navigation during streaming                      | 46 ms                                                                                | `performance.spec` |
| Capture and context preparation, real Kyoto page | ≈145 ms from "capturing" to "analyzing"                                              | `h3-perf` (replay) |
| Memory (working set, all processes)              | 495 MB idle, 705 MB with one tab, 1,085 MB with five tabs (≈95 MB per tab)           | `h3-perf`          |
| Live analysis                                    | 3.3 s (A) and 2.7 s (B)                                                              | P14G live records  |
| Live generation, first content                   | 13.9–17.2 s                                                                          | P14G live records  |
| Live total                                       | 39.6 s (A, with one repair). B was faster, with no repair.                           | P14G live records  |

**Finding.** Every local stage is well under a frame budget or a second. The wait is model time: first content takes 14–17 s, and a repair adds about 17 s. No local bottleneck was demonstrated, so nothing was optimized, and the models were not changed. Fewer repairs, from rows 1 and 6, are the only lever that touches latency, and they are unmeasured.

## 6. Defect found in this cycle's own tests

The first `p14h-state` draft passed all five tests for the wrong reason. The trace showed:

- Each new objective's generation failed. The replay anchors did not resolve once the objective changed retrieval.
- What the tests saw as "completed" was the previous result being correctly restored.

The suite was rewritten:

- Each test now requires its own generation's terminal state to be `completed`.
- It uses a generic replay fixture that cites the pack's first passages.

The original anchored fixtures are unchanged.

## 7. Apple design review (polish walkthrough)

The Apple Design Skill was applied to the Planner, the comparison workspace and the unavailable state. The scope was polish findings only; no redesign was made.

- **Medium, fixed.** Clear plan discarded the user's arrangement with one click and offered no way back. This breaks `undo-and-redo.md › Best practices` ("Let people undo multiple times"), so Undo clear was added.
- **Medium, fixed.** Comparison headings named only the host, so two pages of one site were indistinguishable. Under `writing.md`, names should be ones people recognize, so the headings now use the page titles (row 5).
- **Low, kept.** The move arrows measure about 26 px, above the 20-point desktop minimum and below the 28-point default. They sit in a row of labelled day choices, and enlarging them would crowd each card.
- **Low, kept.** Disabled move arrows are dim by design. They are disabled controls, not content.
- **Low, noted.** "Imperial palaces" in the Kyoto replay script passes the planner-entity rule, because "Imperial" is a capitalized name in its passage. This shows the rule's limit (row 1).
- **What works:** Original and Morph as a two-state toolbar control; restrained use of colour, keeping the accent for state; real source images inside cards; superscript citations on every item.

## 8. Screenshots

- **Before:**
  - `docs/design/showcase/p14g/b-kyoto-plan/morph.png` (live Planner with "Temples and Parks")
  - `docs/design/showcase/github/corrected/morph-light.png` (count headline)
  - The P14G fixture comparison, with host-labelled columns, in git history
- **After:**
  - `test-results/p14g/kyoto-plan.png` (replay Planner with notes)
  - `docs/design/screenshots/p14-fixtures/fixture-comparison-related-*.png` (title-labelled columns)

## 9. Gates

All gates ran on the final source, apart from the Undo clear commit. After that commit, the affected gates were rerun, as the second list says.

**Full run:**

- Build: pass.
- Typecheck: pass.
- Lint: 0 errors, 54 warnings (51 in P14G; the 3 new ones are style warnings).
- Unit tests: 601 passed.
- `package:dir`: pass.
- Default E2E: 83 passed, 0 failed, 78 skipped (the opt-in suites).
- Opt-in replay suites (`p14g-state`, `p14g-objectives`, `p14d-replay`, `p14h-state`), under `MORPH_PUBLIC_COMPAT=1`: 17 passed.
- `pnpm audit --prod`: no known vulnerabilities.

**After Undo clear:**

- Build, typecheck and lint (0 errors): pass.
- Library unit tests: 23 passed.
- `p14g-objectives`: 3 passed.
- `package:dir`: pass, then `packaged.spec`: 4 passed. This covers the clean install, the key lifecycle and ledger accounting, and confirms that no credentials, ledgers or diagnostics are bundled.

The first rerun of `p14g-objectives` failed, because a test edit used a variable before its declaration. It was fixed and rerun; no assertion was weakened.

**Not done:** an install from the packaged artifact on a second machine, and signing or notarization. Both are out of scope, as in P14G.

## 10. Final live acceptance (proposal; not run)

- **Ledger:** 85 of 87 (AD-57). P14G used 7 of 8; its last claim is unused, and the 87th attempt is the protected reserve.
- **Proposal:** at most 8 attempts under a combined ceiling of 94, with the 94th as the protected reserve. That is 6 for three ordinary workflows plus 2 bounded repairs:
  1. **A multi-tab comparison** of comparable public records with source images, for example two IKEA product pages or two Wikipedia articles on comparable bodies.
  2. **A corrected collection** where price, ranking or sampling matters: IKEA sofas, to verify the prices live and Stat and Ranking over every record.
  3. **An unfamiliar eligible public page,** chosen by the owner, to test generalization.
- **Rules:** the Kyoto pair is reused, not rerun. Flash and Neon free only. Stop on any authentication, billing, quota or promotional-eligibility refusal. No hidden retries and no paid fallback.
- **Required first:** the owner's explicit approval, a recorded decision (AD-59) and a P14H ledger. None of these exists yet.

## 11. Final reassessment

Integer scores, from the same evidence classes as the baseline. No live run was made after the corrections.

| Criterion     | Baseline |  Final | Why                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------- | -------: | -----: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Usefulness    |        4 |      4 | The Planner is now a working tool: place, order, clear and undo, with every item cited. However, the live success rate after these changes is unmeasured (9 of 13 historically), a first result still takes 25–40 s, and results do not survive a restart. A 5 needs live evidence that results arrive reliably.                                                                                                            |
| Interface fit |        4 |      4 | The category-as-destination failure is now prevented by validation, the bare-count headline is discouraged, and same-site comparisons are distinguishable. However, all of this is verified only offline and by replay, and article starts still converge on similar explainers. Raising it on evidence that never touched a model would inflate it.                                                                        |
| Polish        |        4 |      5 | Every user-visible polish objection from the baseline is fixed and verified in the real application: the unavailable dead end, developer wording and ambiguous source names. The new Planner controls passed the design review once Undo clear was added. State regressions A–J are covered on real pages. Remaining: the Original control stays pressed while a workspace is open, and lint warnings that users never see. |
| **Total**     |   **12** | **13** |                                                                                                                                                                                                                                                                                                                                                                                                                             |

**13/15 is the defensible result.** The path to 14 is live, not more offline work. Approve section 10's attempts. If the comparison, IKEA and unfamiliar-page runs complete without exposing new defects, the corrections in rows 1, 3 and 6 can be scored on live evidence. If they fail, the register says why.

## 12. Remaining limitations

- **The live success rate after this cycle's changes is unmeasured.** 9 of 13 recorded live runs completed.
- None of the corrections in rows 1, 3 and 6 is verified live.
- Results do not survive a restart.
- Most automatic article starts still produce similar explainers.
- The planner-entity guard is a heuristic.
- The toolbar shows Original while a workspace is open.
- Lint warnings remain.

## 13. Recommended submission showcases

1. **Kyoto, two objectives, one page (live):** an Explorer for "understand" and a Planner the user arranges for "plan". This is the clearest proof that the interface follows the task.
2. **Ten Original/Morph switches costing nothing (live, Kyoto A),** plus refinement that keeps the result (replay).
3. **A workspace comparison** with title-named sources, "Similar, not proven the same" and "Only in" (fixture). Use a live one after section 10, if approved.
4. **IKEA with whole prices and "Showing all N items"** (capture). Make it live after section 10, if approved.
