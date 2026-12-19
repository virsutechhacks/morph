# Phase 12 verification, 2026-12-20

**P12-01 to P12-07 are verified. All three live scenarios passed.** Scenario C, the Electron and Tauri workspace, completed in the AD-48 verification run.

- Both sources' evidence was cited.
- Source navigation worked.
- The corrected comparison made no false absence claims.
- It did not align equivalent attributes into rows; see C below.

Every run had stored rejected outputs, which made it possible to diagnose the recurring first-attempt planning rejection. The cause is vocabulary confusion: Flash put the relationship intent `compare` under `interactions`. It is fixed, and the exact retained response now validates offline. Combined use is **27 of 28**, so the protected reserve is intact. Live Gateway work has stopped.

## Scope

AD-47 authorized P12-01 to P12-07 on `phase-7-context`, from `d4971e4`. Phase 11 (Monid) remains deferred. There are no landing pages, videos, marketing material, sponsor integrations, arbitrary page actions or authenticated capture. No dependency was added.

## P12-01 Gateway credentials

- **Settings.** Settings has a new **API connection** section. It shows whether secure storage is available, whether a key is saved, where the active key comes from and which models are configured.
- **Entering a key.** The key goes into an uncontrolled password field, which is read once on Save and then cleared. The key is never held in React or store state. The user can save, replace and remove it.
- **Bridge.** It exposes `credential.status`, `set` and `remove`. Set and remove require a direct user gesture. Every result is status only: `{secureStorage, stored, packaged}`. The key passes inbound once and is never returned.
- **Storage.** `CredentialStore` encrypts the key with Electron `safeStorage` into `gateway-credential.bin` under the profile.
  - The file is written to a temporary file with mode 600 and then renamed.
  - Before writing, the store checks that the ciphertext does not contain the plaintext and that it decrypts back to the same key.
  - A missing file never touches the keychain.
- **When secure storage is unavailable.** On Linux, the `basic_text` backend counts as unavailable. Save is then refused, and an alert explains that the key cannot be stored safely. Nothing falls back to plaintext.
- **Hand-off.** Main sends the key to the managed API over the utility-process parent port. The API swaps the key in its `GatewayCredential` without restarting and replies `credential-applied`. Main then checks health again. Any change to the key interrupts Morph and workspace operations that are in progress.
- **Development.** A key in the development env file takes precedence over a stored key, so development configuration is unchanged. Health reports `credentialSource` (`secure-storage`, `development` or `none`), never the key.
- **Packaged build.** The packaged E2E saves a test key with the mock keychain. It checks that the managed Fastify API reports `configured` from `secure-storage`, that the key survives a restart and that removing it returns the API to `missing`. The page never contains the key. No developer key is bundled, and the test key is never sent to the Gateway.

## P12-02 Auto Morph

- **Off by default.** Turning it on in Settings › General needs an informed disclosure and an "I understand" checkbox. It is enabled per origin: in Morph, the user chooses "Auto Morph _host_ with this objective", which stores the canonical HTTPS origin and that objective. That choice is the processing consent for the origin. At most 50 sites are kept in preferences (schema v3). Turning a site off or disabling Auto Morph does not need a gesture. Enabling and allowing a site do.
- **When it runs.** Only when every one of these holds:
  - Auto Morph is enabled and not paused;
  - the session cap is not reached;
  - the tab is active, ready and not already in Morph;
  - the document key (tab, page instance, navigation epoch) has not been attempted;
  - the page passes the public eligibility checks;
  - the origin is allowed;
  - the API is ready with a credential and dispatch is not paused.
  - The existing capture and context eligibility then apply before any request.
- **Limits.**
  - Each run waits 1.5 s for the page to settle.
  - At most one attempt is made per document.
  - At most three automatic runs per session, and at most one per origin per minute.
  - DOM mutation does not trigger a new attempt.
  - Unrelated or background tabs never start one, and a result is shown only for the active tab.
  - A failure pauses Auto Morph until the user turns it on again.
