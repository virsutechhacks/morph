# Phase 14F · real-world generation benchmark

**Status: engineering accepted by the owner. The final correction batch (AD-54, AD-55; section 8) is implemented and verified offline. Live: GitHub verified; Pluto and Hacker News reruns were rejected by validation; Reddit not rerun. Awaiting final acceptance.** The phase ran under AD-53 on `phase-7-context`.

- **Ledger.** P14F used 21 of its 22 claims, and the combined total is 63 of a 65-claim ceiling. The protected reserve (claim 65) was not touched, and the one remaining P14F claim is unused.
- **Models.** Analysis used `google/gemini-3.6-flash-free` and generation used `google/gemini-4-neon-free`, fixed for the whole benchmark.
- **Out of scope:** push, merge, amendment, dependency change, landing page, video and Phase 15 work.

[Showcase manifest](../design/showcase/MANIFEST.md) · [Decision AD-53](../decisions/LOCK.md) · [Registry](../tasks/REGISTRY.md) · [Handoff](../handoffs/CURRENT.md)

## 1. Accounting and eligibility

- **Ledger before the request.** The restart-safe markers were read before anything else: exactly 42 claims (P8 3, P9 11, P10 3, P12 7, P12V 3, P13 2, P14 7, P14D 6), with no stop marker. The owner authorized 22 P14F claims under a ceiling of 65 and chose Neon (AD-53).
- **Ledger enforcement.** The `.p14f-budget` ledger (Git-ignored, mode 0700) accepts claims only while every earlier ledger matches exactly what was recorded. Development dispatch spends only P14F claims, and earlier phase flags no longer dispatch (`apps/api/src/server.ts`, `packages/ai-orchestrator/src/usage.ts`).
- **Free-model eligibility.** On 20 December 2026, the Gateway catalog listed all three models under "Free models" ("These models are promotionally free"). Each request returned the requested model.
- **What was not used.** There was no paid model, BYOK, provider switch or implicit retry. Every repair counts as a claim.
- **Refusals.** No authentication, billing, quota or promotion refusal occurred.

| Site               | Claims | Spent on                                                           |
| ------------------ | -----: | ------------------------------------------------------------------ |
| Wikipedia          |      3 | analysis, generation, generation repair (text rule)                |
| Wikivoyage         |      2 | analysis, generation                                               |
| TMDB               |      0 | refused before dispatch (sensitive fields)                         |
| IKEA               |      2 | analysis, generation                                               |
| Hacker News, run 1 |      2 | analysis, analysis repair: both rejected (coverage bound)          |
| GitHub, run 1      |      2 | analysis, analysis repair: both rejected (coverage bound)          |
| MDN                |      2 | analysis, generation                                               |
| arXiv              |      2 | analysis, generation                                               |
| Reddit             |      3 | analysis, generation, generation repair: both rejected (structure) |
| Hacker News, run 2 |      3 | analysis, generation, generation repair (text rule)                |
| **Total**          | **21** | 22 authorized; 1 unused; combined 63 of 65                         |

## 2. Site selection (zero-Gateway preflight)

`tests/e2e/p14f-preflight.spec.ts` (opt-in, `MORPH_PUBLIC_COMPAT=1`) opens each candidate in the real Electron browser. It records load, eligibility, capture, context assembly for the automatic objective, the media registry and retrieval through main's production media policy. It cannot reach analysis or generation. Automatic browser checks were waited out, never solved or bypassed.

| Candidate               | Outcome                                                                                                                                                                                                                                                                                                                           |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stack Overflow question | **Replaced.** The page stayed in a loading state behind an inconsistent Cloudflare check, and capture refused it (`capture.not_ready`).                                                                                                                                                                                           |
| Reddit permalink        | **Replaced** by `r/programming/top/?t=year`: the permalink redirected to a deleted thread.                                                                                                                                                                                                                                        |
| IMDb Top 250            | **Replaced** by TMDB `/movie`: IMDb served a CAPTCHA.                                                                                                                                                                                                                                                                             |
| TMDB `/movie`           | Passed preflight, but the live run refused it before dispatch. The page holds hidden password inputs (a sign-in form), and projection never analyzes pages with password, payment or one-time-code fields. The preflight now reports `sensitiveFields` and marks such pages ineligible, so this is caught at zero cost next time. |
| Other seven sites       | Eligible. Preflight latencies: capture 28–244 ms, context assembly 10–45 ms, image retrieval 287–1548 ms.                                                                                                                                                                                                                         |

