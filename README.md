# BreakMyDay

<img src="plugin/assets/brand/breakmyday-icon.png" alt="BreakMyDay icon: a broken white sun" width="96">

BreakMyDay is a local Codex plugin for planning and visualizing bounded security
research. It is **inspired by [ARTEX](https://github.com/BaaRai/ARTEX)** and
adapts parts of ARTEX v0.7.1's graph UI under its separate MIT frontend license.
BreakMyDay is an independent implementation; it does not run the ARTEX server,
database, containers, or workers.

The central dashboard lists every task with its current planner and worker
assignments, queued intents, confirmed findings, the latest reviewed decision and next step,
and direct links to its live views. It flags planner decisions that still need main-chat review.
The graph
shows research goals, intents, evidence-backed facts, findings, and asset
coverage; separate Findings and Activity views make results easier to review.
A Settings panel selects planner and worker models, provider
profiles, and each OpenAI worker's Standard or Daybreak Blue program. An intent
can override the task's worker model and program. New tasks start paused, and
creating or viewing a task never launches research. The dashboard, graph,
Findings, and Activity views check for changes every 2.5 seconds while visible, preserving
the current exploration layout and coverage viewport.
Separate intents can run in parallel with a task limit visible in Settings.
Every planner launch receives the current limit, active count, and free slots
so it can propose independent bounded work for the available capacity.
The planner returns a structured decision with the exact worker assignments.
The main chat checks scope and evidence, then applies the packet by hash. The
bridge creates the planner's graph intents and launches their prompts without
the chat choosing directions or rewriting instructions.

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

## First task

In the main Codex chat, ask for a scoped pentest or security investigation and
give the authorized target, brief, and workspace. The chat invokes BreakMyDay,
passes the objective to its planner, relays its reviewed packet to workers, and
brings the results back. Ask the chat for a progress digest whenever you want;
reading progress does not start another worker. The chat also opens the graph
for you on request. If scope or another required boundary is missing, the task
stays paused while the chat asks for it.

You can tell the chat to keep a research campaign going until it verifies a
finding. The planner then proposes successive bounded intents; negative results
send it to a different authorized boundary. The main chat checks each result,
pauses dispatch at the first verified finding, and reports it here. Say “go back
and find more” to resume after that pause. This relay runs while the chat is
active; it is not an unattended scheduler or a promise that a vulnerability
exists.

Open BreakMyDay from the Codex sidebar or as a chat tab. Its MCP App dashboard
opens without a task ID or graph snapshot and lets you switch
to another task's graph, findings, activity, or settings without finding its ID.
The local `artex_dashboard_preview` link is a fallback for hosts without MCP App
entrypoints. While that preview server is running, its bare `127.0.0.1:<port>`
address redirects to a fresh dashboard session. The MCP App is the primary entry.

The **Model settings** view is available when you want to change routing:

1. Choose planner and default worker models separately. Use **Intent
   overrides** when one worker needs a different model. Choose Standard or
   Daybreak Blue for each OpenAI role.
2. For an external model, add its HTTPS Responses-compatible endpoint, model,
   and API key under **External API providers**, then run the provider Test.
   The key is stored encrypted on this Windows account. On Test or Run, the
   local broker sends it as authentication to the configured provider; that
   provider receives the assignment context and may charge for usage.
3. To start a run directly in Settings, enter an absolute workspace path, the
   permitted scope and constraints, a bounded instruction, and any requested
   reasoning effort. Available effort levels follow the chosen OpenAI model.
   Open the paused task, then start the run. **Approve for me** is the default; **Full access**
   is a separate choice for that run.
4. Set **Parallel workers** to a positive whole number for the task (default 3).
   The planner receives the current limit and available slots and authors the
   next independent assignments. The bridge dispatches the reviewed packet;
   each worker has its own status and graph transition. The limit applies to
   new runs.

The graph and Findings views show saved research state; they do not start a
worker. Keep raw proof and credentials in local, gitignored evidence storage.

## Workers and access

Native OpenAI planner and worker assignments run in Codex app-server sessions.
The planner, task workers, and an individual intent can independently select
`standard` or `daybreakBlue`. Standard is the default. Before each turn, the
plugin checks the exact model and account's advertised access, requests the
selected program explicitly, and rejects an unavailable combination without
substituting a model or program. Codex accepts the request but does not echo the
effective program separately. The plugin cannot change the current lead chat's
mode; use `/daybreak` in Codex for that chat when desired.

Reasoning effort is selected per native OpenAI run. BreakMyDay checks the
model's advertised levels and sends the exact choice on the Codex turn; saved
planner and worker model defaults do not imply a reasoning level.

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
The planner is limited to one active run per task. A second launch of an active
intent is rejected. The main chat collects each worker's verified result before
writing shared research notes. Workers have no default wall-clock cutoff; the
planner gives each intent a finite completion criterion, and the worker runs
until it returns that result or an explicit stop condition applies. External
provider workers likewise have no default model-request cutoff; the disposable
provider Test retains its small explicit cap.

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

For the Desktop only public-listing path and remaining review work, see
[PUBLISHING.md](PUBLISHING.md). See [CHANGELOG.md](CHANGELOG.md) for release
notes.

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
