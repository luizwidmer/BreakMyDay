import type { ExternalWorkerManager } from './codex-app-server.js';
import type { GraphStore } from './store.js';

type Snapshot = Record<string, unknown>;
type Launch = Parameters<ExternalWorkerManager['launch']>[0];
type OpenAILaunch = Parameters<ExternalWorkerManager['launchOpenAI']>[0];

/** Mirrors bounded Codex job transitions into the persistent ARTEX graph. */
export class ObservedWorkers {
  private seen = new Map<string, string>();
  private timers = new Map<string, NodeJS.Timeout>();
  constructor(private readonly store: GraphStore, private readonly runtime: ExternalWorkerManager) {}

  available(): boolean { return this.runtime.available(); }
  listOpenAIModels(): Promise<Snapshot> { return this.runtime.listOpenAIModels(); }
  capacity(taskId: string): Snapshot { return this.runtime.capacity(taskId); }

  private observe(snapshot: Snapshot): Snapshot {
    const jobId = String(snapshot.job_id ?? '');
    const taskId = typeof snapshot.task_id === 'string' ? snapshot.task_id : undefined;
    const status = String(snapshot.status ?? '');
    if (jobId && taskId) {
      if (['completed', 'failed', 'cancelled'].includes(status)) {
        const timer = this.timers.get(jobId);
        if (timer) clearInterval(timer);
        this.timers.delete(jobId);
      } else if (!this.timers.has(jobId)) {
        const timer = setInterval(() => {
          try { this.observe(this.runtime.status(jobId)); }
          catch {
            clearInterval(timer);
            this.timers.delete(jobId);
          }
        }, 1000);
        timer.unref();
        this.timers.set(jobId, timer);
      }
    }
    if (!jobId || !taskId || this.seen.get(jobId) === status) return snapshot;
    const role = snapshot.role === 'planner' ? 'planner' : 'worker';
    const model = String(snapshot.actual_model ?? snapshot.requested_model ?? 'unknown').slice(0, 160);
    const provider = String(snapshot.profile_id ?? 'unknown').slice(0, 32);
    const access = String(snapshot.access_mode ?? 'approve_for_me').slice(0, 40);
    const safeModel = /\b(?:sk-|Bearer\s)/i.test(model) ? '[redacted]' : model;
    const openai = snapshot.provider_kind === 'openai';
    const program = String(snapshot.requested_access_program ?? 'standard').slice(0, 32);
    const effort = String(snapshot.requested_reasoning_effort ?? 'model default').slice(0, 30);
    this.store.appendActivity({ task_id: taskId,
      kind: openai ? 'openai_codex_worker' : 'external_codex_worker',
      summary: `Codex ${role} job ${jobId} ${status}; model ${safeModel}; provider ${provider}; access ${access}${openai ? `; OpenAI program ${program} requested; effort ${effort} requested` : ''}`,
      actor: 'artex-runtime', provenance: 'Codex app-server transition' });
    this.seen.set(jobId, status);
    const intentId = typeof snapshot.intent_id === 'string' ? snapshot.intent_id : undefined;
    if (intentId) {
      const node = this.store.getNode(taskId, intentId);
      if (node.kind === 'intent') {
        const current = String(node.state);
        const next = status === 'running' && ['open', 'active'].includes(current) ? 'running'
          : status === 'completed' && ['open', 'active', 'running'].includes(current) ? 'done'
          : status === 'failed' && ['open', 'active', 'running'].includes(current) ? 'blocked'
          : status === 'cancelled' && ['open', 'active', 'running'].includes(current) ? 'stopped' : null;
        if (next) {
          try {
            this.store.updateNode({ task_id: taskId, node_id: intentId,
              expected_version: Number(node.version), state: next,
              actor: 'artex-runtime', provenance: `Codex job ${jobId} ${status}` });
          } catch (error) {
            if (!(error instanceof Error) || !/node version conflict/.test(error.message)) throw error;
          }
        }
      }
    }
    return snapshot;
  }

  async launch(input: Launch): Promise<Snapshot> {
    return this.observe(await this.runtime.launch(input));
  }
  async launchOpenAI(input: OpenAILaunch): Promise<Snapshot> {
    return this.observe(await this.runtime.launchOpenAI(input));
  }
  status(jobId: string): Snapshot { return this.observe(this.runtime.status(jobId)); }
  listJobs(taskId: string): { jobs: Snapshot[] } {
    const result = this.runtime.listJobs(taskId) as { jobs: Snapshot[] };
    return { jobs: result.jobs.map(job => this.observe(job)) };
  }
  cancel(jobId: string): Snapshot { return this.observe(this.runtime.cancel(jobId)); }
  decideApproval(jobId: string, approvalId: string, decision: 'accept' | 'decline'): Snapshot {
    return this.observe(this.runtime.decideApproval(jobId, approvalId, decision));
  }
  testProvider(profileId: string): Promise<Snapshot> { return this.runtime.testProvider(profileId); }
}
