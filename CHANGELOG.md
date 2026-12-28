# Changelog

## 0.7.52 — 2026-12-28

- Let independent campaigns advance while another planner starts slowly. Retry
  after a worker-capacity race instead of stopping the campaign, and keep a
  late planner visible until cancellation or settlement succeeds.
- Show the goal and newest work in long exploration graphs, with edges and
  asset anchors limited to visible nodes. Refresh active views quickly while
  reducing idle graph reads and avoiding repeated layout work on search.
- Give dashboard tasks clear planner, worker, pause, review, and stopped states;
  search includes the displayed state. Release completed worker diffs and
  terminal runtime resources, and prune old handled job metadata.
- Retry the first MCP connection when a daemon socket closes before
  authentication, so a stale descriptor cannot leave initialization unanswered.

## 0.7.48 — 2026-12-27

- Stop repeated high-effort planner turns when the graph has not changed and
  no independent worker assignment is ready. After one fresh-lens retry, keep
  the goal open in an evidence wait with an hourly hypothesis review.
- Wake the planner immediately when graph evidence changes. Persist the wait
  across daemon restarts, and show it separately from an active planner in the
  dashboard and Settings.

## 0.7.47 — 2026-12-27

- Accept a planner's simple graph ID forms (decimal number, decimal string, or
  # prefixed decimal string) while still checking that the ID exists before
  dispatch. Preserve the exact packet hash.
- Tell the planner the required parent ID format when a value cannot be
  normalized, so format retries can correct the field without exposing its
  contents.

## 0.7.46 — 2026-12-26

- Direct the planner to schedule from bounded graph context and delegate
  finite source searches to workers while slots are available.
- Treat a missing actor, grant, or consumer as one finite source-research
  question for a worker when an authorized source and falsifier can be named.
  Reserve hypothesis renewal for turns with no such bounded question.
- Check the bridge and package versions agree during the build, so the health
  endpoint cannot silently report an older runtime after an update.

## 0.7.43 — 2026-12-26

- Persist a bounded planner backlog and return its deferred ideas on the next
  turn with their unlock conditions. Clear stale ideas when the campaign brief
  changes.
- Parse bold Markdown worker memory labels correctly and recover malformed
  outcome, limit, and reopen capsules from existing stored reports without
  changing those reports.
- Direct the planner to resolve shared actor or permission blockers once and
  use other worker slots on different trust boundaries; prefer a permitted
  bounded lab when source supports a reachable sink.
- Snapshot bundled skills into the daemon's local state on startup so an
  in-flight daemon keeps its research tools after a plugin cache update.

## 0.7.41 — 2026-12-26

- Refill unused worker slots while other workers are still running. The planner
  keeps proposing independent finite assignments until the slots are filled or
  it states why no more ready work exists; dependent ideas remain in backlog.
- Replan when the task worker limit rises during an active campaign, without
  waiting for a worker to finish. A no-ready decision then waits for new worker
  evidence instead of polling the planner repeatedly.
- Preserve worker results that arrive during an in-flight planner turn and
  reconsider them after the short completion batch window.

## 0.7.40 — 2026-12-26

- Show the exact next planner time during a hypothesis cooldown and extend
  repeated empty-round backoff to one hour. The campaign remains active, while
  a new user direction can resume it without waiting for the cooldown.
- Direct source-only planner and worker turns to the relevant graph decisions,
  ledger entries, and linked notes. Preserve full-ledger review before target
  requests or test harnesses when workspace rules require it.
- Give each worker a small, exact snapshot of its graph parents and linked
  outcomes, even when those nodes have aged out of the planner's recent view.
  Omit verbose raw reports from that snapshot.

## 0.7.39 — 2026-12-26

- Accept substantive hypothesis-renewal pivots and give the planner the exact
  character limit when a packet field is too long. A 506-character pivot no
  longer exhausts format retries and stops the campaign.
- Keep renewing distinct hypotheses after three negative planning rounds.
  Back off repeated empty rounds from 10 seconds to at most five minutes to
  limit idle token use while the task stays active.

## 0.7.38 — 2026-12-26

- Carry pause signals through planner dispatch and Codex worker startup. A turn
  that has not begun is cancelled; Stop all also interrupts a turn that starts
  during the pause. Dispatch-only pause preserves turns already in progress.
- Report the current plugin version in Codex app-server handshakes.

## 0.7.37 — 2026-12-25

- Reconcile unfinished planner and worker jobs after a daemon restart even
  when dispatch was paused. Mark unknown worker outcomes clearly, stop their
  intents, and clear stale active-job counts without resuming research.
- Claim the daemon pipe before touching campaign state. A losing startup
  process can no longer interrupt work owned by an existing daemon.
- Collect completed worker results while dispatch is paused or in review.
  Late planner packets are noted but not applied. A quick resume also discards
  the old planner packet and starts a fresh plan when that job ends.

## 0.7.35 — 2026-12-25

- Give the planner three distinct hypothesis renewal lenses when no bounded
  assignment is ready. Persist the renewal count and require a concrete gate
  for `NO_AUTHORIZED_ROUTE` before asking for new authorization or source.
