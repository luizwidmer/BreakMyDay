import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { CampaignController } from '../campaign.js';
import { PlannerDispatch } from '../planner-dispatch.js';
import { plannerGraphContext } from '../planner-packet.js';
import { GraphStore } from '../store.js';

function removeFixture(dir: string): void {
  const target = resolve(dir);
  if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe test cleanup');
  rmSync(target, { recursive: true, force: true });
}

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

test('pause all stops active campaign jobs while dispatch pause leaves them running', () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic pause fixture' };
    const task = store.createTask({ name: 'Pause fixture', description: 'Synthetic only',
      goal: 'Review local fixture', mode: 'offline', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic test',
      expected_version: Number(task.version), ...meta });
    store.saveCampaign({ task_id: taskId, scope_summary: 'Synthetic local fixture only; no network',
      planner_prompt: 'Review the finite synthetic fixture', workspace_dir: process.cwd() });
    const jobs = new Map([['planner-job', { status: 'running' }], ['worker-job', { status: 'running' }]]);
    store.trackCampaignJob({ task_id: taskId, job_id: 'planner-job', role: 'planner' });
    store.trackCampaignJob({ task_id: taskId, job_id: 'worker-job', role: 'worker' });
    const cancelled: string[] = [];
    const runtime = { status: (id: string) => jobs.get(id)!, cancel: (id: string) => {
      cancelled.push(id); jobs.get(id)!.status = 'cancelled'; return jobs.get(id)!;
    } };
    const controller = new CampaignController(store, runtime as never, {} as PlannerDispatch);
    assert.equal(controller.pause(taskId, 'Dispatch only').status, 'paused');
    assert.deepEqual(cancelled, []);
    assert.equal(controller.pause(taskId, 'Stop all active work', true).interrupted_jobs, 2);
    assert.deepEqual(cancelled.sort(), ['planner-job', 'worker-job']);
    assert.equal(controller.status(taskId).status, 'paused');
  } finally { store.close(); }
});

test('a slow planner launch does not block other campaigns or duplicate the same task', async () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic independent campaign fixture' };
    const ids = ['Slow provider', 'Fast provider'].map(name => {
      const task = store.createTask({ name, description: 'Owned synthetic fixture',
        goal: 'Review a finite local handoff', mode: 'offline',
        planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
      const taskId = String(task.id);
      store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic test',
        expected_version: Number(task.version), ...meta });
      store.saveCampaign({ task_id: taskId, scope_summary: 'Owned synthetic fixture only; no network',
        planner_prompt: 'Assign one bounded source question', workspace_dir: process.cwd() });
      return taskId;
    });
    const jobs = new Map<string, Record<string, unknown>>();
    const launches: string[] = [];
    let releaseSlow!: () => void;
    const slowStart = new Promise<void>(resolveStart => { releaseSlow = resolveStart; });
    const runtime = {
      status: (jobId: string) => jobs.get(jobId)!,
      capacity: () => ({ max_parallel_workers: 1, active_workers: 0, available_slots: 1 }),
      launch: async () => { throw new Error('external route not expected'); },
      launchOpenAI: async (input: Record<string, unknown>) => {
        const id = String(input.task_id);
        launches.push(id);
        if (id === ids[0]) await slowStart;
        const job = { job_id: `planner-${id}`, status: 'running', task_id: id, role: 'planner' };
        jobs.set(job.job_id, job);
        return job;
      },
    };
    const controller = new CampaignController(store, runtime as never, {} as PlannerDispatch);
    const firstTick = controller.tick();
    try {
      await new Promise(resolveImmediate => setImmediate(resolveImmediate));
      assert.deepEqual(launches, ids, 'the second campaign launches despite the first provider delay');
      await controller.tick();
      assert.deepEqual(launches, ids, 'an overlapping tick does not launch a second planner for either task');
    } finally {
      releaseSlow();
      await firstTick;
      controller.close();
    }
    assert.equal(store.listCampaignJobs(ids[0]).length, 1);
    assert.equal(store.listCampaignJobs(ids[1]).length, 1);
  } finally { store.close(); }
});

test('pausing during planner startup aborts and discards a late planner after quick resume', async () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic planner startup pause fixture' };
    const task = store.createTask({ name: 'Delayed planner', description: 'Owned synthetic fixture',
      goal: 'Review a finite local handoff', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic test',
      expected_version: Number(task.version), ...meta });
    const campaign = { task_id: taskId, scope_summary: 'Owned synthetic fixture only; no network',
      planner_prompt: 'Assign one finite local question', workspace_dir: process.cwd() };
    store.saveCampaign(campaign);
    const jobs = new Map<string, Record<string, unknown>>();
    const cancelled: string[] = [];
    let launchSignal: AbortSignal | undefined;
    let releaseStartup!: () => void;
    const startup = new Promise<void>(resolveStartup => { releaseStartup = resolveStartup; });
    let launches = 0;
    const runtime = {
      status: (jobId: string) => jobs.get(jobId)!,
      cancel: (jobId: string) => {
        cancelled.push(jobId);
        const job = jobs.get(jobId)!;
        job.status = 'cancelled';
        return job;
      },
      capacity: () => ({ max_parallel_workers: 1, active_workers: 0, available_slots: 1 }),
      launch: async () => { throw new Error('external route not expected'); },
      launchOpenAI: async (input: Record<string, unknown>) => {
        const number = ++launches;
        if (number === 1) {
          launchSignal = input.signal as AbortSignal;
          await startup;
        }
        const job = { job_id: `planner-${number}`, task_id: taskId,
          role: 'planner', status: 'running' };
        jobs.set(job.job_id, job);
        return job;
      },
    };
    const controller = new CampaignController(store, runtime as never, {} as PlannerDispatch);
    const firstTick = controller.tick();
    try {
      await new Promise(resolveImmediate => setImmediate(resolveImmediate));
      assert.equal(launchSignal?.aborted, false);
      controller.pause(taskId, 'Stop delayed startup', true);
      assert.equal(launchSignal?.aborted, true);
      controller.start(campaign);
    } finally {
      releaseStartup();
      await firstTick;
    }
    await controller.tick();
    assert.deepEqual(cancelled, ['planner-1']);
    assert.equal(launches, 2, 'the resumed campaign starts a fresh planner');
    assert.deepEqual(store.listCampaignJobs(taskId).map(row => row.job_id), ['planner-2']);
    assert.equal(controller.status(taskId).status, 'running');
    controller.close();
  } finally { store.close(); }
});