## 3. Shared pipeline improvements

All changes are site-independent and chosen by page semantics, never by domain. Every change has deterministic tests.

| Area                                 | Change                                                                                                                                                                                                                                                                                                                                                           | Evidence                                                                                            |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Media retrieval                      | `session.fetch` with `redirect: "manual"` fails outright on any 3xx, so every image behind a redirecting CDN was unavailable. The media port now uses `net.request`, aborts at the redirect event and returns the 3xx. The resolver re-validates every hop: public HTTPS, DNS and peer checks, at most three redirects.                                          | TMDB posters went from 0/7 to 7/7 ready in preflight. Pluto, Kyoto, IKEA and Reddit stayed at 100%. |
| Image registry                       | Images that cannot render (animated GIF, SVG originals, icon-sized images) no longer take registry slots. A record's own image (a product photo or poster) is registered bound to that record, and the validator rejects any component that uses it without citing that record.                                                                                  | Pluto went from 2/5 to 5/5 displayable.                                                             |
| Context                              | Structure retrieval adds leading code examples and the records of the page's primary collection, chosen by size and imagery. Packing reserves bounded shares for them and ranks images by section relevance, caption and size.                                                                                                                                   | MDN keeps 3 code examples; IKEA's cards show the products' own photographs.                         |
| Objectives                           | An automatic start asks main to derive the objective from the captured page type: listings are browsed, documentation is learned and data is explored.                                                                                                                                                                                                           | Hacker News: "Browse…"; MDN: "Learn…"                                                               |
| Prefetch                             | Registered images download while analysis and generation run.                                                                                                                                                                                                                                                                                                    | 0 unavailable images in every completed run                                                         |
| Design policy                        | `morph-design-v3` adds validated examples for collections, documentation, research briefings and discussions. Only the examples that fit the validated plan are sent, keeping the prompt under 26,000 bytes.                                                                                                                                                     | Policy tests validate every fitted example set                                                      |
| Rendering                            | Captured code renders as a monospaced, scrollable block. Card images keep their own proportions. Layout memory falls back to the same site's latest structure.                                                                                                                                                                                                   | MDN syntax block; IKEA cards                                                                        |
| **Plan contract (found live)**       | Coverage evidence was capped at 8 ids while group evidence allows 32. On record-dense listings the plan cites many field aliases, so **every Hacker News and GitHub plan was rejected twice**. Coverage now has the group bound, and every cited id is still grounded.                                                                                           | All four retained rejected plans validate. The Hacker News rerun completed.                         |
| **Source verification (found live)** | Concurrent source checks overflowed the persistence worker's 24-request queue on large packs, so Morph failed before dispatch with zero claims spent. The checks are serial again, and the worker serialized them anyway.                                                                                                                                        | Regression test: peak in-flight checks = 1                                                          |
| **Diagnostics (found live)**         | A rejected program's trace now carries an identifier-only `parserDetail`. For structure rejections it holds the parent and child library component names, with unknown names reported as `Unknown`. For text rejections it holds the rule label: length, control, character, address, instruction or secret. No program text is retained, consistent with AD-48. | Validator tests                                                                                     |

## 4. Results

Rubric per site (out of 100): visual 25, usefulness 25, evidence and media fidelity 20, interactions 15, objective coverage 10, responsive 5. The scores are the reviewer's judgment from the native captures and a claim-by-claim reading of each cited passage. They are not automated.

