# BreakMyDay

<img src="plugin/assets/brand/breakmyday-icon.png" alt="BreakMyDay icon: a broken sun over a research graph" width="96">

BreakMyDay is a local Codex plugin for planning and visualizing bounded security
research. It is **inspired by [ARTEX](https://github.com/BaaRai/ARTEX)** and
adapts parts of ARTEX v0.7.1's graph UI under its separate MIT frontend license.
BreakMyDay is an independent implementation; it does not run the ARTEX server,
database, containers, or workers.

The graph shows research goals, intents, evidence-backed facts, findings, activity,
and asset coverage. A Settings panel selects planner and worker models, provider
profiles, and each OpenAI worker's Standard or Daybreak Blue program. An intent
can override the task's worker model and program. New tasks start paused, and
creating or viewing a task never launches research.

## Build and install

The repository contains source and vetted plugin assets. Generated bundles,
dependencies, local state, credentials, and research evidence are excluded from
Git. Building requires Node.js 26 and PowerShell on the local desktop:

```powershell
git clone https://github.com/luizwidmer/BreakMyDay.git
cd BreakMyDay
./build.ps1
codex plugin marketplace add .
codex plugin add artex-codex@artex-local
```

The build installs dependencies when needed, checks the bundled skills and tool
hashes, and writes `out/breakmyday.zip`. The internal package ID remains
`artex-codex@artex-local` for compatibility with existing installations, graph
state, skills, and MCP tools; the visible plugin name is **BreakMyDay**. Open a
fresh Codex chat if the installed tools are not yet visible.

The plugin requires a local executor. A ChatGPT web chat cannot start its local
stdio MCP server. On Windows, graph state lives in
`%LOCALAPPDATA%/ARTEX-Codex/state.sqlite`; set `ARTEX_STATE_DB` to an absolute
path to choose another database. Keep that database private. External provider
keys are encrypted for the current Windows user with DPAPI and are not packaged.

## Workers and access

Native OpenAI planner and worker assignments run in Codex app-server sessions.
The planner, task workers, and an individual intent can independently select
`standard` or `daybreakBlue`. Standard is the default. Before each turn, the
plugin checks the exact model and account's advertised access, requests the
selected program explicitly, and rejects an unavailable combination without
substituting a model or program. Codex accepts the request but does not echo the
effective program separately. The plugin cannot change the current lead chat's
mode; use `/daybreak` in Codex for that chat when desired.

An `api:` provider profile uses a separate Codex worker and an OpenAI
Responses-compatible endpoint. Its model performs the reasoning and tool loop.
Generic external providers do not inherit the authenticated OpenAI Daybreak
program; choose Standard for those runs. A bounded loopback proxy adds the saved
provider key without placing it in the child process's arguments or environment.
The provider Test checks a Codex tool round trip.

Workers default to **Approve for me**: workspace-write sandbox, on-request
approvals, and Codex automatic review. The user can choose **Full access** for
one run in Settings. Runs require an open task, a bounded assignment, and an
explicit launch; pausing task metadata does not interrupt an active worker.
Worker jobs are process-local and do not resume after a plugin restart.

The bundled [research skills](plugin/skills/README.md) and
[tool catalog](plugin/tools/README.md) help select methods and local scripts.
They do not authorize testing. Read the current target's live program brief,
workspace rules, and prior attempts before any target request. Keep raw proof
and credentials out of graph payloads and Git.

## Development

```powershell
npm test --prefix bridge
npm test --prefix view
./build.ps1
```

See [PORT.md](PORT.md) for the architecture and current parity limits. Tests
and the build do not contact research targets.

## Credits and licenses

ARTEX's research graph and workflow inspired BreakMyDay:
[BaaRai/ARTEX](https://github.com/BaaRai/ARTEX). The adapted graph frontend
retains the ARTEX web MIT license and © 2024 Mohammed Arham Khan notice in
[view/licenses/artex-web-LICENSE](view/licenses/artex-web-LICENSE) and
[view/THIRD_PARTY_NOTICES.md](view/THIRD_PARTY_NOTICES.md). ARTEX's Go backend is
AGPL-3.0 and is not bundled here.

The public API tool list is adapted from
[YogSec/API-Pentesting-Tools](https://github.com/yogsec/API-Pentesting-Tools)
under its [MIT license](plugin/tools/external-api-tools/UPSTREAM_LICENSE).
BreakMyDay's original code is [MIT licensed](LICENSE); third-party notices
and licenses remain with their respective components.
