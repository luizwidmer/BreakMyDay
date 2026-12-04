# Main-chat planner and worker relay

The lead Codex chat is the user's control point. BreakMyDay supplies graph state
and separate planner and worker Codex sessions. Those sessions cannot call the
plugin's graph tools directly because their connected apps and plugins are
disabled; the lead chat relays accepted directions and records verified results.

## Planner assignment

Give the planner the current task ID and version, the user's objective, the
authorized target and method, live brief and exact workspace paths, prior
attempts, relevant graph facts, chosen budget, the saved worker limit, current
active worker count, available slots, and any new user direction. Ask
for a compact response with:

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
packet. Ask the planner to return `NEXT_INTENTS`, `CANDIDATE_FOR_LEAD_REVIEW`,
or `NO_AUTHORIZED_ROUTE`. A completed planner turn is a handoff, not completion
of the campaign. After a negative worker result, relay its checked delta and
request a different authorized boundary. A candidate carries the exact claimed
effect, controls, and original evidence pointer; the lead must inspect it before
calling it a finding or notifying the user. After one verified finding, pause
dispatch and report it in the main chat. Resume only on the user's new direction.

This is a proposal. The lead checks scope and evidence before graph write-back
or dispatch. If the brief or permitted path is missing, keep the task paused;
the lead may review local material and ask for the missing authority before a
planner job starts.

## Worker assignment and return

Use the [handoff packet](handoff-packet.md) for one approved intent. Require the
worker's final message to state: exact actions and count, actor and target,
observed effect, positive and negative controls, falsifier outcome, local raw
evidence path and SHA-256 when captured, cleanup, limits, and the next possible
handoff as a **suggestion only**. Keep credentials and raw response bodies out
of the message. A worker cannot expand its own intent or approve another.

For independent intents, check `artex_worker_capacity` and call
`artex_launch_workers_parallel` with one specific prompt per intent. The task's
saved limit defaults to three workers and can be set to any positive whole
number in Settings. One planner runs per task at a time.
Recheck capacity when a worker finishes and fill a free slot from a verified,
independent backlog or the next planner decision. A slot is a capacity ceiling,
not a reason to invent a weak task or run a dependent step early.
Separate worker file ownership and proof paths, and let the lead chat write the
shared ledger after checking each result. Wait for a verified predecessor
before dispatching a dependent handoff. A full batch can return individual
startup failures; record and resolve those by intent ID without treating other
jobs as failed.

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
