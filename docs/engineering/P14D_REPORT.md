# Phase 14D · generative experience engine

Status: **implementation verified offline; live acceptance partial; awaiting architect review** under AD-51 on `phase-7-context`, starting at `f59866b`. Photosynthesis passed live with Hydrogen and Neon on one plan. The Pluto generalization run failed in generation and its cause was not captured. The P14D allowance is spent (6/6, combined 42/43, reserve intact). No push, merge, amendment, dependency change or Phase 15 work.

## 1. Root causes (recorded before implementation)

The Photosynthesis transformation was traced stage by stage. The probe `tests/e2e/p14d-coverage.spec.ts` (opt-in, `MORPH_PUBLIC_COMPAT=1`, no Gateway request is possible) opened the real article in the Electron browser on 20 December 2026 and measured capture and context assembly for the P14 objective: _"Learn how photosynthesis works: its stages, where it happens in the cell, and why it matters for life on Earth."_

| Stage                           | Measured result                                                                                                                                                                                                            | Finding                                                                                                                                                                                                                                       |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chromium document → raw capture | 248 blocks: 33 headings, 177 paragraphs, 23 lists, 1 table, **14 content images** (main region, `thumb.wikimedia.org`/`upload.wikimedia.org`, all captioned, 172–752 px), 3 decorative images excluded. Complete coverage. | Capture works. Images carry only rendered size, `currentSrc`, alt and caption. Intrinsic size, `srcset`/`picture` candidates, lazy `data-src`, the linked file page and attribution are not recorded.                                         |
| Raw capture → page graph        | Image blocks keep `src`, `alt`, `caption`, size.                                                                                                                                                                           | Images survive the graph.                                                                                                                                                                                                                     |
| Graph → evidence (SQLite)       | `projectEvidence` turns an image into `text = alt + caption` with no fields.                                                                                                                                               | **Images disappear here.** The source URL and dimensions are discarded, so nothing downstream can display them.                                                                                                                               |
| Evidence → context pack         | **4 records**, 10,701 of 12,000 estimated tokens, `truncated`. 173 units not retrieved, 76 more cut by budget. No introduction, no image, no section on light-dependent reactions, the Calvin cycle or importance.         | Retrieval ORs every objective word (including "how", "its", "the") into one BM25 query. Long paragraphs that repeat "photosynthesis" win. Single-tab packs never include leading content. There is no section diversity or media reservation. |
| Pack budget accounting          | 1,788–2,896 bytes per record, of which 522–1,608 bytes are evidence text.                                                                                                                                                  | **About 60% of the 12,000 budget is local reference metadata** (durable identities, hashes, URLs) that the projection never sends to the model. The model saw ~1,800 tokens of evidence.                                                      |
| Compact projection              | Faithful to the pack.                                                                                                                                                                                                      | It does not discard sections. It cannot recover what the pack never selected.                                                                                                                                                                 |
| Semantic plan                   | Groups, relationships, interactions, uncertainty and unsupported flags only.                                                                                                                                               | The plan has no notion of objective requirements, experience pattern, primary content, media or process stages, so partial coverage passes silently.                                                                                          |
| OpenUI prompt                   | `morph-design-v1`: three short rules, three two-line examples (Article, Accordion, list controls, ComparisonTable).                                                                                                        | The model never sees a high-quality visual composition. The examples teach reader mode.                                                                                                                                                       |
| Component library               | Every leaf takes only an evidence alias. `Heading` renders the full captured text of its alias. `Section` labels are a fixed 24-word enum. No image, hero, process, navigator or detail component exists.                  | **A paragraph becomes the page heading** because `Heading` can only display a whole captured unit, and the P14 model chose the most relevant paragraph. The model cannot write a title, a summary, a stage name or a label.                   |
| Grounding rules                 | C31/P9: "no free-form factual strings". The validator rejects any string that is not an alias or a section enum.                                                                                                           | Source grounding prohibits all concise synthesis, so the only possible output is copied text arranged in sections, which reads like reader mode.                                                                                              |
| Renderer                        | Official parser, strict validator, Renderer.                                                                                                                                                                               | Correct and secure, but the trusted CSP (`img-src 'self' data:`) has no path for source images; there is no media registry or resolver.                                                                                                       |

### Answers to the investigation questions

