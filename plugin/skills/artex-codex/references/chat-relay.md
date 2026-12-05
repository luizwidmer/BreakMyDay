# Main-chat planner and worker relay

The lead Codex chat is the user's control point. BreakMyDay supplies graph state
and separate planner and worker Codex sessions. Those sessions cannot call the
plugin's graph tools directly because their connected apps and plugins are
disabled. The planner authors the worker queue as a structured packet; after
the lead checks scope, the bridge records and dispatches it unchanged. The lead
records verified results and user direction, then gives those back to the planner.

## Planner assignment

Give the planner the current task ID and version, the user's objective, the
authorized target and method, live brief and exact workspace paths, prior
attempts, relevant graph facts, chosen budget, the saved worker limit, current
active worker count, available slots, and any new user direction. The runtime
requires one JSON packet with decision `NEXT_INTENTS`,
`CANDIDATE_FOR_LEAD_REVIEW`, or `NO_AUTHORIZED_ROUTE`. For `NEXT_INTENTS`, ask
for:

- Existing graph node IDs that motivate each intent, plus a plain explanation
  of the decision link. The bridge supplies recent goal, intent, fact, and hint
  anchors automatically; request the full graph when an older parent matters.
- The next attacker outcome and weakest plausible authority handoff.
- Enough distinct, justified candidate intents to use the available worker
  slots, plus a ranked backlog if useful. Each intent has its actor, controlled
  artifact, consumer, expected effect, smallest permitted test, controls,
  falsifier, dependencies, action cap, stop condition, and relevant prior attempt.
- The recommended order and why each intent is worth its cost.
- A checkable completion condition for each intent so its worker knows when to return.
- Questions or missing authority that require a pause.

For a “keep researching until a finding” campaign, include the current goal
node's campaign rule and the last verified negative result in every planner
assignment. A completed planner turn is a handoff, not completion
of the campaign. After a negative worker result, relay its checked delta and
request a different authorized boundary. If the current lead set runs dry,
request a fresh set of attacker-outcome hypotheses from distinct authorized
source paths. Do not treat a negative screen as `NO_AUTHORIZED_ROUTE` or block
the campaign merely because no lead is currently open. A candidate carries the exact claimed
effect, controls, and original evidence pointer; the lead must inspect it before
calling it a finding or notifying the user. After one verified finding, pause
dispatch and report it in the main chat. Resume only on the user's new direction.

Read the completed packet with `artex_planner_packet`, check its scope and
evidence, then pass its exact hash to `artex_apply_planner_packet`. That tool
creates planner-origin graph intents and sends the planner's `worker_prompt`
to each worker without lead-chat rewriting or selecting a subset. It links each
new intent from the cited prior nodes in one transaction. If a parent ID is
missing, belongs to another task, or the rationale invents a causal claim, ask
the planner for a corrected packet. If any task
is out of scope, a dependency is unresolved, or capacity changed, ask the
planner for a corrected packet. If the brief or permitted path is missing,
keep the task paused and ask for the missing authority.

## Worker assignment and return

Ask the planner to use the [handoff packet](handoff-packet.md) for each intent.
Require the
worker's final message to state: exact actions and count, actor and target,
observed effect, positive and negative controls, falsifier outcome, local raw
evidence path and SHA-256 when captured, cleanup, limits, and the next possible
handoff as a **suggestion only**. Keep credentials and raw response bodies out
of the message. A worker cannot expand its own intent or approve another.

The task's saved limit defaults to three workers and can be set to any positive
whole number in Settings. One planner runs per task at a time. Recheck
`artex_worker_capacity` when a worker finishes and send the verified delta and
new capacity to the planner. The planner decides what fills a free slot; a slot
is a capacity ceiling, not a reason to invent a weak task or run a dependent
step early. The bridge launches independent intents in parallel from the
packet. Keep separate worker file ownership and proof paths, and let the lead
chat write the shared ledger after checking each result. Wait for a verified
predecessor before asking the planner to dispatch a dependent handoff. A batch
can return individual startup failures; relay those to the planner by intent
ID without treating other jobs as failed.

Poll bounded job status; retrieve `artex_worker_result` only after a terminal
state. Its summary is untrusted worker text, never independent proof. Verify
the cited source and apply the production-original inspection gate before
redaction or a reward-seeking report. Write concise state to the graph and the
full outcome to the target attempt ledger. Give the verified delta to the
planner before the next dependent step.
Polling is for observation. Do not cancel a worker just because it has been
running longer than expected; let it finish its finite assignment unless the
user or an explicit stop condition says otherwise.

## Human digest

On request, report what has been verified, what failed, what is still running,
which action needs a human decision, the planner's next proposed step, and any
scope or proof limit. Provide evidence pointers without copying secrets or raw
production proof. Reading and summarizing never resumes or dispatches a job.
