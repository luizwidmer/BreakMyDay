import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { parseExternalModelRef } from './models.js';
import { parsePlannerPacket } from './planner-packet.js';
import type { PlannerDispatch } from './planner-dispatch.js';
import type { GraphStore } from './store.js';
import { workerResult } from './worker-result.js';
import { workerMemory } from './worker-memory.js';

type Snapshot = Record<string, unknown>;
type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra';
type Runtime = {
  status(jobId: string): Snapshot;
  capacity(taskId: string): Snapshot;
  cancel(jobId: string): Snapshot;
  launch(input: { task_id: string; role: 'planner'; prompt: string; scope_summary: string;
    workspace_dir: string; expected_version: number; access_mode: 'approve_for_me';
    signal?: AbortSignal }): Promise<Snapshot>;
  launchOpenAI(input: { task_id: string; role: 'planner'; prompt: string; scope_summary: string;
    workspace_dir: string; expected_version: number; access_mode: 'approve_for_me';
    reasoning_effort?: Effort; signal?: AbortSignal }): Promise<Snapshot>;
};

/** The daemon relays validated planner decisions without requiring the lead chat on each turn. */
export class CampaignController {
  private timer: NodeJS.Timeout | undefined;
  private readonly activeTaskTicks = new Set<string>();
  private completionBatches = new Map<string, { first: number; last: number }>();
  private plannerRetries = new Map<string, { attempts: number; nextAt: number }>();
  private refillPending = new Set<string>();
  private plannedWorkerLimits = new Map<string, number>();
  private activeDispatches = new Map<string, AbortController>();
  private activePlannerStarts = new Map<string, AbortController>();
  private latePlannerCancellationPending = new Set<string>();
  constructor(private readonly store: GraphStore, private readonly workers: Runtime,
    private readonly dispatch: PlannerDispatch, private readonly now: () => number = Date.now) {}

