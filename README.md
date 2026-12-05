<div align="center">
  <img src="plugin/assets/brand/breakmyday-icon.png" alt="BreakMyDay broken sun icon" width="104">

  # BreakMyDay

  **A visual research workbench inside Codex**

  Plan bounded security research, let the planner manage configurable workers,
  and follow every decision in a live graph.

  [![License: MIT](https://img.shields.io/badge/license-MIT-236f65)](LICENSE)
  ![Platform: Codex desktop](https://img.shields.io/badge/platform-Codex%20desktop-262e39)
  ![Execution: local](https://img.shields.io/badge/execution-local-262e39)
</div>

> [!NOTE]
> BreakMyDay is inspired by [ARTEX](https://github.com/BaaRai/ARTEX). Its graph
> frontend adapts ARTEX v0.7.1 code under the original MIT notice. The planner,
> workers, storage, and MCP integration are BreakMyDay's own implementation.

## One place to see the whole campaign

Open **BreakMyDay** in the Codex sidebar or a chat tab. Its MCP App dashboard
opens directly, without a task ID, graph string, or local URL. Choose a task to
move between the exploration graph, asset coverage, findings, activity, and
model settings. Visible views refresh every 2.5 seconds, extend crowded graphs
horizontally, and preserve your dragged node positions and viewport.

| View | What it answers |
| --- | --- |
| **Dashboard** | Which tasks are open, what the planner and workers are doing, what needs review, and what comes next? |
| **Exploration graph** | How did a goal become an intent, a fact, or a verified finding? |
| **Asset coverage** | Which parts of the authorized target have been considered? |
| **Findings & Activity** | What was actually proven, and who recorded each decision? |
| **Models & queue** | Which model, provider, access program, worker limit, and campaign state does each task use? |

The graph stores short research notes and provenance. Raw proofs and credentials
belong in local, gitignored evidence storage.

## How the work flows

```mermaid
flowchart LR
    U["You"] --> C["Main Codex chat"]
    C -->|"authorized brief"| D["Persistent BreakMyDay daemon"]
    D --> P["Planner"]
    P -->|"validated packet"| D
    D -->|"bounded assignments"| W["Parallel workers"]
    W -->|"unverified results"| D
    D -->|"candidate for proof review"| C
    C -->|"checked digest"| U
    P --> G[("Persistent graph")]
    W --> G
    G --> A["BreakMyDay MCP App"]
```

The planner authors the worker assignments and knows the task's active count,
free slots, parallel limit, and bounded graph history: earlier intent questions,
fact limits, and the edges that connect them. Each new intent cites the
earlier fact or intent that motivated it; the bridge checks those parent IDs
and draws the research decision chain. The main chat sets the authorized brief
once; the daemon validates and applies each planner packet. Each worker runs its finite
assignment to completion or an explicit stop condition; there is no default
wall-clock cutoff. A negative result sends the planner to a distinct authorized
hypothesis. At the first independently verified customer-relevant finding, the
chat reports back and leaves new dispatch paused until you ask it to continue.
The daemon continues the queue across chat and desktop reconnections. A daemon
crash interrupts it for explicit reconciliation. Research cannot promise a vulnerability.

### Shared research memory and usage

Open **Knowledge** in the MCP App to search or save a reusable lesson. Each
entry has a source reference, applicability, falsifier, tags, and an evidence
level. Saving requires an explicit shareable confirmation because relevant
entries are included in future planner and worker prompts, including prompts
sent to a configured external provider. The archive is searchable across
tasks; it never imports a task's raw proof or testing permission. A stale lesson
can be superseded from the same tab.
The dedicated **Open BreakMyDay Knowledge library** entrypoint opens this
archive directly in Codex, even while an existing campaign daemon is finishing
jobs from an earlier plugin version.

Workers begin their final handoff with a small outcome, limit, and reopen
condition. The task graph keeps those capsules and earlier lineage IDs, while
planner prompts keep a compact index of older decisions and fuller detail for
the newest results and active intents. Stable planner instructions precede the
changing capacity and graph context so repeated turns can reuse a longer prompt
prefix when the model provider supports caching. The daemon also waits briefly
for nearby worker completions so one planner turn can consider them together.
The harness sends the packet and handoff rules once as developer instructions;
planner and worker jobs open the bundled specialist skill catalog only when a
relevant skill helps their assignment. The lead-chat orchestration skill remains
available to the main chat.
The dashboard displays measured input, cached input, and output tokens by
campaign; jobs without Codex usage telemetry are counted as unmeasured. These
changes keep your chosen models and reasoning efforts intact.

In **Model settings → Context and usage**, choose Lean, Balanced, or Detailed
for each task. The selector bounds graph nodes, graph edges, and shared
knowledge sent to future runs. Balanced remains the default; pause campaign
dispatch before changing modes. On the paused 133 node campaign, Lean's graph
recap is 11,465 characters versus Balanced's 15,382 (about 25% less text),
while retaining all 132 research node IDs. Compact edge notation keeps 129
relevant ancestry edges in Lean and 159 in Balanced on that graph.
These are prompt character counts, not billed token estimates. The dashboard
shows measured token coverage and prompt text separately so missing usage
telemetry is never presented as zero cost.

**Pause dispatch** stops new planner and worker runs while current runs finish.
**Pause all work** also interrupts active campaign runs. The campaign stays
paused until you explicitly start it again.

## Get started

**Requirements:** Codex desktop, Node.js 26, and PowerShell on Windows.

```powershell
git clone https://github.com/luizwidmer/BreakMyDay.git
cd BreakMyDay
./build.ps1
codex plugin marketplace add .
codex plugin add artex-codex@artex-local
```

The build checks bundled skill and tool hashes and creates
`out/breakmyday.zip`. The package ID remains
`artex-codex@artex-local` so existing installations, graph state, skills, and
MCP tools keep working; the visible name is **BreakMyDay**. Open a fresh Codex
chat if the newly installed tools have not appeared in an existing one.

Then give the main chat a brief with an authorized target, scope, and stop rule:

> Use BreakMyDay to investigate **[authorized target]** under **[program brief]**.
> Start with **[permitted method]**, use **[workspace]**, and stop at
> **[explicit boundary]**. Show me the dashboard and report verified effects,
> not just promising leads.

Creating a task starts it **paused**. Opening the dashboard, graph, Findings,
or Activity does not launch a planner or contact a target.
Once scope and models are set, open the task and start **Autonomous campaign**
from the Models & queue panel, or ask the main chat to do so. Enter the exact
permitted sources and stop rules, workspace, and planner brief. The planner
then fills justified worker slots, ingests their unverified summaries, and
replans without a chat relay. A suspected finding pauses dispatch for proof
review. The dashboard shows running, review, input-needed, error, and paused
states; its Pause control stops new dispatch while current workers finish.

### Choose models and access

Set planner and default worker models independently in **Model settings**.
Override the model for an individual intent when needed. OpenAI planner and
worker roles can each select **Standard** or **Daybreak Blue**; the plugin checks
the exact model and account's advertised access before launch. Reasoning effort
is selected for each native run, so a model default does not silently imply
an effort level.

For a different provider, add an HTTPS OpenAI Responses-compatible endpoint,
model, and API key under **External API providers**, then run **Test**. That
model performs the worker's reasoning and tool loop through the Codex harness.
Provider keys are encrypted for the current Windows user with DPAPI; a Test or
Run sends the configured key and assignment context to that provider. External
providers do not inherit OpenAI's Daybreak program.

Workers default to **Approve for me**: workspace-write sandbox, on-request
approvals, and Codex automatic review. **Full access** is an explicit choice
for a single run. Set a positive **Parallel workers** limit per task (default
3); it governs new dispatches.

### Ask for progress

Ask the main chat for a digest or open BreakMyDay directly. Reading progress
does not start a worker. If you want another research pass after a finding,
say **“go back and find more.”**

## Local architecture and limits

- The plugin runs a local stdio MCP server. Graph state is SQLite at
  `%LOCALAPPDATA%/ARTEX-Codex/state.sqlite` on Windows; set `ARTEX_STATE_DB`
  to an absolute path to use another database.
- Its stdio entrypoint connects to a persistent local daemon. The daemon owns
  the graph, worker registry, autonomous planner campaign, dispatch, and dashboard preview, so a
  chat or MCP connection can reopen the same running jobs and live view.
- Native OpenAI planner and worker assignments use Codex app-server sessions.
  External provider profiles use separate Codex workers and a bounded local
  proxy that adds the saved key without exposing it in child arguments or the
  environment.
- The daemon survives Codex MCP connection and desktop restarts. A daemon crash
  still interrupts child workers; saved graph state and owned result notes
  remain available for reconciliation. Avoid replacing the daemon during active jobs.
- The local `artex_dashboard_preview` tool is a fallback for hosts that
  cannot render MCP Apps. While its preview server is running, the bare
  `127.0.0.1:<port>` address redirects to a fresh dashboard session. The MCP
  App is the normal entry point.
- The plugin requires a local executor. A ChatGPT web chat cannot start its
  local stdio server. The current ChatGPT plugin copy remains private while
  [public listing work](PUBLISHING.md) continues.

The bundled [research skills](plugin/skills/README.md) and
[tool catalog](plugin/tools/README.md) help choose methods and scripts. They
never expand authorization: read the live program brief and prior attempt
ledger before target requests.

## Develop

```powershell
npm test --prefix bridge
npm test --prefix view
./build.ps1
```

The tests and build do not contact research targets. See [PORT.md](PORT.md)
for architecture and parity limits, [PUBLISHING.md](PUBLISHING.md) for the
ChatGPT listing path, and [CHANGELOG.md](CHANGELOG.md) for releases.

## Credits and licenses

BreakMyDay is inspired by [BaaRai/ARTEX](https://github.com/BaaRai/ARTEX).
The adapted frontend retains ARTEX's © 2024 Mohammed Arham Khan notice and
[MIT license](view/licenses/artex-web-LICENSE), with details in
[third-party notices](view/THIRD_PARTY_NOTICES.md). ARTEX's AGPL-3.0 Go backend
is not bundled.

The public API tool list adapts
[YogSec/API-Pentesting-Tools](https://github.com/yogsec/API-Pentesting-Tools)
under its [MIT license](plugin/tools/external-api-tools/UPSTREAM_LICENSE).
BreakMyDay's original code is [MIT licensed](LICENSE).
