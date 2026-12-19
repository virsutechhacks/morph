# P8 handoff — Gateway semantic analysis, 2026-12-19

**P8 live verification passed.** The owner accepted deterministic P8 and authorized the first promotional inference to verify account access while generating a semantic plan. The [live results](../engineering/P8_GATEWAY.md) cover three eligible public packs. All three plans passed on their first attempt, all 22 evidence bindings matched their captured sources, mean backend latency was 1,673 ms and provider usage was 4,375 tokens. The primary model was `google/gemini-3.6-flash-free`. No comparison was needed.

**Usage is 3/6 P8 and 3/12 combined.** Three empty attempt markers remain in `apps/api/.p8-budget/` with no stop marker. No failures, repairs or paid routes. Preserve the markers. No next action is authorized. P9 has not started.

The live run resumed on clean `phase-7-context` at `5ed48b0`. The harness is `0471fa1` with allowlisted refusal reporting in `e2d86e5`. This documentation commit records results and updates the handoff, registry, compatibility and open items. No production code changes, merges, pushes or history rewrites.

## Live verification checks

- `MORPH_P8_BENCHMARK=consent-live pnpm exec playwright test tests/e2e/phase8-live.spec.ts` passed one test in 17.5 seconds. The run used the existing development build and a fresh Electron profile. Temporary backend authorization and model flags were set for this owner-approved test only. The compiled loader confirmed both flags were unset afterward.
- `pnpm run typecheck`, `pnpm run typecheck:e2e`, `pnpm run lint`, `git diff --check` and `git diff --staged --check` passed. `pnpm exec vitest run` passed all 311 tests in 26 files with loopback permission after the sandbox denied four local listeners with EPERM.
- The original preflight estimates below describe earlier captures. The live Hacker News evidence estimate changed by one byte.

## Credential and public-page checks

The backend file was renamed locally from `apps/api/.env` to `apps/api/.env.local` with owner-only permissions. Development loads only the latter. The separate `apps/.env.local` was untouched. The compiled backend loader and Electron health check both detected the credential and the primary model. No credential was displayed or committed. Both dispatch flags remain unset.

- `git check-ignore -v apps/api/.env.local apps/api/.p8-budget/1` matched the environment and budget rules. `git ls-files -- apps/api/.env.local apps/api/.env apps/api/.p8-budget` returned no entries.
- `pnpm exec biome check --write tests/e2e/phase8-live.spec.ts`, `pnpm run typecheck:e2e`, `pnpm run lint`, `git diff --check` and `git diff --staged --check` passed.
- `MORPH_P8_BENCHMARK=preflight pnpm exec playwright test tests/e2e/phase8-live.spec.ts` passed in an isolated Electron profile. All 14 indexed records matched the captured references, text and typed fields. All three captures reported complete coverage at revision 1. All three bounded packs were truncated. The estimates below count serialized evidence bytes and exclude prompt overhead.

| Public page              | Matched records | Evidence estimate |
| ------------------------ | --------------: | ----------------: |
| Wikipedia Web browser    |             6/6 |             3,416 |
| GitHub electron/electron |             6/6 |             2,698 |
| Hacker News front page   |             2/2 |             2,648 |

## Implementation record

