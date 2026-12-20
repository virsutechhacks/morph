# Conceptual module contracts — v1.0

These define responsibilities and minimum data fields. Concrete TypeScript/Zod schema versions and IPC channel names require foundation-task approval; no code is included. One canonical package (packages/contracts) owns cross-module schemas. Validate sender, payload and response on every privileged boundary. Do not expose general arbitrary IPC or a filesystem bridge to a remote webpage.

| Boundary                | Owner                               | Required contract concepts                                                                                                                                                                                                                                                    |
| ----------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser state           | Electron main / browser-core        | TabId, PageInstanceId, navigationEpoch, captureRevision, URL/title, lifecycle, activeTabId, ordered tabs, viewMode, canGoBack/Forward, loading, failure state. Renderer gets state snapshots and versioned events.                                                            |
| Browser command         | Renderer to authorized shell bridge | Create/select/close/reorder tab, navigate/back/forward/reload/stop, set view mode, select workspace sources, resize website canvas. Discriminated command, validated inputs, authoritative result.                                                                            |
| Capture                 | Capture engine → page graph         | Tab/page/epoch, capture batch ID, capture revision, timestamp, typed content blocks, candidate links, coverage/scope, error and progress. No secret inputs, raw credential values or scripts.                                                                                 |
| Content block & dataset | Page graph                          | Stable record ID/semantic path, typed values, relationship IDs, hash/revision, evidence IDs, unit/currency and captured time. Distinguish duplicate, edited record, absent/unknown.                                                                                           |
| Source reference        | Page graph                          | Opaque ID, actual URL, page instance/revision, evidence block/record and source anchor, capture timestamp, verified link target. Historical snapshot vs live action identity.                                                                                                 |
| Workspace               | Context engine                      | Workspace ID, explicit source IDs, intent, immutable source revisions, scope fingerprint, refresh/staleness status. Never auto-add unrelated tabs.                                                                                                                            |
| Context pack            | Context engine → API                | Request ID, scope fingerprint, intent, permitted page blocks/datasets, source map, token budget, truncation/coverage and uncertainty. Never raw cookies/auth/session values.                                                                                                  |
| Intent plan             | API analysis adapter                | Page kind, objective, entities, evidence IDs, structured comparison values, required capabilities, suggested supported action refs, missing/conflicting data, analysis version. Schema + evidence validation (not layout).                                                    |
| Generation              | API → OpenUI runtime                | Generation ID, scope fingerprint, library/model version, SSE event type (progress, chunk, completion, error, cancellation), sequencing, validated final program and capture revision references. Reject old/out-of-order generation context; one active generation per scope. |
| UI state                | OpenUI runtime                      | Generation ID, component reactive values, filters/selection, user interaction and state revision. Persist only permitted state, restore by compatible generation/schema versions.                                                                                             |
| Source/action request   | Runtime → main/action engine        | Registered action type, generated event ID, active scope, target opaque ref, user gesture, typed args, expected source revision and navigation epoch. Validate allowlist and permissions; explicit outcome.                                                                   |
| Managed API session     | Electron main → apps/api            | Loopback-only bind, dynamic port, per-session random token, lifecycle/health status, credential hand-off from safeStorage. Renderer never sees the token or key (AD-08/09).                                                                                                   |
| Errors                  | packages/contracts                  | Shared typed error contracts across capture, IPC, API, Gateway and actions, defined at foundation (AD-11).                                                                                                                                                                    |
| Persistence             | Repository adapter                  | Typed read/write transactions, revision/migration handling, clear/forget routines, isolated private context, no open API credentials or raw authentication data.                                                                                                              |

## P7 local contracts (AD-43)

`packages/contracts/src/context.ts` owns strict snapshot, evidence, pack and worker schemas. The trusted development shell can request `context:status` and `context:inspect` and receive `context:changed` with a tab ID. Inspection requires a trimmed objective of 1–1,000 characters and one to eight unique tab pins from the same session. Main validates all pins against current captures. Packaged builds refuse inspection.