- **Where source images disappear:** at graph-to-evidence projection (`packages/page-graph/src/evidence.ts`). Even if they survived, the pack would rank caption-only units low, the projection has no media field, no component can show an image and the renderer has no safe way to load one.
- **Why the introduction is not prioritized:** single-source retrieval is purely lexical. The lead paragraph is not a strong BM25 match for the whole objective string, and the leading-content backfill exists only for workspaces with sparse matches.
- **Why a paragraph becomes a heading:** `Heading(id)` displays the entire captured unit. P14 added a pinned short title only as a presentation fallback.
- **Why only part of the objective is covered:** one OR query, no requirement decomposition, no section diversity and a budget that admits four paragraphs. The plan cannot report unsupported requirements.
- **Does the compact projection discard sections?** No. The pack does.
- **Do component restrictions prevent richer compositions?** Yes. Alias-only leaves, enum labels and leaf-only grids allow nothing beyond stacked excerpts.
- **Do grounding rules prohibit concise synthesis?** Yes, entirely.
- **Does the model receive useful examples?** No.

The model is not the sole cause. With four paragraphs, no images and no way to write a heading, no model could produce the expected experience.

### Reference screenshots

The brief mentions supplied target-quality reference screenshots. They were not present in the repository or in the task conversation. The original and P14 captures in `docs/design/screenshots/p14-live/` were inspected, and the stated acceptance criteria are used as the benchmark.

## 2. Previous versus improved pipeline

| Stage             | P14                                       | P14D                                                                                                                                                                                                                                                         |
| ----------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Capture           | `currentSrc`, alt, caption, rendered size | Plus `srcset`/`picture`/declared lazy candidates, intrinsic size, enclosing source link, on-page credit; advertising, tracking and `aria-hidden` images excluded                                                                                             |
| Evidence          | Image = alt + caption text                | Image evidence keeps validated `media` (https source, sizes, alt, caption, link, credit) in SQLite and through exact resolution                                                                                                                              |
| Retrieval         | One OR query of every objective word      | Objective decomposed into up to five requirements, one content-word search each, plus leading content and a bounded `structure` read (headings and images)                                                                                                   |
| Packing           | Rank order, budget on full local bytes    | Pack v2: substantive introduction, up to six captioned images, round-robin per requirement with two units per section, a breadth pass, then rank. Budget counts **model-visible** bytes; the local pack is bounded separately (96 KiB single, 192 KiB multi) |
| Plan              | Groups, relationships, interactions       | Plan v2 adds pattern, primary, stages, media and per-requirement coverage, all enums or supplied ids, grounded by API and main                                                                                                                               |
| Generation prompt | `morph-design-v1`, three short examples   | `morph-design-v2`: objective-led composition rules and four validated synthetic examples; requirement text and plan in the trusted message                                                                                                                   |
| Library           | 25 alias-only components (`morph-v2`)     | 41 definitions (`morph-v3`); experience components carry short synthesized text bound to cited ids, and registered media ids                                                                                                                                 |
| Validation        | Official parser, alias/enum checks        | Official parser, then schema-derived structure, synthesized-text policy (plain prose, no links, markup, quotes, brackets, instructions or secret-like tokens, every number present in cited evidence), media registry, evidence and source scope             |
| Rendering         | Text only (CSP forbids remote images)     | Main resolves registered assets into re-encoded data URLs; honest unavailable state with source navigation                                                                                                                                                   |

Measured on the real articles (`tests/e2e/p14d-coverage.spec.ts`, no Gateway): Photosynthesis went from **4 records, no introduction, 0 images** to **18 records with the definition paragraph, the "occurs in two stages" overview, 4 captioned images and evidence for all four requirements** (matched 5, 3, 5, 4) at 11,309 of 12,000 model-visible bytes. Pluto went from 6 records to 22 with its introduction, 5 images and all four requirements (11, 4, 3, 10).

## 3. Media capture and rendering