test('a late planner stays tracked until cancellation succeeds after quick resume', async () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic cancellation retry fixture' };
    const task = store.createTask({ name: 'Cancellation retry', description: 'Owned synthetic fixture',
      goal: 'Review a finite local handoff', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic test',
      expected_version: Number(task.version), ...meta });
    const campaign = { task_id: taskId, scope_summary: 'Owned synthetic fixture only; no network',
      planner_prompt: 'Assign one finite local question', workspace_dir: process.cwd() };
    store.saveCampaign(campaign);
    const jobs = new Map<string, Record<string, unknown>>();
    let releaseStartup!: () => void;
    const startup = new Promise<void>(resolveStartup => { releaseStartup = resolveStartup; });
    let launches = 0;
    let cancelAttempts = 0;
    const runtime = {
      status: (jobId: string) => jobs.get(jobId)!,
      cancel: (jobId: string) => {
        cancelAttempts++;
        if (cancelAttempts <= 2) throw new Error('synthetic cancellation transport failure');
        const job = jobs.get(jobId)!;
        job.status = 'cancelled';
        return job;
      },
      capacity: () => ({ max_parallel_workers: 1, active_workers: 0, available_slots: 1 }),
      launch: async () => { throw new Error('external route not expected'); },
      launchOpenAI: async () => {
        const number = ++launches;
        if (number === 1) await startup;
        const job = { job_id: `planner-${number}`, task_id: taskId,
          role: 'planner', status: 'running' };
        jobs.set(job.job_id, job);
        return job;
      },
    };
    const controller = new CampaignController(store, runtime as never, {} as PlannerDispatch);
    const firstTick = controller.tick();
    try {
      await new Promise(resolveImmediate => setImmediate(resolveImmediate));
      controller.pause(taskId, 'Stop delayed startup', true);
      controller.start(campaign);
    } finally {
      releaseStartup();
      await firstTick;
    }
    assert.equal(cancelAttempts, 1);
    assert.deepEqual(store.listCampaignJobs(taskId).map(row => row.job_id), ['planner-1'],
      'failed cancellation must leave the late job visible and unhandled');
    await controller.tick();
    assert.equal(cancelAttempts, 2);
    assert.equal(launches, 1, 'no fresh planner may start while the late job remains active');
    assert.equal(store.listCampaignJobs(taskId).length, 1);
    await controller.tick();
    assert.equal(cancelAttempts, 3);
    assert.equal(store.listCampaignJobs(taskId).length, 0,
      'successful cancellation settles the stale job without applying its packet');
    assert.equal(controller.status(taskId).status, 'running');
    await controller.tick();
    assert.equal(launches, 2, 'the resumed campaign can launch a fresh planner after settlement');
    assert.deepEqual(store.listCampaignJobs(taskId).map(row => row.job_id), ['planner-2']);
    controller.close();
  } finally { store.close(); }
});

