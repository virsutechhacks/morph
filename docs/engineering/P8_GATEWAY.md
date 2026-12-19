# Phase 8 live Gateway verification — 2026-12-19

The owner authorized the first inference to test account access and semantic planning together. The [OpenUI catalog](https://www.openui.com/cloud/gateway/models) listed `google/gemini-3.6-flash-free` as promotional free at dispatch. Wikipedia succeeded on the first request. GitHub and Hacker News then succeeded on the same route. The account plan and remaining organization quota were unavailable. Promotional access was verified for this run only.

## Results

All three uncached responses passed the semantic plan schema and local grounding checks on the first attempt. The backend timed each analysis from service entry through validation, excluding browser navigation, capture and indexing. The Gateway reported the token counts below.

| Public source                                          | Plan       | Groups | Matched bindings | Latency (ms) | Prompt | Completion | Total |
| ------------------------------------------------------ | ---------- | -----: | ---------------: | -----------: | -----: | ---------: | ----: |
| [Wikipedia](https://en.wikipedia.org/wiki/Web_browser) | Overview   |      2 |              6/6 |        2,309 |  1,381 |        102 | 1,483 |
| [GitHub](https://github.com/electron/electron)         | Overview   |      4 |            10/10 |        1,409 |  1,284 |        142 | 1,426 |
| [Hacker News](https://news.ycombinator.com/)           | Comparison |      2 |              6/6 |        1,300 |  1,358 |        108 | 1,466 |

Mean latency was 1,673 ms. The provider reported 4,023 prompt and 352 completion tokens, totaling 4,375. Three observations cannot establish a latency guarantee. The application conservatively estimates one token per serialized UTF-8 byte. Each request had a separate 2,048-token output ceiling.

| Live pack   | Evidence estimate | Prompt overhead | Estimated input | Reported input |
| ----------- | ----------------: | --------------: | --------------: | -------------: |
| Wikipedia   |             3,416 |           3,009 |           6,425 |          1,381 |
| GitHub      |             2,698 |           3,130 |           5,828 |          1,284 |
| Hacker News |             2,649 |           3,292 |           5,941 |          1,358 |

## Evidence and limits

Each consented request used one eligible public snapshot in an isolated Electron profile. All three revision-1 captures reported complete coverage within the capture policy. All three packs were truncated. The test reprojected each graph and checked the 6, 6 and 2 indexed records respectively against captured text, typed fields and reference identities. The application also required current SQLite resolution. Each plan's group aliases and relationship endpoints resolved within its pinned scope. All 22 distinct bindings across the three plans matched an original record or nonempty field at the expected offset. A record can supply multiple field bindings.

The objectives covered browser history and functions, Electron development resources, and points and comments on news stories. A simple keyword check matched 6/6, 4/10 and 4/6 bound values respectively. That diagnostic cannot establish whether every grouping is useful or every interpretation correct. The test establishes source fidelity for the selected values. Native structured-output enforcement was untested. The model received standard Chat Completions with JSON instructions and local validation.

## Execution and budget

`MORPH_P8_BENCHMARK=consent-live pnpm exec playwright test tests/e2e/phase8-live.spec.ts` passed one test in 17.5 seconds. The three calls consumed 3/6 P8 attempts and 3/12 combined. No separate access probe, repair, failure, retry, BYOK, paid fallback or Hydrogen comparison was needed. No further calls are scheduled. The backend flags were removed after the run. Three empty Git-ignored attempt markers remain in the checkout with no stop marker. Preserve them across restarts.