- **Capture** (`packages/capture-engine/src/extractor.ts`). Bounded per image, inside the existing 300 ms extractor budget. Records what the page provides, including `http` sources; only the registry and resolver require HTTPS.
- **Registry** (`packages/contracts/src/media.ts`). Assets `m1`–`m12` derive deterministically from main-region, present, non-instruction-like image evidence of the pinned pack, so API, validator, main and renderer agree without new state. The model sees an id, section, shape and credit. Alt and caption already form the record's untrusted text. It never sees an address.
- **Resolution** (`apps/desktop/src/media.ts`, `media-session.ts`). New `morph:media` IPC takes only tab, page instance, epoch, generation and asset id. Main checks the live job, document, pin and the image's own evidence resolution. It fetches through a dedicated in-memory partition with no cookies, cache, permissions, referrer or authorization. Every hop must be public HTTPS (name and DNS addresses, then the responding peer). Redirects are manual, at most three, and each is revalidated. Types are PNG, JPEG, GIF or WebP by signature and declared type. SVG and HTML are refused. Limits are 8 MiB, 12,000 px per side, 50 MP, 8 s and three concurrent requests. The result is re-encoded to PNG or JPEG at no more than 1600 px, so original bytes never reach the renderer. The CSP is unchanged (`img-src 'self' data:`). There is no generic proxy, and requests carry no URL.
- **Fallback.** An unavailable image shows "Image unavailable here" with **View in source**, which uses the existing typed open action. Captions and credits remain verbatim evidence with a citation.
- **Live finding.** Wikimedia negotiated WebP for PNG thumbnails, which `nativeImage` cannot decode. `daea260`/`3553924` now request only PNG, JPEG and GIF. A manual check confirmed the server then returns `image/png`. This is verified offline and by header inspection only, not in a live Morph run.

## 4. Coverage, planning and synthesis contracts

- Pack schema v2, the model-visible `modelView`/`modelCost`, `localBytes` and the `requirement-unmatched` limitation live in `packages/contracts/src/context.ts`. The objective decomposition is in `objective.ts`.
- The 12,000 and 24,000 budgets are unchanged. They now measure what can reach a model rather than local reference metadata. The loopback request limits rose to the local ceilings plus envelope (`packRequestLimits`).
- Synthesized titles, summaries and labels are permitted under AD-51. Each must cite ids, and the validator proves the references exist and that every number appears in them. **It does not prove a paraphrase is faithful.** Section 7 records the human review.

## 5. Registered components (`morph-v3`)

New: `Hero`, `Figure`, `Gallery`, `MediaText`, `Process` + `Step`, `Explorer` + `Topic`, `Cards` (with `Topic`), `Facts` + `Fact`, `Insight` (tones note, key, caution), `Relations` + `Relation`, `Disclosure` and `Coverage` (renders the plan's validated coverage beside the user's own requirement wording). Modified: `Section` takes a short validated label instead of a 24-word enum. `Grid`, `Section`, `SourceSection` and `Stack` admit the new blocks. Citations became compact numbered chips that match the Sources panel numbering. Existing evidence leaves, collections, charts, comparison and controls are unchanged. Interaction is local only: process stepping (arrows, Home and End), navigator selection, gallery thumbnails, disclosure and image inspection with Escape and focus return. Content accents map to the existing design-system palette; the model cannot style.

## 6. Runtime design policy (`morph-design-v2`)

The preamble frames a purpose-built interface, not a summary, reader mode or a dashboard. Six rules cover syntax, first-view composition, grounded synthesis and specific labels, media use, interactions that serve the content, and facts, charts, relations and coverage. Multi-source, collection and repair rules are conditional. A repair now names the broken validation category in a fixed sentence (`feat(ai)` commit). Four synthetic examples (explainer, navigator, collection browse, multi-source comparison) pass the installed parser and the application validator in `design-policy.test.ts`. The system prompt grew from 11.6 KB to 23.1–24.8 KB.

## 7. Live results

The catalog at <https://www.openui.com/cloud/gateway/models> listed `google/gemini-3.6-flash-free`, `google/gemini-4-hydrogen-free` and `google/gemini-4-neon-free` under "Free models" ("These models are promotionally free"). Account eligibility was demonstrated only by successful requests. No paid model, BYOK, fallback or implicit retry was used.

| Claim(s) | Target                     | Outcome                                                                                                                                                                                         |
| -------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1        | Photosynthesis, attempt 1  | Analysis dispatched. Main's plan check still required every binding to be grouped, so the valid plan v2 was refused before generation. Fixed in the `fix(desktop)` plan v2 verification commit. |
| 2–4      | Photosynthesis, attempt 2  | Flash analysis, then Hydrogen (primary) and Neon (candidate) concurrently from identical messages. Both valid on the first attempt. No repair.                                                  |
| 5–6      | Pluto with Neon (selected) | Analysis valid (no rejection recorded). Generation failed. **Cause not captured**: the harness printed diagnostics only to a console line that was truncated. The harness now persists them.    |