- `5a41001`, `cd51b82`, `fc51a97` record approval, wire the explicitly approved openai 7.77.0 SDK and define the Zod contracts in `packages/contracts/src/analysis.ts`. No provider SDK is used in the renderer.
- `eb3ae9c`, `9b33958` implement `packages/ai-orchestrator`. See [operation and budget rules](../architecture/SYSTEM.md#semantic-analysis-implementation-p8-ad-44-2026-12-19) and [semantic plan v1](../contracts/BOUNDARIES.md#p8-analysis-contracts-ad-44).
- `fd3fda4`, `10ebf55`, `4327fff` connect the authenticated development API, main-owned pins, eligibility, resolution, cancellation, preload and inspector. `89868ff` tests browsing while the compiled main client waits for a simulated stream. `d87abdc` excludes the backend schema from static assets. `a631abc` and `be150f4` cover field grounding, integrated repair, cache reuse and SDK cancellation.
- The provider receives ordinary Chat Completions with strict JSON instructions. Flash is the analysis default. Hydrogen is the only optional comparison and remains the P9 candidate. No model fallback, implicit SDK retry, search tool, code execution or UI generation. The provider may route internally. See [capability status](../decisions/COMPATIBILITY.md#3-openui-gateway-model-candidates).

## Deterministic measurements

These are synthetic fixtures through P7 assembly, with one estimated token per serialized UTF-8 byte. The evidence projection is measured before message wrapping. Overhead includes policy, schema, objective and JSON framing. The output allowance is a separate maximum per attempt. None of these figures are reported by a live provider.

| Selected sources | Records | P7 pack | Projected evidence | Prompt overhead | Output limit |
| ---------------- | ------- | ------- | ------------------ | --------------- | ------------ |
| 1                | 10      | 11,661  | 1,908              | 3,032           | 2,048        |
| 2                | 20      | 22,966  | 3,734              | 3,336           | 2,048        |

Both packs were truncated. The original packs remained unchanged. Same-URL snapshots remained distinct. Tests rejected invented aliases, missing fields, wrong revisions, revoked eligibility, unavailable references and forged bindings. Typed field references retained qualifications. Instruction-like text stayed separate from application policy. A real SDK with simulated fetch completed a two-source operation with one repair in 5.38 ms and a revalidated cache hit in 1.52 ms with zero further attempts. In the full Electron suite, native navigation and a tab switch completed in 130 ms during a held test-only stream. Abort through disconnect took 3 ms. These are single local observations.

## Prior deterministic verification at 1c72afc

macOS arm64, Node 24.24.0, pnpm 12.29.0, Electron 45.8.1. Tests used isolated profiles, temporary marker directories and simulated model responses.

| Command                                                                                                                                                                                | Outcome                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm install --offline`, `pnpm install`, `pnpm run setup:electron`                                                                                                                    | Offline SDK metadata missing. Initial online install review required explicit version approval. Owner approved 7.77.0. Installation and Electron setup passed.                                                           |
| `pnpm exec tsc -b packages/ai-orchestrator apps/api`, `pnpm exec tsc -b apps/desktop`                                                                                                  | Passed                                                                                                                                                                                                                   |
| `pnpm exec vitest run packages/contracts`, `pnpm exec vitest run packages/ai-orchestrator --reporter=verbose --silent=false`, `pnpm exec vitest run apps/desktop/src/analysis.test.ts` | Passed. Projection estimates above.                                                                                                                                                                                      |
| `pnpm exec vitest run apps/api`, `pnpm exec vitest run apps/api --reporter=verbose --silent=false`                                                                                     | Restricted bind denied. Authorized loopback tests passed. SDK outbound requests intercepted in tests only.                                                                                                               |
| `pnpm run build`                                                                                                                                                                       | Passed including static export and CSP. Restricted Turbopack worker bind failed and the first retry reproduced it. Isolating the generated Next cache and allowing local worker ports fixed it. Subsequent build passed. |
| `pnpm run typecheck`, `pnpm run lint`                                                                                                                                                  | Passed including E2E types and 208 linted files. Earlier formatting and test typing issues corrected.                                                                                                                    |
| `pnpm test`                                                                                                                                                                            | 311 passed in 26 files, including HTTP disconnect propagation to the SDK                                                                                                                                                 |
| `pnpm --filter @morph/desktop run package:dir`                                                                                                                                         | Unsigned macOS arm64 package passed                                                                                                                                                                                      |
| `pnpm exec playwright test tests/e2e/context.spec.ts tests/e2e/desktop.spec.ts`                                                                                                        | 8 passed                                                                                                                                                                                                                 |
| `pnpm exec playwright test tests/e2e/analysis.spec.ts tests/e2e/packaged.spec.ts`                                                                                                      | 2 passed                                                                                                                                                                                                                 |
| `pnpm run test:e2e`                                                                                                                                                                    | 61 passed in 45.0 s, 14 opt-in public-site and screenshot cases skipped                                                                                                                                                  |
| `pnpm audit --prod`                                                                                                                                                                    | No known vulnerabilities found                                                                                                                                                                                           |
| `rg -l 'THESYS_API_KEY\|api\.thesys\.dev\|MORPH_P8_AUTHORIZED' apps/browser-ui/out apps/desktop/release/mac-arm64/MORPH.app/Contents/Resources/ui`                                     | No matches in either UI after excluding the schema. Earlier static export contained field names only.                                                                                                                    |
| `git diff 73f3ef4 --check`, `git diff --staged --check`                                                                                                                                | Passed                                                                                                                                                                                                                   |

## Remaining limitations

P5–P7 eligibility and coverage limits still apply, including hidden sign-in indicators and inaccessible frames or closed roots. Text screening is heuristic and may refuse public examples. The operator must review the objective and sources. Reference checks establish availability and provenance. Semantic usefulness and interpretation were not independently graded. Account access may change. The cache is process-local and markers apply to this checkout. Gateway-side data handling is outside local retention controls. The live benchmark covered only the three listed cases. No signed distribution or production AI surface is claimed.