test('capacity shrink after planning requests a fresh packet instead of stopping the campaign', async () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic capacity race fixture' };
    const task = store.createTask({ name: 'Capacity race', description: 'Owned synthetic fixture',
      goal: 'Review a finite local handoff', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic test',
      expected_version: Number(task.version), ...meta });
    store.saveCampaign({ task_id: taskId, scope_summary: 'Owned synthetic fixture only; no network',
      planner_prompt: 'Assign independent finite local questions', workspace_dir: process.cwd() });
    const jobs = new Map<string, Record<string, unknown>>();
    let launches = 0;
    let available = 2;
    const runtime = {
      status: (jobId: string) => jobs.get(jobId)!,
      capacity: () => ({ max_parallel_workers: 2, active_workers: 2 - available,
        available_slots: available }),
      launch: async () => { throw new Error('external route not expected'); },
      launchOpenAI: async () => {
        const job = { job_id: `planner-${++launches}`, task_id: taskId,
          role: 'planner', status: 'running' };
        jobs.set(job.job_id, job);
        return job;
      },
    };
    const dispatch = { apply: async () => {
      throw new Error('planner packet exceeds current free worker slots; request a fresh planner decision');
    } } as unknown as PlannerDispatch;
    let now = 1_000;
    const controller = new CampaignController(store, runtime as never, dispatch, () => now);
    await controller.tick();
    const planner = jobs.get('planner-1')!;
    planner.status = 'completed';
    planner.final_summary = JSON.stringify({ decision: 'NEXT_INTENTS',
      rationale: 'Two independent synthetic source questions were ready when capacity was two.',
      intents: [intent, { ...intent, summary: 'Trace a separate synthetic cache handoff' }] });
    available = 1;
    await controller.tick();
    assert.equal(controller.status(taskId).status, 'running');
    assert.match(String(controller.status(taskId).last_message), /Worker capacity changed/);
    await controller.tick();
    assert.equal(launches, 1, 'capacity race retries are debounced');
    now += 10_000;
    await controller.tick();
    assert.equal(launches, 2, 'a fresh planner turn can use the remaining slot');
    controller.close();
  } finally { store.close(); }
});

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
    assert.equal(launches[0].prompt, 'Find the smallest synthetic authority handoff.',
      'stable planner instructions stay in the Codex developer message');
    assert.equal(launches[0].reasoning_effort, 'high');
    const planner1 = jobs.get('planner-1')!;
    planner1.status = 'completed';
    planner1.usage = { totalTokens: 120, inputTokens: 80, cachedInputTokens: 20,
      cacheWriteInputTokens: 0, outputTokens: 40, reasoningOutputTokens: 10 };
    planner1.final_summary = JSON.stringify({ decision: 'NEXT_INTENTS',
      rationale: 'The local synthetic fixture supplies one bounded authority handoff.',
      intents: [intent],
      backlog: ['Check the separate queued reader after the first actor result arrives.'] });
    await controller.tick();
    assert.equal(launches.length, 2);
    assert.equal(launches[1].prompt, intent.worker_prompt);
    assert.equal(launches[1].reasoning_effort, 'max');
    assert.equal(launches[1].access_mode, 'approve_for_me');
    const worker = jobs.get('worker-2')!;
    worker.status = 'completed';
    worker.usage = { totalTokens: 70, inputTokens: 50, cachedInputTokens: 5,
      cacheWriteInputTokens: 0, outputTokens: 20, reasoningOutputTokens: 4 };
    worker.final_summary = 'Synthetic fixture reader rejects the forbidden update; no protected state changed.';
    await controller.tick();
    assert.equal(launches.length, 3);
    assert.match(String(launches[2].prompt), /Deferred planner ideas/);
    assert.match(String(launches[2].prompt), /separate queued reader/);
    const graph = store.plannerAnchors(taskId);
    const context = plannerGraphContext(graph);
    assert.match(context, /unverified_worker_report/);
    assert.match(context, /no protected state changed/);
    const nodes = (store.explorationGraph(taskId).nodes as Array<Record<string, unknown>>);
    const hint = nodes.find(node => node.type === 'hint');
    assert.ok(hint);
    assert.equal(controller.status(taskId).status, 'running');
    const usage = controller.status(taskId).usage as Record<string, Record<string, number>>;
    assert.equal(usage.total.totalTokens, 190);
    assert.equal(usage.planner.cachedInputTokens, 20);
    assert.equal(usage.worker.inputTokens, 50);
    const fact = store.addNode({ task_id: taskId, kind: 'fact', state: 'confirmed',
      payload: { summary: 'A prior source observation exists for follow-up lineage' }, ...meta });
    const planner2 = jobs.get('planner-3')!;
    planner2.status = 'completed';
    planner2.final_summary = JSON.stringify({ decision: 'NEXT_INTENTS',
      rationale: 'Try a new synthetic check after the prior observation.',
      intents: [{ ...intent, summary: 'Trace a second synthetic handoff',
        parent_node_ids: ['2'] }] });
    await controller.tick();
    assert.equal(controller.status(taskId).status, 'running');
    assert.equal(controller.status(taskId).format_retries, 1);
    assert.equal(store.listCampaignJobs(taskId).length, 0,
      'rejected planner job is handled and cannot poison resume');
    assert.equal(launches.length, 3, 'invalid lineage launched no worker');
    await controller.tick();
    assert.equal(launches.length, 4);
    assert.match(String(launches[3].prompt), /Correct the packet schema or graph lineage/);
    const planner3 = jobs.get('planner-4')!;
    planner3.status = 'completed';
    planner3.final_summary = planner2.final_summary;
    await controller.tick();
    assert.equal(controller.status(taskId).format_retries, 2,
      'semantic retries count across otherwise valid JSON packets');
    await controller.tick();
    assert.equal(launches.length, 5);
    const planner4 = jobs.get('planner-5')!;
    planner4.status = 'completed';
    planner4.final_summary = JSON.stringify({ decision: 'CANDIDATE_FOR_LEAD_REVIEW',
      rationale: 'A separate synthetic proof requires review before any finding is recorded.',
      candidate_summary: 'A synthetic customer record changed under a low privilege actor.',
      evidence_path: join(dir, 'synthetic-proof.txt') });
    await controller.tick();
    assert.equal(controller.status(taskId).status, 'review');
    assert.equal(launches.length, 5);
    assert.equal(fact.kind, 'fact');
    assert.equal(nodes.filter(node => node.type === 'finding').length, 0);
    controller.close();
  } finally {
    store.close();
    removeFixture(dir);
  }
});

