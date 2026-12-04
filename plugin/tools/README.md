# Bundled BreakMyDay research tools

These seven entrypoints are installed with the plugin. They are local scripts,
not MCP tools, and never run merely because a skill was selected or a graph
intent was created. Use the [catalog](catalog.json) to choose one, check its
dependencies and side effects, and verify its packaged hash:

```powershell
python <PLUGIN_ROOT>/tools/catalog_cli.py list
python <PLUGIN_ROOT>/tools/catalog_cli.py show evidence-manifest
python <PLUGIN_ROOT>/tools/catalog_cli.py verify
```

Replace `<PLUGIN_ROOT>` with the installed plugin directory. In PowerShell,
quote paths that contain spaces. The plugin is desktop-only and these scripts
need a local Codex worker with the corresponding runtime installed.

| Entry | Purpose | Required context and effect |
| --- | --- | --- |
| `evidence_manifest.py` | Hash and flag existing evidence without printing detected values | Explicit `--workspace`, input files, and a **new gitignored** output path; no target requests, no redaction or deletion |
| `nonce_receiver.py` | Confirm one synthetic callback | Explicit `--workspace`, nonce and marker, new gitignored receipt; opens a bounded loopback listener by default |
| `go_pclntab_lookup.go` | Search exact Go function ranges | Explicit local ELF and bounded name search; reads the binary without running it |
| `ghidra/ListRefsToVa.java` | Resolve virtual-address references in Ghidra | Explicit imported program and addresses; **replaces** the chosen output text file |
| `external-api-tools/build_inventory.py` | Rebuild the pinned public API tool index | Local Markdown only; writes only with an explicit `--out` |
| `external-api-tools/catalog_cli.py` | Search the pinned public API tool index | Local metadata only; does not install or run a listed product |
| `catalog_cli.py` | Search and verify these packaged tools | Reads only local metadata and hashes |

For evidence manifests, for example, from a research workspace:

```powershell
python <PLUGIN_ROOT>/tools/evidence_manifest.py --workspace . --environment local-lab --actor "lab user" --target "owned loopback lab" --file evidence/example/response.json --out evidence/example/MANIFEST.json
```

For callbacks, use fresh synthetic values and only a callback path allowed by
the live brief. The listener binds to `127.0.0.1` unless `--bind` and
`--allow-non-loopback` are both supplied. A non-loopback listener can expose a
port to other machines; review that exposure before using the option.

The plugin includes only the portable tools listed above. Its copied public
API tooling index comes from YogSec's *API Pentesting Tools* at the pinned
revision recorded in [SOURCE_MANIFEST.json](SOURCE_MANIFEST.json). The snapshot
retains the [upstream MIT license](external-api-tools/UPSTREAM_LICENSE); tools
linked by that list have their own licenses. The manifest records package-local
hashes so a fresh clone can verify the release without the original workspace.

A tool or index entry does not authorize a target request. Read the current
program brief and prior attempt ledger first, follow the workspace proof gate,
and keep originals in gitignored evidence. A clean heuristic secret scan does
not make a file safe to share without review.
