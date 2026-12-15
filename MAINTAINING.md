# Maintaining ExllamaWebui

Alignment procedure for every TabbyAPI upstream update. A WebUI release is
never tagged against an untested backend commit.

## Per-update checklist

1. **Survey upstream changes** since the pinned commit:
   `git -C ../tabbyAPI fetch && git log <pinned>..origin/main -- endpoints common pyproject.toml`
   (run in the suite layout; `<pinned>` is `compat.json`'s `tabbyapi.commit`).
2. **Reconcile the client** against diffs touching routes, pydantic types, or
   config keys:
   - Update `src/api/types.ts` and `src/api/client.ts` for new/renamed
     endpoints or changed fields (sampler fields included).
   - Diff `../tabbyAPI/endpoints/ui/static/samplers.json`; if changed,
     re-copy it verbatim to `src/samplers.json` and adjust `SamplerPanel`
     only if the schema *shape* changed.
   - Re-run the coverage audit: refresh `docs/coverage.md` by diffing
     <https://theroyallab.github.io/tabbyAPI/> (embedded OpenAPI document)
     and the new pinned backend's `GET /openapi.json` against the routes used
     in `src/`. Every documented operation must map to a UI control or carry
     an explicit skip reason (aliases/stubs per the existing table).
3. **Bump the pin**: set `compat.json` `tabbyapi.commit` to the tested
   upstream commit (and `exllamav3MinVersion` if upstream's
   `check_package_version("exllamav3", …)` in `main.py` changed — bump both
   together). Run the full verification suite (unit, build/lint, and the
   E2E checks for chat/notebook/status/admin/installer) against the new
   backend in suite layout via `./install.sh`.
4. **Release**: bump `webuiVersion` in `compat.json`, commit, tag `vX.Y.Z`,
   publish a GitHub Release whose notes state the pinned TabbyAPI commit.
5. **Users update unattended**: `git pull` in `ExllamaWebui/` then
   `./install.sh` (remembered `.exllamawebui-install.env` choices make it a
   no-prompt sync/rebuild/relaunch; see README).