test('nearby worker completions share one planner turn', async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-campaign-batch-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  try {
    const meta = { actor: 'test', provenance: 'synthetic batching fixture' };
    const task = store.createTask({ name: 'Batch fixture', description: 'Owned synthetic files',
      goal: 'Review two independent synthetic handoffs', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic review',
      expected_version: Number(task.version), ...meta });
    const jobs = new Map<string, Record<string, unknown>>();
    const launches: Array<Record<string, unknown>> = [];
    const runtime = {
      status: (jobId: string) => jobs.get(jobId)!,
      cancel: (jobId: string) => jobs.get(jobId)!,
      capacity: () => { const active = [...jobs.values()].filter(job => job.role === 'worker'
        && !['completed','failed','cancelled'].includes(String(job.status))).length;
        return { max_parallel_workers: 3, active_workers: active, available_slots: 3 - active }; },
      launch: async () => { throw new Error('external route not expected'); },
      launchOpenAI: async (input: Record<string, unknown>) => {
        launches.push(input);
        const job = { ...input, job_id: `${String(input.role)}-${launches.length}`,
          status: 'running', task_id: taskId };
        jobs.set(String(job.job_id), job);
        return job;
      },
    };
    let now = 100_000;
    const dispatch = new PlannerDispatch(store, runtime as unknown as ConstructorParameters<typeof PlannerDispatch>[1]);
    const controller = new CampaignController(store, runtime, dispatch, () => now);
    controller.start({ task_id: taskId, workspace_dir: dir,
      scope_summary: 'Only owned synthetic files; no network or production requests.',
      planner_prompt: 'Choose two independent synthetic fixture checks.' });
    await new Promise(resolve => setImmediate(resolve));
    const planner = jobs.get('planner-1')!;
    planner.status = 'completed';
    planner.final_summary = JSON.stringify({ decision: 'NEXT_INTENTS',
      rationale: 'Two independent local fixture boundaries can be screened together.',
      intents: [intent, { ...intent, summary: 'Trace another synthetic authority handoff',
        worker_prompt: 'Inspect only the second local synthetic fixture and return a finite verdict.' }] });
    await controller.tick();
    assert.equal(launches.length, 3);
    const first = jobs.get('worker-2')!;
    first.status = 'completed';
    first.final_summary = 'First synthetic route was denied.';
    await controller.tick();
    assert.equal(launches.length, 3, 'first completion waits briefly for its sibling');
    now += 5000;
    const second = jobs.get('worker-3')!;
    second.status = 'completed';
    second.final_summary = 'Second synthetic route was denied.';
    await controller.tick();
    assert.equal(launches.length, 4, 'both results reach one follow-up planner');
    assert.equal(launches[3].role, 'planner');
    controller.close();
  } finally {
    store.close();
    removeFixture(dir);
  }
});

test('partial planner batches refill free slots while workers run and stop after no-ready decision', async () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic parallel refill fixture' };
    const task = store.createTask({ name: 'Parallel refill', description: 'Owned synthetic files',
      goal: 'Review independent local fixture boundaries', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic review',
      expected_version: Number(task.version), ...meta });
    const jobs = new Map<string, Record<string, unknown>>();
    const launches: Array<Record<string, unknown>> = [];
    let limit = 3;
    let now = 100_000;
    const runtime = {
      status: (jobId: string) => jobs.get(jobId)!,
      cancel: (jobId: string) => jobs.get(jobId)!,
      capacity: () => { const active = [...jobs.values()].filter(job => job.role === 'worker'
        && !['completed','failed','cancelled'].includes(String(job.status))).length;
        return { max_parallel_workers: limit, active_workers: active, available_slots: limit - active }; },
      launch: async () => { throw new Error('external route not expected'); },
      launchOpenAI: async (input: Record<string, unknown>) => {
        launches.push(input);
        const job = { ...input, job_id: `${String(input.role)}-${launches.length}`,
          status: 'running', task_id: taskId };
        jobs.set(String(job.job_id), job);
        return job;
      },
    };
    const dispatch = new PlannerDispatch(store, runtime as unknown as ConstructorParameters<typeof PlannerDispatch>[1]);
    const controller = new CampaignController(store, runtime, dispatch, () => now);
    controller.start({ task_id: taskId, workspace_dir: process.cwd(),
      scope_summary: 'Only owned synthetic files; no network or production requests.',
      planner_prompt: 'Fill the slots with distinct finite local fixture checks.' });
    await new Promise(resolve => setImmediate(resolve));
    const planner1 = jobs.get('planner-1')!;
    planner1.status = 'completed';
    planner1.final_summary = JSON.stringify({ decision: 'NEXT_INTENTS',
      rationale: 'The first local fixture boundary is ready to inspect.', intents: [intent] });
    await controller.tick();
    assert.equal(controller.status(taskId).refill_pending, true);
    assert.equal(launches.length, 2);
    await controller.tick();
    assert.equal(launches.length, 3, 'planner refills while the first worker remains active');
    assert.match(String(launches[2].prompt), /Parallel refill: 1 worker\(s\) are already running and 2 slot\(s\) are free/);
    const planner2 = jobs.get('planner-3')!;
    planner2.status = 'completed';
    planner2.final_summary = JSON.stringify({ decision: 'NEXT_INTENTS',
      rationale: 'A second local fixture boundary is ready and independent.',
      intents: [{ ...intent, summary: 'Trace another synthetic authority handoff',
        worker_prompt: 'Inspect the second local synthetic fixture and return one finite verdict.' }],
      unfilled_slots_reason: 'The third boundary depends on a worker result that has not arrived.' });
    await controller.tick();
    assert.equal(launches.length, 4);
    assert.equal(controller.status(taskId).refill_pending, false);
    await controller.tick();
    assert.equal(launches.length, 4, 'no-ready decision prevents planner polling churn');
    limit = 4;
    store.setTaskParallelism({ task_id: taskId, max_parallel_workers: limit,
      expected_version: Number(store.getTask(taskId).version), ...meta });
    await controller.tick();
    assert.equal(launches.length, 5, 'raising the limit triggers a new fill pass');
    assert.match(String(launches[4].prompt), /2 worker\(s\) are already running and 2 slot\(s\) are free/);
    const planner3 = jobs.get('planner-5')!;
    const worker1 = jobs.get('worker-2')!;
    worker1.status = 'completed';
    worker1.final_summary = 'First synthetic fixture path was denied; a distinct path remains.';
    await controller.tick();
    assert.equal(launches.length, 5, 'worker evidence waits for the in-flight planner');
    planner3.status = 'completed';
    planner3.final_summary = JSON.stringify({ decision: 'RENEW_HYPOTHESES',
      rationale: 'The remaining fixture boundaries need a result from one of the active workers.',
      pivot: 'Check a distinct delegated fixture reader after the active results arrive.' });
    await controller.tick();
    await controller.tick();
    assert.equal(launches.length, 5, 'no-ready refill waits for worker progress');
    now += 11_000;
    await controller.tick();
    assert.equal(launches.length, 6, 'worker evidence arriving during planning is reconsidered');
    assert.equal(controller.status(taskId).status, 'running');
    controller.close();
  } finally { store.close(); }
});

