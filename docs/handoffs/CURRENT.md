# Phase 14G handoff · 20 December 2026

**The Phase 14G sprint (AD-56) is implemented and verified offline and by replay on real pages. Live verification under AD-57: A and B completed. Awaiting owner review and a decision on live verification. Next authorized action: none. Submission production does not begin until the sprint is reviewed.**

Remain on `phase-7-context`. No push, merge, amendment, dependency change, landing page, video or Phase 15 work.

[Phase 14G report](../engineering/P14G_REPORT.md) · [Registry](../tasks/REGISTRY.md) · [Decision AD-56](../decisions/LOCK.md) · [Phase 14F report](../engineering/P14F_REPORT.md)

## Done

- **False staleness (P0).**
  - A result carries onto a newer capture of the same document when every cited record is unchanged. The checks are content-addressed identity, material content and collection membership.
  - Ten switches with injected page activity keep the result, with 1 generation.
  - Edits to cited passages, navigation and closed tabs still invalidate.
- **Atomic refinement (P1).** The previous result stays until the new one validates. Stop or failure restores it with a short note. Previews are labelled.
- **Reliability.**
  - Failures are classified in report section 3.
  - The one repair now names the failing prop, its limit and its argument order, from the library schema.
  - Retries and validation are unchanged, except that the Planner's pattern is now enforced.
- **Objective-driven UI.**
  - Plan `task` (semantic-v4), design policy `morph-design-v5` and the `Planner` (library `morph-v5`).
  - Layout memory is kept per objective and per task.
  - On Wikivoyage Kyoto, two objectives give two compositions (replay). Whether models choose them is not yet shown live.
- **Prices.**
  - Prices typeset in pieces are captured whole, with currency and decimals. Hidden text is never read and decimals are never guessed.
  - Card variants align by label.
  - On the real IKEA page, 15 of 15 records keep their prices (local capture).
- **Copy.**
  - "Showing all N items".
  - Plain status messages.
  - Workspace comparisons read "Side by side", "Not stated in this source" and "Only in S1".
  - The new-tab line reads "The web gives you pages. MORPH turns them into tools."
- **Gates.** See report section 8.

## Preserve

- **Ledger.**
  - The ignored markers under `apps/api/` are P8 3, P9 11, P10 3, P12 7, P12V 3, P13 2, P14 7, P14D 6, P14F 21, correction 9 (`.p14fc-budget`) and rerun 6 (`.p14fr-budget`, closed by AD-57) and P14G 7 of 8 (`.p14g-budget`), for **85 of 87**. The last P14G claim is unused and cannot start a workflow.
  - The protected 87th attempt is unused.
- **Development configuration.** `apps/api/.env.local` still selects Hydrogen explicitly. Never copy or commit credentials.
- **Retained rejections.** `apps/api/.planning-diagnostics/rejections.jsonl` (mode 0600, ignored) holds rejected plans only. Never commit it.

## Decisions required

1. Review of the P14G sprint.
2. Live verification is complete as far as the ledger allows (report section 9). A (Explorer) and B (Planner, chosen by the model) completed live and faithfully. C (IKEA) was not run live, and its prices are verified by local capture.
3. Objective-aware retrieval for planning tasks. The current Kyoto planning pack is thin on attractions.