- **Reuse.** When the objective and the document are unchanged, a manual or automatic start reuses the completed result. It reports "This page has not changed since the last result, so it was reused. No request was sent."
- **Cancelling.** Returning to Original cancels an automatic run ("Auto Morph stopped. Morph this page whenever you want."). Switching away from the tab cancels it too. Manual Morph is unchanged, and Original is always available.
- **Not used in benchmarks.** Auto Morph was never enabled during live benchmarks. The live spec checks that it is off.

## P12-03 Fewer workspace sources

When a selected source closes, navigates or becomes ineligible, the workspace enters `confirming` instead of generating with fewer sources. The status names each unavailable source and why it is unavailable, then offers "Continue with N of M sources" or "Stop". The timer pauses while the workspace waits. Continue is a gesture-gated `continue` command. Afterwards the job reports "Continuing with N of M sources…". Refresh sends the original references, so a closed tab also leads to confirmation. Pinned evidence and stale indicators are unchanged. Unit tests cover both the confirm path and the stop path.

## P12-04 Comparison

The alignment from `54c5dff` now lives in `packages/openui-library/src/comparison.ts`.

- Labels are normalized: NFKC, trimmed, whitespace collapsed and lowercased.
- A row is aligned only when two or more sources share a label.
- Other points stay separate, per source, and are never marked missing.
- "Not in captured evidence" appears only in an aligned row that one source lacks.
- No values are invented. An item without a source throws.
- No row is hardcoded.

Seven regression tests pin this behaviour, including differently named attributes and the Electron/Tauri shape. Every cell keeps its citation. The live check in scenario C was refused by the budget, so the corrected table is verified offline and in fixture screenshots only.

## P12-05 Collections

A collection renders from its pinned snapshot without the model listing its members. Each collection shows one count line, for example "30 captured records · 3 sent to the model". With a filter or search it reads "Showing N of …". When more than 100 members were captured it says so. Records sent to the model are counted by exact reference. Members are addressed as `#N` in citations and, after the fix in `8fa84fa`, in source inspection too.

On the live Hacker News front page, all 30 stories were captured with complete coverage. All 30 rendered locally from one collection (`c1`, not limited), and 3 were sent to the model. Search, sort and filter all ran locally.

## P12-06 Loading and failure

`Progress` shows the stage that main reports, in order: "Understanding page", "Preparing relevant evidence", "Generating interface" and "Rendering". Next to it is the elapsed time in seconds. There is no percentage and no simulated completion. Stop cancels. Failed, cancelled and stale results offer Try again, which still requires consent. Browsing stays responsive, because generation runs in main and in the API process.

Theme, filter, sort, search, source inspection and switching between Original and Morph make no privileged calls that dispatch. The live runs confirmed this with the ledger: no claim was added after generation.

**Prompt overhead.** `promptLibrary` drops `SourceSection` from single-source requests and `LoadMore` from multi-source requests. The library prompt shrank from 11,393 B to 10,309 B for a single source (−9.5 %) and to 11,095 B for multiple sources. These sizes were measured offline. Live generation prompts were 18,879 B (Wikipedia) and 18,254 B (Hacker News). No duplicate request was observed. Each run used exactly its analysis attempts plus one generation.

## P12-07 Live acceptance

Each target was first probed with no Gateway call. The development API was paused, and pages were captured and indexed locally:

| Target    | Capture                 | Pack records | Tokens | Notes                                                  |
| --------- | ----------------------- | -----------: | -----: | ------------------------------------------------------ |
| Wikipedia | complete · article      |            4 | 10,701 | truncated to selected excerpts                         |
| HN        | complete · listing      |            4 | 11,435 | 30 captured story records; missing values, mixed units |
| Workspace | complete · two articles |        6 + 7 | 23,431 | truncated                                              |

Then `MORPH_P12_AUTHORIZED=yes` was added to the development env file for the live runs only. It was removed between runs and after the last one. Each target ran once, with no retries.