test('empty renewals get one frontier retry then surface a visible input gate', async () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic renewal fixture' };
    const task = store.createTask({ name: 'Renewal fixture', description: 'Owned local source only',
      goal: 'Find a synthetic authority handoff', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic review',
      expected_version: Number(task.version), ...meta });
    const jobs = new Map<string, Record<string, unknown>>();
    const launches: Array<Record<string, unknown>> = [];
    const runtime = {
      status: (jobId: string) => jobs.get(jobId)!,
      cancel: (jobId: string) => jobs.get(jobId)!,
      capacity: () => ({ max_parallel_workers: 2, active_workers: 0, available_slots: 2 }),
      launch: async () => { throw new Error('external route not expected'); },
      launchOpenAI: async (input: Record<string, unknown>) => {
        launches.push(input);
        const job = { ...input, job_id: `planner-${launches.length}`, status: 'running', task_id: taskId };
        jobs.set(String(job.job_id), job);
        return job;
      },
    };
    let now = 1000;
    const controller = new CampaignController(store, runtime, {} as PlannerDispatch, () => now);
    controller.start({ task_id: taskId, workspace_dir: process.cwd(),
      scope_summary: 'Only owned synthetic source files; no target requests.',
      planner_prompt: 'Find a bounded synthetic authority handoff.' });
    await new Promise(resolve => setImmediate(resolve));
    const renew = async (round: number) => {
      const planner = jobs.get(`planner-${round}`)!;
      planner.status = 'completed';
      planner.final_summary = JSON.stringify({ decision: 'RENEW_HYPOTHESES',
        rationale: `Synthetic path family ${round} yielded no ready independent assignment.`,
        pivot: `Inspect a distinct synthetic trust boundary ${round}.` });
      await controller.tick();
    };
    await renew(1);
    assert.equal(controller.status(taskId).status, 'running');
    assert.equal(controller.status(taskId).hypothesis_renewals, 1);
    assert.equal(controller.status(taskId).waiting_for_evidence, false);
    assert.equal(controller.status(taskId).next_planner_at, new Date(now + 10_000).toISOString());
    await controller.tick();
    assert.equal(launches.length, 1);
    now += 10_000;
    await controller.tick();
    assert.equal(launches.length, 2);
    assert.match(String(launches[1].prompt), /New lens:/);

    await renew(2);
    assert.equal(controller.status(taskId).status, 'needs_input');
    assert.equal(controller.status(taskId).waiting_for_evidence, false);
    assert.match(String(controller.status(taskId).last_message), /No bounded worker assignment/);
    assert.equal(controller.status(taskId).next_planner_at, null);
    now += 3_600_000;
    await controller.tick();
    assert.equal(launches.length, 2, 'no idle periodic planner loop follows the input gate');
    controller.close();
  } finally { store.close(); }
});

