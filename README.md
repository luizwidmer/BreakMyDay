![BreakMyDay — Autonomous vulnerability research](docs/breakmyday-banner.svg)

<div align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-236f65" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/Codex-desktop-262e39" alt="Codex desktop">
  <img src="https://img.shields.io/badge/runtime-local-262e39" alt="Local runtime">
</div>

Give Codex an authorized brief. A persistent planner assigns bounded work to
parallel workers, while a live graph shows how each decision led to the next.
Inspired by ARTEX.

> [!NOTE]
> BreakMyDay runs locally in **Codex desktop**. The repository is public;
> a public ChatGPT listing is [still in preparation](PUBLISHING.md).

## See the research, not just the answer

The BreakMyDay MCP App opens to a central dashboard. Select a task to inspect
its live views without finding a task ID, pasting graph data, or opening a
localhost URL.

![BreakMyDay exploration graph with a synthetic lab goal, two worker intents, and their outcomes](docs/exploration-demo.png)

*Exploration graph shown with synthetic demo data. No live target or customer data.*

| View | What you can inspect |
| --- | --- |
| **Dashboard** | Campaign state, active planner and workers, review gates, and usage coverage across tasks. |
| **Exploration** | Goals, intents, facts, and findings connected by their research lineage. |
| **Coverage** | Authorized assets and the relationships between them. |
| **Findings & Activity** | Recorded claims, evidence references, decisions, and provenance. |
| **Knowledge** | Reusable, source-linked lessons shared across tasks. |
| **Model settings** | Planner and worker models, access programs, providers, worker slots, context, and pause controls. |

Views with active work refresh about every 2.5 seconds; idle or paused views
refresh about every 10 seconds. Wide branches grow horizontally, and dragged
positions and the viewport remain stable during updates. After 2,000 nodes,
the exploration view keeps the goal and newest work visible, marks the snapshot
as truncated, and retains older nodes in local storage. Opening a view never
starts research or contacts a target.
Dashboard task badges distinguish active planners and workers from queued,
paused, review, and stopped states. Search also matches the visible badge text.

## How a campaign runs

![BreakMyDay campaign loop: main chat, planner, parallel workers, results, persistent graph, and live dashboard](docs/campaign-loop.svg)

The graph feeds the next planner turn. The dashboard returns progress and review
gates to the main chat, where you can ask questions or change direction.

1. **You set the boundary.** The main chat records the permitted target, methods,
   workspace, and stop conditions. New tasks start paused.
2. **The planner owns the queue.** It sees available worker slots and bounded
   graph history, proposes independent attacker outcome paths, and links each
   new intent to earlier observations. If a packet leaves slots free, it makes
   another fill pass while current workers run, unless the planner names the
   dependency that prevents more work now. Raising the worker limit also
   triggers a fill pass.
3. **Workers finish finite questions.** Each Codex worker follows its assignment
   to a result or explicit stop condition. The daemon ingests the result and
   asks the planner for the next justified step without requiring the main chat
   on every cycle.
4. **A candidate pauses for review.** The dashboard shows the candidate and its
   evidence reference. The main chat can inspect the original proof and give
   you a digest when asked. A planner report alone does not establish a finding.

The daemon keeps campaign state across chat and desktop reconnections. If it
crashes, unfinished jobs are marked as interrupted with unknown outcomes; they
do not silently restart. A paused campaign keeps collecting results from jobs
that were already running. A planner packet started before a pause cannot
dispatch workers after a quick resume; the next planner turn uses current input.
The daemon preserves its bundled skill catalog locally for the lifetime of its
version, so workers retain those instructions during a plugin update.
If you pause while worker startup is underway, turns that have not begun are
cancelled. **Stop all** also interrupts a turn that starts during that pause;
dispatch-only pause lets turns already in progress finish.
An unproved actor, grant, or consumer can become a **frontier scout**: a worker
gets a specific source boundary, one trust-boundary question, and a falsifier.
The planner can use other slots for independent questions. If it sends no
worker assignment, it gets one fresh hypothesis turn. A second empty decision
surfaces the exact missing source or authorization as an input gate; the
campaign does not sit in a periodic wait with zero workers. A specific program
stop or missing authority also pauses dispatch.
Transient planner network, timeout, and rate-limit failures retry after
10, 20, then 40 seconds; authentication failures stop with an error.

## Install on Windows

**Requirements:** Codex desktop and CLI, Node.js 26, Git, and PowerShell.

```powershell
git clone https://github.com/luizwidmer/BreakMyDay.git
cd BreakMyDay
./build.ps1
codex plugin marketplace add .
codex plugin add artex-codex@artex-local
```

The build produces `out/breakmyday.zip` and checks the bundled skills, tools,
notices, and icon. The package ID stays `artex-codex@artex-local` for
compatibility; its visible name is **BreakMyDay**. Open a fresh Codex chat if
an existing chat still shows an older tool list.

### Start your first task

Ask the main Codex chat to use BreakMyDay with a concrete authorization boundary:

> Use BreakMyDay to investigate **[authorized target]** under
> **[program brief]**. Allowed methods and sources: **[...]**. Workspace:
> **[...]**. Stop at **[...]**. Show me the dashboard and distinguish verified
> effects from leads.

