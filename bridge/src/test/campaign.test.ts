import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { CampaignController } from '../campaign.js';
import { PlannerDispatch } from '../planner-dispatch.js';
import { plannerGraphContext } from '../planner-packet.js';
import { GraphStore } from '../store.js';

const intent = {
  summary: 'Trace one synthetic authority handoff', parent_node_ids: ['2'],
  parent_reason: 'The graph goal asks for one bounded synthetic authority handoff.',
  attacker_objective: 'Change a protected synthetic record without authority',
  foothold: 'A restricted author of a local fixture file',
  controlled_artifact: 'A synthetic metadata file in the local fixture',
  consumer: 'A privileged local fixture reader',
  protected_effect: 'A forbidden synthetic record update',
  completion_criterion: 'Trace one input to write path and return a finite verdict',
  falsifier: 'The reader binds the record update to the trusted actor',
  prior_difference: 'The graph has no prior intent for this synthetic fixture',
  worker_prompt: 'Inspect only the local synthetic fixture and return one bounded source verdict.',
};

test('daemon campaign dispatches planner packet, ingests worker hint, replans, and pauses for review', async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-campaign-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  try {
    const meta = { actor: 'test', provenance: 'synthetic campaign fixture' };
    const task = store.createTask({ name: 'Synthetic campaign', description: 'Only a local synthetic fixture',
      goal: 'Prove or reject a synthetic authority handoff', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic test',
      expected_version: Number(task.version), ...meta });
    const jobs = new Map<string, Record<string, unknown>>();
    const launches: Array<Record<string, unknown>> = [];
    const runtime = {
      status: (jobId: string) => { const job = jobs.get(jobId); if (!job) throw new Error('job not found'); return job; },
      cancel: (jobId: string) => { const job = jobs.get(jobId)!; job.status = 'cancelled'; return job; },
      capacity: () => { const active = [...jobs.values()].filter(job => job.role === 'worker'
        && !['completed','failed','cancelled'].includes(String(job.status))).length;
        return { max_parallel_workers: 3, active_workers: active, available_slots: 3 - active }; },
      launch: async () => { throw new Error('external route not expected'); },
      launchOpenAI: async (input: Record<string, unknown>) => {
        launches.push(input);
        const role = String(input.role);
        const jobId = `${role}-${launches.length}`;
        const job = { ...input, job_id: jobId, status: 'running', task_id: taskId, role,
          scope_summary: input.scope_summary, workspace_dir: input.workspace_dir };
        jobs.set(jobId, job);
        return job;
      },
    };
    const dispatch = new PlannerDispatch(store, runtime as unknown as ConstructorParameters<typeof PlannerDispatch>[1]);
    const controller = new CampaignController(store, runtime, dispatch);
    controller.start({ task_id: taskId, workspace_dir: dir,
      scope_summary: 'Synthetic local fixture only; no target request or public network.',
      planner_prompt: 'Find the smallest synthetic authority handoff.',
      planner_effort: 'high', worker_effort: 'max' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(launches.length, 1);
    assert.equal(launches[0].reasoning_effort, 'high');
    const planner1 = jobs.get('planner-1')!;
    planner1.status = 'completed';
    planner1.final_summary = JSON.stringify({ decision: 'NEXT_INTENTS',
      rationale: 'The local synthetic fixture supplies one bounded authority handoff.',
      intents: [intent] });
    await controller.tick();
    assert.equal(launches.length, 2);
    assert.equal(launches[1].prompt, intent.worker_prompt);
    assert.equal(launches[1].reasoning_effort, 'max');
    assert.equal(launches[1].access_mode, 'approve_for_me');
    const worker = jobs.get('worker-2')!;
    worker.status = 'completed';
    worker.final_summary = 'Synthetic fixture reader rejects the forbidden update; no protected state changed.';
    await controller.tick();
    assert.equal(launches.length, 3);
    const graph = store.plannerAnchors(taskId);
    const context = plannerGraphContext(graph);
    assert.match(context, /unverified_worker_report/);
    assert.match(context, /no protected state changed/);
    const nodes = (store.explorationGraph(taskId).nodes as Array<Record<string, unknown>>);
    const hint = nodes.find(node => node.type === 'hint');
    assert.ok(hint);
    assert.equal(controller.status(taskId).status, 'running');
    const planner2 = jobs.get('planner-3')!;
    planner2.status = 'completed';
    planner2.final_summary = JSON.stringify({ decision: 'CANDIDATE_FOR_LEAD_REVIEW',
      rationale: 'A separate synthetic proof requires review before any finding is recorded.',
      candidate_summary: 'A synthetic customer record changed under a low privilege actor.',
      evidence_path: join(dir, 'synthetic-proof.txt') });
    await controller.tick();
    assert.equal(controller.status(taskId).status, 'review');
    assert.equal(launches.length, 3);
    assert.equal(nodes.filter(node => node.type === 'finding').length, 0);
    controller.close();
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('campaign survives storage reopen as interrupted, never auto-resuming lost jobs', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-campaign-restart-'));
  const path = join(dir, 'state.sqlite');
  try {
    const store = new GraphStore(path);
    const meta = { actor: 'test', provenance: 'synthetic restart fixture' };
    const task = store.createTask({ name: 'Restart fixture', description: 'Only local synthetic data',
      goal: 'Review one synthetic handoff', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    store.setTaskStatus({ task_id: String(task.id), status: 'open', reason: 'synthetic test',
      expected_version: Number(task.version), ...meta });
    store.saveCampaign({ task_id: String(task.id),
      scope_summary: 'Only the local synthetic fixture; no network requests.',
      planner_prompt: 'Choose a bounded synthetic fixture check.', workspace_dir: dir });
    store.close();
    const reopened = new GraphStore(path);
    reopened.interruptRunningCampaigns();
    assert.equal(reopened.getCampaign(String(task.id))?.status, 'interrupted');
    assert.equal(reopened.listRunningCampaigns().length, 0);
    reopened.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
