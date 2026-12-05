import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { PlannerDispatch } from '../planner-dispatch.js';
import { parsePlannerPacket } from '../planner-packet.js';
import { GraphStore } from '../store.js';

const first = {
  summary: 'Check synthetic artifact handoff',
  attacker_objective: 'Change a protected synthetic record',
  foothold: 'A restricted local fixture author',
  controlled_artifact: 'A synthetic metadata file',
  consumer: 'A privileged local fixture reader',
  protected_effect: 'A forbidden synthetic record update',
  completion_criterion: 'Trace one input-to-write path and return a verdict',
  falsifier: 'The reader binds the record to its trusted actor',
  prior_difference: 'The earlier check stopped before the reader',
  worker_prompt: 'Read only the local fixture and return one bounded source verdict.',
};

test('planner packet owns graph intents and exact worker prompts after lead gate', async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-planner-packet-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  try {
    const meta = { actor: 'test', provenance: 'synthetic local coordinator test' };
    const task = store.createTask({ name: 'Planner control', description: 'Owned synthetic fixture',
      goal: 'Check a synthetic authority handoff', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    const opened = store.setTaskStatus({ task_id: taskId, status: 'open',
      reason: 'authorized synthetic review', expected_version: Number(task.version), ...meta });
    const packet = { decision: 'NEXT_INTENTS', rationale: 'Two independent synthetic paths merit review',
      intents: [first, { ...first, summary: 'Check separate synthetic cache handoff',
        worker_prompt: 'Read only the separate cache fixture and return a bounded verdict.' }] };
    const raw = JSON.stringify(packet);
    const snapshot = { task_id: taskId, role: 'planner', status: 'completed', job_id: 'planner-one',
      final_summary: raw, scope_summary: 'Synthetic offline source review only; no target request or code execution.',
      workspace_dir: process.cwd() };
    const launches: Array<Record<string, unknown>> = [];
    let slots = 2;
    const runtime = {
      status: () => snapshot,
      capacity: () => ({ max_parallel_workers: 5, active_workers: 3, available_slots: slots }),
      launch: async () => { throw new Error('external route not expected'); },
      launchOpenAI: async (input: Record<string, unknown>) => {
        launches.push(input);
        return { job_id: `worker-${launches.length}`, status: 'running' };
      },
    } as unknown as ConstructorParameters<typeof PlannerDispatch>[1];
    const dispatch = new PlannerDispatch(store, runtime);
    const reviewed = dispatch.inspect(taskId, 'planner-one');
    assert.equal(reviewed.packet_sha256, createHash('sha256').update(raw).digest('hex'));
    assert.equal((reviewed.packet as typeof packet).intents.length, 2);
    const applied = await dispatch.apply({ task_id: taskId, job_id: 'planner-one',
      expected_version: Number(opened.version), packet_sha256: String(reviewed.packet_sha256),
      worker_reasoning_effort: 'max' });
    assert.equal((applied.created_intents as unknown[]).length, 2);
    assert.deepEqual(launches.map(x => x.prompt), packet.intents.map(x => x.worker_prompt));
    assert.deepEqual(launches.map(x => x.reasoning_effort), ['max', 'max']);
    const graph = store.explorationGraph(taskId);
    const plannerNodes = (graph.nodes as Array<Record<string, unknown>>)
      .filter(node => node.type === 'intent' && node.origin === 'planner');
    assert.equal(plannerNodes.length, 2);
    assert.equal((graph.edges as unknown[]).length, 3);
    const replay = await dispatch.apply({ task_id: taskId, job_id: 'planner-one',
      expected_version: Number(opened.version), packet_sha256: String(reviewed.packet_sha256),
      worker_reasoning_effort: 'max' });
    assert.equal(replay.already_applied, true);
    assert.equal(launches.length, 2);
    slots = 0;
  } finally {
    store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});

test('planner packet rejects prose, review candidates, and stale free-slot counts', async () => {
  assert.throws(() => parsePlannerPacket({ task_id: '1', role: 'planner', status: 'completed',
    job_id: 'p', final_summary: 'Here is my plan' }, '1'), /JSON packet/);
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-planner-gates-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  try {
    const meta = { actor: 'test', provenance: 'synthetic local coordinator test' };
    const task = store.createTask({ name: 'Planner gates', description: 'Owned synthetic fixture',
      goal: 'Check a synthetic authority handoff', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    const opened = store.setTaskStatus({ task_id: taskId, status: 'open',
      reason: 'authorized synthetic review', expected_version: Number(task.version), ...meta });
    let raw = JSON.stringify({ decision: 'NEXT_INTENTS', rationale: 'Two independent local checks',
      intents: [first, { ...first, summary: 'A different local check' }] });
    const runtime = {
      status: () => ({ task_id: taskId, role: 'planner', status: 'completed', job_id: 'p',
        final_summary: raw, scope_summary: 'Synthetic offline source review only.',
        workspace_dir: process.cwd() }),
      capacity: () => ({ max_parallel_workers: 2, active_workers: 1, available_slots: 1 }),
      launch: async () => { throw new Error('must not launch'); },
      launchOpenAI: async () => { throw new Error('must not launch'); },
    } as unknown as ConstructorParameters<typeof PlannerDispatch>[1];
    const dispatch = new PlannerDispatch(store, runtime);
    await assert.rejects(dispatch.apply({ task_id: taskId, job_id: 'p',
      expected_version: Number(opened.version), packet_sha256: createHash('sha256').update(raw).digest('hex') }),
    /exceeds current free worker slots/);
    assert.equal((store.explorationGraph(taskId).nodes as unknown[]).length, 2);
    raw = JSON.stringify({ decision: 'CANDIDATE_FOR_LEAD_REVIEW',
      rationale: 'The lead must inspect the original local proof',
      candidate_summary: 'A synthetic protected write may have occurred',
      evidence_path: 'evidence/synthetic/original.json' });
    await assert.rejects(dispatch.apply({ task_id: taskId, job_id: 'p',
      expected_version: Number(opened.version), packet_sha256: createHash('sha256').update(raw).digest('hex') }),
    /requires lead review/);
  } finally {
    store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});
