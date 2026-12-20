# P14F showcase manifest

Captured on 20 December 2026 under AD-53 by `tests/e2e/p14f-live.spec.ts` in the real application. Every capture is a native macOS window (`screencapture -l`), 1440×900 points at 2× (2880×1800 pixels), using the same sidebar, appearance and zoom throughout. The narrow capture is the same window at 820×900.

- **Origin.** Every Morph capture is **live**. Nothing is replayed, retouched or composited.
- **Models.** Analysis used `google/gemini-3.6-flash-free` and generation used `google/gemini-4-neon-free`, fixed for the whole run.
- **Objective.** Each site got the automatic objective that main derives from the captured page type, with no task-specific objectives and no variants.
- **Runs.** Each site had one run, and nothing was cherry-picked. Each `record.json` holds the URL, final URL, objective, models, timestamps, claims spent, per-stage diagnostics, token usage, the validated program and the evidence counts.
- **Failed attempts.** These are kept beside the successful run as `attempt-1.json` and `attempt-1-failure.png`.

## Strongest results

1. **[Wikipedia: Pluto](wikipedia/)** is an editorial explainer. Its hero is the New Horizons haze image, followed by a size-comparison figure with a facts panel, a topic navigator and the scientific debates. The scale image sits next to the "Size and identity" content.
2. **[IKEA: sofas](products/)** is a product collection. Three product cards use each product's own photograph, with proportions kept and no cropping, followed by search, filter and sort over the captured collection and a buying guide.
3. **[Wikivoyage: Kyoto](travel/)** is a travel explainer. The district map is the hero, followed by a city-layout navigator and a gallery of sights.
4. **[MDN: `Array.prototype.map()`](mdn/)** is documentation. It shows the definition, the captured syntax as a code block, the callback arguments and two pitfalls (parseInt with radix, and undefined results).

## Index

| Site                        | URL                                                                                        | Automatic objective                                                                                  | State                                        | Captures                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------- |
| [Wikipedia](wikipedia/)     | https://en.wikipedia.org/wiki/Pluto                                                        | Understand Pluto: the main ideas, how it works, and why it matters.                                  | Completed                                    | original-light, original-dark¹, morph-light, interaction, morph-dark, morph-narrow |
| [Wikivoyage](travel/)       | https://en.wikivoyage.org/wiki/Kyoto                                                       | Understand Kyoto: the main ideas, how it works, and why it matters.                                  | Completed                                    | the same six                                                                       |
| [IKEA](products/)           | https://www.ikea.com/us/en/cat/sofas-fu003/                                                | Understand Sofas & Couches: the main ideas, how it works, and why it matters.²                       | Completed                                    | the same six                                                                       |
| [MDN](mdn/)                 | https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map | Learn Array.prototype.map(): what it does, its syntax and parameters, and examples.                  | Completed                                    | the same six                                                                       |
| [arXiv](arxiv/)             | https://arxiv.org/abs/1706.03762                                                           | Understand [1706.03762] Attention Is All You Need: the main ideas, how it works, and why it matters. | Completed                                    | the same six                                                                       |
| [Hacker News](hacker-news/) | https://news.ycombinator.com/                                                              | Browse Hacker News: the notable items, their key details, and how they compare.                      | Completed after the coverage fix (attempt 2) | the same six, plus attempt-1 record and failure                                    |
| [GitHub](github/)           | https://github.com/electron/electron/issues                                                | Browse Issues: the notable items, their key details, and how they compare.                           | Failed in analysis; not rerun³               | original-light, original-dark, attempt-1 record and failure                        |
| [Reddit](reddit/)           | https://www.reddit.com/r/programming/top/?t=year                                           | Understand programming: the main ideas, how it works, and why it matters.                            | Failed in generation (structure)             | original-light, original-dark, failure                                             |
| [TMDB](movies/)             | https://www.themoviedb.org/movie                                                           | none: refused before dispatch                                                                        | Ineligible (password fields on the page)     | original-light, original-dark, failure                                             |

¹ In "original-dark", only the browser chrome is dark. Every page stayed light: the mean luminance of each page area is 180–246 out of 255, including MDN and GitHub, which follow `prefers-color-scheme` in other browsers. The browser's dark setting did not reach web content in these captures. This is recorded as a finding in the report. Site settings were not changed to force dark.
² IKEA's category page is classified `mixed`, so it got the default "Understand" objective rather than "Browse". The plan still chose the collection pattern.
³ GitHub failed for the same reason as Hacker News's first attempt (see [the report](../../engineering/P14F_REPORT.md)). Only one P14F claim remained, and a site needs two.

There is no landing page and no video.