### Hydrogen versus Neon (same snapshot, plan, registry, library and instructions)

| Measure                                          | Hydrogen                                                                       | Neon                                                                             |
| ------------------------------------------------ | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Valid OpenUI on first attempt                    | Yes                                                                            | Yes                                                                              |
| First content / completion (provider stream)     | 24.5 s / 27.7 s                                                                | 16.4 s / 21.8 s                                                                  |
| Input / output tokens                            | 6,712 / 4,969                                                                  | 6,712 / 2,081                                                                    |
| Composition                                      | Hero with image, Process (2 stages), Explorer (4), Cards, Coverage, Disclosure | Hero with image, MediaText with Facts, Explorer (4), Cards, Coverage, Disclosure |
| Interactions                                     | Stage explorer and concept navigator                                           | Concept navigator                                                                |
| Source images displayed                          | 2 of 4 references (thylakoid diagram WebP refusal)                             | 1 of 2 references (same diagram)                                                 |
| Factual fidelity (checked against the pack text) | Three errors (below)                                                           | No error found; one compressed hero sentence                                     |

Browser-measured first component and completion for the operation (capture to render, including analysis and both concurrent generations): 29.2 s and 32.3 s. Analysis: 4.2 s, 3,637 + 705 tokens. Total for the operation: 24,816 provider tokens.

Hydrogen fidelity errors:

1. It merged the four-stage sequence with the separate two-reaction finding.
2. It said Ingenhousz's plant "revive[d] air". The source says it revived a mouse.
3. It implied corals, sponges and anemones survive solely by photosynthesis. The source says this only of certain mollusks.

Neon's checked claims (pyrenoids, chloroplast DNA coding redox proteins, Proterozoic oxygen production, gyre and nitrogen-fixation roles, the stage-4 table row) all match the evidence. Its hero calls photosynthesis a "four-stage process with light-dependent and light-independent reactions": supported but compressed.

**Recommendation: Neon** for generation, on this evidence: better fidelity, faster, fewer tokens, equally valid. This is a single sample per model. Hydrogen produced the richer process interaction. Neither hero used the definition paragraph, because that run's pack lacked it (fixed afterwards in `daea260`, verified by probe, not by a live generation).

### Photosynthesis acceptance criteria (live run, before the post-run fixes)

| Requirement                       | Result                                                                                                   |
| --------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Concise factual title             | Met: "How Photosynthesis Works" (both)                                                                   |
| Clear introductory explanation    | Partial: synthesized summary, but not from the definition paragraph, which the pack lacked at the time   |
| Genuinely captured source image   | Met: global distribution composite in the hero, with verbatim caption and inspection                     |
| Stages, cell location, importance | Met by sections for each; stages partial (two reaction sets and the stage-4 row; four stages not listed) |
| Visual organization of process    | Hydrogen: process explorer. Neon: media-and-text with facts table                                        |
| Content-specific interaction      | Met: cellular-site navigator (both), stage explorer (Hydrogen)                                           |
| Source inspection                 | Met: citations open the pinned passage, and View source opens the page                                   |
| No fabricated claims              | Neon: none found. Hydrogen: three paraphrase errors                                                      |
| Original preserved                | Met: same native view and document time origin. Returning to Morph reused the result with no claim       |

The second public page (Pluto) **did not pass live**: there is no Morph screenshot or generalization evidence from a live generation.

### Genuine screenshots (`docs/design/screenshots/p14d-live/`, unedited)

