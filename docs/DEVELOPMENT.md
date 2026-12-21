# Developing MORPH

## Requirements

- macOS 13 or later on Apple silicon. It is the only platform that is built and tested.
- pnpm. The project pins Node 24.24.0 through `devEngines`.
- An OpenUI Gateway key, for live Morph runs only. Tests do not need one.

## Build and run

```bash
pnpm install
pnpm run setup:electron
pnpm run build
pnpm run dev
```

**Gateway key in development.** Copy `apps/api/.env.example` to `apps/api/.env.local` and set `THESYS_API_KEY`. The file is git-ignored and read only by the local backend.

**Gateway key in packaged builds.** Packaged builds never read that file. The user adds a key in **Settings → API connection**, where Electron `safeStorage` protects it.

## Package the macOS app

```bash
pnpm run package:dir
open apps/desktop/release/mac-arm64/MORPH.app
```

To share the app, ad-hoc sign it, then compress it with `ditto`. Without the signature, macOS reports a downloaded copy as damaged.

```bash
codesign --force --deep --sign - apps/desktop/release/mac-arm64/MORPH.app
codesign --verify --deep --strict apps/desktop/release/mac-arm64/MORPH.app
ditto -c -k --sequesterRsrc --keepParent apps/desktop/release/mac-arm64/MORPH.app MORPH-macOS-arm64.zip
```

The app is not notarized by Apple, so a downloaded copy is blocked on first launch. Choose **Open Anyway** in System Settings → Privacy & Security, or clear the quarantine flag:

```bash
xattr -dr com.apple.quarantine MORPH.app
```

## Verify

```bash
pnpm test                 # unit tests (Vitest)
pnpm run typecheck
pnpm run lint             # Biome
pnpm run test:e2e         # Electron end-to-end on local fixtures (Playwright); opt-in suites are reported as skipped
pnpm exec playwright test tests/e2e/packaged.spec.ts   # after package:dir
```

**Real-page replays.** These suites open real public pages and run real capture, validation and rendering, with the plan and program replayed from a script. They make no model requests. They are opt-in and need network access:

```bash
MORPH_PUBLIC_COMPAT=1 pnpm exec playwright test tests/e2e/p14g-objectives.spec.ts tests/e2e/p14g-state.spec.ts tests/e2e/p14h-state.spec.ts
```

**Live suites.** The `*-live.spec.ts` suites send real requests through the OpenUI Gateway and spend your key's requests. Each is skipped unless its own `MORPH_P*` environment variable enables it. Their recorded results are in the [showcase manifest](design/showcase/MANIFEST.md).

## Where to look

- [Architecture](architecture/SYSTEM.md)
- [Contracts and boundaries](contracts/BOUNDARIES.md)
- [Decisions](decisions/)
- [Phase reports](engineering/)
- [Reviewer guide](JUDGING.md)
- Contributor rules: [AGENTS.md](../AGENTS.md)