| Site                | Pattern          | First content | Complete | Tokens | Bindings | Images                 | Visual | Useful | Evidence | Interact | Coverage | Resp. |    **Score** |
| ------------------- | ---------------- | ------------: | -------: | -----: | -------- | ---------------------- | -----: | -----: | -------: | -------: | -------: | ----: | -----------: |
| Wikipedia: Pluto    | explainer        |        17.2 s |   37.0 s | 22,442 | 26/26    | 3 shown, 0 unavailable |     23 |     22 |       15 |       13 |        9 |     5 |       **87** |
| Wikivoyage: Kyoto   | explainer        |        14.3 s |   17.7 s | 13,168 | 15/15    | 6 / 0                  |     22 |     20 |       19 |       12 |        8 |     5 |       **86** |
| IKEA: sofas         | collection       |        16.5 s |   20.1 s | 13,241 | 27/27    | 3 / 0                  |     23 |     19 |       19 |       14 |        7 |     5 |       **87** |
| MDN: `map()`        | explainer (code) |        12.9 s |   15.2 s | 12,645 | 21/21    | none needed            |     20 |     22 |       20 |       10 |       10 |     5 |       **87** |
| arXiv: 1706.03762   | explainer        |        14.6 s |   17.2 s | 10,838 | 12/12    | none on page           |     18 |     19 |       20 |        9 |        9 |     5 |       **80** |
| Hacker News (run 2) | collection       |        16.1 s |   38.8 s | 18,807 | 25/25    | none on page           |     19 |     17 |       15 |       15 |        9 |     5 |       **80** |
| GitHub issues       | —                |             — |        — |  6,112 | —        | —                      |      — |      — |        — |        — |        — |     — | not rendered |
| Reddit              | —                |             — |        — | 20,823 | —        | —                      |      — |      — |        — |        — |        — |     — | not rendered |
| TMDB                | —                |             — |        — |      0 | —        | —                      |      — |      — |        — |        — |        — |     — |   ineligible |

Stage latencies for the completed runs:

- **Local stages:** capture 65–244 ms and context assembly 23–45 ms, both measured in preflight.
- **Analysis:** 2.3–3.7 s per attempt.
- **Generation:** first content in 9.0–12.8 s, and each attempt takes 11.9–18.6 s.

Every completed run has 0 unavailable images and no horizontal overflow at 820 px, and its sources stay pinned.

### Factual review (claim by claim)

- **Wikipedia:** one moderate error and two minor imprecisions.
  - The moderate error is the "Planetary classification" card. It says other Kuiper belt objects were large enough to _challenge dynamical_ ideas of planethood. The source says they satisfied _geological but not dynamical_ ideas.
  - The hero attaches the 5.5-hour light time to the orbit rather than to the 39.5 AU distance.
  - "Requires" an aperture around 30 cm, where the source says "desirable".
- **Wikivoyage, MDN and arXiv:** every claim checked matches its cited passage. That includes the numbers (2023, 794, 28.4 and 41.8 BLEU, 3.5 days on eight GPUs) and the parseInt radix pitfall.
- **IKEA:** the product names, colours and the "New" label match the cited records. Prices were captured but not shown.
- **Hacker News:** every number matches. The four featured stories are a sample (ranks 3, 4, 7 and 9), and the comparison says "City Wikis leads with 255 points". That is true of the sample but not of the page, where rank 27 has 611 points. This is a framing problem with sampled collections, recorded as an open item.

### Failures

- **GitHub:** analysis failed the coverage bound on both attempts, the same cause as the first Hacker News run. The fix is verified on Hacker News and on all four retained plans. GitHub was not rerun, because a site needs two claims and one remains.
- **Reddit:** generation was rejected twice at the structure check (`parserError: structure`). The run predates the new `parserDetail`, and AD-48 forbids retaining program text, so the specific component pairing is **uncaptured**. A future run will record it.
- **TMDB:** ineligible by the existing sensitive-field policy. The policy was not changed.

### Recurring findings

1. **Text-policy repairs.** Two of six completed runs spent a repair on a synthesized-text rejection. The rule is now recorded. The address rule, which rejects a bare domain such as `example.org` in prose, is the likely trigger on listing pages, but this is unconfirmed.
2. **Sampled collections framed as the whole.** The plan cites a sample of a 30-item collection, and the comparison prose reads as if it covered the page.
3. **Page type `mixed` on product category pages.** These get the default "Understand" objective rather than "Browse". The plan still chose the collection pattern.
4. **Original pages never rendered dark.** In every original-dark capture only the browser chrome is dark: the page areas measure 180–246 mean luminance, including MDN and GitHub, which follow `prefers-color-scheme`. The browser's appearance setting does not reach web content in these captures. This was not changed in P14F.
5. **Captures share one window.** Tabs accumulate in the sidebar during a serial run. The sidebar, appearance and zoom stay constant throughout.

### Layout consistency