test('short frontier retry survives a daemon restart without marking the campaign interrupted', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-campaign-wait-'));
  const path = join(dir, 'state.sqlite');
  const store = new GraphStore(path);
  let taskId = '';
  try {
    const meta = { actor: 'test', provenance: 'synthetic persistent wait fixture' };
    const task = store.createTask({ name: 'Waiting fixture', description: 'Owned local source',
      goal: 'Check one synthetic authority handoff', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic review',
      expected_version: Number(task.version), ...meta });
    store.saveCampaign({ task_id: taskId, workspace_dir: process.cwd(),
      scope_summary: 'Only owned synthetic source files; no target requests.',
      planner_prompt: 'Find a bounded synthetic authority handoff.' });
    store.setCampaignRenewal(taskId, 1, store.graphRevision(taskId), Date.now() + 10_000,
      'One more frontier planning turn while the goal stays open.', false);
  } finally { store.close(); }
  try {
    const reopened = new GraphStore(path);
    try {
      reopened.reconcileCampaignsAfterRestart();
      const campaign = reopened.getCampaign(taskId)!;
      assert.equal(campaign.status, 'running');
      assert.equal(campaign.hypothesis_renewals, 1);
      assert.ok(Number(campaign.next_planner_at_ms) > Date.now());
      assert.equal(campaign.renewal_graph_revision, reopened.graphRevision(taskId));
    } finally { reopened.close(); }
  } finally { removeFixture(dir); }
});

test('upgrade converts an old empty evidence wait into a visible input gate', () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic old wait fixture' };
    const task = store.createTask({ name: 'Old wait fixture', description: 'Owned local source',
      goal: 'Check a synthetic authority handoff', mode: 'offline', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic review',
      expected_version: Number(task.version), ...meta });
    store.saveCampaign({ task_id: taskId, workspace_dir: process.cwd(),
      scope_summary: 'Only owned synthetic source files; no target requests.',
      planner_prompt: 'Find a bounded synthetic authority handoff.' });
    store.setCampaignRenewal(taskId, 2, store.graphRevision(taskId), Date.now() + 3_600_000,
      'Waiting for new synthetic evidence while the goal stays open.', true);
    store.reconcileCampaignsAfterRestart();
    const campaign = store.getCampaign(taskId)!;
    assert.equal(campaign.status, 'needs_input');
    assert.equal(campaign.next_planner_at_ms, null);
    assert.match(String(campaign.last_message), /Previous planner turns produced no worker assignment/);
  } finally { store.close(); }
});

test('planner retries a transient network failure with backoff but stops on authentication failure', async () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic retry fixture' };
    const task = store.createTask({ name: 'Retry fixture', description: 'Owned local source only',
      goal: 'Review one local handoff', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic review',
      expected_version: Number(task.version), ...meta });
    const jobs = new Map<string, Record<string, unknown>>();
    let launches = 0;
    const runtime = {
      status: (jobId: string) => jobs.get(jobId)!,
      cancel: (jobId: string) => jobs.get(jobId)!,
      capacity: () => ({ max_parallel_workers: 2, active_workers: 0, available_slots: 2 }),
      launch: async () => { throw new Error('external route not expected'); },
      launchOpenAI: async (input: Record<string, unknown>) => {
        const job = { ...input, job_id: `planner-${++launches}`, status: 'running', task_id: taskId };
        jobs.set(String(job.job_id), job);
        return job;
      },
    };
    let now = 1000;
    const controller = new CampaignController(store, runtime, {} as PlannerDispatch, () => now);
    controller.start({ task_id: taskId, workspace_dir: process.cwd(),
      scope_summary: 'Only owned synthetic source files; no target requests.',
      planner_prompt: 'Review one bounded synthetic source path.' });
    await new Promise(resolve => setImmediate(resolve));
    const first = jobs.get('planner-1')!;
    first.status = 'failed';
    first.error = 'Codex provider network connection failed';
    await controller.tick();
    assert.equal(controller.status(taskId).status, 'running');
    await controller.tick();
    assert.equal(launches, 1, 'a transient failure does not trigger an immediate retry');
    now += 10_000;
    await controller.tick();
    assert.equal(launches, 2);
    const second = jobs.get('planner-2')!;
    second.status = 'failed';
    second.error = 'Provider authentication failed';
    await controller.tick();
    assert.equal(controller.status(taskId).status, 'error');
    controller.close();
  } finally { store.close(); }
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
    store.setCampaignHypothesisRenewals(String(task.id), 2);
    store.close();
    const reopened = new GraphStore(path);
    reopened.reconcileCampaignsAfterRestart();
    assert.equal(reopened.getCampaign(String(task.id))?.status, 'interrupted');
    assert.equal(reopened.getCampaign(String(task.id))?.hypothesis_renewals, 2);
    assert.equal(reopened.listRunningCampaigns().length, 0);
    reopened.close();
  } finally { removeFixture(dir); }
});

test('daemon restart reconciles unfinished jobs in a paused campaign', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-campaign-paused-restart-'));
  const path = join(dir, 'state.sqlite');
  try {
    const store = new GraphStore(path);
    const meta = { actor: 'test', provenance: 'synthetic paused restart fixture' };
    const task = store.createTask({ name: 'Paused restart', description: 'Only synthetic source',
      goal: 'Review one bounded local path', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic test',
      expected_version: Number(task.version), ...meta });
    const intent = store.addNode({ task_id: taskId, kind: 'intent', state: 'running',
      payload: { summary: 'Trace an owned local fixture path' }, ...meta });
    store.saveCampaign({ task_id: taskId,
      scope_summary: 'Only an owned synthetic source fixture; no network.',
      planner_prompt: 'Review one bounded source path.', workspace_dir: dir });
    store.trackCampaignJob({ task_id: taskId, job_id: 'lost-worker', role: 'worker',
      intent_id: String(intent.id) });
    store.setCampaignState(taskId, 'paused', 'Dispatch paused while the worker finishes.');
    store.close();

    const reopened = new GraphStore(path);
    reopened.reconcileCampaignsAfterRestart();
    assert.equal(reopened.getCampaign(taskId)?.status, 'paused');
    assert.equal(reopened.listCampaignJobs(taskId).length, 0);
    assert.equal(reopened.getNode(taskId, String(intent.id)).state, 'stopped');
    assert.match(String(reopened.getCampaign(taskId)?.last_message), /outcomes are unknown/i);
    const interrupted = reopened.listActivity(taskId).filter(row => row.kind === 'campaign_job_interrupted');
    assert.equal(interrupted.length, 1);
    reopened.reconcileCampaignsAfterRestart();
    assert.equal(reopened.listActivity(taskId).filter(row => row.kind === 'campaign_job_interrupted').length, 1,
      'repeated startup does not duplicate interruption records');
    reopened.close();
  } finally { removeFixture(dir); }
});