- Retry transient planner network, timeout, and rate-limit failures with
  10/20/40-second backoff. Authentication and other terminal failures stop.
- Remove a duplicated planner instruction paragraph from each campaign turn.
  The normal turn contains 315 fewer static prompt characters after the new
  packet contract is included; billed token savings have not been measured.
- Report the installed package version in both MCP servers and verify that
  Health matches the package manifest during the installation smoke check.

## 0.7.32 — 2026-12-05

- Add a task level Lean / Balanced / Detailed context selector to the MCP App.
  On the paused 133 node campaign, Lean sends 11,465 graph recap characters
  versus Balanced's 15,382, while retaining all 132 research node IDs.
- Compact graph edge notation so Balanced includes all 159 relevant edges
  within its existing edge budget; Lean includes 129. Older decisions use a
  very short index before any node ID is omitted.
- Show usage coverage and prompt characters alongside measured token totals.
  Keep a short accounting window after a Codex turn ends so late thread usage
  events are recorded. Historical jobs without telemetry remain unmeasured.
- Add distinct Pause dispatch and Pause all work controls, with the latter
  interrupting active planner and worker runs. Keep context edits paused while
  a campaign is dispatching so in-flight planner packets remain valid.
- Share a short lived Codex configuration preflight across concurrent native
  workers while verifying each child process's effective MCP settings.

## 0.7.31 — 2026-12-05

- Tighten old graph decision signatures so the planner retains all 132 nodes
  in the current AWS campaign within a 15,950-character context, lowering
  duplicate-research risk while keeping the reduced budget.

## 0.7.30 — 2026-12-05

- Push planner and worker prompts toward several distinct attacker-to-effect
  paths, decisive authority checks, and quick pivots after a falsifier, while
  keeping each assignment finite and within its authorized scope.
- Reduce the graph recap budget from 21,000 to 14,000 characters and the edge
  recap from 3,000 to 1,600; older decisions retain concise ID signatures.
  The live 127-node AWS campaign context is 15,998 characters after this change.
- Retry invalid planner graph lineage twice and mark terminal planner jobs
  handled, so a rejected packet cannot strand completed workers on resume.

## 0.7.28 — 2026-12-05

- Send the planner packet contract and worker handoff rules once as Codex
  developer instructions instead of repeating them in each assignment prompt.
  This removes 3,091 prompt characters per planner turn and 888 per worker turn
  with the current instructions, while keeping the same runtime requirements.
- Point planner and worker jobs to the 2.7 KB bundled specialist skill catalog
  instead of requiring them to read the 9 KB lead-chat orchestration skill.
  Jobs still read relevant specialist skills and the applicable workspace and
  program instructions before tests.

## 0.7.27 — 2026-12-05

- Compact older graph decisions before omitting nodes, preserving all 106 node
  IDs in the current source campaign while reducing graph context from 31,428
  characters in the earlier 103-node measurement to 23,432 characters.
- Put stable planner brief and packet instructions ahead of changing slot and
  graph context to improve the opportunity for input-prefix caching. Models and
  reasoning efforts remain user-selected.

## 0.7.26 — 2026-12-05

- Build each MCP App page independently so the Knowledge and graph HTML bundles
  contain every script required to initialize in Codex.

## 0.7.25 — 2026-12-05

- Package the dedicated Knowledge entrypoint with its updated bundled skill so
  the installed tool and instructions match. No campaign daemon restart.

## 0.7.24 — 2026-12-05

- Add a dedicated Knowledge MCP App entrypoint backed by a separate local
  server. The library can open and update while the campaign daemon keeps its
  in-memory planner and worker jobs. The main dashboard retains its Knowledge
  tab for the next daemon restart.

## 0.7.23 — 2026-12-05

- Add a shared, searchable research knowledge base with a dedicated MCP App tab,
  source references, evidence labels, deduplication, and superseding. Explicitly
  shareable lessons are retrieved in small relevant slices for any planner or
  worker; task graph hints are not silently shared across programs or providers.
- Cache worker-written outcome, limit, and reopen-condition capsules in the
  task graph. Render older graph nodes compactly, preserving IDs and lineage;
  the current AWS graph prompt shrank from 54,329 to 31,489 characters.
- Coalesce nearby worker completions into one planner turn while a long-running
  sibling cannot stall replanning. Record Codex token usage by planner and
  worker job and show measured campaign totals on the dashboard.

## 0.7.22 — 2026-12-05

- Let a persistent planner campaign manage the worker queue, ingest terminal
  worker summaries as unverified graph hints, and replan as slots open without
  a per-turn main-chat relay.
- Add start, pause, and status controls to the MCP App and central dashboard.
  Candidate proof pauses dispatch for human review; daemon restarts require
  explicit reconciliation before resuming lost in-memory jobs.

## 0.7.21 — 2026-12-05

- Show the unexpected field names when a planner intent violates the strict
  packet schema, so a format revision can retain its controls in the exact
  worker prompt. Values and raw proof remain out of the diagnostic.

## 0.7.20 — 2026-12-05

