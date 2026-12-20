# Verification gates

No code exists in this documentation pack. Targets below are required tests, not claims of current behavior. Actual results must be recorded by implementation agents.

| Area                   | Required cases                                                                                                                                                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Frontend and packaging | Next static build without Vite; packaged launch without Next runtime server; local development origin; 1280x800/1440x900 and small window; light/dark; focus/keyboard/reduced motion; no overlap with native view during sidebar resize, palette or mode switch.                                       |
| Tabs                   | Five distinct real pages; create/select/close/reorder; restore eligible metadata; back/forward/reload/stop; tab switch no generation; navigation during generation; close during generation; SPA route change; stale results never overwrite current tab.                                              |
| Capture                | Generic article, tables, repeated list, unfamiliar comparable public URL; hidden/credential inputs excluded; cross-origin unsupported content handled; dedup by identity/content hash; partial coverage explicit; mutation batches only useful changes.                                                |
| Infinite scroll        | Repeated records deduplicated; virtualized removal retains historical captured records; load more ends at no progress/cancellation/end/budget; hidden-source limitation fallback; no endless loop or bypass.                                                                                           |
| Context                | Explicit selected source set; no unrelated tabs; source coverage, truncation, conflicts, units, fresh vs stale and snapshot provenance; same URL on different tabs remains distinct; private contents excluded.                                                                                        |
| AI                     | Strict structured plan validation; unknown evidence IDs rejected; actual OpenUI live stream; invalid program recovery; provider refusal/timeout/rate-limit/cancel; late chunks dropped; no false success; local sort/filter no model call.                                                             |
| Actions                | Valid extracted link opens actual target; source inspection; safe local filter; bounded load-more; stale/wrong-scope/invalid URL/unknown action rejected; no arbitrary JS or generalized write-back.                                                                                                   |
| Security               | Node integration disabled in remote pages, context isolation/sandbox, no generic privileged bridge, IPC sender/schema validation, CSP and navigation controls, packed asset path traversal rejected, no API secrets in frontend/bundles/logs, malicious page instructions do not change system policy. |
| Privacy                | Browser cookies never included in context; public-data-only free LLM tests; private partition no persistence or default AI; explicit capture/scope controls; clearing stored context works; no sensitive raw logs.                                                                                     |
| Reliability            | Network/API failure leaves Original browsing intact; source tab session retained on Morph; cancellation and close cleanup; stale state accurate; restart-safe SQLite migrations and bounded data.                                                                                                      |

Use unit tests for pure logic (normalization, ID/version/cancellation, retrieval, schemas, policies); integration tests for contracts/index/action/generation streams; true Electron end-to-end flows for actual loaded websites and shell interaction. Deterministic fixtures cover failure modes but are not runtime product data. One real provider smoke run and repeatable live public-page integration are mandatory for AI feature completion. Avoid relying on external pages for deterministic unit tests. Record command, result, environment and failure limitations; no claim of all-pass with unrun tests.

## Metrics (targets, not measured results)

- Browser switching and ordinary local controls must not incur LLM calls.
- Collect capture duration, context token estimate, time to first valid UI, end-to-end generation latency, cancellation, parser errors and cache hits with redacted operational metadata; benchmark before promising numeric latency.
- Bounded memory and capture budgets; responsiveness under multiple tabs; no continuous unbounded scroll. Respect provider quotas and report actual consumption.

## Phase 14F results (20 December 2026, AD-53)

These were run on the final P14F code on `phase-7-context`. See the [Phase 14F report](P14F_REPORT.md).

| Command                                                                  | Result                                                                                        |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `pnpm run build`                                                         | Passed                                                                                        |
| `pnpm run typecheck`                                                     | Passed                                                                                        |
| `pnpm run lint`                                                          | Passed (42 existing warnings, 0 errors)                                                       |
| `pnpm test`                                                              | 570 tests in 50 files passed                                                                  |
| `pnpm run test:e2e`                                                      | 81 passed, 62 opt-in skipped                                                                  |
| `pnpm run test:smoke`                                                    | 11 passed                                                                                     |
| `pnpm run package:dir` then `playwright test tests/e2e/packaged.spec.ts` | 4 passed on a freshly built unsigned app; no `.env`, ledger or diagnostics file in `release/` |
| `pnpm audit --prod`                                                      | No known vulnerabilities                                                                      |
| `MORPH_PUBLIC_COMPAT=1 … p14f-preflight.spec.ts`                         | Zero-Gateway preflight of the candidate sites                                                 |
| `MORPH_P14F_LIVE=1 … p14f-live.spec.ts`                                  | Live benchmark: 6 of 9 sites completed; P14F 21/22 claims, combined 63/65                     |