test('paused dispatch collects worker outcomes without applying a late planner packet', async () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic paused settlement fixture' };
    const task = store.createTask({ name: 'Paused settlement', description: 'Owned local source',
      goal: 'Review a bounded source question', mode: 'offline', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic review',
      expected_version: Number(task.version), ...meta });
    const finishedIntent = store.addNode({ task_id: taskId, kind: 'intent', state: 'running',
      payload: { summary: 'Trace a local fixture reader' }, ...meta });
    const missingIntent = store.addNode({ task_id: taskId, kind: 'intent', state: 'running',
      payload: { summary: 'Trace another local fixture reader' }, ...meta });
    store.saveCampaign({ task_id: taskId,
      scope_summary: 'Only owned synthetic source files; no network.',
      planner_prompt: 'Review one bounded source path.', workspace_dir: process.cwd() });
    store.trackCampaignJob({ task_id: taskId, job_id: 'finished-worker', role: 'worker',
      intent_id: String(finishedIntent.id) });
    store.trackCampaignJob({ task_id: taskId, job_id: 'missing-worker', role: 'worker',
      intent_id: String(missingIntent.id) });
    store.trackCampaignJob({ task_id: taskId, job_id: 'late-planner', role: 'planner' });
    store.setCampaignState(taskId, 'paused', 'Dispatch paused; existing jobs may finish.');
    const runtime = { status: (jobId: string) => {
      if (jobId === 'missing-worker') throw new Error('No in-memory Codex job');
      return { task_id: taskId, job_id: jobId,
        role: jobId === 'late-planner' ? 'planner' : 'worker',
        intent_id: jobId === 'finished-worker' ? String(finishedIntent.id) : undefined,
        status: 'completed', final_summary: 'The synthetic reader denied the protected write.' };
    } };
    const controller = new CampaignController(store, runtime as never, {} as PlannerDispatch);
    await controller.tick();
    assert.equal(store.getCampaign(taskId)?.status, 'paused');
    assert.equal(store.listCampaignJobs(taskId).length, 0);
    assert.equal(store.getNode(taskId, String(missingIntent.id)).state, 'stopped');
    assert.equal((store.explorationGraph(taskId).nodes as Array<{ type: string }>)
      .filter(node => node.type === 'hint').length, 1);
    assert.equal(store.listActivity(taskId).filter(row => row.kind === 'campaign_planner_held').length, 1);
    assert.match(String(store.getCampaign(taskId)?.last_message), /outcome unknown/i);
    controller.close();
  } finally { store.close(); }
});

test('quick resume discards a planner packet started before the pause', async () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic quick resume fixture' };
    const task = store.createTask({ name: 'Quick resume', description: 'Owned local source',
      goal: 'Review a bounded source question', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic fixture',
      expected_version: Number(task.version), ...meta });
    const campaign = { task_id: taskId, scope_summary: 'Only owned synthetic source; no network.',
      planner_prompt: 'Review one finite local source question.', workspace_dir: process.cwd() };
    store.saveCampaign(campaign);
    const oldJob: Record<string, unknown> = { job_id: 'old-planner', task_id: taskId,
      role: 'planner', status: 'running' };
    store.trackCampaignJob({ task_id: taskId, job_id: 'old-planner', role: 'planner',
      task_version: Number(store.getTask(taskId).version) });
    let launched = 0;
    const runtime = {
      status: () => oldJob,
      capacity: () => ({ active_workers: 0, available_slots: 3 }),
      launchOpenAI: async () => { launched++;
        return { job_id: 'fresh-planner', task_id: taskId, role: 'planner', status: 'running' }; },
    };
    const dispatch = { apply: async () => { throw new Error('stale planner packet was applied'); } };
    const controller = new CampaignController(store, runtime as never, dispatch as never);
    controller.pause(taskId, 'Dispatch paused for a human change.');
    assert.equal(store.listCampaignJobs(taskId)[0].task_version, null);
    controller.start(campaign);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(launched, 0, 'the old planner still occupies the queue until it finishes');
    oldJob.status = 'completed';
    oldJob.final_summary = JSON.stringify({ decision: 'NEXT_INTENTS',
      rationale: 'This packet was created before the pause.', intents: [intent] });
    await controller.tick();
    assert.equal(launched, 0, 'the old packet cannot launch a worker after resume');
    assert.equal(store.listCampaignJobs(taskId).length, 0);
    assert.equal(store.listActivity(taskId).filter(row => row.kind === 'campaign_planner_stale').length, 1);
    await controller.tick();
    assert.equal(launched, 1, 'a fresh planner turn starts on the next tick');
    controller.close();
  } finally { store.close(); }
});

