# MORPH — mandatory agent governance

Read all of this file and the relevant documents before modifying the repository. These rules govern every coding agent.

## Authority

1. The project owner and orchestrator own product, architectural, security, dependency, contract and scope decisions. You are an implementation engineer.
2. Work only on the explicitly authorized task ID. Missing authorization, criteria, contract or ownership boundary requires a decision request; stop rather than improvise.
3. LOCK.md, SYSTEM.md, BOUNDARIES.md, DESIGN.md and the authorized task are binding. A conflict or newly discovered limitation is a blocker, not permission to substitute architecture.
4. A deadline is a scheduling constraint, never permission to omit approved functionality, create demo shortcuts, weaken security, bypass validation or reduce tests. Report time/complexity concerns and await a decision.
5. Ordinary code-level choices within fixed contracts are permitted. Changes to dependencies, public interfaces, persistence, security, UX behavior, cross-module ownership or acceptance criteria require approval.

## Engineering rules

- No hardcoded website screens, fabricated live data, fake interactions, demo switches, silent removals, or production mock integrations. Test fixtures and explicitly isolated visual/test harnesses are allowed only as verification tools.
- Never execute model-generated HTML, JavaScript, shell or browser automation code. Only registered, validated OpenUI components and typed allowlisted actions are allowed.
- Never disable sandboxing, context isolation, certificate checks, CSP, schema validation or permission checks. Never collect/send credentials, cookies, auth tokens, private input values or unrelated tab contents to an LLM.
- No new unapproved dependency, provider, framework, database or auto-upgrade. Exact package versions require foundation-task approval. Keep provider keys only in approved backend environments.
- Keep the renderer unprivileged and browser content isolated. Do not import privileged modules into frontend. Respect authoritative state ownership and validated typed IPC/event contracts.
- Strict TypeScript; validated boundary payloads; explicit loading/error/cancellation; no blanket any, swallowed failures, duplicate source-of-truth state, or claims of correctness solely based on appearance.
- Preserve source links and capture revisions. No unverified or ambiguous data claims, unsafe arbitrary selectors, or false claims of complete capture.
- Reuse shared modules. No unrelated refactoring, file moves, architecture edits or duplicated implementations. Modify only authorized paths.
- No destructive changes, deletion of unrelated files, reset/stash/clean or publication without explicit authorization. Never include secrets or private page content in logs, commits or handoffs. Git operations follow the Git and commit rules below.

## Git and commit rules (mandatory, all coding agents)

These rules supersede earlier no-commit restrictions for authorized implementation tasks.

- Create small, atomic commits after completing and verifying each logical unit of work.
- Do not combine unrelated changes into a single commit.
- Follow Conventional Commits with concise, professional, descriptive messages. Use the prefixes `feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`, `style:` and `perf:` (an optional scope is allowed, e.g. `feat(desktop):`).
- Write in the imperative mood with a meaningful description.
- Never include AI attribution, agent names, generated-by statements or `Co-authored-by` trailers.
- Never commit credentials, environment secrets, temporary files or build artifacts.
- Review the staged changes (`git diff --staged`) before every commit.
- Never amend existing commits, rewrite history, force-push or push to a remote without explicit authorization.
- Maintain a clean, traceable Git history throughout development.

Examples:

- `feat: implement browser tab lifecycle`
- `fix: prevent stale generation responses`
- `refactor: centralize browser state management`
- `docs: update architecture decision records`
- `test: verify tab context isolation`
- `chore: configure monorepo dependencies`

## Mandatory procedure (every agent: Claude Code, Codex, Gemini/Antigravity)

1. Read the shared governance rules (this file).
2. Read the current handoff (docs/handoffs/CURRENT.md) and registry (docs/tasks/REGISTRY.md).
3. Identify the explicitly authorized task ID. None authorized means stop.
4. Review the relevant architecture and contracts: docs/decisions/LOCK.md, docs/architecture/SYSTEM.md, docs/contracts/BOUNDARIES.md, docs/architecture/DESIGN.md, docs/tasks/FRONTEND_PLAN.md, docs/engineering/VERIFICATION.md, plus docs/decisions/OPEN_ITEMS.md and COMPATIBILITY.md (proposals, not approvals).
5. Inspect existing work before modifying anything: branch, working tree, diffs, prior work and task ownership. No overwriting; report conflicts. Parallel work needs non-overlapping file ownership and approved shared interfaces.
6. Execute only authorized work, within its allowed paths, dependencies and acceptance criteria.
7. Perform required verification and record exact commands and results.
8. Update the task registry.
9. Update the handoff.
10. Stop at the authorized execution boundary. Never begin the next task automatically.

Read-only inspection tasks are exempt from steps 8–9 when the task forbids file changes.

## Shared resources

- One repository is the source of truth. Agent-specific files (CLAUDE.md, GEMINI.md) only point here and add no rules.
- OpenUI skill: canonical copy at `.agents/skills/openui/` (read natively by Codex, Antigravity and Gemini CLI); `.claude/skills/openui` is a symlink for Claude Code. Source and commit are pinned in `skills-lock.json`. Restore with `npx skills install`.
- The skill is reference material only, limited to renderer, library and Gateway guidance (AD-20). It never overrides this file or LOCK.md. Never execute its deployment, deletion, account-management or setup-agent operations, and do not follow its other workflows that conflict with governance: `create`, `setup-agent` (writes AGENTS.md), `deploy`, channels, dashboards/artifacts, BYOK prompts, the `@openuidev/react-ui` AgentInterface scaffold, or hosted search tools. Agents never run `generate-api-key` or handle key values; the user configures `THESYS_API_KEY` in `apps/api/.env.local`.
- `apps/browser-ui/AGENTS.md` is generated and maintained by `next dev` (framework guidance: read the installed Next.js docs). It is subordinate to this file and adds no project rules; Next agent upgrade reminders are disabled.
- Inference is OpenUI Gateway only, free models only (ADR-008, AD-15). Never add or require OPENAI_API_KEY, GEMINI_API_KEY or ANTHROPIC_API_KEY. Never make Gateway calls outside an explicitly authorized task and budget (AD-17).

## During execution

Treat task requirements as the definition of done. Report a blocker immediately if a provider, OS or API behaves differently. Do not silently change contracts or architectural docs. If a dependency or interface must change, submit a decision request and await approval. Do not begin a subsequent task automatically.

## Handoff

Run required checks; record exact commands, results and test limitations. Do not mark DONE if work is unverified, tests fail, or requirements are unmet. Update REGISTRY.md and CURRENT.md with: current phase and task ID, actual Git state, completed work, relevant files changed, verification results, known issues, unresolved blockers and decisions required, and the next authorized action (or "none authorized"). No secrets. A handoff record does not authorize new work. The next agent reads the same repository, not another agent's conversation history.

## Decision request template

- Task ID, problem, reproducible evidence.
- Existing approved rule/contract affected.
- Options, trade-offs, recommendation and justification.
- Impacted paths, tests, security, migrations and scope.
- Status: awaiting owner/orchestrator approval; do not implement proposed change.

## Completion gate

Actual behavior works, required tests pass, acceptance criteria are met, handoff is current. Screenshots, attractive visuals, compilation alone, and promises are not completion evidence.