| P12 claim | Target    | Stage               | Result                                | First content | Duration | Prompt / completion / total |
| --------- | --------- | ------------------- | ------------------------------------- | ------------: | -------: | --------------------------- |
| 1         | Wikipedia | Flash analysis      | 201 · stop · semantic fail            |       2.365 s |  2.366 s | 1,706 / 109 / 1,815         |
| 2         | Wikipedia | Flash repair        | 201 · stop · verified                 |       1.408 s |  1.408 s | 1,729 / 110 / 1,839         |
| 3         | Wikipedia | Hydrogen generation | 200 · stop · valid                    |      15.015 s | 15.649 s | 3,848 / 2,932 / 6,780       |
| 4         | HN        | Flash analysis      | 201 · stop · verified                 |       3.031 s |  3.031 s | 1,617 / 336 / 1,953         |
| 5         | HN        | Hydrogen generation | 200 · stop · valid                    |       9.765 s | 10.475 s | 4,052 / 2,007 / 6,059       |
| 6         | Workspace | Flash analysis      | 201 · stop · semantic fail            |       3.544 s |  3.544 s | 2,022 / 496 / 2,518         |
| 7         | Workspace | Flash repair        | 201 · stop · verified                 |       1.312 s |  1.312 s | 2,045 / 115 / 2,160         |
| —         | Workspace | Hydrogen generation | refused by the ledger before dispatch |             — |        — | —                           |
| V1        | Workspace | Flash analysis      | 201 · stop · schema fail (retained)   |       2.429 s |  2.429 s | 2,022 / 193 / 2,215         |
| V2        | Workspace | Flash repair        | 201 · stop · verified                 |       1.495 s |  1.495 s | 2,045 / 129 / 2,174         |
| V3        | Workspace | Hydrogen generation | 200 · stop · valid                    |      23.130 s | 24.177 s | 4,399 / 4,528 / 8,927       |

The models were `google/gemini-3.6-flash-free` and `google/gemini-4-hydrogen-free`. Requested and returned identifiers matched. Provider usage totalled 23,124 tokens for claims 1–7 and 13,316 for the verification claims V1–V3, which come from the AD-48 ledger `.p12v-budget`. There was no authentication, billing, promotion or quota refusal.

### A. Wikipedia, Photosynthesis

- **Generation.** After one analysis repair, Hydrogen produced a valid program on its first attempt. The first visible component appeared at **19.193 s** and completion at **19.693 s**, measured from the first capture event. There were six validated previews.
- **Program.** It used Stack, Sections, Grids, Paragraphs, a SourcePreview and LoadMore. All 5 evidence bindings matched the pinned snapshot, and every one of the 5 citations showed its exact source text.
- **Source inspection.** The inspected text matched the cited record, and the pack was still pinned.
- **Original and Morph.** Switching kept the same webContents and the same document time origin, and Morph returned to the completed result.
- **Layout.** Neither theme overflowed at 1280 × 800.
- **Limitation.** The interface is a structured, cited reading of the article. It has no learning-specific interactions such as tabs or expandable steps.
- **Spec failure.** The run's spec failed afterwards, at its reuse step. The test had not given consent again, and consent is required for every request. The spec was fixed, and reuse was verified in B.

### B. Hacker News front page

- **Generation.** Analysis was verified on the first attempt, and Hydrogen produced a valid program on its first attempt. The first visible component appeared at **13.198 s** and completion at **13.627 s**. There were five validated previews.
- **Program.** It used Search, RecordFilter, RecordSort, a RecordList over collection `c1`, two BarCharts, SourcePreview, OpenSource and LoadMore. It had 37 citations, and all 8 direct evidence bindings matched.
- **Collection.** All 30 stories rendered locally: "30 captured records · 3 sent to the model".
- **Local controls.**
  - Searching emptied the list and clearing it restored the order.
  - Ascending and descending sorts were exact reverses, and the source order was restored.
  - The filter applied and was restored.
- **Reuse.** Original and Morph switched as in A. Refresh with the same objective reused the result with "No request was sent".
- **No added claims.** Local interactions, theme changes and reuse added **0** claims.
- **Measurement gaps.** The run's spec reported two false checks, `sourceMatches` and `filterMatches`. Both came from the measurement helper, which resolved only `eN` aliases and not `cN:M` collection members. The screenshot shows story #1 inspected with exactly its rank, title, points and comments. The helper now resolves members as the renderer does. A new offline test covers collection rendering, the count line, member inspection and search, sort and filter with collection aliases, and it passes.