test('pause during worker startup prevents a new turn from beginning', async () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic dispatch pause fixture' };
    const task = store.createTask({ name: 'Dispatch pause', description: 'Owned local source',
      goal: 'Review one finite source path', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic fixture',
      expected_version: Number(task.version), ...meta });
    store.saveCampaign({ task_id: taskId,
      scope_summary: 'Only owned synthetic source; no network.',
      planner_prompt: 'Review one finite local source question.', workspace_dir: process.cwd() });
    const plannerJob = { job_id: 'dispatch-planner', task_id: taskId, role: 'planner',
      status: 'completed', scope_summary: 'Only owned synthetic source; no network.',
      workspace_dir: process.cwd(), final_summary: JSON.stringify({ decision: 'NEXT_INTENTS',
        rationale: 'One bounded local authority path remains.', intents: [intent] }) };
    store.trackCampaignJob({ task_id: taskId, job_id: plannerJob.job_id, role: 'planner',
      task_version: Number(store.getTask(taskId).version) });
    let signal: AbortSignal | undefined;
    let announceLaunch!: () => void;
    let releaseLaunch!: () => void;
    let beganTurn = false;
    const launchStarted = new Promise<void>(resolve => { announceLaunch = resolve; });
    const launchGate = new Promise<void>(resolve => { releaseLaunch = resolve; });
    const runtime = { status: () => plannerJob,
      capacity: () => ({ active_workers: 0, available_slots: 3 }),
      cancel: () => plannerJob,
      launchOpenAI: async (input: { signal?: AbortSignal }) => {
        signal = input.signal;
        announceLaunch();
        await launchGate;
        if (input.signal?.aborted) throw new Error('dispatch paused before the turn');
        beganTurn = true;
        return { job_id: 'unexpected-worker', task_id: taskId, role: 'worker', status: 'running' };
      } };
    const dispatch = new PlannerDispatch(store, runtime as never);
    const controller = new CampaignController(store, runtime as never, dispatch);
    const tick = controller.tick();
    await launchStarted;
    controller.pause(taskId, 'Stop all synthetic work.', true);
    assert.equal(signal?.aborted, true);
    releaseLaunch();
    await tick;
    assert.equal(beganTurn, false);
    assert.equal(store.getCampaign(taskId)?.status, 'paused');
    assert.equal(store.listCampaignJobs(taskId).length, 0);
    const nodes = store.explorationGraph(taskId).nodes as Array<{ type: string; state: string }>;
    assert.equal(nodes.find(node => node.type === 'intent')?.state, 'stopped');
    assert.equal(store.listActivity(taskId).filter(row => row.kind === 'campaign_planner_stale').length, 1);
    controller.close();
  } finally { store.close(); }
});

test('dispatch-only pause keeps a turn that had already begun', async () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic in-flight worker fixture' };
    const task = store.createTask({ name: 'In-flight worker', description: 'Owned local source',
      goal: 'Review one finite source path', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'synthetic fixture',
      expected_version: Number(task.version), ...meta });
    store.saveCampaign({ task_id: taskId,
      scope_summary: 'Only owned synthetic source; no network.',
      planner_prompt: 'Review one finite local source question.', workspace_dir: process.cwd() });
    const plannerJob = { job_id: 'in-flight-planner', task_id: taskId, role: 'planner',
      status: 'completed', scope_summary: 'Only owned synthetic source; no network.',
      workspace_dir: process.cwd(), final_summary: JSON.stringify({ decision: 'NEXT_INTENTS',
        rationale: 'One bounded local path remains.', intents: [intent] }) };
    store.trackCampaignJob({ task_id: taskId, job_id: plannerJob.job_id, role: 'planner',
      task_version: Number(store.getTask(taskId).version) });
    let announceLaunch!: () => void;
    let releaseLaunch!: () => void;
    const launchStarted = new Promise<void>(resolve => { announceLaunch = resolve; });
    const launchGate = new Promise<void>(resolve => { releaseLaunch = resolve; });
    const cancelled: string[] = [];
    let workerJob: Record<string, unknown> | undefined;
    const runtime = { status: (jobId: string) => jobId === 'already-running-worker' ? workerJob! : plannerJob,
      capacity: () => ({ active_workers: 0, available_slots: 3 }),
      cancel: (jobId: string) => { cancelled.push(jobId); return { status: 'cancelled' }; },
      launchOpenAI: async (input: { intent_id: string }) => { announceLaunch(); await launchGate;
        workerJob = { job_id: 'already-running-worker', task_id: taskId,
          role: 'worker', intent_id: input.intent_id, status: 'running' };
        return workerJob; } };
    const dispatch = new PlannerDispatch(store, runtime as never);
    const controller = new CampaignController(store, runtime as never, dispatch);
    const tick = controller.tick();
    await launchStarted;
    controller.pause(taskId, 'Pause new dispatch; let existing work finish.');
    releaseLaunch();
    await tick;
    assert.deepEqual(cancelled, []);
    assert.equal(store.getCampaign(taskId)?.status, 'paused');
    assert.equal(store.listCampaignJobs(taskId).filter(row => row.role === 'worker').length, 1);
    controller.close();
  } finally { store.close(); }
});
