# Planner and worker handoff

The main Codex chat establishes the authorized brief, models, and stop conditions. After `artex_start_campaign`, the persistent daemon manages the planner-worker exchange. The planner authors strict JSON decisions; the daemon validates them, creates graph intents, dispatches the exact bounded worker prompts with Approve for me, records terminal worker summaries as unverified hints, and asks the planner for the next decision when a slot opens. The lead chat can read progress without relaying each turn.

## Planner assignment

Supply the campaign with the exact task, authorized target and method, stop rules, workspace and ledger paths, attacker outcome, and current source or evidence limits. The runtime automatically gives each planner bounded graph lineage with goal, prior intent questions, facts, hints, and edge IDs, plus current worker capacity. The planner returns one of:

- `NEXT_INTENTS`: independent finite assignments for justified free slots, each with existing parent node IDs, a causal reason, attacker path, prior difference, completion criterion, falsifier, and exact worker prompt.
- `CANDIDATE_FOR_LEAD_REVIEW`: a precise observed claim, its limits, and the original evidence pointer. The daemon pauses new dispatch. The main chat must inspect proof before declaring a finding.
- `NO_AUTHORIZED_ROUTE`: a specific program stop, missing authority, or required source gate. A negative screen alone calls for fresh hypotheses from different authorized boundaries.

The daemon checks the packet schema, hash, task version, existing graph parents, available slots, and configured model before launch. A malformed or failed planner packet stops the campaign in an error state for review; the daemon does not rewrite assignments to make them pass. Dependent work waits for the predecessor's result. The planner may suggest a backlog but cannot invent filler to use capacity.

## Worker return

Each worker owns one intent and continues to its finite completion criterion unless a user, program, provider, cost, or safety stop applies. Its final report should state actions and counts, actor and target, observed effect, positive and negative controls, falsifier, original local evidence path and hash when available, cleanup, and limits. Keep raw response bodies, credentials, signed URLs, and unrelated personal data out of the summary. A worker cannot expand its own intent or launch another worker.

The daemon records a bounded worker report as an **unverified graph hint** linked to its intent and gives it to the next planner. This keeps the research thought chain visible while avoiding an automatic finding. A main-chat proof review reconciles material claims with original evidence and the target's ordinary attempt ledger. A verified finding requires demonstrated protected information access or forbidden state effect, not just a worker claim.

## Human controls

`artex_campaign_status`, the dashboard, graph, and activity show the queue. `artex_pause_campaign` stops future dispatch while existing bounded jobs continue; cancel them separately for an urgent stop. A candidate, actual source or authorization gate, or error pauses the queue. After a daemon crash, the saved campaign becomes `interrupted` and requires explicit reconciliation and resume. A user request to continue after a finding authorizes a new campaign start with a refreshed brief. Reading or summarizing progress never resumes work.

Manual `artex_planner_packet` and `artex_apply_planner_packet` remain available for a task that is **not** running an autonomous campaign. Use them only for an explicit manual relay workflow, not in parallel with daemon dispatch.