**Not verified live.** Each benchmark launch used a fresh profile, so layout memory started empty for every site, and no second page of the same site was benchmarked. Same-site fallback (`siteKey`) is covered by unit tests only. All four explainer pages (Pluto, Kyoto, MDN and arXiv) independently produced the same composition: a hero, sections of insights and facts, a navigator or cards, then source disclosure.

## 5. Verification

The full gate run results are recorded in [VERIFICATION](VERIFICATION.md) and in the [handoff](../handoffs/CURRENT.md).

## 6. Commits

`b9a4260` media redirects · `dba3185` displayable and record-bound images · `f65f4ce` collection, code and image context · `a6f5539` automatic objectives and prefetch · `16aa664` morph-design-v3 · `41c0d3d` code blocks and image proportions · `5e4cd75` preflight and contrast test · `a70120a` AD-53 · `733c5ad` P14F ledger · `d128867` serial source verification · `78f8d54` coverage bound · `4fe4f30` structure detail · `3dfbbb3` live benchmark harness · `42e6ca0` showcase captures · `0f28174` text-rule detail, followed by the documentation commit.

## 7. Open for the owner

- **Final acceptance** of the correction batch (section 8).
- **Live verification of Pluto and Hacker News**, and a Reddit rerun. These would need a further allowance. Their next failure, if any, will now name the component prop.
- **Splitting long lists into item-level evidence**, so threaded discussions such as Tildes can be packed (OPEN_ITEMS 42).
- **Whether the development configuration should drop its explicit Hydrogen selection** now that Neon is the default.
- **Website appearance preferences** (deferred until after the submission).

## 8. Final corrections (AD-54, AD-55)

The owner accepted the Phase 14F engineering and asked for one correction batch, with no architectural redesign.

### 8.1 Factual reliability

| Problem                                                                                             | Correction                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Evidence                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A sample's leader was presented as the page's ("City Wikis leads with 255 points"; rank 27 had 611) | **Local statistics.** `Stat` (count, min, max, total, average) and `Ranking` (library `morph-v4`). The model names a statistic and a numeric field of a sampled member; the renderer computes the value over every captured record. Totals and averages are refused over ranks, ids and dates. **Scope.** Cards and record lists state what they show, computed locally: all records on the page, all captured records with more on the page, a sample of N of M, or a filtered subset. **Rule.** Synthesized text citing a sample of a larger collection may not make a page-wide claim (leads, highest, most, ranging…) unless it scopes it ("among these"): `sample-scope`. The projection tells the model whether a collection's capture reached the end of the page. | Regression test with the reported claim. Statistics unit tests (the maximum is 611, not 255). Offline Electron test: values over all members, and the scope note. **Live GitHub:** "25 captured issues" computed locally, and a navigator titled "Notable sampled issues". |
| Reversed distinction on Pluto ("challenge dynamical ideas" against "geological but not dynamical")  | **Rule.** A word the cited evidence only uses under a negation may not be asserted without one: `negation`. **Policy** (`morph-design-v4`): keep every negation, contrast and qualifier, and show the exact passage when a distinction is too nuanced to restate.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Regression test with the captured passage and the reported summary. The faithful summary and the exact passage pass.                                                                                                                                                       |
| Citation existence was read as correctness                                                          | The report and manifest say plainly that validation proves the cited references exist and the numbers appear in them, not that a paraphrase is faithful. Fidelity is still reviewed claim by claim.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | This report, §4                                                                                                                                                                                                                                                            |

### 8.2 Generic page classification

A repeated collection whose records each carry their own image and at least two other attributes, placed before most of the page's paragraphs, makes the page a listing even when prose outweighs it. A thumbnail carousel after an article, or records without images, are unaffected. There is no domain rule. On the zero-Gateway preflight, IKEA changed from `mixed` ("Understand…") to `listing` ("Browse Sofas & Couches…"). Wikipedia, Wikivoyage, MDN, arXiv, GitHub, Hacker News, Reddit and TMDB kept their types and objectives.

### 8.3 Website appearance

Websites are unmodified and no dark CSS is injected. The first-run files that showed light websites inside dark chrome were renamed `original-light-dark-chrome.png`. Corrected runs keep an `original-dark.png` only when the website's own pixels render dark (mean luminance below 110). All four measured websites stayed light (224–242).

