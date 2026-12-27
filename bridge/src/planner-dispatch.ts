import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';
import type { ObservedWorkers } from './observed-workers.js';
import { parseExternalModelRef } from './models.js';
import { parsePlannerPacket } from './planner-packet.js';
import { type GraphStore, validateText } from './store.js';

type ReasoningEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra';
type Runtime = Pick<ObservedWorkers, 'status' | 'capacity' | 'launch' | 'launchOpenAI'>;

/** Applies a planner-authored packet without letting the relay rewrite worker assignments. */
export class PlannerDispatch {
  private readonly applied = new Map<string, Record<string, unknown>>();
  private readonly applying = new Set<string>();

  constructor(private readonly store: GraphStore, private readonly runtime: Runtime) {}

  inspect(taskId: string, jobId: string): Record<string, unknown> {
    const parsed = parsePlannerPacket(this.runtime.status(jobId), taskId);
    return { task_id: taskId, ...parsed, capacity: this.runtime.capacity(taskId) };
  }

  async apply(input: { task_id: string; job_id: string; expected_version: number;
    packet_sha256: string; worker_reasoning_effort?: ReasoningEffort;
    signal?: AbortSignal }): Promise<Record<string, unknown>> {
    const key = `${input.task_id}:${input.job_id}`;
    const earlier = this.applied.get(key);
    if (earlier) {
      if (earlier.packet_sha256 !== input.packet_sha256) throw new Error('planner packet hash changed');
      return { ...earlier, already_applied: true };
    }
    if (this.applying.has(key)) throw new Error('planner packet is already being applied');
    this.applying.add(key);
    try {
      const task = this.store.getTask(input.task_id);
      if (task.status !== 'open' || task.version !== input.expected_version) {
        throw new Error('task must be open at the expected version before planner dispatch');
      }
      if (input.signal?.aborted) throw new Error('campaign dispatch paused');
      const snapshot = this.runtime.status(input.job_id);
      const parsed = parsePlannerPacket(snapshot, input.task_id);
      if (parsed.packet_sha256 !== input.packet_sha256) throw new Error('planner packet hash changed');
      if (parsed.packet.decision !== 'NEXT_INTENTS' && parsed.packet.decision !== 'FRONTIER_SCOUTS') {
        throw new Error('planner decision requires lead review or a new authorized route; no worker dispatch');
      }
      const frontier = parsed.packet.decision === 'FRONTIER_SCOUTS';
      const intents = parsed.packet.decision === 'FRONTIER_SCOUTS'
        ? parsed.packet.scouts : parsed.packet.intents;
      const capacity = this.runtime.capacity(input.task_id);
      if (intents.length > Number(capacity.available_slots)) {
        throw new Error('planner packet exceeds current free worker slots; request a fresh planner decision');
      }
      const scope = validateText(String(snapshot.scope_summary ?? ''), 'planner scope', 3000);
      const workspace = String(snapshot.workspace_dir ?? '');
      if (!isAbsolute(workspace) || !existsSync(workspace)) throw new Error('planner workspace is missing');
      const external = parseExternalModelRef(String(task.worker_model)) !== null;
      if (external && input.worker_reasoning_effort) {
        throw new Error('reasoning effort is unavailable for the external worker model');
      }
      const graph = this.store.explorationGraph(input.task_id);
      const goal = (graph.nodes as Array<Record<string, unknown>>)
        .find(node => node.type === 'goal' && node.state === 'open');
      if (!goal) throw new Error('task has no open goal node');

      const provenance = `Planner job ${input.job_id}; packet SHA-256 ${parsed.packet_sha256}`;
      const graphIntents = intents.map(row => ({
        parent_node_ids: row.parent_node_ids,
        payload: {
          summary: row.summary, parent_node_ids: row.parent_node_ids,
          parent_reason: row.parent_reason, intent_phase: frontier ? 'frontier' : 'path',
          ...(frontier ? {
            attacker_outcome: 'attacker_outcome' in row ? row.attacker_outcome : undefined,
            trust_boundary_question: 'trust_boundary_question' in row ? row.trust_boundary_question : undefined,
            source_boundary: 'source_boundary' in row ? row.source_boundary : undefined,
          } : {
            attacker_objective: 'attacker_objective' in row ? row.attacker_objective : undefined,
            foothold: 'foothold' in row ? row.foothold : undefined,
            controlled_artifact: 'controlled_artifact' in row ? row.controlled_artifact : undefined,
            consumer: 'consumer' in row ? row.consumer : undefined,
            protected_effect: 'protected_effect' in row ? row.protected_effect : undefined,
          }),
          completion_criterion: row.completion_criterion, falsifier: row.falsifier,
          prior_difference: row.prior_difference,
          worker_assignment_sha256: createHash('sha256').update(row.worker_prompt).digest('hex'),
        },
      }));
      const nodes = this.store.addPlannerIntents({ task_id: input.task_id, goal_id: String(goal.id),
        intents: graphIntents, actor: 'BreakMyDay planner', provenance });
      const created = nodes.map((node, i) => ({ intent_id: String(node.id),
        summary: intents[i].summary,
        parent_node_ids: intents[i].parent_node_ids,
        worker_prompt: intents[i].worker_prompt }));

      const launched = await Promise.all(created.map(async row => {
        if (input.signal?.aborted) return { intent_id: row.intent_id, job_id: '', status: 'skipped' };
        try {
          const assignment = { task_id: input.task_id, intent_id: row.intent_id,
            role: 'worker' as const, prompt: row.worker_prompt, scope_summary: scope,
            workspace_dir: workspace, expected_version: input.expected_version,
            access_mode: 'approve_for_me' as const, signal: input.signal };
          const job = external
            ? await this.runtime.launch(assignment)
            : await this.runtime.launchOpenAI({ ...assignment,
              reasoning_effort: input.worker_reasoning_effort });
          return { intent_id: row.intent_id, job_id: String(job.job_id ?? ''),
            status: String(job.status ?? 'unknown'),
            prompt_chars: Number.isSafeInteger(job.prompt_chars) ? Number(job.prompt_chars) : undefined };
        } catch {
          return { intent_id: row.intent_id, job_id: '', status: 'failed' };
        }
      }));
      this.store.appendActivity({ task_id: input.task_id, kind: 'planner_packet_applied',
        summary: `Planner packet ${parsed.packet_sha256.slice(0, 16)} created ${created.length} intents and launched ${launched.filter(x => x.job_id).length} workers`,
        actor: 'BreakMyDay relay', provenance });
      const response = { task_id: input.task_id, planner_job_id: input.job_id,
        packet_sha256: parsed.packet_sha256,
        created_intents: created.map(({ worker_prompt: _prompt, ...row }) => row),
        launched, already_applied: false };
      this.applied.set(key, response);
      return response;
    } finally {
      this.applying.delete(key);
    }
  }
}
