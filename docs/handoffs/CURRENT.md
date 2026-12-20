# Phase 14F handoff · 20 December 2026

**The owner accepted the Phase 14F engineering. The final correction batch (AD-54, AD-55) is implemented and verified offline, and GitHub is verified live. Pluto and Hacker News reruns were rejected by validation, and Reddit was not rerun. Awaiting final acceptance. Next authorized action: none. Phase 15 begins only after final acceptance.**

Remain on `phase-7-context`. No push, merge, amendment, dependency change, landing page, video or Phase 15 work.

[Phase 14F report, section 8](../engineering/P14F_REPORT.md) · [Showcase manifest](../design/showcase/MANIFEST.md) · [Registry](../tasks/REGISTRY.md) · [Decisions AD-54 and AD-55](../decisions/LOCK.md)

## Done in the correction batch

- **Factual reliability.**
  - `Stat` and `Ranking` (library `morph-v4`) compute count, min, max, total, average and rank on the device over every captured record. Totals and averages are never computed over ranks, ids or dates.
  - Sampled cards and lists state their scope: complete, partial capture, a sample of N of M, or a filtered subset.
  - New grounding rules: `sample-scope` (no page-wide claims from a sample) and `negation` (no asserting what the source negates).
  - `morph-design-v4` asks the model to keep every contrast and to show the exact passage when a distinction is nuanced.
  - Regression tests reproduce the Hacker News ranking claim and the Pluto planethood reversal.
- **Classification.** Image-rich collections placed before most of the prose classify the page as a listing. IKEA now gets "Browse…". No domain rules; the other sites are unchanged.
- **Appearance.** Websites are never restyled. The misleading first-run "dark" files were renamed `original-light-dark-chrome.png`. Dark website captures are kept only when the website renders dark; none did.
- **Model.** Neon free is the default, with Hydrogen free as an explicit alternative and no fallback. The catalog was re-verified on 20 December 2026.
- **Discussion site.** Discourse (password field), Lobsters (`noai`) and Lemmy (Cloudflare check) were ineligible. Tildes is eligible but under-captured (OPEN_ITEMS 42). Reddit was chosen before any generation.
- **Live results.**
  - GitHub completed (88/100): the issue count is computed locally, and a navigator shows the sampled issues.
  - Two runs were lost to this batch's own contract defect (fixed and tested).
  - The Pluto rerun was rejected twice (`length`), and the Hacker News rerun twice (`argument`). No unverified content was shown.
  - Rejection details now name the component prop, as identifiers only.
- **Showcase.** The public five are IKEA, GitHub (corrected), MDN, Wikivoyage and arXiv. Wikipedia and Hacker News are excluded for known factual problems.
- **Gates:** see [VERIFICATION](../engineering/VERIFICATION.md).

## Preserve

- **Ledger.** The ignored markers under `apps/api/` are P8 3, P9 11, P10 3, P12 7, P12V 3, P13 2, P14 7, P14D 6, P14F 21, correction 9 (`.p14fc-budget`) and rerun 6 of 7 (`.p14fr-budget`), for **78/80**. Claim 79 is unused, and the protected 80th attempt is unused.
- **Development configuration.** `apps/api/.env.local` still selects Hydrogen explicitly. Never copy or commit credentials.
- **Retained rejections.** `apps/api/.planning-diagnostics/rejections.jsonl` (mode 0600, ignored) holds rejected plans only. Never commit it.

## Decisions required (OPEN_ITEMS 41, 42)

1. Final acceptance of the correction batch.
2. A further allowance to verify Pluto and Hacker News live and to rerun Reddit.
3. Item-level evidence for long lists (threaded discussions).
4. Whether to drop the explicit Hydrogen selection from the development configuration.