  startPolling(): void {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick(); }, 2000);
    this.timer.unref();
  }
  close(): void { if (this.timer) clearInterval(this.timer); this.timer = undefined; }

  start(input: { task_id: string; scope_summary: string; planner_prompt: string;
    workspace_dir: string; planner_effort?: Effort; worker_effort?: Effort }): Record<string, unknown> {
    if (!isAbsolute(input.workspace_dir) || !existsSync(input.workspace_dir)) {
      throw new Error('campaign workspace must be an existing absolute directory');
    }
    const task = this.store.getTask(input.task_id);
    if (task.status !== 'open') throw new Error('open the task before starting its campaign');
    if (task.planner_model === 'inherit' || task.worker_model === 'inherit') {
      throw new Error('campaign needs explicit planner and worker models');
    }
    if (parseExternalModelRef(String(task.planner_model)) && input.planner_effort) {
      throw new Error('external planner does not support a Codex reasoning effort');
    }
    if (parseExternalModelRef(String(task.worker_model)) && input.worker_effort) {
      throw new Error('external worker does not support a Codex reasoning effort');
    }
    const previous = this.store.getCampaign(input.task_id);
    if (previous?.status === 'running') throw new Error('campaign is already running');
    if (previous?.status === 'interrupted') {
      // A restarted daemon cannot recover in-memory Codex processes. An explicit
      // resume acknowledges that those old jobs must not be applied a second time.
      for (const row of this.store.listCampaignJobs(input.task_id)) {
        this.store.markCampaignJobHandled(String(row.job_id));
        if (row.role === 'worker' && row.intent_id != null) {
          const intent = this.store.getNode(input.task_id, String(row.intent_id));
          if (intent.state === 'running') this.store.updateNode({ task_id: input.task_id,
            node_id: String(row.intent_id), expected_version: Number(intent.version), state: 'stopped',
            actor: 'BreakMyDay campaign', provenance: 'explicit resume after daemon restart' });
        }
      }
    }
    if (previous && previous.status !== 'running') {
      this.store.invalidatePendingCampaignPlanners(input.task_id, 'campaign resume');
    }
    const campaign = this.store.saveCampaign(input);
    this.completionBatches.delete(input.task_id);
    this.plannerRetries.delete(input.task_id);
    this.refillPending.delete(input.task_id);
    this.plannedWorkerLimits.delete(input.task_id);
    queueMicrotask(() => { void this.tick(); });
    return campaign;
  }

  pause(taskId: string, reason: string, stopRunning = false): Record<string, unknown> {
    const campaign = this.store.getCampaign(taskId);
    if (!campaign) throw new Error('campaign not found');
    this.completionBatches.delete(taskId);
    this.plannerRetries.delete(taskId);
    this.refillPending.delete(taskId);
    this.plannedWorkerLimits.delete(taskId);
    const paused = this.store.setCampaignState(taskId, 'paused', reason);
    this.activeDispatches.get(taskId)?.abort(stopRunning ? 'stop_all' : 'dispatch_only');
    this.activePlannerStarts.get(taskId)?.abort(stopRunning ? 'stop_all' : 'dispatch_only');
    this.store.invalidatePendingCampaignPlanners(taskId);
    if (!stopRunning) return { ...paused, interrupted_jobs: 0, interruption_failures: 0 };
    let interrupted = 0;
    let failures = 0;
    for (const row of this.store.listCampaignJobs(taskId)) {
      try {
        const jobId = String(row.job_id);
        const job = this.workers.status(jobId);
        if (['completed', 'failed', 'cancelled'].includes(String(job.status))) continue;
        const cancelled = this.workers.cancel(jobId);
        if (cancelled.status === 'cancelled') interrupted++;
      } catch { failures++; }
    }
    if (failures) {
      this.store.setCampaignState(taskId, 'paused',
        `${reason.slice(0, 700)} ${failures} job(s) could not be interrupted; inspect worker status.`);
    }
    return { ...this.store.getCampaign(taskId), interrupted_jobs: interrupted,
      interruption_failures: failures };
  }

  status(taskId: string): Record<string, unknown> {
    const campaign = this.store.getCampaign(taskId);
    if (!campaign) return { task_id: taskId, status: 'not_started' };
    const jobs = this.store.listCampaignJobs(taskId);
    const nextAt = campaign.status === 'running'
      ? Math.max(Number(campaign.next_planner_at_ms ?? 0), this.plannerRetries.get(taskId)?.nextAt ?? 0)
      : 0;
    return { ...campaign, active_planner_jobs: jobs.filter(row => row.role === 'planner').length,
      active_worker_jobs: jobs.filter(row => row.role === 'worker').length,
      planner_backlog: this.store.plannerBacklog(taskId),
      refill_pending: this.refillPending.has(taskId),
      waiting_for_evidence: campaign.status === 'running' &&
        Number(campaign.hypothesis_renewals) >= 2 && Number(campaign.next_planner_at_ms ?? 0) > this.now(),
      next_planner_at: nextAt && nextAt > this.now() ? new Date(nextAt).toISOString() : null,
      usage: this.store.campaignUsage(taskId) };
  }

  async tick(): Promise<void> {
    // A slow provider launch for one task must not block another task's worker
    // results or its next planner turn. The guard is per task so interval ticks
    // can continue servicing unrelated campaigns while one launch is pending.
    const runs: Promise<void>[] = [];
    for (const campaign of this.store.listRunningCampaigns()) {
      const taskId = String(campaign.task_id);
      if (this.activeTaskTicks.has(taskId)) continue;
      this.activeTaskTicks.add(taskId);
      runs.push((async () => {
        try { await this.tickCampaign(taskId); }
        catch (error) {
          const message = error instanceof Error ? error.message : 'unknown campaign error';
          if (this.store.getCampaign(taskId)?.status === 'running') {
            this.store.setCampaignState(taskId, 'error', `Planner queue stopped: ${message.slice(0, 900)}`);
          } else {
            this.store.appendActivity({ task_id: taskId, kind: 'campaign_tick_failed_after_pause',
              summary: `Paused campaign turn failed: ${message.slice(0, 500)}`,
              actor: 'BreakMyDay campaign', provenance: 'persistent planner loop' });
          }
        } finally { this.activeTaskTicks.delete(taskId); }
      })());
    }
    for (const campaign of this.store.listNonrunningCampaignsWithJobs()) {
      const taskId = String(campaign.task_id);
      if (this.activeTaskTicks.has(taskId)) continue;
      this.activeTaskTicks.add(taskId);
      runs.push(Promise.resolve().then(() => {
        try { this.settleNonrunningJobs(taskId); }
        catch (error) {
          const message = error instanceof Error ? error.message : 'unknown job settlement error';
          this.store.appendActivity({ task_id: taskId, kind: 'campaign_settlement_failed',
            summary: `Could not collect a completed job while dispatch is paused: ${message.slice(0, 500)}`,
            actor: 'BreakMyDay campaign', provenance: 'nonrunning job settlement' });
        } finally { this.activeTaskTicks.delete(taskId); }
      }));
    }
    await Promise.all(runs);
  }

  private settleNonrunningJobs(taskId: string): void {
    for (const row of this.store.listCampaignJobs(taskId)) {
      const jobId = String(row.job_id);
      let snapshot: Snapshot;
      try { snapshot = this.workers.status(jobId); }
      catch {
        if (this.store.markCampaignJobUnrecoverable(taskId, jobId,
          'Codex job missing during paused dispatch')) {
          const campaign = this.store.getCampaign(taskId)!;
          const notice = `Codex job ${jobId.slice(0, 80)} could not be recovered; outcome unknown. Inspect local artifacts. `;
          this.store.setCampaignState(taskId, String(campaign.status),
            notice + String(campaign.last_message ?? '').slice(0, 1200 - notice.length));
        }
        continue;
      }
      snapshot = this.retryLatePlannerCancellation(jobId, snapshot);
      const status = String(snapshot.status);
      if (!['completed', 'failed', 'cancelled'].includes(status)) continue;
      this.latePlannerCancellationPending.delete(jobId);
      this.store.recordCampaignUsage(jobId, snapshot.usage);
      if (row.role === 'worker') this.ingestWorker(taskId, snapshot);
      else this.store.appendActivity({ task_id: taskId, kind: 'campaign_planner_held',
        summary: `Planner job ${jobId} ended while dispatch was paused; its packet was not applied. Resume starts a fresh planner turn.`,
        actor: 'BreakMyDay campaign', provenance: 'nonrunning job settlement' });
      this.store.markCampaignJobHandled(jobId);
    }
  }

  private retryLatePlannerCancellation(jobId: string, snapshot: Snapshot): Snapshot {
    if (!this.latePlannerCancellationPending.has(jobId) ||
        ['completed', 'failed', 'cancelled'].includes(String(snapshot.status))) return snapshot;
    try { return this.workers.cancel(jobId); }
    catch { return snapshot; }
  }

  private ingestWorker(taskId: string, snapshot: Snapshot): void {
    const result = workerResult(snapshot, taskId);
    const intentId = String(result.intent_id ?? '');
    const report = typeof result.report === 'string' ? result.report
      : typeof result.error === 'string' ? result.error : 'Worker returned no safe summary.';
    const memory = workerMemory(report);
    const status = String(result.status);
    const node = this.store.addNode({ task_id: taskId, kind: 'hint', state: 'active',
      payload: { summary: `Worker ${intentId} ${status}: ${report.slice(0, 180)}`,
        report: report.slice(0, 3500), worker_job_id: String(result.job_id),
        memory_outcome: memory.outcome, memory_limit: memory.limit,
        memory_reopen: memory.reopen,
        report_sha256: createHash('sha256').update(report).digest('hex'),
        report_source: 'unverified Codex worker summary',
        next_decision: 'Planner must inspect evidence and choose a finite follow-up or lead review.' },
      origin: 'worker', actor: 'BreakMyDay campaign',
      provenance: `Codex worker job ${String(result.job_id)}` });
    if (intentId) this.store.addEdge({ task_id: taskId, src: intentId, dst: String(node.id), rel: 'yields',
      actor: 'BreakMyDay campaign', provenance: `Codex worker job ${String(result.job_id)}` });
    this.store.appendActivity({ task_id: taskId, kind: 'campaign_worker_result',
      summary: `Worker intent ${intentId} ${status}; unverified report in hint ${node.id}`,
      actor: 'BreakMyDay campaign', provenance: `Codex worker job ${String(result.job_id)}` });
  }

  private retryInvalidPlannerPacket(taskId: string, message: string): void {
    const retries = Number(this.store.getCampaign(taskId)?.format_retries ?? 0) + 1;
    if (retries > 2) throw new Error(message);
    this.store.setCampaignFormatRetries(taskId, retries);
    this.store.setCampaignState(taskId, 'running',
      `Planner packet retry ${retries}/2: ${message.slice(0, 650)}`);
  }

  private async processPlanner(taskId: string, snapshot: Snapshot): Promise<void> {
    let parsed: ReturnType<typeof parsePlannerPacket>;
    try { parsed = parsePlannerPacket(snapshot, taskId); }
    catch (error) {
      const message = error instanceof Error ? error.message : 'invalid planner packet';
      this.retryInvalidPlannerPacket(taskId, message);
      return;
    }
    if (parsed.packet.decision === 'CANDIDATE_FOR_LEAD_REVIEW') {
      this.refillPending.delete(taskId);
      this.store.setCampaignFormatRetries(taskId, 0);
      this.store.setCampaignState(taskId, 'review',
        `Candidate requires original-proof review: ${parsed.packet.candidate_summary.slice(0, 700)}. Evidence: ${parsed.packet.evidence_path.slice(0, 350)}`);
      return;
    }
    if (parsed.packet.decision === 'RENEW_HYPOTHESES') {
      this.refillPending.delete(taskId);
      this.store.setCampaignFormatRetries(taskId, 0);
      if (Number(this.workers.capacity(taskId).active_workers) > 0) {
        this.store.setCampaignState(taskId, 'running',
          `No further independent assignment is ready while workers run: ${parsed.packet.rationale.slice(0, 700)}`);
        this.store.appendActivity({ task_id: taskId, kind: 'campaign_waiting_for_workers',
          summary: `Planner will reconsider distinct paths after active workers finish: ${parsed.packet.rationale.slice(0, 700)}`,
          actor: 'BreakMyDay campaign', provenance: `Planner job ${String(snapshot.job_id)}` });
        return;
      }
      const campaign = this.store.getCampaign(taskId)!;
      const revision = this.store.graphRevision(taskId);
      const renewals = campaign.renewal_graph_revision === revision
        ? Number(campaign.hypothesis_renewals ?? 0) : 0;
      const count = renewals + 1;
      if (count >= 2) {
        this.store.setCampaignState(taskId, 'needs_input',
          `No bounded worker assignment after a fresh hypothesis turn. A new authorized source or scope decision is needed: ${parsed.packet.rationale.slice(0, 500)}. Proposed pivot: ${parsed.packet.pivot.slice(0, 260)}`);
        this.store.appendActivity({ task_id: taskId, kind: 'campaign_frontier_exhausted',
          summary: `Planner produced no worker assignment twice from the unchanged graph. ${parsed.packet.rationale.slice(0, 700)}`,
          actor: 'BreakMyDay campaign', provenance: `Planner job ${String(snapshot.job_id)}` });
        return;
      }
      const nextAt = this.now() + 10_000;
      const message = `No worker assigned. One fresh frontier planning turn at ${new Date(nextAt).toISOString()}; choose bounded FRONTIER_SCOUTS or state the exact missing source. Pivot: ${parsed.packet.pivot.slice(0, 260)}. Closed paths: ${parsed.packet.rationale.slice(0, 500)}`;
      this.store.setCampaignRenewal(taskId, count, revision, nextAt, message, false);
      return;
    }
    if (parsed.packet.decision === 'NO_AUTHORIZED_ROUTE') {
      this.refillPending.delete(taskId);
      this.store.setCampaignFormatRetries(taskId, 0);
      if (Number(this.workers.capacity(taskId).active_workers) > 0) {
        this.store.setCampaignState(taskId, 'running',
          `No further authorized assignment is ready while workers run: ${parsed.packet.rationale.slice(0, 700)}`);
        this.store.appendActivity({ task_id: taskId, kind: 'campaign_waiting_for_workers',
          summary: `Planner has no new independent route yet; waiting for active workers. ${parsed.packet.rationale.slice(0, 900)}`,
          actor: 'BreakMyDay campaign', provenance: `Planner job ${String(snapshot.job_id)}` });
        return;
      }
      this.store.setCampaignState(taskId, 'needs_input',
        `Planner needs a new authorized source or condition (${parsed.packet.gate}): ${parsed.packet.rationale.slice(0, 950)}`);
      return;
    }
    const task = this.store.getTask(taskId);
    const campaign = this.store.getCampaign(taskId)!;
    let applied: Record<string, unknown>;
    const dispatchAbort = new AbortController();
    this.activeDispatches.set(taskId, dispatchAbort);
    try {
      applied = await this.dispatch.apply({ task_id: taskId, job_id: String(snapshot.job_id),
        packet_sha256: parsed.packet_sha256, expected_version: Number(task.version),
        worker_reasoning_effort: campaign.worker_effort ? String(campaign.worker_effort) as Effort : undefined,
        signal: dispatchAbort.signal });
    } catch (error) {
      if (dispatchAbort.signal.aborted) {
        this.store.appendActivity({ task_id: taskId, kind: 'campaign_planner_stale',
          summary: `Planner job ${String(snapshot.job_id)} was discarded because dispatch paused`,
          actor: 'BreakMyDay campaign', provenance: 'persistent planner loop' });
        return;
      }
      const message = error instanceof Error ? error.message : 'planner dispatch failed';
      if (message === 'planner packet exceeds current free worker slots; request a fresh planner decision') {
        // Capacity can change after the planner saw its snapshot. Keep the
        // campaign running and request a new packet for the current free slots
        // rather than treating a valid old packet as a fatal planner error.
        this.refillPending.add(taskId);
        this.plannerRetries.set(taskId, { attempts: 0, nextAt: this.now() + 10_000 });
        this.store.setCampaignState(taskId, 'running',
          'Worker capacity changed during planning; requesting a fresh bounded packet in 10 seconds.');
        return;
      }
      if (/^(?:planner intent needs one to four distinct existing parents|planner intent parent must be a goal, intent, fact, or hint|follow-up intent must cite a prior fact, intent, or hint|node not found in task)$/.test(message)) {
        this.retryInvalidPlannerPacket(taskId, message);
        return;
      }
      throw error;
    } finally {
      if (this.activeDispatches.get(taskId) === dispatchAbort) this.activeDispatches.delete(taskId);
    }
    this.store.setCampaignFormatRetries(taskId, 0);
    const launched = applied.launched as Array<Record<string, unknown>>;
    const stillRunning = this.store.getCampaign(taskId)?.status === 'running';
    const stopAll = dispatchAbort.signal.aborted && dispatchAbort.signal.reason === 'stop_all';
    for (const row of launched) {
      const jobId = String(row.job_id ?? '');
      if (jobId) {
        this.store.trackCampaignJob({ task_id: taskId, job_id: jobId,
          role: 'worker', intent_id: String(row.intent_id),
          prompt_chars: Number.isSafeInteger(row.prompt_chars) ? Number(row.prompt_chars) : undefined });
        if ((stopAll || (!stillRunning && !dispatchAbort.signal.aborted))
          && !['completed', 'failed', 'cancelled'].includes(String(row.status))) {
          try { this.workers.cancel(jobId); }
          catch {
            this.store.appendActivity({ task_id: taskId, kind: 'campaign_cancel_failed',
              summary: `Worker job ${jobId} could not be interrupted after dispatch paused; inspect its status`,
              actor: 'BreakMyDay campaign', provenance: 'planner dispatch pause' });
          }
        }
      }
      else {
        const node = this.store.getNode(taskId, String(row.intent_id));
        this.store.updateNode({ task_id: taskId, node_id: String(row.intent_id),
          expected_version: Number(node.version), state: dispatchAbort.signal.aborted ? 'stopped' : 'blocked',
          actor: 'BreakMyDay campaign',
          provenance: dispatchAbort.signal.aborted ? 'dispatch paused before worker start' : 'worker launch failed' });
      }
    }
    if (dispatchAbort.signal.aborted) {
      this.store.appendActivity({ task_id: taskId, kind: 'campaign_planner_stale',
        summary: `Planner job ${String(snapshot.job_id)} stopped dispatch after pause`,
        actor: 'BreakMyDay campaign', provenance: 'planner dispatch pause' });
    } else if (!launched.some(row => row.job_id)) {
      this.refillPending.delete(taskId);
      this.store.setCampaignState(taskId, 'error', 'Planner assignments were valid, but no worker launched.');
    } else {
      this.store.setCampaignHypothesisRenewals(taskId, 0);
      this.store.setCampaignBacklog(taskId, parsed.packet.backlog ?? []);
      const capacity = this.workers.capacity(taskId);
      const allLaunched = launched.every(row => row.job_id);
      const free = Number(capacity.available_slots);
      if (allLaunched && free > 0 && !parsed.packet.unfilled_slots_reason) {
        this.refillPending.add(taskId);
        this.store.setCampaignState(taskId, 'running',
          `${free} worker slot(s) free; planner is checking for independent ready assignments.`);
      } else {
        this.refillPending.delete(taskId);
        if (free > 0 && parsed.packet.unfilled_slots_reason) {
          this.store.setCampaignState(taskId, 'running',
            `${free} worker slot(s) free; no further independent assignment is ready: ${parsed.packet.unfilled_slots_reason.slice(0, 650)}`);
        }
      }
    }
  }

  private async tickCampaign(taskId: string): Promise<void> {
    const task = this.store.getTask(taskId);
    if (task.status !== 'open') {
      this.store.setCampaignState(taskId, 'paused', `Task is ${String(task.status)}; dispatch is paused.`);
      return;
    }
    let workerFinished = false;
    let plannerFinished = false;
    for (const row of this.store.listCampaignJobs(taskId)) {
      const jobId = String(row.job_id);
      const snapshot = this.retryLatePlannerCancellation(jobId, this.workers.status(jobId));
      const status = String(snapshot.status);
      if (!['completed', 'failed', 'cancelled'].includes(status)) {
        if (this.latePlannerCancellationPending.has(jobId)) {
          const message = `Late planner job ${jobId.slice(0, 80)} could not be interrupted yet; retrying cancellation before new dispatch.`;
          if (this.store.getCampaign(taskId)?.last_message !== message) {
            this.store.setCampaignState(taskId, 'running', message);
          }
          return;
        }
        continue;
      }
      this.latePlannerCancellationPending.delete(jobId);
      this.store.recordCampaignUsage(jobId, snapshot.usage);
      if (row.role === 'worker') {
        this.ingestWorker(taskId, snapshot);
        workerFinished = true;
        this.store.markCampaignJobHandled(jobId);
      } else {
        plannerFinished = true;
        try {
          if (row.task_version !== this.store.getTask(taskId).version) {
            this.plannerRetries.delete(taskId);
            this.store.appendActivity({ task_id: taskId, kind: 'campaign_planner_stale',
              summary: `Planner job ${jobId} was discarded because task settings changed or dispatch paused`,
              actor: 'BreakMyDay campaign', provenance: 'persistent planner loop' });
          } else if (status !== 'completed') {
            const error = String(snapshot.error ?? '');
            const transient = status === 'failed' && [
              'Codex provider request timed out', 'Codex provider network connection failed',
              'Provider rate limit reached',
            ].includes(error);
            const attempts = Number(this.plannerRetries.get(taskId)?.attempts ?? 0) + 1;
            if (transient && attempts <= 3) {
              const delay = 10_000 * (2 ** (attempts - 1));
              this.plannerRetries.set(taskId, { attempts, nextAt: this.now() + delay });
              this.store.setCampaignState(taskId, 'running',
                `Planner ${error.toLowerCase()}; retry ${attempts}/3 in ${delay / 1000}s.`);
            } else {
              this.plannerRetries.delete(taskId);
              this.store.setCampaignState(taskId, 'error',
                `Planner job ${jobId} ${status}; inspect its job status.`);
            }
          } else {
            this.plannerRetries.delete(taskId);
            await this.processPlanner(taskId, snapshot);
          }
        } finally {
          // A rejected planner packet has no worker result to preserve. Do not
          // replay it on resume and strand completed workers behind the error.
          this.store.markCampaignJobHandled(jobId);
        }
      }
      if (this.store.getCampaign(taskId)?.status !== 'running') return;
    }
    if (workerFinished) {
      const now = this.now();
      const batch = this.completionBatches.get(taskId);
      this.completionBatches.set(taskId, { first: batch?.first ?? now, last: now });
    }
    const pending = this.store.listCampaignJobs(taskId);
    if (pending.some(row => row.role === 'planner')) return;
    const capacity = this.workers.capacity(taskId);
    if (Number(capacity.available_slots) < 1) return;
    // Coalesce near-simultaneous worker completions into one high-effort planner
    // turn. A long-running sibling cannot hold the queue indefinitely.
    if (plannerFinished) return;
    const activeWorkers = pending.some(row => row.role === 'worker');
    if (activeWorkers) {
      const batch = this.completionBatches.get(taskId);
      const limitRaised = Number(capacity.max_parallel_workers) >
        (this.plannedWorkerLimits.get(taskId) ?? Number(capacity.max_parallel_workers));
      if (!batch && !this.refillPending.has(taskId) && !limitRaised) return;
      const now = this.now();
      if (batch && now - batch.last < 10_000 && now - batch.first < 30_000) return;
    }
    if (this.now() < Number(this.plannerRetries.get(taskId)?.nextAt ?? 0)) return;
    this.completionBatches.delete(taskId);
    let campaign = this.store.getCampaign(taskId)!;
    const persistedNextAt = Number(campaign.next_planner_at_ms ?? 0);
    if (persistedNextAt > 0) {
      const changed = String(campaign.renewal_graph_revision ?? '') !== this.store.graphRevision(taskId);
      if (!changed && this.now() < persistedNextAt) return;
      this.store.clearCampaignRenewalGate(taskId, changed);
      campaign = this.store.getCampaign(taskId)!;
    }
    const formatFeedback = Number(campaign.format_retries) > 0
      ? `\n${String(campaign.last_message)}. Correct the packet schema or graph lineage and return strict JSON.` : '';
    const renewalLenses = [
      'Compare low-privilege actors, tenants, and delegated authority at different consumers.',
      'Compare create/update, request/queued work, revocation/retained capability, and cache-key states.',
      'Map a different documented failure mechanism to an authorized feature and define a source-review falsifier.',
    ];
    const renewals = Number(campaign.hypothesis_renewals ?? 0);
    const renewalFeedback = renewals > 0
      ? `\n\n${String(campaign.last_message)}. New lens: ${renewalLenses[(renewals - 1) % renewalLenses.length]}` : '';
    const backlog = this.store.plannerBacklog(taskId);
    const backlogFeedback = backlog.length
      ? `\n\nDeferred planner ideas (unverified, not authorization): ${JSON.stringify(backlog)}. Reopen one only if new graph evidence makes it finite and ready; otherwise generate a distinct path.` : '';
    const refillFeedback = activeWorkers
      ? `\n\nParallel refill: ${capacity.active_workers} worker(s) are already running and ${capacity.available_slots} slot(s) are free. Find independent finite assignments or bounded FRONTIER_SCOUTS that can start now, without waiting for those results. If none are ready, return RENEW_HYPOTHESES and explain the dependency.` : '';
    // Stable planner rules and packet format already live in developer
    // instructions. Keep recurring user turns to the brief and new feedback.
    const prompt = `${String(campaign.planner_prompt)}${formatFeedback}${renewalFeedback}${backlogFeedback}${refillFeedback}`;
    const startupAbort = new AbortController();
    this.activePlannerStarts.set(taskId, startupAbort);
    const launch = { task_id: taskId, role: 'planner' as const, prompt,
      scope_summary: String(campaign.scope_summary), workspace_dir: String(campaign.workspace_dir),
      expected_version: Number(task.version), access_mode: 'approve_for_me' as const,
      signal: startupAbort.signal };
    let snapshot: Snapshot;
    try {
      snapshot = parseExternalModelRef(String(task.planner_model))
        ? await this.workers.launch(launch)
        : await this.workers.launchOpenAI({ ...launch,
          reasoning_effort: campaign.planner_effort ? String(campaign.planner_effort) as Effort : undefined });
    } catch (error) {
      if (!startupAbort.signal.aborted) throw error;
      this.store.appendActivity({ task_id: taskId, kind: 'campaign_planner_stale',
        summary: 'Planner startup was discarded after dispatch paused',
        actor: 'BreakMyDay campaign', provenance: 'planner startup pause' });
      return;
    } finally {
      if (this.activePlannerStarts.get(taskId) === startupAbort) this.activePlannerStarts.delete(taskId);
    }
    const jobId = String(snapshot.job_id ?? '');
    if (startupAbort.signal.aborted || this.store.getCampaign(taskId)?.status !== 'running' ||
        this.store.getTask(taskId).version !== task.version) {
      if (jobId) {
        this.store.trackCampaignJob({ task_id: taskId, job_id: jobId, role: 'planner',
          prompt_chars: Number.isSafeInteger(snapshot.prompt_chars) ? Number(snapshot.prompt_chars) : undefined });
        let settled = ['completed', 'failed', 'cancelled'].includes(String(snapshot.status));
        if (!['completed', 'failed', 'cancelled'].includes(String(snapshot.status))) {
          try {
            const cancelled = this.workers.cancel(jobId);
            settled = ['completed', 'failed', 'cancelled'].includes(String(cancelled.status));
          }
          catch {
            this.store.appendActivity({ task_id: taskId, kind: 'campaign_cancel_failed',
              summary: `Late planner job ${jobId} could not be interrupted after dispatch paused; inspect its status`,
              actor: 'BreakMyDay campaign', provenance: 'planner startup pause' });
          }
        }
        this.store.recordCampaignUsage(jobId, snapshot.usage);
        if (settled) this.store.markCampaignJobHandled(jobId);
        else {
          this.latePlannerCancellationPending.add(jobId);
          if (this.store.getCampaign(taskId)?.status === 'running') {
            this.store.setCampaignState(taskId, 'running',
              `Late planner job ${jobId.slice(0, 80)} could not be interrupted yet; retrying cancellation before new dispatch.`);
          }
        }
      }
      this.store.appendActivity({ task_id: taskId, kind: 'campaign_planner_stale',
        summary: `Planner job ${jobId || 'without an ID'} was discarded after dispatch paused or task settings changed`,
        actor: 'BreakMyDay campaign', provenance: 'planner startup pause' });
      return;
    }
    if (!jobId) throw new Error('planner launch returned no job ID');
    this.store.trackCampaignJob({ task_id: taskId, job_id: jobId, role: 'planner',
      task_version: Number(task.version),
      prompt_chars: Number.isSafeInteger(snapshot.prompt_chars) ? Number(snapshot.prompt_chars) : undefined });
    this.plannedWorkerLimits.set(taskId, Number(capacity.max_parallel_workers));
    this.store.appendActivity({ task_id: taskId, kind: 'campaign_planner_started',
      summary: `Planner job ${jobId} is managing available worker slots`,
      actor: 'BreakMyDay campaign', provenance: 'persistent planner loop' });
  }
}
