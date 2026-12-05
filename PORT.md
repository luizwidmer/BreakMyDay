# BreakMyDay architecture

BreakMyDay is a local Codex plugin **inspired by
[ARTEX](https://github.com/BaaRai/ARTEX)**. It recreates the research graph and
bounded planner/worker workflow inside Codex without starting ARTEX's Go server,
PostgreSQL database, Docker workers, or egress proxy. The graph frontend adapts
MIT-licensed ARTEX web code; see the notices linked in [README.md](README.md).

| ARTEX concept | BreakMyDay implementation |
| --- | --- |
| Human-facing control | Main chat receives the user's request, checks scope, relays planner directions to workers, and gives digests on demand |
| Planner and worker intents | Explicit Codex app-server turns using a selected OpenAI model or external Responses provider |
| Exploration graph | SQLite task graph with typed nodes, edges, provenance, activity, and asset anchors |
| Exploration and coverage screens | MCP App view plus a short-lived localhost panel for Codex hosts that do not mount the App |
| Research instructions | Bundled generic skills and handoff templates, subordinate to current workspace and program rules |
| Research tooling | Vetted local scripts with explicit targets or workspace arguments and package hashes |

## Dispatch boundaries

Creating a task writes paused metadata. Opening a task does not run a worker.
An explicit bounded assignment selects the current planner model or a worker
intent's effective model. Native OpenAI turns request either Standard or
Daybreak Blue according to independent planner, worker, and intent settings.
The plugin checks account/model availability before dispatch and does not
change either choice silently. The current Codex app-server protocol reports
acceptance of the explicit turn request but does not independently echo the
inference-side program. External `api:` providers use their own Codex session
and do not receive OpenAI Daybreak merely because they implement Responses.

The main chat invokes BreakMyDay for an authorized pentest request, launches a
planner turn after scope review, records accepted intents, and dispatches each
bounded worker. It reads terminal worker summaries, verifies their cited
evidence, updates the graph and attempt ledger, and returns verified progress
when the user asks. Workers cannot use the plugin's graph tools directly; the
lead chat is the relay. This loop advances while the chat is active and does
not resume itself after restart.

Default worker access is workspace-write with on-request approvals and automatic
review. Full access is a separate user action for one run. Provider credentials
stay in a local encrypted store; a per-job loopback broker sends them only to
the configured provider endpoint. Graph summaries must never contain API keys,
raw production proof, or unrelated personal data.

Workers must still read the live program brief, current workspace instructions,
and prior attempts before target requests. The graph records decisions and
evidence pointers, not authorization or proof by itself. Stop, disclosure, and
original-proof review requirements belong to the live program and workspace.

## Current limits

- A Codex host may need the localhost panel to display the graph; MCP App
  mounting varies by host.
- A local daemon owns worker jobs and dashboard state across MCP connection and
  Codex desktop restarts. A daemon crash still interrupts child workers;
  persisted graph transitions do not restart them automatically.
- This plugin does not automatically record all network traffic or reproduce
  ARTEX's container egress isolation, background scheduler, admin console,
  traffic viewer, report editor, or PostgreSQL history migration.
- On Windows, Codex can reject workspace-write for a workspace under
  `%TEMP%`. The run fails closed and never changes itself to Full access.
- Provider keys currently use Windows DPAPI; an external provider cannot run
  from a non-Windows installation without another key-store implementation.

See [README.md](README.md) for build, installation, and license details.
