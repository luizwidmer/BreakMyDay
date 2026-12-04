# Bundled research tooling

The plugin carries 13 specialized research skills under `skills/` and seven
local script entrypoints under `tools/`. Read the [tool catalog](../../../tools/README.md)
and run `python <PLUGIN_ROOT>/tools/catalog_cli.py show <id>` before selecting a
script. The catalog pins packaged hashes and states the runtime, input, scope
assumptions, and side effects. `verify` is an offline integrity check.

Use `api-pentesting-toolkit` to select and verify external API tools, then the
boundary-specific bounty skill for the actual test. Local scripts are support
tools for evidence, a bounded callback, binary inspection, and offline catalog
lookup. The tool index lists third-party products; it neither installs them
nor grants permission to run them. The package includes only reviewed portable
tools. Case-specific scripts must be reviewed and adapted separately before use.

Before any target-facing action, read the live program brief, full attempt
ledger, and linked notes, then name the attacker objective, controlled state,
authority handoff, smallest permitted test, controls, and falsifier. Pass an
explicit target or local artifact to the selected worker, with action and time
bounds. Do not let a script choose a wider target or infer authorization from
its bundled status. Production proof still requires original inspection before
redaction or deletion under the active research workspace instructions.

For `evidence_manifest.py` and `nonce_receiver.py`, supply `--workspace` with
the **git root of the active research workspace**. Their outputs must be new
gitignored paths inside that root. The callback receiver defaults to loopback;
only use non-loopback binding when the live brief and the intended network
exposure permit it. Ghidra's reference script replaces its output file, so
choose a new file if an earlier run must be preserved. Tool execution belongs
to the selected Codex worker harness; the BreakMyDay graph server records state.