- **Photosynthesis.** [Original](../design/screenshots/p14d-live/photosynthesis-original-light.png). Hydrogen: [light](../design/screenshots/p14d-live/photosynthesis-hydrogen-light.png) (+ screens 2–4), [dark](../design/screenshots/p14d-live/photosynthesis-hydrogen-dark.png), [820 px](../design/screenshots/p14d-live/photosynthesis-hydrogen-narrow-dark.png), [stage explorer](../design/screenshots/p14d-live/photosynthesis-hydrogen-interaction-1.png), [navigator](../design/screenshots/p14d-live/photosynthesis-hydrogen-interaction-2.png), [image inspection](../design/screenshots/p14d-live/photosynthesis-hydrogen-media-inspect.png), [source](../design/screenshots/p14d-live/photosynthesis-hydrogen-source.png). Neon (selected): [light](../design/screenshots/p14d-live/photosynthesis-neon-light.png) (+ 2–4), [dark](../design/screenshots/p14d-live/photosynthesis-neon-dark.png), [820 px](../design/screenshots/p14d-live/photosynthesis-neon-narrow-dark.png), [navigator](../design/screenshots/p14d-live/photosynthesis-neon-interaction-1.png), [image inspection](../design/screenshots/p14d-live/photosynthesis-neon-media-inspect.png), [source](../design/screenshots/p14d-live/photosynthesis-neon-source.png). [Attempt 1 failure](../design/screenshots/p14d-live/photosynthesis-attempt1-failure.png).
- **Pluto.** [Original](../design/screenshots/p14d-live/pluto-original-light.png), [failure](../design/screenshots/p14d-live/pluto-failure.png).
- **Offline only.** These live images predate the post-run fixes: introduction selection, the WebP `Accept` header, Insight width (the shell's `.mv aside` rule had narrowed callouts), merged record citations, the stacked hero bound and repair feedback. Those fixes are shown only in the [fixture gallery](../design/screenshots/p14d-fixtures/), which uses synthetic, unreachable images and therefore displays the unavailable state.

## 8. Security and regression

New tests:

- `apps/desktop/src/media.test.ts` (24): unsafe schemes, credentials, loopback, private and IPv6 literals, private DNS, private peer, every redirect hop, redirect bounds, SVG, HTML, mismatched and missing types, declared and streamed size, undecodable and oversized images, per-snapshot cache and forget.
- `morph.test.ts`: unregistered asset, other generation, tab and epoch, revoked evidence, stale pin and release on stop.
- `validate.test.ts`: number grounding, links, domains, markup, instructions, secret-like tokens, emails, markdown links, tone enum, unregistered and duplicate media, misplaced items, and instruction-like captions excluded from the registry.
- `rejection.test.ts`: plan v2 aliases, media, requirements and coverage, no free text, value-free repair feedback.
- `analysis.test.ts`: main accepts plan v2 and rejects tampering.
- `objective.test.ts`, `database.test.ts` (structure op).
- Context tests: requirement coverage, introduction over tagline, section cap, no addresses or references in the model view.
- Budget and API tests: P14D ledger, P14 flag no longer dispatching, process-scoped models.
- `p14d-experience.spec.ts`: themes, 820 px overflow and interactions.

| Command                                                                                                                                 | Result                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `pnpm run build`, `pnpm run typecheck`, `pnpm run lint`                                                                                 | Passed                                                    |
| `pnpm test`                                                                                                                             | 521 passed in 46 files                                    |
| `pnpm run test:e2e`                                                                                                                     | 74 passed, opt-in suites skipped                          |
| `pnpm run test:smoke`                                                                                                                   | 11 passed                                                 |
| `MORPH_PUBLIC_COMPAT=1 pnpm exec playwright test tests/e2e/p14d-coverage.spec.ts`                                                       | 2 passed (no Gateway)                                     |
| `MORPH_VISUAL_AUDIT=1 pnpm exec playwright test tests/e2e/p14d-experience.spec.ts`                                                      | 1 passed, 10 fixture captures                             |
| `MORPH_P14D_BENCHMARK=probe MORPH_P14D_TARGET=photosynthesis\|pluto pnpm exec playwright test tests/e2e/p14d-live.spec.ts`              | Passed (no Gateway)                                       |
| `MORPH_P14D_AUTHORIZED=yes MORPH_P14D_CANDIDATE=google/gemini-4-neon-free MORPH_P14D_BENCHMARK=live MORPH_P14D_TARGET=photosynthesis …` | Attempt 1 failed (claim 1), attempt 2 passed (claims 2–4) |
| `MORPH_P14D_AUTHORIZED=yes MORPH_P14D_GENERATION_MODEL=google/gemini-4-neon-free MORPH_P14D_BENCHMARK=live MORPH_P14D_TARGET=pluto …`   | Failed in generation (claims 5–6)                         |
| `pnpm audit --prod`                                                                                                                     | No known vulnerabilities                                  |
| `pnpm run package:dir`, `verify-package.mjs` on build and fresh extraction, `diff -qr`, packaged spec                                   | See section 9                                             |

## 9. Distribution

Rebuilt the unsigned, unnotarized arm64 package from the final source. `verify-package.mjs` passed on the build and on an independent `ditto` extraction; `diff -qr` found no differences, and the four packaged checks passed. A separate ASAR listing found no environment files, ledgers, diagnostics, SQLite files, TypeScript sources or tests; the new media modules ship compiled only. A credential-pattern scan of `Resources` found nothing. Archive: `apps/desktop/release/MORPH-Phase14D-macOS-arm64.zip` (digest in the handoff). Pattern checks cannot prove the absence of every possible secret.

## 10. Limitations

- Pluto generalization is unverified live; its failure cause is unknown. Further dispatch requires a new owner allowance.
- One live sample per model; the model choice is evidence-based but not statistically robust.
- Fixes after the live runs (introduction, WebP, Insight width, citation merge, narrow hero, repair feedback) are verified offline only.
- Structural validation cannot detect unfaithful paraphrase, as Hydrogen's errors show; fidelity still needs human review.
- WebP-only and SVG-only sources display the honest fallback; `nativeImage` decodes PNG and JPEG reliably.
- Workspace views render media components with the unavailable fallback; `morph:media` serves single-tab Morph only.
- Lexical retrieval still misses sections that never use the requirement's words (the Calvin cycle was not selected at 12,000 bytes).
- The generation system prompt roughly doubled. First component arrived at 29 s in the benchmark run, with two generations running concurrently.
- Attribution and licence are captured only when the page shows them beside the image; Wikipedia shows them on the file page, which is not fetched.

## 11. Amendment: premium loading and experience quality (2026-12-20)

The owner rejected the Phase 14D screenshots for visual acceptance and issued the Phase 14D amendment. It grants no new Gateway allowance. Every result in this section comes from deterministic replay and fixture runs in the real Electron application, with no inference. The ledger is unchanged at P14D 6/6, combined 42/43, with the reserve intact.

### Root causes

- **Loading looked like a pipeline dashboard.** The Morph view rendered a stage tracker, checkmarks, an elapsed-time counter, status copy, capture metadata and a standalone Stop button in the reading area.
- **No progressive rendering of live output.** Both live programs were a single `root = Stack([...])` statement. While streaming, the validator returned nothing for an incomplete statement, and the API emitted previews only at a closing call or a line break. Single-statement programs therefore produced no preview: the interface appeared at once when generation completed, and a chunk that stopped mid-statement blanked what was already shown.
- **"Image unavailable here."** The image was traced end to end on `en.wikipedia.org/wiki/Photosynthesis` with `tests/e2e/p14d-media-trace.spec.ts`:
  - DOM discovery found 14 image blocks, with source URL, natural size and caption intact.
  - Today's pack registers 4 images as `m1`–`m4`; the thylakoid diagram is `m2`.
  - Through the production policy and partition, all 4 retrieve and re-encode: 960×614, 500×286, 500×688 and 250×324.
  - The cause in the live screenshot was content negotiation. `thumb.wikimedia.org` answers a browser-style `Accept` header with WebP (verified with curl), which `nativeImage` does not decode. Commit `3553924`, which requests PNG and JPEG only, was correct but had been verified offline only. It is now verified against the real host and Electron session.
  - A second weakness was found: transient failures (network, timeout, status) were cached for the life of the snapshot in main and for the surface in the renderer, so one slow fetch could leave a placeholder permanently.
- **Visual noise.** Insight rendered as a labelled, coloured card ("NOTE", "KEY POINT"). Citations were bordered monospace chips. Collection tables showed generic "Captured records" captions and repeated the page's header row as data with a duplicated column. Cards used `auto-fill`, leaving empty columns. Height-capped image frames letterboxed images, with white bars in dark mode.
- **Language.** The benchmark harnesses used `en.wikipedia.org` throughout; no committed capture shows `sco.wikipedia.org`. Validation never treated non-English text as invalid, but nothing told generation to keep the source language.

### Changes

- **Skeleton loading** (`morph-skeleton.tsx`, `lib/layout-profile.ts`):
  - The skeleton renders on the first frame, with no stage tracker, timer, status copy or capture metadata. Pipeline states remain in `data-state` and as `performance` marks (`morph.<state>`), and the visually hidden live region announces one calm phrase per stage.
  - Geometry comes from a remembered layout profile for the same page when one exists. The profile records only block kinds, heights and item counts, under an FNV hash of origin and path, in renderer storage with an in-memory fallback.
  - Otherwise geometry follows what is known: a default editorial outline, then the pack's registered images, then the plan's pattern, stages, media and coverage.
  - Shimmer runs in both themes and is disabled under reduced motion. Validated blocks replace placeholders from the front with stable keys, so there is no reflow or flash.
  - Stop is a compact toolbar control and also works with Escape when no overlay owns it.
  - Failed, cancelled and stale states are calm and actionable (Try again or Refresh, and Back to original, with technical details collapsed). A busy view that hears nothing from main for 100 seconds fails visibly instead of showing an endless skeleton.
- **Streaming** (`settledPrefix` in `openui-runtime/validate.ts`):
  - While streaming, the validator settles the prefix lexically on complete statements and, inside an open root `Stack`, on its complete top-level children, then closes it. Quoted commas and escaped quotes are respected.
  - The result is validated exactly like any program, and final validation is unchanged and strict.
  - The live API's existing boundary rule now yields block-by-block previews for single-statement programs.
- **Media robustness:** transient failures are no longer cached in main (`MediaResolver`) or in the renderer, so the next request retries. Policy refusals (blocked, type, size, decode) stay cached per snapshot. There is no change to the CSP, network policy, validation or snapshot isolation.
- **Editorial pass:**
  - Insight is a pull statement with a hairline tone and an accessible (visually hidden) tone label.
  - Citations are muted superscript numerals with unchanged accessible names.
  - Sections get more space and a short accent rule.
  - The eyebrow uses the sans typeface, and hero captions are clamped to two lines (full text in the inspector).
  - Media beside text is balanced. An unavailable image collapses to one quiet line and its column folds away.
  - Frames take the decoded image's own proportions and cap their width, so they never letterbox.
  - Cards fill the row (`auto-fit`). Explorer and process panels use one quiet surface.
  - Table columns are keyed by label, a header row captured as data is not repeated, and the generic caption is visually hidden. Collection counts read as footnotes below their collection.
- **Language:**
  - `morph-design-v2` now instructs that synthesized text keep the language of the cited passages, including regional languages and dialects, unless the objective asks for translation, and never treat unfamiliar spelling as an extraction error.
  - A validator test proves Scots and French text validate like English.
  - The live harness and the media trace stop before any claim if the page is not on the intended language edition.
- **Deterministic replay** (`apps/desktop/src/replay.ts`):
  - It is development-only: unpackaged builds with `MORPH_REPLAY_FILE`.
  - It stands in for the Gateway behind the API port, so capture, context assembly, the coordinator, main-side media, validation and the renderer all run for real.
  - Scripts cite evidence by passage text and images by caption. Anchors resolve against the live pack, and a script that no longer matches fails visibly.
  - Previews are built with the API's exact boundary rule from token-sized deltas. Metrics report zero consumption.
  - `tests/fixtures/replay/photosynthesis-neon.json` is the genuine Neon program from the live run, with aliases expressed as anchors. It is adapted transparently: two passages it cited (the temperature experiments and the origin of chloroplasts) are no longer selected since the introduction fix. The Hero cites the "occurs in two stages" introduction in their place, and the one Insight and one Topic that relied only on them are removed. The plan is a reconstruction, because the live plan was not retained.

### Verification

- Replay in the real application on the real English article (`tests/e2e/p14d-replay.spec.ts`, 3/3) checked:
  - the immediate skeleton, with no dashboard, timer or metadata;
  - toolbar Stop;
  - plan-informed geometry;
  - block-by-block streaming with placeholders below;
  - completion with no skeleton left;
  - the world map and the thylakoid diagram rendered from main, with zero unavailable frames;
  - no horizontal scroll at 1440 and 820 px, in both themes;
  - the remembered profile on a refresh;
  - Escape cancellation to a calm Stopped state;
  - a replayed failure showing Try again and Back to original.
- Screenshots: `docs/design/screenshots/p14d-replay/` (13, labelled replay, never live).
- Unit tests: 528 in 47 files, including new streaming-settle, transient-media, language and layout-profile tests.
- Offline Electron: 74 passed. Public smoke: 11 passed. The P14D fixture gallery was regenerated. Typecheck and lint are clean (warnings only).

### Honest limits

- Final acceptance of generated quality still needs live generation, which needs a new owner allowance. A replay proves the renderer, loading and media path, not a model's composition.
- The replay program is a Neon output adapted to today's pack, and its plan is reconstructed.
- The remembered profile is per viewer and per device by design, and the first visit to a page uses semantic geometry.
- The packaged archive from the main Phase 14D run predates the amendment.
