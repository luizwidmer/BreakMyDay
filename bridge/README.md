# ARTEX Codex bridge

This local MCP process stores ARTEX task, exploration, coverage, and activity graphs in SQLite. It serves the graph and Settings interface in compatible ChatGPT MCP App hosts and a short-lived Codex localhost panel. Tasks start paused. Model preferences can be native Codex IDs such as `gpt-6-luna`, `inherit`, or `api:<profile-id>/<model>` for a saved external provider.

OpenAI and external planners and workers run as **separate Codex app-server sessions**. Codex drives the model turn, tool loop, sandbox, and approval flow. Native OpenAI models use the user's authenticated Codex account, with independent saved `standard` or `daybreakBlue` choices for planner and worker and a nullable per-intent worker override. Each native turn explicitly requests its selected program. Before starting a turn, the bridge checks `model/list` for the exact model and program and refuses an unavailable pairing without substitution or fallback. Codex 0.174 accepts the per-turn request but does not echo the selected program in its turn response, so job metadata distinguishes requested program from accepted request; it does not claim an independent echo.

An external provider must implement the OpenAI **Responses API**, including streaming events and function-call continuations; a Chat Completions-only endpoint will not work. The provider profile records a base URL, default model ID, and API key. The key is encrypted for the current Windows user with DPAPI. Provider profile output exposes only `has_api_key`, never the key. Generic external provider profiles cannot run when their effective saved access program is Daybreak Blue; this bridge does not silently send them a Standard-like request.

The bridge starts an in-process loopback provider proxy for each external Codex job. Codex receives only the proxy URL and selected model; the bridge injects the key into a fixed upstream `/responses` request. The proxy rejects redirects, sends no browser CORS permission, allows only the selected model and route, and caps requests at 1 MiB in, 8 MiB out, 120 seconds, and 128 calls per job (4 for a provider Test). A key or its DPAPI ciphertext is never passed in Codex child command-line arguments or environment. The loopback proxy URL is a per-job bearer capability; the Codex worker can use it for bounded provider calls while that job is active.

## Run and build

Node 26 and the Codex CLI/app-server are required. From `bridge/`:

```powershell
npm ci
npm test
npm run build
node dist/index.js
```

The server speaks MCP over stdio. Set `ARTEX_STATE_DB` to an absolute path to choose storage. The Windows default is `%LOCALAPPDATA%/ARTEX-Codex/state.sqlite`; other systems use `$XDG_DATA_HOME/artex-codex/state.sqlite` or `~/.local/share/artex-codex/state.sqlite`. Provider key storage currently requires Windows DPAPI; an external provider profile without a key can be saved on other systems, but cannot run there. SQLite WAL and a 5-second busy timeout support multiple bridge processes. Protect the database as research metadata, even though provider keys in it are encrypted.

The plugin package contains the bundled `dist/index.js` as `server/index.js`, the graph MCP App HTML, skills, notice, and licenses. Do not package `node_modules`, SQLite files, test fixtures, credentials, or legacy ARTEX volumes. The bridge does not start the old ARTEX service or import its data automatically.

## Settings and worker controls

| Surface | Actions |
| --- | --- |
| Task/model MCP tools | `artex_create_task`, `artex_list_tasks`, `artex_get_task`, `artex_set_task_models`, `artex_set_intent_worker_model`, `artex_set_task_status` |
| Provider MCP App | `artex_provider_profiles`; app-only `artex_save_provider_profile`, `artex_delete_provider_profile`, `artex_test_provider_profile` |
| OpenAI programs | `artex_openai_models`, `artex_launch_openai_worker`; app-only `artex_app_openai_models`, `artex_app_launch_openai_worker` |
| External Codex jobs | `artex_launch_external_worker`, `artex_external_worker_status`, `artex_external_worker_jobs`, `artex_worker_result`, `artex_cancel_external_worker`; app-only `artex_app_launch_external_worker`, `artex_app_external_worker_status`, `artex_app_external_worker_jobs`, `artex_decide_external_worker_approval` |
| Graphs | `artex_exploration_graph`, `artex_coverage_graph`, `artex_graph_preview`, plus node, edge, asset, activity, and anchoring tools |

