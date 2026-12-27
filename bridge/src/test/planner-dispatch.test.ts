import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { PlannerDispatch } from '../planner-dispatch.js';
import { parsePlannerPacket, plannerGraphContext, workerGraphContext } from '../planner-packet.js';
import { GraphStore } from '../store.js';

const first = {
  summary: 'Check synthetic artifact handoff',
  parent_node_ids: ['2'],
  parent_reason: 'The root goal requires a first bounded synthetic authority handoff.',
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

const firstScout = {
  summary: 'Check a new synthetic authority boundary',
  parent_node_ids: ['2'],
  parent_reason: 'The root goal leaves this separate local consumer untested.',
  attacker_outcome: 'Change a protected synthetic record',
  trust_boundary_question: 'Can a restricted fixture author control input read by a privileged consumer?',
  source_boundary: 'Inspect the two local fixture modules and their direct call sites only.',
  completion_criterion: 'Return a source-backed yes or no for this handoff and stop.',
  falsifier: 'The consumer accepts only trusted actor-bound values.',
  prior_difference: 'The earlier node checked a separate direct-write route.',
  worker_prompt: 'Inspect the two synthetic fixture modules; report whether the author reaches the reader.',
};

test('frontier scouts dispatch exact bounded worker prompts without an invented exploit path', async () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic frontier dispatch fixture' };
    const task = store.createTask({ name: 'Frontier fixture', description: 'Owned synthetic fixture',
      goal: 'Check a synthetic authority handoff', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    const opened = store.setTaskStatus({ task_id: taskId, status: 'open',
      reason: 'authorized synthetic review', expected_version: Number(task.version), ...meta });
    const goal = (store.explorationGraph(taskId).nodes as Array<{ id: string; type: string }>)
      .find(node => node.type === 'goal')!;
    const packet = { decision: 'FRONTIER_SCOUTS', rationale: 'An unknown handoff has a finite source question.',
      scouts: [{ ...firstScout, parent_node_ids: [goal.id] }] };
    const raw = JSON.stringify(packet);
    const snapshot = { task_id: taskId, role: 'planner', status: 'completed', job_id: 'frontier-plan',
      final_summary: raw, scope_summary: 'Synthetic offline source review only; no target requests.',
      workspace_dir: process.cwd() };
    const launches: Array<Record<string, unknown>> = [];
    const runtime = {
      status: () => snapshot,
      capacity: () => ({ max_parallel_workers: 2, active_workers: 0, available_slots: 2 }),
      launch: async () => { throw new Error('external route not expected'); },
      launchOpenAI: async (input: Record<string, unknown>) => {
        launches.push(input);
        return { job_id: 'frontier-worker', status: 'running' };
      },
    } as unknown as ConstructorParameters<typeof PlannerDispatch>[1];
    const dispatch = new PlannerDispatch(store, runtime);
    const reviewed = dispatch.inspect(taskId, 'frontier-plan');
    const applied = await dispatch.apply({ task_id: taskId, job_id: 'frontier-plan',
      expected_version: Number(opened.version), packet_sha256: String(reviewed.packet_sha256) });
    assert.equal((applied.created_intents as unknown[]).length, 1);
    assert.deepEqual(launches.map(x => x.prompt), [packet.scouts[0].worker_prompt]);
    const node = (store.explorationGraph(taskId).nodes as Array<{ type: string; origin: string; payload: string }>)
      .find(item => item.type === 'intent' && item.origin === 'planner')!;
    const payload = JSON.parse(node.payload);
    assert.equal(payload.intent_phase, 'frontier');
    assert.equal(payload.source_boundary, packet.scouts[0].source_boundary);
    assert.equal(payload.protected_effect, undefined);
  } finally { store.close(); }
});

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

test('follow-up planner intents link to prior facts and reject invented or root-only ancestry', async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-planner-chain-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  try {
    const meta = { actor: 'test', provenance: 'synthetic thought-chain test' };
    const task = store.createTask({ name: 'Thought chain', description: 'Owned synthetic fixture',
      goal: 'Check a synthetic authority handoff', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    const taskId = String(task.id);
    const opened = store.setTaskStatus({ task_id: taskId, status: 'open',
      reason: 'authorized synthetic review', expected_version: Number(task.version), ...meta });
    const goal = (store.explorationGraph(taskId).nodes as Array<{ id: string; type: string }>)
      .find(node => node.type === 'goal')!;
    const [prior] = store.addPlannerIntents({ task_id: taskId, goal_id: goal.id,
      intents: [{ payload: { summary: 'First bounded source screen' }, parent_node_ids: [goal.id] }], ...meta });
    const fact = store.addNode({ task_id: taskId, kind: 'fact', state: 'confirmed',
      payload: { summary: 'Prior source gate denied the first route' }, ...meta });
    store.addEdge({ task_id: taskId, src: String(prior.id), dst: String(fact.id), rel: 'yields', ...meta });
    const graphContext = plannerGraphContext(store.plannerAnchors(taskId, 2));
    assert.match(graphContext, new RegExp(`#${fact.id} fact`));
    assert.match(graphContext, new RegExp(`#${goal.id} goal`));
    assert.match(graphContext, new RegExp(`${prior.id}y${fact.id}`));
    const packet = { decision: 'NEXT_INTENTS', rationale: 'The negative source gate motivates a distinct next handoff',
      intents: [{ ...first, summary: 'Check a new synthetic authority handoff',
        parent_node_ids: [String(fact.id)],
        parent_reason: 'The prior gate denied direct access, so test a separate delegated route.' }] };
    const raw = JSON.stringify(packet);
    const snapshot = { task_id: taskId, role: 'planner', status: 'completed', job_id: 'planner-follow-up',
      final_summary: raw, scope_summary: 'Synthetic offline source review only.',
      workspace_dir: process.cwd() };
    const runtime = {
      status: () => snapshot,
      capacity: () => ({ max_parallel_workers: 1, active_workers: 0, available_slots: 1 }),
      launch: async () => { throw new Error('external route not expected'); },
      launchOpenAI: async () => ({ job_id: 'worker-follow-up', status: 'running' }),
    } as unknown as ConstructorParameters<typeof PlannerDispatch>[1];
    const dispatch = new PlannerDispatch(store, runtime);
    const reviewed = dispatch.inspect(taskId, 'planner-follow-up');
    const applied = await dispatch.apply({ task_id: taskId, job_id: 'planner-follow-up',
      expected_version: Number(opened.version), packet_sha256: String(reviewed.packet_sha256) });
    const created = (applied.created_intents as Array<{ intent_id: string; parent_node_ids: string[] }>)[0];
    assert.deepEqual(created.parent_node_ids, [String(fact.id)]);
    const graph = store.explorationGraph(taskId);
    assert.ok((graph.edges as Array<{ src: string; dst: string; rel: string }>).some(edge =>
      edge.src === String(fact.id) && edge.dst === created.intent_id && edge.rel === 'spawns'));
    assert.ok(!(graph.edges as Array<{ src: string; dst: string }>).some(edge =>
      edge.src === goal.id && edge.dst === created.intent_id));

    const before = (graph.nodes as unknown[]).length;
    assert.throws(() => store.addPlannerIntents({ task_id: taskId, goal_id: goal.id,
      intents: [{ payload: { summary: 'Invalid root-only follow-up' }, parent_node_ids: [goal.id] }], ...meta }),
    /follow-up intent/);
    assert.throws(() => store.addPlannerIntents({ task_id: taskId, goal_id: goal.id,
      intents: [{ payload: { summary: 'Invented parent follow-up' }, parent_node_ids: ['99999'] }], ...meta }),
    /node not found/);
    const other = store.createTask({ name: 'Other task', description: 'Separate graph',
      goal: 'Keep graph boundaries separate', mode: 'offline', ...meta });
    const otherGoal = (store.explorationGraph(String(other.id)).nodes as Array<{ id: string; type: string }>)
      .find(node => node.type === 'goal')!;
    assert.throws(() => store.addPlannerIntents({ task_id: taskId, goal_id: goal.id,
      intents: [{ payload: { summary: 'Foreign parent follow-up' }, parent_node_ids: [otherGoal.id] }], ...meta }),
    /node not found in task/);
    assert.throws(() => store.addPlannerIntents({ task_id: taskId, goal_id: goal.id,
      intents: [
        { payload: { summary: 'Valid parent, rolled back' }, parent_node_ids: [String(fact.id)] },
        { payload: { summary: 'Invalid parent, blocks batch' }, parent_node_ids: ['99999'] },
      ], ...meta }), /node not found/);
    assert.equal((store.explorationGraph(taskId).nodes as unknown[]).length, before);
  } finally {
    store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});

test('planner context retains older intent question, result limit, and graph edge after newer facts', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-planner-history-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  try {
    const meta = { actor: 'test', provenance: 'synthetic history fixture' };
    const task = store.createTask({ name: 'Graph memory', description: 'Owned synthetic fixture',
      goal: 'Find a bounded authority handoff', mode: 'offline', ...meta });
    const taskId = String(task.id);
    const goal = (store.explorationGraph(taskId).nodes as Array<{ id: string; type: string }>)
      .find(node => node.type === 'goal')!;
    const [prior] = store.addPlannerIntents({ task_id: taskId, goal_id: goal.id,
      intents: [{ payload: {
        summary: 'Check enclave provisioning caller access',
        foothold: 'An ordinary process on the parent instance',
        consumer: 'The enclave provisioning RPC listener',
        protected_effect: 'A legitimate provisioning request is denied',
        completion_criterion: 'Determine whether an ordinary host process can reach the RPC listener',
      }, parent_node_ids: [goal.id] }], ...meta });
    const fact = store.addNode({ task_id: taskId, kind: 'fact', state: 'confirmed',
      payload: { summary: 'Slot occupancy is source supported',
        limit: 'Ordinary host reachability is unresolved without new platform access evidence' }, ...meta });
    store.addEdge({ task_id: taskId, src: String(prior.id), dst: String(fact.id), rel: 'yields', ...meta });
    for (let i = 0; i < 28; i++) {
      store.addNode({ task_id: taskId, kind: 'fact', state: 'confirmed',
        payload: { summary: `Unrelated newer source observation ${i}` }, ...meta });
    }
    const context = plannerGraphContext(store.plannerAnchors(taskId));
    assert.match(context, /Check enclave provisioning caller access/);
    assert.match(context, /Ordinary host reachability is unresolved/);
    assert.match(context, new RegExp(`${prior.id}y${fact.id}`));
    assert.match(context, /Unrelated newer source observation 27/);
    assert.match(context, /Earlier rows are compact decision memory/);
    assert.ok(context.length < 30000);
  } finally {
    store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});

test('worker receives exact parent outcome after it falls outside recent planner anchors', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-worker-ancestry-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  try {
    const meta = { actor: 'test', provenance: 'synthetic worker ancestry fixture' };
    const task = store.createTask({ name: 'Worker ancestry', description: 'Owned synthetic fixture',
      goal: 'Find a bounded authority handoff', mode: 'offline', ...meta });
    const taskId = String(task.id);
    const goal = (store.explorationGraph(taskId).nodes as Array<{ id: string; type: string }>)
      .find(node => node.type === 'goal')!;
    const [prior] = store.addPlannerIntents({ task_id: taskId, goal_id: goal.id,
      intents: [{ payload: { summary: 'Trace the first synthetic delegated reader',
        protected_effect: 'A protected synthetic record changes' }, parent_node_ids: [goal.id] }], ...meta });
    const hint = store.addNode({ task_id: taskId, kind: 'hint', state: 'active', payload: {
      memory_outcome: 'The delegated reader rejects the low privilege fixture author.',
      memory_limit: 'The alternate queued reader remains unexamined.',
      memory_reopen: 'A first party source path reaches the queued reader.',
      report: 'Verbose report must not be copied into worker context.',
    }, ...meta });
    store.addEdge({ task_id: taskId, src: String(prior.id), dst: String(hint.id), rel: 'yields', ...meta });
    const [next] = store.addPlannerIntents({ task_id: taskId, goal_id: goal.id,
      intents: [{ payload: { summary: 'Trace the alternate queued reader' },
        parent_node_ids: [String(hint.id)] }], ...meta });
    for (let i = 0; i < 170; i++) {
      store.addNode({ task_id: taskId, kind: 'fact', state: 'confirmed',
        payload: { summary: `Unrelated newer fixture observation ${i}` }, ...meta });
    }
    assert.ok(!(store.plannerAnchors(taskId).nodes as Array<{ id: string }>).some(node =>
      node.id === String(hint.id)));
    const anchors = store.workerAnchors(taskId, String(next.id));
    const context = workerGraphContext(anchors, String(next.id), 2_600);
    assert.match(context, new RegExp(`#${hint.id} hint .* parent`));
    assert.match(context, /delegated reader rejects the low privilege fixture author/);
    assert.match(context, /alternate queued reader remains unexamined/);
    assert.match(context, new RegExp(`#${prior.id} intent`));
    assert.doesNotMatch(context, /Verbose report/);
    assert.doesNotMatch(context, /Unrelated newer fixture observation/);
    assert.ok(context.length <= 2_600);
  } finally {
    store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});

test('planner context keeps a bounded index of old decisions alongside recent reports', () => {
  const nodes: Array<Record<string, unknown>> = [{ id: '1', type: 'goal', state: 'open',
    payload: JSON.stringify({ summary: 'Find an authorized synthetic authority handoff' }) }];
  const edges: Array<Record<string, unknown>> = [];
  for (let id = 2; id <= 81; id++) {
    const intent = id % 2 === 0;
    nodes.push({ id: String(id), type: intent ? 'intent' : 'hint',
      state: intent ? 'done' : 'active',
      payload: JSON.stringify(intent ? {
        summary: `Synthetic boundary ${id}: trace a distinct delegated write path`,
        protected_effect: 'A restricted fixture changes a protected local record.',
        completion_criterion: 'Stop after tracing the exact authority handoff and one falsifier.',
        prior_difference: 'A different actor and consumer than the earlier source route.',
      } : {
        memory_outcome: `Source gate ${id} denies the restricted fixture actor.`,
        memory_limit: 'No protected state changed; the downstream consumer was not reached.',
        memory_reopen: 'A new first-party caller path reaches that consumer.',
        report: 'The synthetic source review found no reachable protected write. '.repeat(14),
      }) });
    edges.push({ src: String(id - 1), dst: String(id), rel: intent ? 'spawns' : 'yields' });
  }
  const context = plannerGraphContext({ nodes, edges });
  assert.equal(context.split('\n').filter(line => /^#\d+ (goal|intent|hint)/.test(line)).length, 81);
  assert.match(context, /#2 intent \(done\)/);
    assert.match(context, /#3 hint \(active\)/);
    assert.match(context, /No protected state changed/);
  assert.match(context, /#80 intent \(done\)/);
  assert.match(context, /unverified_worker_report/);
  assert.ok(context.length < 16_500);
  const lean = plannerGraphContext({ nodes, edges }, 10_000, 900);
  const detailed = plannerGraphContext({ nodes, edges }, 24_000, 3_000);
  assert.ok(lean.length < context.length);
  assert.ok(detailed.length > context.length);
  assert.equal(lean.split('\n').filter(line => /^#\d+ (?:goal|intent|hint|[gih]:)/.test(line)).length, 81);
  assert.match(lean, /#80 intent \(done\)/, 'lean mode preserves the newest lineage');
});

test('planner packet rejects prose, review candidates, and stale free-slot counts', async () => {
  assert.throws(() => parsePlannerPacket({ task_id: '1', role: 'planner', status: 'completed',
    job_id: 'p', final_summary: 'Here is my plan' }, '1'), /JSON packet/);
  assert.throws(() => parsePlannerPacket({ task_id: '1', role: 'planner', status: 'completed',
    job_id: 'p', final_summary: JSON.stringify({ decision: 'NO_AUTHORIZED_ROUTE',
      rationale: 'The current synthetic lead family was exhausted.' }) }, '1'),
  /planner packet is invalid: gate/);
  assert.equal(parsePlannerPacket({ task_id: '1', role: 'planner', status: 'completed',
    job_id: 'p', final_summary: JSON.stringify({ decision: 'NO_AUTHORIZED_ROUTE',
      gate: 'required_source_unavailable', rationale: 'The required synthetic source is unavailable.' }) }, '1')
    .packet.decision, 'NO_AUTHORIZED_ROUTE');
  const { parent_node_ids: _omitted, ...orphan } = first;
  assert.throws(() => parsePlannerPacket({ task_id: '1', role: 'planner', status: 'completed',
    job_id: 'p', final_summary: JSON.stringify({ decision: 'NEXT_INTENTS',
      rationale: 'An orphan intent must not be accepted', intents: [orphan] }) }, '1'),
  /planner packet is invalid/);
  assert.throws(() => parsePlannerPacket({ task_id: '1', role: 'planner', status: 'completed',
    job_id: 'p', final_summary: JSON.stringify({ decision: 'NEXT_INTENTS',
      rationale: 'Extra planner metadata is not dispatched',
      intents: [{ ...first, controls: 'This belongs inside worker_prompt' }] }) }, '1'),
  /planner packet is invalid: intents\.0 \(unexpected keys: controls\)/);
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

test('planner accepts a substantive renewal pivot and reports safe length feedback', () => {
  const pivot = 'Inspect a distinct synthetic source boundary and independent actor route. '.repeat(8).slice(0, 506);
  const base = { decision: 'RENEW_HYPOTHESES',
    rationale: 'The previous synthetic path has no protected effect or independent actor.', pivot };
  const snapshot = { task_id: '1', role: 'planner', status: 'completed', job_id: 'p',
    final_summary: JSON.stringify(base) };
  assert.equal(parsePlannerPacket(snapshot, '1').packet.decision, 'RENEW_HYPOTHESES');
  assert.throws(() => parsePlannerPacket({ ...snapshot,
    final_summary: JSON.stringify({ ...base, pivot: 'x'.repeat(1201) }) }, '1'),
  /planner packet is invalid: pivot \(maximum 1200 characters\)/);
});

test('planner normalizes simple graph ID notation and gives actionable safe feedback', () => {
  const base = { decision: 'NEXT_INTENTS',
    rationale: 'A bounded synthetic source question can test one proposed handoff.',
    intents: [first] };
  for (const supplied of ['#2', ' 2 ', 2]) {
    const raw = JSON.stringify({ ...base, intents: [{ ...first, parent_node_ids: [supplied] }] });
    const parsed = parsePlannerPacket({ task_id: '1', role: 'planner', status: 'completed',
      job_id: 'p', final_summary: raw }, '1');
    assert.equal(parsed.packet.decision, 'NEXT_INTENTS');
    if (parsed.packet.decision === 'NEXT_INTENTS') {
      assert.deepEqual(parsed.packet.intents[0].parent_node_ids, ['2']);
    }
    assert.equal(parsed.packet_sha256, createHash('sha256').update(raw).digest('hex'));
  }
  const invalid = JSON.stringify({ ...base,
    intents: [{ ...first, parent_node_ids: ['new source node'] }] });
  assert.throws(() => parsePlannerPacket({ task_id: '1', role: 'planner',
    status: 'completed', job_id: 'p', final_summary: invalid }, '1'),
  /intents\.0\.parent_node_ids\.0 \(expected an existing graph node ID containing digits only\)/);
});