### 8.4 Default model

`google/gemini-4-neon-free` is the default generation model. Hydrogen free stays an explicit choice, and paid identifiers are rejected as configuration errors, never used as fallbacks. On 20 December 2026 the Gateway catalog listed both, with Flash 3.6 free, under "Free models", with no price. Note: the local development file still selects Hydrogen explicitly, so development runs use Neon only through the process-scoped benchmark setting.

### 8.5 Discussion site selection (before any generation)

| Candidate                   | Outcome                                                                                                                                                                                                                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| discuss.python.org threads  | Ineligible: a sign-in form with a password field                                                                                                                                                                                                                                 |
| Lobsters threads            | Refused: the site declares `robots: noai`, which Morph respects                                                                                                                                                                                                                  |
| Lemmy (lemmy.world)         | A Cloudflare check; not bypassed                                                                                                                                                                                                                                                 |
| Tildes thread (70 comments) | Eligible, but its comment tree is one list block of about 42,000 characters, which context assembly cannot pack (a list is one evidence unit). Splitting lists into item-level evidence would change the reference model, so it was not attempted in this batch (OPEN_ITEMS 42). |
| **Reddit r/programming**    | **Chosen.** Eligible and allowed by the brief. Its earlier structure failure is now diagnosable.                                                                                                                                                                                 |

### 8.6 Live verification and accounting

- **Ledger before the batch.** Exactly 63 claims. AD-54 authorized 9 claims under ceiling 73, and AD-55 authorized 7 more under ceiling 80.
- **Ledger after the batch.** 78 claims used. Claim 79 is unused, and the protected reserve (claim 80) was not touched. No provider refusal occurred.

| Run                     | Claims | Outcome                                                                                                           |
| ----------------------- | -----: | ----------------------------------------------------------------------------------------------------------------- |
| GitHub issues (AD-54)   |      3 | **Completed** after one repair (`argument`). 24/24 bindings. Every claim checked matches its issue record. 88/100 |
| Reddit (AD-54)          |      3 | Failed in main: **a defect of this batch** (below)                                                                |
| Wikipedia Pluto (AD-54) |      3 | Failed in main: the same defect                                                                                   |
| Wikipedia Pluto (AD-55) |      3 | Generation rejected twice, `text` / `length`. No content shown                                                    |
| Hacker News (AD-55)     |      3 | Generation rejected twice, `argument`. No content shown                                                           |
| Reddit (AD-55)          |      0 | Not run: one claim remained and a run needs two                                                                   |

**The batch's own defect.** The frame contract listed the earlier rejection labels but not the new `sample-scope` and `negation`. When a first program was rejected by a new rule and the repair succeeded, the completed frame carried that attempt's diagnostics, and main refused the frame. The run was then reported as unavailable, and the repaired program was lost. That cost six claims. The fix makes the validator and the contract share one label list. A detail the contract would refuse is now dropped rather than sent, and tests round-trip each rule's detail.

**After the AD-55 failures.** The rule labels did not name the component that failed. Rejection details now name the component prop as identifiers only (for example `length@Topic.summary`, `Ranking.limit` or `Ranking.order` from the SDK's schema check), still without retaining program text. The specific prop behind the Pluto `length` and Hacker News `argument` rejections is not known, because those runs predate this.

**Validation still did its job.** No invalid or unverified program was rendered. Pluto and Hacker News are not verified live in this batch. Their corrections are verified by the regression tests and the offline Electron test.

### 8.7 Hardcoding audit

A search of product code for every benchmark site's name or domain found only an example origin in a doc comment. The policy examples are synthetic (orchids), and there is no benchmark-specific layout, data or prompt.

### 8.8 Commits

`cd79774` statistics and sample rules · `9c0abc6` design-v4 · `eb8b13c` classification · `b5d585d` AD-54 · `6e72a98` Neon default · `55abd98` correction ledger · `3b601d5` · `82e9732` · `796495c` tests and harness · `0d52cee` contract label fix · `b9340a7` corrected captures and relabelled originals · `8b0f5d5` AD-55 (this commit also contains the two attempt-1 renames) · `667bf0d` rerun ledger · `5fb3d01` prop-level details · `e067363` · `c00aade` rerun records.
