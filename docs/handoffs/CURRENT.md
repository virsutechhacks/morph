# Phase 14H handoff · 21 December 2026

**Phase 14H (AD-58, AD-59) is complete: one audit-and-correction cycle, then final live acceptance. The ledger is at 93 of 94, with the protected reserve untouched; no further Gateway request is authorized. The defensible score is **13/15**, up from a baseline of 12/15: Usefulness 4, Interface fit 4, Polish 5. Live, the Jupiter and Saturn comparison completed; the IKEA result was lost to a harness defect, since fixed; the owner-chosen recipe page failed validation. Next authorized action: none. Phase 15 waits for owner review.**

Remain on `phase-7-context`. No push, merge, amendment, dependency change or Phase 15 work.

[Phase 14H report](../engineering/P14H_REPORT.md) · [Registry](../tasks/REGISTRY.md) · [Decision AD-58](../decisions/LOCK.md) · [Phase 14G report](../engineering/P14G_REPORT.md)

## Submission preparation (21 December 2026, owner-directed)

- **Launch films.** The source is in `video/`. Renders are 60 s and 120 s, 1080p30, mastered to -14 LUFS. See the [film manifest](../../video/deliverables/MANIFEST.md).
- **Submission docs.** The README is rewritten for the submission, and the reviewer guide is [docs/JUDGING.md](../JUDGING.md). Its images are in `docs/media/`, composed from genuine captures.
- **Distribution.** The macOS package was rebuilt from the current tree, and 4 of 4 packaged tests pass. The Gateway key was searched for in the app bundle, every archive, Git history and tracked files, with 0 matches.
- **Release staging.** Release assets are in the git-ignored `release-assets/` folder, with SHA-256 sums. Nothing is pushed or published.
- **Gateway.** No requests were made. The ledger stays at 93 of 94.

## Done

- **Baseline audit** in a clean profile, plus every recorded live result: **12/15**. There are 17 objections, and every one stays in the register (report section 2).
- **Planner** (library `morph-v6`, policy `morph-design-v6`):
  - A validator rule allows only items named in their evidence to be placed. Categories and tips go into "Good to know" notes.
  - Items can be moved up and down within a day. Clear plan empties the plan, and Undo clear restores it until the next placement. Citations are preserved.
- **Repair guidance.** A `number` rejection names its component prop, and the repair is told how to fix it.
- **Copy.**
  - Statistics and scope read as "the N items Morph read". The Stat description discourages bare counts.
  - The unavailable state has a title per cause and a Show Original action.
- **Workspace.** Comparison columns, "Only in" headings and tabs are named by page title, not host.
- **State regressions F–J** are covered on real pages by replay (`p14h-state`). Regressions A–E were covered in P14G and still pass.
- **Performance** is measured in report section 5. No local bottleneck exists; the wait is model time.
- **Live (AD-59):**
  - The comparison completed after one repair, with title-named columns, cited figures that check out, and a "similar, not proven the same" table.
  - It exposed that workspaces never showed cited images. A shared, policy-checked `workspace:media` route now fixes that offline; it is not verified live.
- **Gates:** build, typecheck, lint (0 errors), 601 unit tests, E2E 83 passed with 0 failed, 17 opt-in replay tests, package, 4 packaged tests, and the production audit (no vulnerabilities).

## Open

- The live success rate is low on unfamiliar pages: 1 of 3 P14H live workflows produced a result. Rejected generation text is not retained, so such failures can't be diagnosed.
- Workspace images and the IKEA price/ranking path are not verified live.
- The planner-entity rule, the number hint and the Stat guidance are not verified live.
- Results do not survive a restart.
- Most automatic article starts give similar explainers.
- The toolbar shows Original while a workspace is open.

## Next, if the owner wants it

Any further live run needs a new approval and its own decision. Candidates:

- Rerun IKEA (lost to the harness defect).
- Re-record the comparison to verify workspace images.
- Retain rejected generation text, so unfamiliar-page failures can be diagnosed.