### C. Electron and Tauri workspace

**The AD-47 attempt.** Both sources were captured, and the analysis passed after one repair. The ledger then refused generation before dispatch, so no request was made.

**The AD-48 verification.** No validated plan could be reused. The plan cache is in memory and the snapshots are session-only, so neither survives into a new session. Analysis and generation ran afresh against the same probe-confirmed pack: 6 + 7 records, 23,431 tokens.

- **Analysis.** The first plan was rejected and retained (see Planning diagnosis), and the single repair was verified.
- **Generation.** Hydrogen produced a valid program on its first attempt. Completion came **28.299 s** after the first capture event, and the backend took 28.164 s.
- **Components.** Stack, Section, Search, RecordFilter, ComparisonTable and Tabs, with two SourceSections that each held Search, RecordSort and Selection.
- **Evidence.** All 13 records sent were cited: 6 from S1 (Electron) and 7 from S2 (Tauri).
- **Comparison table.** It has no aligned rows. It shows one "Points" row with 4 cited points per source and no "Not in captured evidence" cells. Every cell carries its citation.
  - The cited records are labelled by their own section headings, such as "The multi-process model" and "The Core Process". These never match, so the table correctly lists each source's points side by side and never claims absence.
  - Equivalent concepts are not aligned into rows. The plan did pair e1↔e7, e3↔e12 and e5↔e8 for comparison, but the renderer aligns only on equal labels, so those pairs are not used.
- **Evidence panel and navigation.** The evidence panel grouped records into both sources. View source opened the approved source address in a new tab, and the workspace stayed in the sidebar.
- **No added claims.** Local interactions and theme changes added no claim.
- **Packaged inference path.** It was not practical in this run, for two reasons:
  - Entering a real key into the packaged app requires the key value, which only the user may handle.
  - Packaged builds spend an in-memory session allowance, not the restart-safe ledger, so the three-attempt cap could not have been enforced.
  - The packaged storage, restart and hand-off path remains verified with a test key only.

### Planning diagnosis (AD-48)

Only an authorized development benchmark keeps a rejected planning response. It is written to the Git-ignored `apps/api/.planning-diagnostics/rejections.jsonl`, in a directory with mode 700 and a file with mode 600, capped at 16 records. A record holds:

- the model's response;
- identifier-only context (the alias-to-source map and collection ids);
- precise reasons: the JSON error, or the schema path, code and offending value; unknown aliases; ungrouped relationship endpoints; role spans.

It never holds the key, the objective, the request or page evidence, and the file is not committed. `pnpm --filter @morph/api run replay:planning` revalidates retained responses offline.

The retained V1 rejection (586 characters, `analysis.invalid_output`) had exactly one violation, at `interactions.0`: `invalid_value`, value `"compare"`, where the expected values are `filter`, `sort`, `select` or `inspect-source`.

- Every group cited supplied ids, every relationship endpoint was grouped, and every role spanned the right sources.
- The model had put a relationship intent, `compare`, among the local controls. The two neighbouring enums share vocabulary, and the policy never said what `interactions` means.
- **Fix (`52f6b22`).** The policy now defines `interactions` as local controls only and routes comparison, grouping and ordering to presentation and relationships. The parser drops relationship intents found under `interactions`, which grant nothing there. Any other unknown value still fails.
- **Replay.** The exact retained response now passes schema validation and grounding.
- **Earlier rejections.** Their outputs were not retained, so it is not known whether they had the same cause.
- **Live check.** The fix has not been tested live. Doing so needs one more authorized run.

### Actual application captures

All of these are from the latest app, at 1280 × 800.