Choose the planner and worker models in **Model settings**, open the task, then
start **Autonomous campaign** with the authorized scope and planner brief. You
can also ask the main chat to do this after it checks the brief. The dashboard
shows whether the campaign is running, paused, waiting for input, in review,
or in error. Ask the chat for a progress digest whenever you want one.

## Controls that matter

| Control | Behavior |
| --- | --- |
| **Planner and worker models** | Select independently. Override the default worker model for an individual intent. |
| **OpenAI access program** | Choose Standard or Daybreak Blue for each native role; eligibility is checked for the exact model and account before launch. |
| **External provider** | Configure an HTTPS OpenAI Responses-compatible URL, model, and API key, then run **Test**. The provider performs the selected role's reasoning and tool loop through Codex. External providers do not receive OpenAI Daybreak. |
| **Parallel workers** | Set a positive task limit, default 3. The planner uses justified free slots; the limit applies to new dispatches. |
| **Worker access** | **Approve for me** is the default with a workspace-write sandbox, on-request approvals, and Codex automatic review. **Full access** is an explicit choice for one run. |
| **Pause dispatch** | Stop new planner and worker runs; current runs continue to their bounded end. |
| **Pause all work** | Pause dispatch and interrupt active campaign runs. Restart is explicit. |

External provider keys are encrypted for the current Windows user with DPAPI.
A Test or Run sends the key and assignment context to the configured provider.
The Codex child receives only a bounded local proxy URL, not the saved key.

### Context and token usage

Choose a task's **Context and usage** mode to bound the graph and shared
knowledge sent to future runs. Scope and evidence instructions remain complete.
Pause campaign dispatch before changing modes.

| Mode | Graph nodes | Edges | Shared knowledge |
| --- | ---: | ---: | ---: |
| Lean | 10,000 chars | 900 chars | 900 chars |
| Balanced (default) | 14,000 chars | 1,600 chars | 1,800 chars |
| Detailed | 24,000 chars | 3,000 chars | 3,000 chars |

On a paused 133 node task, Lean produced **11,465 graph recap characters**
versus **15,382** for Balanced, about 25% less text. It retained all 132
research node IDs and 129 relevant ancestry edges. These are prompt character
measurements, **not billed token or cost estimates**. The dashboard reports
measured input, cached input, and output tokens, the number of jobs with
telemetry, and prompt text size. Jobs without telemetry remain visibly
unmeasured.

BreakMyDay also keeps short worker outcome and reopen capsules, indexes older
graph decisions, retrieves only relevant shared knowledge, places stable
instructions before changing context for possible provider caching, and groups
nearby worker completions into one planner turn. Deferred planner ideas carry
their unlock conditions into the next turn, while shared missing prerequisites
are assigned once before exploring separate trust boundaries. The normal
planner turn keeps packet instructions in stable role guidance instead of
repeating them in the changing assignment. The planner assigns source checks
to workers rather than running them in its own turn.
Source-only assignments use relevant graph decisions and linked notes. Workers
receive a short snapshot of their exact graph parents and linked outcomes,
including older nodes outside the planner's recent window. A full attempt-ledger
read remains required before a target request or test harness when the workspace
instructions call for one.

## Knowledge, evidence, and scope

The **Knowledge** tab stores reusable lessons with an evidence level,
applicability, falsifier, tags, and source reference. Saving requires an
explicit shareable confirmation: relevant entries may enter later planner and
worker prompts, including prompts sent to an external provider. Knowledge
never grants testing permission.

The graph stores short notes, lineage, and references. Keep raw proofs and
credentials in local, gitignored storage. Read the live program brief and prior
attempt ledger before target requests. A production proof must remain available
for the user's original inspection before a redacted sharing copy is prepared.

Bundled [research skills](plugin/skills/README.md) and the
[tool catalog](plugin/tools/README.md) help workers choose methods and scripts;
they do not expand the authorized scope.

## Runtime and development

BreakMyDay is a local stdio MCP plugin backed by a persistent daemon and
SQLite. On Windows, graph state defaults to
`%LOCALAPPDATA%/ARTEX-Codex/state.sqlite`; `ARTEX_STATE_DB` can point to another
absolute path. Native and external roles each run in a separate Codex
app-server session. The ARTEX Go backend, PostgreSQL, Docker workers, and
egress proxy are not required.

The MCP App is the normal dashboard. A localhost preview exists as a fallback
for hosts that cannot mount it. A ChatGPT web chat cannot run this local stdio
executor; see [public listing preparation](PUBLISHING.md) for the desktop
publication path.

```powershell
npm test --prefix bridge
npm test --prefix view
./build.ps1
```

Tests and builds use synthetic data and do not contact research targets. See
[releases](CHANGELOG.md) and the [plugin manifest](plugin/plugin.json) for
package details.

## Credits and licenses

BreakMyDay is inspired by [BaaRai/ARTEX](https://github.com/BaaRai/ARTEX).
The adapted graph frontend retains ARTEX's © 2024 Mohammed Arham Khan notice
and [MIT license](view/licenses/artex-web-LICENSE); see the
[third-party notices](view/THIRD_PARTY_NOTICES.md). ARTEX's AGPL-3.0 Go backend
is not bundled.

The public API tool list adapts
[YogSec/API-Pentesting-Tools](https://github.com/yogsec/API-Pentesting-Tools)
under its [MIT license](plugin/tools/external-api-tools/UPSTREAM_LICENSE).
BreakMyDay's original code is [MIT licensed](LICENSE).