Only the application owns the persistence client. Its closed operation set is `status`, `write`, `search`, `resolve`, `forget`, `retain`, `delete` and `close`. Worker requests and replies are validated. No renderer operation accepts SQL, a database path, arbitrary worker messages or a retention command. P7 packs remain local. See [the implemented schema and ranking rules](../architecture/SYSTEM.md#local-evidence-and-context-implementation-p7-ad-43-2026-12-19).

## P8 analysis contracts (AD-44)

`packages/contracts/src/analysis.ts` defines semantic plan v1 and the `semantic-v1` prompt contract. Development-only `analysis:start` accepts an operation UUID, pack request ID, literal consent and a P7 retrieval request. No renderer-supplied records, model, endpoint or prompt are accepted. Main validates progress on `analysis:progress` and returns the terminal event to the matching caller. `analysis:cancel` addresses one subscriber by UUID. States are queued, analyzing, validating, completed, cancelled, stale and failed.

Main sends a checked pack to authenticated `POST /v1/analysis` (26,000-byte body limit). SSE frames carry operation and pack identities. One repair may follow a validation failure only after main rechecks the same live selection and confirms the outstanding pair through authenticated `POST /v1/analysis/repair`. Abort and invalid ordering end the stream. Packaged builds omit the routes and refuse inspector IPC.

The model selects only bounded enums and local evidence aliases. A group role associates relevant values, and relationship suggestions link distinct grouped aliases. No free-form model claims, commands or generated code enter the plan. Only the application supplies source metadata, objective, scope fingerprint, exclusions, truncation and durable bindings. A field binding requires resolving the exact stored record before reading its field at the specified index. Preserve displayed text and qualifiers. Never look up a replacement by URL.

## P9 generation and actions (AD-45)

C31 accepts plain OpenUI Lang or a single complete OpenUI content message. A bounded OpenUI fence may surround the program. The adapter discards transport metadata, rejects state context, duplicate messages and mismatched library versions, and requires the closing marker for a framed result. No raw Gateway response crosses the API boundary. The official parser resolves syntax and applies the generated schema, then Morph validates the static tree against the pinned evidence and action policy. Preview fragments remain inert. The schema permits P9 consumed counts through 12 under the combined 16-attempt cap.

`packages/contracts/src/generation.ts` owns the strict v1 contracts. Trusted `morph:command` accepts view, start, cancel, open and load. All include tab ID, page instance and navigation epoch. Start adds a new generation UUID, an objective and literal consent. Open and load require a completed generation, its capture revision and a fresh event UUID. Preload requires user activation for start, open and load. Main checks the active source, view, live pin and replay set. Open accepts only a scoped alias and source or target choice. The browser resolves and validates the stored HTTPS address. Load delegates to the existing bounded loader. Local query, expansion, selection and inspection require no privileged instruction.

Authenticated loopback `POST /v1/morph` accepts one nonempty P7 pack under a 13,500-byte request limit. SSE frames bind the generation, snapshot key, request ID, scope fingerprint, library version and increasing sequence. Analysis precedes review. Review and the optional single repair wait up to ten seconds for matching `POST /v1/morph/approve` from main. Validated previews may follow review. Desktop requires a terminal result and clean stream end before enabling actions. Invalid order, mismatched identity, disconnect, cancellation or timeout ends delivery.

`morph:progress` carries tab, page instance, navigation epoch, generation, revision, sequence, library and state. The initial capture uses revision zero. Main supplies the pack and intent at review and canonical program updates thereafter. A program is limited to 16,384 UTF-16 code units, 64 assignments, six expansion levels and 128 visited nodes. A record alias starts at e1 and field offsets start at zero. No expression evaluation, arbitrary tools, model URLs or free-form factual strings are supported. Terminal SSE frames and trusted progress events may carry up to three strict C30 attempt records. They report the stage, approved model IDs, HTTP status and provider code, finish and termination, chunk and character counts, prompt bytes, token ceiling, timing, validation categories and reported token totals. Unknown identifiers and reasons become `other`. Missing usage stays null. No raw output, arbitrary provider text, headers or credentials enter diagnostics. Health exposes only model identifiers, credential availability and a generation pause indicator alongside existing service metadata.

## Invariants

- Preload APIs are narrowly scoped and typed, with sender validation and Zod payload validation. No generic IPC bridge (AD-10).
- Browser navigation state is not owned by the React store. The store mirrors main and owns only presentation preferences/local interaction state.
- A source reference cannot be invented by an LLM. A stale historical source can be displayed with a label, but must not authorize an action against a new document.
- Any request includes tab/document identity; every stream event carries request/generation identity. Late or invalid results cannot modify active state.
- All generative output is text in OpenUI Lang interpreted by registered components; no untrusted HTML/JS eval. No direct provider/API key in renderer. No general-purpose DOM command generated by LLM.
- Data queries and operations are local/typed where feasible. Runtime actions fail closed when unsupported or invalid, and show accurate outcomes.
- No sign-in content, private tab content, credential inputs or third-party secret data is collected for an LLM without a separate, explicitly approved architecture decision.

## P10 workspaces and collections (AD-46)

`packages/contracts/src/workspace.ts` owns workspace identity, source status and the strict `workspace:command`, `workspace:list` and `workspace:progress` channels.

- **Start:** carries a new workspace or generation UUID, a title, an objective, one to four unique source references (tab, page instance, navigation epoch) and literal consent.
- **Open:** requires a completed generation, a fresh event UUID, an item alias and a source or target choice.
- **Cancel and close:** carry only their identifiers.
- **Preload:** requires user activation for start and open.

Events carry the sources with their status, reason, pinned key, the number of records sent to the model and the number held locally. The pack and local collections arrive once, at review. Program updates follow.

The library is `morph-v2`. Collection aliases are `c1` to `c8`, and members are `cN:M` with M from 1 to 100. Members are renderer-only and never sent to the model. A collection summary binds an alias to its source number, container host and available count. The pack must contain a sampled member of that source and container, no more than the available count.

Authenticated loopback `POST /v1/workspace` accepts a pack of at most four sources with summaries under a 27,500-byte limit. `/v1/workspace/approve` mirrors the Morph review handshake. `/v1/morph` accepts summaries under 14,500 bytes. Health adds `workspacePaused`.

Development dispatch requires `MORPH_P10_AUTHORIZED=yes` and a provisioned `apps/api/.p10-budget/` that allows three claims. It also requires the P8 ledger to hold exactly 1–3 and the P9 ledger exactly 1–11. Since AD-47 this flag no longer enables dispatch.

## P12 credentials, Auto Morph and workspace confirmation (AD-47)

- **Credentials.** `credentials.ts` defines the key input: trimmed, 16 to 512 printable ASCII characters. It also defines the status `{secureStorage, stored, packaged}`.
  - The channels `credential:status`, `credential:set` and `credential:remove` return status only. Set and remove require user activation in preload.
  - Main encrypts the key with `safeStorage` and sends it to the API as `{type:"credential", gatewayKey?}` over the parent port. The API replies `{type:"credential-applied"}`.
  - Health adds `credentialSource`: `secure-storage`, `development` or `none`. A development env-file key takes precedence.
  - The key never reaches the renderer, events, logs or health.
- **Auto Morph.** `automorph.ts` defines:
  - canonical HTTPS origins;
  - sites, each an origin and an objective, at most 50;
  - preferences, `{enabled, sites}`, off by default;
  - commands: `enable` with literal acknowledgement, `disable`, `allow` (the current document identity and an objective) and `remove`.
  - The channels are `automorph:get`, `automorph:command` and the `automorph:changed` event. Enable and allow require user activation, and disable and remove do not.
  - `morph:progress` adds `automatic` and `reused`.
- **Workspace confirmation.** Workspace state adds `confirming`. The command `{type:"continue", workspaceId, generationId}` requires user activation and is refused unless a confirmation is pending.
- **Dispatch (AD-47).** Development dispatch required `MORPH_P12_AUTHORIZED=yes` and a provisioned `apps/api/.p12-budget/` that allows seven claims, shared by Morph and workspaces. It also requires the P8 ledger to hold exactly 1–3, the P9 ledger exactly 1–11 and the P10 ledger exactly 1–3. Packaged builds keep an in-memory allowance of six requests per API session.

## P12 verification and planning diagnostics (AD-48)

- **Dispatch.** Development dispatch requires `MORPH_P12V_AUTHORIZED=yes` and a provisioned `apps/api/.p12v-budget/` that allows three claims. That ledger requires the P8, P9, P10 and P12 ledgers to hold exactly 1–3, 1–11, 1–3 and 1–7.
- **Retention.** Only under that authorization, the API's `SemanticService` hook appends rejected planning responses to the Git-ignored `apps/api/.planning-diagnostics/rejections.jsonl`. The directory has mode 700 and the file mode 600, with at most 16 records.
  - A record holds the response, identifier-only context (alias-to-source numbers and collection ids) and the rejection reasons.
  - It never holds the key, objective, request or evidence text.
  - Packaged builds never retain responses.
- **Interactions.** The plan's `interactions` vocabulary is local controls only. The parser drops relationship intents (`compare`, `group`, `order`, `inspect-together`) found there.

## P13 comparison, accounting and repair (AD-49)

- **Comparison input.** Workspace rendering passes the validated plan's `compare` relationships to `ComparisonTable` as `pairs`. A pair yields a _related_ row only when it links cited points from different sources that share a distinctive term touching a label. Otherwise the points stay separate as unmatched or ambiguous. Equivalent rows still require the same normalized label. No value is invented, and every value keeps its citation.
- **Dispatch.** Development dispatch requires `MORPH_P13_AUTHORIZED=yes` and a provisioned `apps/api/.p13-budget/` that allows three claims. That ledger requires the P8, P9, P10, P12 and P12V ledgers to hold exactly 1–3, 1–11, 1–3, 1–7 and 1–3. A missing or unreadable ledger refuses dispatch as `gateway.budget_exhausted`.
- **Packaged accounting.** In packaged builds only, `MORPH_BENCHMARK_LEDGER` names an absolute, real (non-symlink) directory that contains `.p13-budget/`.
  - Main passes it in the API bootstrap as `benchmarkLedger`.
  - With it, the API uses the same P13 ledger and diagnostics as development. Without it, the API keeps the in-memory session allowance.
  - `/v1/health` reports `accounting: "ledger" | "session"`.
- **Repair feedback.** A planning repair prompt names the rules the rejected attempt broke. Each is a fixed sentence built only from the reason kind, the JSON path and the Zod code, with at most six. It never includes model output, page text or offending values.
- **Packaging.** The packaged app excludes `.env*`, `.p*-budget`, `.planning-diagnostics` and the sources, scripts, tests and TypeScript configuration of every `@morph` package.

## P14 presentation, planning and verification (AD-50)

- One complete outer JSON code fence may be removed from a plan. Strict JSON, schema, capability, AD-48 interactions and evidence checks follow. Extra prose, multiple wrappers and trailing content remain invalid. Generated programs still require the official parser, registered schemas and MORPH validation before rendering.
- The backend supplies the versioned composition policy. Examples contain synthetic aliases only. Text, headings, fields, citations and comparison labels resolve from the pinned capture. Presentation never rewrites the stored evidence or changes an action destination.
- P14 supersedes the P13 dispatch settings above. Development requires the process flag `MORPH_P14_AUTHORIZED=yes`. The packaged benchmark uses the same operator path checks and health contract with `.p14-budget/`. Both routes share eight exclusive claims and require all 29 earlier claims, including P13 markers 1–2. A protected 38th attempt is outside this allowance. The ordinary packaged session allowance is unchanged.
- Runtime output, static UI assets and the arm64 SQLite binding are checked in the packaged ASAR, extra resources and unpacked tree. Only the isolated benchmark profile may use a user-supplied credential for packaged acceptance. No key or local evidence travels with the build.

## P14D media, coverage, plan v2 and benchmark (AD-51)

- **Capture and graph.** `rawImageSchema` and `imageBlockSchema` add optional `naturalWidth`, `naturalHeight`, `href` and `credit`. Evidence adds optional `media` `{src (https), width, height, naturalWidth, naturalHeight, alt, caption, href, credit}`. Persistence adds the read-only `structure` operation (main-region headings, up to 56, and image evidence, up to 24, of one pinned snapshot).
- **Context pack v2.** `schemaVersion: 2`. `estimatedTokens` is the UTF-8 size of `modelView(pack)`; `localBytes` is the full local size (at most 98,304 for one source, 196,608 for several). Adds `requirements` (`r1`–`r5`, the user's wording, terms and matched counts), per-source top-level `sections` and the `requirement-unmatched` limitation. Loopback request limits are `packRequestLimits`: analysis and workspace 212,992 bytes, Morph 110,592.
- **Plan v2.** `version: 2`, `promptVersion: "semantic-v3"`. Optional `pattern` (enum), `primary` and `stages` (supplied aliases), `media` (registered ids) and `coverage` (`{requirement, status, evidence}`: unsupported has no evidence, otherwise at least one). Bindings cover every cited alias and each selected image's alias. Main's `matches` enforces the same. v1 drafts remain valid.
- **Library `morph-v3`.** The program limits become 96 statements and 256 visited nodes, with the 16,384-character and six-level limits unchanged. New validation categories `text`, `number` and `media`. Text props (`title`, `summary`, `text`, `label`, `from`, `link`, `to`) must be plain prose with every number present in evidence cited by the component or, for container labels, its subtree.
- **Media IPC.** `morph:media` request `{tabId, pageInstanceId, navigationEpoch, generationId, asset}`. Response `{status: "ready", asset, dataUrl (data:image/png|jpeg base64, max 6 MiB), width, height}` or `{status: "unavailable", asset, reason}`, where reason is one of `unregistered`, `stale`, `blocked`, `network`, `status`, `type`, `size`, `decode` or `timeout`. No gesture is needed for display; main validates the sender, payload, job, document, pin and evidence resolution.
- **Benchmark frames.** The completed generation frame and `MorphEvent` add optional `benchmark` `{model, program | null, usage, consumed, durationMs, diagnostics (≤1), error}`. Main revalidates the candidate program against its own pack and scope.
- **Dispatch.** AD-51 supersedes the P14 settings. Development requires the process flag `MORPH_P14D_AUTHORIZED=yes` and `apps/api/.p14d-budget/` (six claims). That ledger requires P8 1–3, P9 1–11, P10 1–3, P12 1–7, P12V 1–3, P13 1–2 and P14 1–7. `MORPH_P14D_GENERATION_MODEL` and `MORPH_P14D_CANDIDATE` are process-scoped, honoured only with that flag in development, must be approved free generation models, and the candidate must differ from the primary. A packaged operator ledger uses `.p14d-budget/` the same way. The 43rd attempt stays outside the allowance.
- **Amendment boundaries.**
  - Replay (`MORPH_REPLAY_FILE`) and the media trace (`MORPH_MEDIA_TRACE`) exist only when `app.isPackaged` is false. Neither is reachable from any renderer. Replay sends nothing over the network, and its scripts resolve evidence and media only from the live pack.
  - Layout profiles hold block kinds, heights and counts only, never text, evidence or addresses.
  - Transient media failures (network, timeout, status) are not cached. Policy refusals remain cached per snapshot.

## P14E appearance and Morph start (AD-52)

- **`browser.appearance.spaces`.** A record of space id to `{ palette: mist|lavender|sage|ocean|sand|rose|graphite|custom, custom: #RRGGBB | null, gradient: boolean, intensity: 0–100 }`, with at most 32 entries. A custom palette requires a colour. A patch replaces the whole map; the shell prunes it to existing spaces. Spaces absent from the map use `defaultSpaceAppearance(index)`, which is computed, never stored.
- **`browser.morph.disclosureAcknowledged`.** A boolean, false by default. It is set by the first explicit Continue, Morph or Refine action shown beside the disclosure, and reset by Settings › Morph.
- **Migration.** v2 files are read with their own three-group shape, and v3 files without the new sections load with the defaults. Stored sidebar widths of 200–340 stay valid and display clamped to 210–320.
- **UI commands.** `uiCommandSchema` adds `toggle-morph`, `space-appearance` and `new-workspace`.