- **A. Wikipedia:** original [light](../design/screenshots/p12-live/wikipedia-original-light.png) and [dark](../design/screenshots/p12-live/wikipedia-original-dark.png) · Morph [light](../design/screenshots/p12-live/wikipedia-morph-light.png) and [dark](../design/screenshots/p12-live/wikipedia-morph-dark.png) · source inspection [light](../design/screenshots/p12-live/wikipedia-source-light.png) and [dark](../design/screenshots/p12-live/wikipedia-source-dark.png)
- **B. Hacker News:** original [light](../design/screenshots/p12-live/news-original-light.png) and [dark](../design/screenshots/p12-live/news-original-dark.png) · collection [light](../design/screenshots/p12-live/news-morph-light.png) and [dark](../design/screenshots/p12-live/news-morph-dark.png) · source inspection [light](../design/screenshots/p12-live/news-source-light.png) and [dark](../design/screenshots/p12-live/news-source-dark.png)
- **C. Workspace (AD-48):** [light](../design/screenshots/p12-live/workspace-light.png) and [dark](../design/screenshots/p12-live/workspace-dark.png) · evidence by source [light](../design/screenshots/p12-live/workspace-evidence-light.png) and [dark](../design/screenshots/p12-live/workspace-evidence-dark.png). The earlier [refused generation](../design/screenshots/p12-live/workspace-failure.png) is kept as the AD-47 record.

## Security

- **Key.** The key exists only in the password field until Save, in the encrypted file, in main memory during the hand-off and in the API's `GatewayCredential`. It is never in renderer state, generated programs, events, logs, health or test output.
  - The bridge surface is pinned in the desktop E2E.
  - Unit tests reject storing plaintext and refuse to save when secure storage is unavailable.
  - The E2E keychain uses `--use-mock-keychain`, so tests never touch the real keychain.
- **Dispatch.** Development dispatch is now paused unless `MORPH_P12V_AUTHORIZED=yes` (AD-48). That flag uses the three-attempt `.p12v-budget`, which requires P12 claims of exactly 1–7. The P9, P10 and P12 flags no longer enable dispatch. During AD-47 the flag was `MORPH_P12_AUTHORIZED`. The P12 ledger requires P8 claims of exactly 1–3, P9 claims of exactly 1–11 and P10 claims of exactly 1–3. It holds 7 claims at most, each flushed before dispatch, plus a stop marker that survives restarts. Packaged builds use an in-memory allowance of six requests per API session.
- **Consent.** Every manual request needs consent, which the shell clears after each start. Auto Morph consent is per origin and per objective, follows an informed opt-in and is never inferred.
- **Eligibility.** Private, signed-in, sensitive and non-HTTPS pages stay refused. Unselected tabs are never read.

## Verification record

After the final code change, the following passed:

- `pnpm run package:dir`, which produced the unsigned macOS arm64 package;
- `pnpm run typecheck` and `pnpm run lint`;
- `pnpm test`: 450 unit and integration tests in 40 files;
- `pnpm run test:e2e`: 68 Electron checks, with 19 opt-in live or public tests skipped.
  - This includes both packaged tests, among them the credential test across a restart.
  - It also includes the offline Phase 12 checks for key entry, Auto Morph opt-in and local collections.
- `pnpm audit --prod`, which found no known vulnerabilities.
- Probes: `MORPH_P12_BENCHMARK=probe MORPH_P12_TARGET=<wikipedia|news|workspace> pnpm exec playwright test tests/e2e/phase12-live.spec.ts` passed three times, with no Gateway call.
- Live: `MORPH_P12_BENCHMARK=live` ran once for each target, using claims 1–7 as tabulated above.
- AD-48 ran a zero-Gateway workspace probe, then one live workspace run that used V1–V3. `MORPH_P12V_AUTHORIZED` was present only during that run.

## Limitations

- The live comparison does not align equivalent attributes that are labelled differently. Using the plan's compare relationships for row alignment would need a design decision.
- The planning fix is verified offline against the retained response but not live. Earlier rejections had no retained output.
- The Wikipedia interface has no learning-specific interactions.
- HN navigation through View source was not clicked live in P12. It was verified live in P9 and offline since. Workspace navigation was verified live in AD-48.
- Packaged use of a real user key against the Gateway was not exercised live. The packaged test proves storage, restart and hand-off with a test key.
- Auto Morph has no live run, by design. Its limits and cancellation are verified in unit and E2E tests.
- Reuse applies only to the latest completed result for a document in this session.