App-only MCP tools use `_meta.ui.visibility: ['app']` so the host hides their arguments and results from the model. The bridge also requires a separate visible Windows Yes/No confirmation for provider Save/Delete/Test, Full access launch, and approval Accept, including when invoked through app-only tools. The dialog shows the endpoint or task, model, workspace, command/file details, and a prompt excerpt where relevant. It defaults to No, has a 60-second timeout, and fails closed if unavailable. A profile endpoint change clears the old stored key unless a new key is entered and confirmed; updating a profile or intent override increments affected task versions.

`artex_worker_result` lets the lead chat read a completed planner or worker
summary by matching task and job IDs. It returns only bounded job metadata and
the final model-written summary, explicitly marked untrusted and unverified.
Nonterminal output, approval details, and file diffs are excluded. Reports that
look like credentials, authentication headers, or signed URLs are withheld; the
lead must still inspect original evidence before recording a finding.

The model-visible launch tool always uses **Approve for me**. App and local Settings can choose **Full access** for one run only, with the Windows confirmation. Approve for me uses Codex's workspace-write sandbox and automatic approval review. Full access removes the sandbox and approvals for that run. A worker launch requires an open task at the expected version and an existing open intent; a planner launch uses the task planner model. The worker's actual provider/model and status are recorded in bounded job metadata. Job status and pending approvals appear in Settings; model-visible status omits final output and approval details. Bounded job transitions are also appended to graph activity, and worker intents move to running then done, blocked, or stopped.

`artex_graph_preview` returns a random localhost bearer URL that expires after 30 minutes. The page supports task switching, model settings, provider profiles, graph views, and jobs under `/graph/<token>/api/`. Writes require the exact loopback Host and Origin, JSON content type, a CSRF header, and expected versions where applicable; privileged writes additionally require the Windows confirmation. The bearer URL is visible to the chat model and therefore **is not itself a user-only authorization boundary**. Avoid sharing it. The native dialog and app-only MCP controls protect privileged actions. The static graph snapshot remains read-only and has no outbound connection permission.

Local job objects and approval requests are held in the bridge process. Graph activity and task/intent state persist, but an active external Codex job cannot be resumed after that process restarts. The daemon reconciles unfinished jobs in every campaign state once it owns the local pipe, records unknown outcomes, and stops their running intents. While dispatch is paused or in review, completed workers still enter the graph; late planner packets do not dispatch. Pause signals also reach in-flight Codex startup: turns not yet begun are cancelled, while dispatch-only pause lets already-started turns finish. Profiles are validated for HTTPS URLs, or HTTP on literal loopback/localhost only; URL credentials, query strings, and fragments are rejected. A saved profile is unverified until its user-triggered Codex tool-loop Test succeeds. Test uses the configured provider and may incur usage.

External workers use an isolated Codex home and do not inherit installed plugins or connected apps. They can read the bundled ARTEX skills and use Codex's built-in tools under the chosen access mode. Connected account tools remain available to the parent Codex session when appropriate; they are not automatically delegated to an external model worker.

Native OpenAI workers use the authenticated Codex home without copying its credential file or passing a key in arguments or environment. The bridge starts a no-turn preflight to enumerate effective direct MCP server names for the selected workspace, disables each one in the worker child, and verifies the child has no enabled direct MCP servers before model selection. It also disables installed plugins and apps. Unsupported MCP configuration names fail closed. Native Standard and Daybreak Blue choices are independent of the current lead chat's mode.

## Research boundary

Graph state is a record, not authorization for target traffic. An external Codex worker must still read the live program brief, full attempt ledger, workspace `AGENTS.md`, controlled-data rules, and original-proof inspection gate. A `production` task can be created while paused, but dispatch remains a separate operator action. Graph payloads and activity notes reject credential-like values and raw proof fields; store short summaries and local evidence references. The provider proxy and local smoke tests do not contact research targets.

## Tests

`npm test` covers SQLite migration, model/version rules, secret non-disclosure, provider URL validation, loopback proxy route/model/redirect behavior, localhost Origin/CSRF checks, MCP app-only metadata, graph observer transitions, bounded worker-result handoff, and bundled stdio MCP exchange. Fixtures use only synthetic local data. A fresh end-to-end Codex worker run remains a separate host-level check.
