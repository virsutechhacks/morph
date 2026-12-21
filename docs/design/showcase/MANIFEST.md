# P14F showcase manifest

Captured on 20 December 2026 by `tests/e2e/p14f-live.spec.ts` in the real application through its native Chromium browser. The benchmark ran under AD-53 and the corrections under AD-54 and AD-55.

- **Capture format.** Every capture is a native macOS window (`screencapture -l`), 1440×900 points at 2× (2880×1800 pixels), with the same sidebar, appearance and zoom throughout. The narrow capture is the same window at 820×900.
- **Origin.** Every Morph capture is **live**. Nothing is replayed, retouched or composited.
- **Models.** Analysis used `google/gemini-3.6-flash-free` and generation used `google/gemini-4-neon-free` (the default since AD-54).
- **Objectives.** Each site got the automatic objective that main derives from the captured page type, with no task-specific objectives and no variants.
- **Runs.** Each run is kept, and nothing is cherry-picked. Each `record.json` holds the URL, final URL, objective, models, timestamps, claims spent, per-stage diagnostics, token usage, the validated program and the evidence counts. Corrected runs also record locally computed statistics and the measured website appearance.
- **Failed attempts.** These are kept as `attempt-1.json` and `attempt-1-failure.png`.
- **Corrected results.** These are kept separately, under `<site>/corrected/`, from the first benchmark results.

## Website appearance

Original websites are never restyled, and no dark CSS is injected. In the first benchmark, the files now named `original-light-dark-chrome.png` were captured with the browser in dark mode. Every website stayed light (mean page luminance 180–246 out of 255), so they are not dark website captures, and they were renamed to say so. Corrected runs measure the page's own pixels under the dark appearance and keep an `original-dark.png` only if the website renders dark by itself. GitHub (224), Wikipedia (231), Hacker News (234) and Reddit (242) all stayed light, so no corrected run has an `original-dark.png`. Native website appearance preferences are deferred until after the submission (AD-54).

## Public showcase: the strongest five

The selection covers five different categories, each with genuine source content, meaningful interactions and no known factual error.

1. **[IKEA: sofas](products/)** (products). Three cards each use the product's own photograph, with proportions kept, followed by search, filter and sort over the captured collection and a buying guide. Every product claim matches its record.
2. **[GitHub: electron/electron issues](github/corrected/)** (issue tracker, corrected run). It opens with the number of captured issues, computed on the device (25). Five issues are labelled as a _sampled_ set in a navigator, and the full list is searchable, filterable and sortable. All 24 citations match their records.
3. **[MDN: `Array.prototype.map()`](mdn/)** (documentation). It shows the definition, the captured syntax as a code block, the callback arguments and two pitfalls (parseInt with radix, and undefined results).
4. **[Wikivoyage: Kyoto](travel/)** (travel). The district map is the hero, followed by a city-layout navigator and a gallery of sights. Every claim checked matches its passage.
5. **[arXiv: Attention Is All You Need](arxiv/)** (research). A briefing of the findings and their exact figures (28.4 and 41.8 BLEU, 3.5 days on eight GPUs), the paper's details and the abstract.

**Excluded from the public showcase:**

- **Wikipedia Pluto.** The first result reverses the planethood distinction. The corrected run's generation was rejected twice by the text-length rule.
- **Hacker News.** The first result presents a sample's leader as the page's leader. The corrected run's generation was rejected twice by an argument rule.

Both remain documented below as genuine benchmark evidence.

## Index

| Site                        | URL                                                                                        | Automatic objective                                                                                  | Result                                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [IKEA](products/)           | https://www.ikea.com/us/en/cat/sofas-fu003/                                                | Understand Sofas & Couches…¹                                                                         | Completed (P14F). 87/100                                                                                                             |
| [GitHub](github/)           | https://github.com/electron/electron/issues                                                | Browse Issues: the notable items, their key details, and how they compare.                           | P14F: failed in analysis (coverage bound). **Corrected (AD-54): completed**, one repair. 88/100                                      |
| [MDN](mdn/)                 | https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map | Learn Array.prototype.map(): what it does, its syntax and parameters, and examples.                  | Completed (P14F). 87/100                                                                                                             |
| [Wikivoyage](travel/)       | https://en.wikivoyage.org/wiki/Kyoto                                                       | Understand Kyoto: the main ideas, how it works, and why it matters.                                  | Completed (P14F). 86/100                                                                                                             |
| [arXiv](arxiv/)             | https://arxiv.org/abs/1706.03762                                                           | Understand [1706.03762] Attention Is All You Need: the main ideas, how it works, and why it matters. | Completed (P14F). 80/100                                                                                                             |
| [Wikipedia](wikipedia/)     | https://en.wikipedia.org/wiki/Pluto                                                        | Understand Pluto: the main ideas, how it works, and why it matters.                                  | P14F: completed with one moderate factual error. Corrected: AD-54 run lost to a contract defect; AD-55 run rejected twice (`length`) |
| [Hacker News](hacker-news/) | https://news.ycombinator.com/                                                              | Browse Hacker News: the notable items, their key details, and how they compare.                      | P14F: completed after the coverage fix, with a sample framing error. Corrected (AD-55): rejected twice (`argument`)                  |
| [Reddit](reddit/)           | https://www.reddit.com/r/programming/top/?t=year                                           | Understand programming: the main ideas, how it works, and why it matters.                            | P14F: rejected twice (structure). Corrected (AD-54): lost to the contract defect. Not rerun (one claim left)                         |
| [TMDB](movies/)             | https://www.themoviedb.org/movie                                                           | none: refused before dispatch                                                                        | Ineligible: password fields on the page. Not rerun by policy                                                                         |

¹ This run predates the AD-54 classification change. Preflight now classifies the page as a listing, with the objective "Browse Sofas & Couches: the notable items, their key details, and how they compare."

The launch films and their footage provenance are recorded in [video/deliverables/MANIFEST.md](../../../video/deliverables/MANIFEST.md).
