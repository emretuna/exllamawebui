# Contributing to ExllamaWebui

Thanks for helping improve the dashboard. This document covers setup, the
checks that must pass, and the conventions this codebase follows.

## Setup

The suite layout is two sibling checkouts:

```text
<suite>/
  config.toml        user-facing config (ports, keys, host)
  ExllamaWebui/      this repo (dashboard)
  tabbyAPI/          backend, cloned+pinned by install.sh
```

For development you only need this repo plus a reachable TabbyAPI:

```bash
npm install
npm run dev        # http://localhost:5173, against a running TabbyAPI
```

Or let `./install.sh` set up the whole suite (TabbyAPI clone, configs,
build, launch). On Windows, run install scripts inside **Git Bash**.

## Checks (must pass before opening a PR)

```bash
npm run build      # tsc -b (typecheck) && vite build
npm run test       # vitest unit tests
npm run lint       # oxlint (react + typescript rules)
```

All three should be green. `tsc -b` is the type gate — no `any` escapes or
suppressed errors to work around it. If you change behaviour covered by
tests, update or extend them (`src/**/*.test.ts`).

For UI changes, also verify the affected page in a browser (dev server
against your TabbyAPI) and include a screenshot in the PR where it helps.

## Code conventions

- **TypeScript + React, strict.** Follow the surrounding code's patterns
  (path alias `@/…`, hooks in `src/hooks/`, API access via `src/api/client.ts`,
  types in `src/api/types.ts`).
- **shadcn/ui components first.** Check `src/components/ui/` before writing
  custom markup; install new primitives with the shadcn CLI
  (`npx shadcn@latest add <component>`) instead of hand-writing them, then
  review the generated file against the rules below.
  - Semantic tokens only (`bg-background`, `text-muted-foreground`,
    `Badge`/`Button` variants) — no raw palette colors, no manual `dark:`
    overrides.
  - Layout with `flex` + `gap-*` (never `space-x/y`); `size-*` for square
    sizes; `truncate` shorthand; no manual `z-index` on overlays.
  - Forms use `FieldGroup`/`Field` (+ `FieldLabel`, `FieldDescription`);
    validation via `data-invalid` on `Field` and `aria-invalid` on the
    control. Option sets of 2–7 choices use `ToggleGroup` or `RadioGroup`.
  - Icons: project's icon library only, `data-icon="inline-start|inline-end"`
    inside buttons, no sizing classes on icons inside components.
  - Every `Dialog`/`Sheet`/`Drawer` needs a Title (`sr-only` if hidden);
    `TabsTrigger` inside `TabsList`; `Avatar` always with `AvatarFallback`;
    items inside their Group (`SelectItem` → `SelectGroup`, etc.).
  - Chat UI uses the AI Elements primitives (`MessageScroller`, `Message`,
    `Bubble`, `Trace`, `Attachment`) — don't hand-roll bubbles or scroll
    containers.
  - Use `cn()` for conditional classes.
- **Settings/schema-driven UI:** the sampler panel and model load form are
  driven by TabbyAPI's schema (`src/samplers.json`, load options). Prefer
  changing schema handling over hardcoding parameter lists.

## Backend pinning & patches

- The backend is pinned by commit in `compat.json` (`tabbyapi.commit`).
  Never develop against an unpinned backend.
- Dashboard-required backend changes ship as
  `patches/tabbyapi-dashboard-endpoints.patch`, applied by `install.sh`
  after checkout. To change them: edit them in your local `tabbyAPI`
  checkout on top of the pinned commit, regenerate the patch
  (`git -C ../tabbyAPI diff <pinned>..HEAD > patches/tabbyapi-dashboard-endpoints.patch`),
  and verify `./install.sh` applies it cleanly on a fresh clone.
- Bumping the pin (and `exllamav3MinVersion` together) follows the
  checklist in [MAINTAINING.md](MAINTAINING.md).
- New/changed backend routes used by the UI must be reflected in
  `src/api/types.ts`/`client.ts` and in the feature map:
  update `docs/coverage.md` (every documented operation maps to a UI
  control or carries an explicit skip reason).

## Commits & PRs

- Branch from `main`; keep PRs focused on one change.
- Subject: short imperative summary (e.g. `Fix HF models table overflow`),
  body bullets explaining *why* when it's not obvious from the diff.
- Make sure `build`, `test`, and `lint` pass, and note in the PR how you
  verified UI changes (browser, screenshot, live backend).
- Update `README.md` (feature map, flags, screenshots) and `docs/coverage.md`
  when behaviour changes; update `MAINTAINING.md` if the release process changes.
- Releases are cut by maintainers per [MAINTAINING.md](MAINTAINING.md)
  (version bump in `compat.json`, tag `vX.Y.Z`, GitHub Release noting the
  pinned TabbyAPI commit).

## Reporting bugs

Include: what you did, what you expected, what happened, the relevant
browser console / `logs/tabbyapi.log` excerpt, your `config.toml` method
(`native`/`docker`) and GPU library, and whether the built-in TabbyAPI UI
(`http://localhost:5000/ui/`) shows the same problem.
