---
name: artex-codex
description: Coordinate an authorized security investigation through BreakMyDay's persistent planner, Codex workers, and live graph. Use when the user requests BreakMyDay or a coordinated pentest.
---

# BreakMyDay research in Codex

The main Codex chat is the human-facing control point. It establishes the authorized brief, model preferences, approval boundary, and stop conditions; it reads progress and reviews candidate proof. Once started, **the persistent BreakMyDay planner campaign manages its own worker queue**. The daemon supplies bounded graph context, validates the planner's strict packet, creates its intents and edges, launches its exact worker prompts under Approve for me, ingests terminal worker summaries as **unverified hints**, and replans when capacity opens. The main chat does not relay every packet or worker result.

Open the `artex_dashboard` MCP App to show all tasks, live graphs, findings, activity, models, and campaign status. `artex_graph_preview` is a local fallback. The plugin runs a local daemon and Codex app-server processes; it does not start the old ARTEX installation. Its packaged research skills and tooling are described in [research skills](../README.md) and [tooling](references/tooling.md).

## Start a campaign

Read current workspace instructions, the active goal, the target's full attempt ledger and linked notes, and the live program brief before any target request. The brief and current user instructions control asset and method scope, stop, disclosure, safe harbor, and deletion rules. A graph node or imported historical state never authorizes work. Follow [research modes](references/research-modes.md) and [graph lifecycle](references/graph-lifecycle.md). If no permitted target path is established, use passive planning and keep task metadata paused.

Start from a customer-relevant attacker effect and the weakest plausible authority handoff. Describe actor, controlled artifact, receiving component, authority gained, proof threshold, controls, falsifier, and prior difference. Keep independent hypotheses distinct and inexpensive. Do not rerun a bounded parser or crowded endpoint family without a new condition.

1. Reuse the existing task when it represents this engagement. Otherwise create a paused task with `artex_create_task`. Set explicit eligible planner and worker models and separate Standard or Daybreak Blue access programs. `inherit` is not an exact dispatch model. Set the desired positive `max_parallel_workers` limit. Open the task with `artex_set_task_status` after scope is established.
2. Call `artex_start_campaign` once with the task ID, **specific authorized scope and stop rules**, existing absolute workspace path, planner brief, and any requested planner and worker reasoning efforts. The brief should name the attempt ledger and source/evidence paths, current goal, any passive-only restriction, and what constitutes a candidate requiring proof review. The Settings GUI exposes the same campaign controls. Every campaign run uses Approve for me. Full access remains an explicit app-only choice for a direct run.
3. Read `artex_campaign_status`, the dashboard, activity, and graph to answer progress requests or identify a review or input gate. Do not manually apply packets while the autonomous campaign is running. The planner chooses finite, checkable assignments and uses justified free slots; a slot is a ceiling, not a reason to invent work. Workers continue until their assigned completion criterion or an explicit stop condition, without a default wall-clock cutoff.
4. If the planner returns `CANDIDATE_FOR_LEAD_REVIEW`, the daemon stops new dispatch and records an original evidence pointer. Independently inspect the cited source or proof, apply the production-original inspection gate, and check customer effect and program rules before creating a confirmed finding. An unverified source lead remains a lead. After a verified finding, tell the user and leave dispatch paused until they direct further research.
5. If the campaign reports `needs_input`, read its exact missing source or authorization gate. A negative screen should lead to fresh attacker-outcome hypotheses from different boundaries, assets, principals, lifecycle states, or first-party CVE mechanisms. Keep the task open; do not mark the goal blocked merely because current leads failed. If new authorized material arrives, update the brief and explicitly resume. If the campaign reports `error` or `interrupted`, inspect jobs and graph state before explicitly resuming; a daemon crash can lose in-memory jobs.

New user directions change the campaign brief at the next explicit resume or after pausing and restarting it. `artex_pause_campaign` stops new dispatch but lets already running bounded workers finish. For an urgent stop, cancel active jobs as required and pause task metadata too. Approval decisions and Full access stay under direct user control. The campaign never submits a report, declares a finding, or redacts a production original on its own.

## Models and provider routing

Native OpenAI planner and worker models run in separate Codex app-server sessions with the saved access program selected on each turn. SOL 6 means `gpt-6-sol`; Luna 6 means `gpt-6-luna`. The planner and workers may use different models, programs, and reasoning efforts. Check `artex_openai_models` for exact eligibility and supported effort before starting. If the user says SOL 6 high for planner and Luna 6 max for workers, set those explicit models and pass `planner_effort=high`, `worker_effort=max` to `artex_start_campaign`. A saved model alone does not set effort. Daybreak is role-specific and does not change this main chat's program; `/daybreak` in Codex controls the chat itself.

An `api:<profile-id>/<model>` route sends the entire Codex reasoning and tool loop to that Responses-compatible provider through the local proxy. Configure and test the profile in the Settings GUI; API keys are encrypted for the current Windows user and must never be put in prompts, graph nodes, reports, or tool output. Generic external providers do not gain OpenAI Daybreak. A basic provider tool-loop test does not prove that every approval reviewer capability works. External routes do not accept native OpenAI reasoning-effort settings.

The task's worker model and access program are defaults. An intent may override them before launch. Model changes affect future dispatch only; they never expand authorization. If Codex rejects a requested model, program, effort, or access mode, keep the campaign in an error or input state and surface the exact role and failure. Do not silently substitute a model or program.

## Evidence and digest

The **Open BreakMyDay Knowledge library** tool opens a dedicated MCP App tab
for searching and curating lessons across tasks. The dashboard's **Knowledge**
tab and `artex_knowledge_search` tool also use this library when the campaign
daemon runs the current plugin version. A lesson carries source, applicability,
falsifier, and evidence level; it is a research hint, never current-task proof
or testing authorization. The harness retrieves only a few relevant lessons
for each planner and worker. Do not copy raw proof, credentials, customer data,
or a program's private brief into shared knowledge. Supersede stale entries.
Workers' outcome/limit/reopen capsules stay in their task graph by default and
are not promoted to the shared archive automatically. The dashboard's usage
figures count only jobs for which the Codex harness emitted token telemetry.

Worker summaries in the graph are **unverified hints**. Inspect original evidence before recording a confirmed fact or finding; a status badge, crash, CVE analogy, or model claim is insufficient. For a material production proof, save the smallest original in a gitignored evidence directory with capture time, actor, target, and SHA-256; let the user inspect it before redaction, overwrite, or deletion unless the live brief expressly orders earlier deletion. Synthetic owned-lab proof follows the local-lab exception in workspace instructions. Never put raw proof, credentials, tokens, signed URLs, or unrelated personal data in graph payloads or shareable files.

Maintain the target attempt ledger with observed effects, controls, negatives, limits, and prior differences when reconciling a candidate or giving a material digest. The graph does not replace it. On request, summarize verified effects, active intents, failed or exhausted paths, approvals awaiting action, model/provider choices, and the planner's next decision. A digest does not start or resume work.

The daemon and dashboard survive MCP and desktop reconnections. A daemon restart interrupts the autonomous campaign until an explicit resume so lost in-memory jobs cannot be silently duplicated. The plugin has no ARTEX Docker egress guard or automatic traffic recorder. It cannot promise a vulnerability or toggle Daybreak on the main chat.