- Supply the planner with bounded graph lineage, including earlier intent
  questions, fact limits, and edges, instead of only the latest 24 node titles.
- Require each proposed follow-up to identify what changed since the specific
  prior intent; when the missing evidence is still unavailable, keep the
  campaign open without repeating the assignment.

## 0.7.19 — 2026-12-05

- Keep horizontal graph page spacing fixed as a research thought chain gains
  depth, so existing branch columns do not slide when a new level appears.

## 0.7.18 — 2026-12-05

- Give every planner recent graph anchors with IDs and require each new intent
  to name its prior parent nodes and explain the reasoning link.
- Validate those parents before dispatch and connect follow-up intents to the
  cited facts or intents, so new research forms a visible thought chain.

## 0.7.17 — 2026-12-05

- Paginated crowded research branches horizontally while keeping facts near
  their parent intents and preserving left-to-right causal edges.
- Live graph updates now reflow automatic nodes. Dragged nodes keep their
  positions, and the new Reflow graph control restores the computed layout.

## 0.7.16 — 2026-12-05

- Moved graph state, worker registry, planner dispatch, and dashboard preview
  into a persistent local daemon. MCP clients reconnect to the same daemon
  after chat or desktop restarts without losing running jobs.
- Added daemon health metadata and a reconnect test covering the dashboard.
  A daemon crash still requires reconciling any interrupted worker.

## 0.7.8 — 2026-12-05

- Show a specific access-program diagnostic when Codex blocks a cybersecurity
  research turn, so the user can choose Daybreak separately for planner and
  workers instead of seeing a generic provider failure.

## 0.7.7 — 2026-12-04

- The configured planner now returns a strict, hash-bound decision packet with
  finite worker assignments. The main chat checks scope and evidence, then the
  bridge records planner-origin graph intents and dispatches its exact prompts.
- Removed model-visible direct worker and parallel launch paths. Direct runs
  remain an explicit app Settings action; chat-driven worker dispatch requires
  the planner packet and current task version.
- Planner packet application checks live capacity and inherited scope, writes
  all graph intents in one transaction, and rejects malformed or stale packets.

## 0.7.6 — 2026-12-04

- Native OpenAI and external planner launches now receive the live saved worker
  limit, active count, and free slots from the runtime. Removed a fixed
  five-intent instruction that conflicted with larger configured limits.

## 0.7.5 — 2026-12-04

- Planner packets now include the saved worker limit and available slots. The
  main-chat relay fills free slots with justified independent intents as jobs
  finish, without inventing filler or parallelizing dependent steps.

## 0.7.4 — 2026-12-04

- Added a campaign relay rule: a negative bounded worker result returns to the
  planner for a new authorized boundary; one independently verified finding
  pauses dispatch and returns control to the main chat until the user resumes.
- Clarified that planner turns and worker assignments stay finite even when the
  research campaign continues, and that app restart does not resume it.

## 0.7.3 — 2026-12-04

- Graph, Findings, and Activity views now poll live task state while visible,
  updating changed content without a manual refresh and preserving graph layout.
- Removed the fixed eight-worker ceiling; the saved positive task limit controls
  concurrent dispatch. Rebuilt the local preview with a matching backend so
  the Settings save control works.
- Removed implicit wall-clock cancellation and the external provider's default
  model-request cap. Planner handoffs now require a finite completion condition;
  workers continue until they finish or an explicit stop condition applies.

## 0.7.2 — 2026-12-04

- Added a saved per-task parallel worker limit (default 3, range 1–8), a
  global cap of 8, and a one-planner-per-task guard.
- Added concurrent dispatch of distinct intents through native OpenAI or
  configured external Codex workers, with per-intent startup results.
- Added worker slot visibility and limit controls to Settings. Dispatch now
  rejects duplicate active intent launches during asynchronous startup.

## 0.7.1 — 2026-12-04

- Added explicit per-run reasoning effort for native OpenAI planners and workers,
  with model capability checks, job metadata, and a Settings selector.
- Kept planner and worker turns alive after recoverable app-server error events.
  A failed individual command now appears as a run caveat instead of marking
  a completed turn failed.

## 0.7.0 — 2026-12-04

- Added Findings and Activity views alongside exploration and asset coverage.
  Findings show the recorded claim and its ancestor path in the research graph;
  Activity shows recent task events in live views.
- Made the main chat the BreakMyDay coordinator for authorized pentest requests:
  it relays scoped work through a planner and workers and can give a digest on
  request. Completed job reports are available through a task-bound MCP tool
  and are labeled unverified until the evidence is checked.
- Improved the model Settings GUI with source and provider selectors for each
  intent, eligible defaults for new tasks, live run readiness, and clearer
  external API key guidance.
- Fixed graph tab changes during loading, empty exploration guidance, and stale
  interaction after a failed refresh.
- Added explicit risk annotations to all MCP tools and regression checks for
  the listed tool metadata.

The local worker harness, graph store, and packaged skills remain within the
desktop plugin. ChatGPT desktop host integration and public listing review
still require separate validation; see [PUBLISHING.md](PUBLISHING.md).
