import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { ExternalWorkerManager, buildResearchAssignmentPrompt, buildRoleInstructions, openaiTurnAccess, parseOpenAIModels,
  requireOpenAIModelEffort, requireOpenAIModelProgram, safeDiagnostic } from '../codex-app-server.js';
import { assertOpenAILaunchSelectionUnchanged, captureOpenAILaunchSelection } from '../launch-confirmation.js';
import { GraphStore } from '../store.js';

test('Codex access-program parameter is explicit for OpenAI and absent for external providers', () => {
  assert.deepEqual(openaiTurnAccess('standard'), { cyberAccessProgram: 'standard' });
  assert.deepEqual(openaiTurnAccess('daybreakBlue'), { cyberAccessProgram: 'daybreakBlue' });
  assert.deepEqual(openaiTurnAccess(undefined), {});
  const models = parseOpenAIModels({ data: [
    { id: 'gpt-6.1-sol', displayName: 'GPT-6.1-Sol',
      availableAccessPrograms: { cyber: ['standard'] },
      supportedReasoningEfforts: [{ reasoningEffort: 'high', description: '' }] },
    { id: 'gpt-6-luna', displayName: 'GPT-6-Luna',
      availableAccessPrograms: { cyber: ['standard', 'daybreakBlue'] },
      supportedReasoningEfforts: [{ reasoningEffort: 'max', description: '' }] },
    { id: 'gpt-daybreak-blue-latest', displayName: 'Daybreak Blue',
      availableAccessPrograms: { cyber: ['daybreakBlue'] } },
  ] });
  assert.deepEqual(models.map(model => [model.id, model.standard_available, model.daybreak_blue_available]), [
    ['gpt-6.1-sol', true, false], ['gpt-6-luna', true, true],
    ['gpt-daybreak-blue-latest', false, true],
  ]);
  assert.equal(models.some(model => model.id === 'gpt-6.1-sol' && model.daybreak_blue_available), false);
  assert.throws(() => requireOpenAIModelProgram(models, 'gpt-6.1-sol', 'daybreakBlue'),
    /daybreakBlue is unavailable for gpt-6\.1-sol/);
  assert.doesNotThrow(() => requireOpenAIModelProgram(models, 'gpt-6.1-sol', 'standard'));
  assert.doesNotThrow(() => requireOpenAIModelProgram(models, 'gpt-6-luna', 'daybreakBlue'));
  assert.throws(() => requireOpenAIModelProgram(models, 'gpt-unknown', 'standard'), /unavailable/);
  assert.doesNotThrow(() => requireOpenAIModelEffort(models, 'gpt-6.1-sol', 'high'));
  assert.doesNotThrow(() => requireOpenAIModelEffort(models, 'gpt-6-luna', 'max'));
  assert.throws(() => requireOpenAIModelEffort(models, 'gpt-6-luna', 'high'), /unavailable/);
});

test('cybersecurity content blocks name the selected access program', () => {
  const message = safeDiagnostic('This content was flagged for possible cybersecurity risk. Confirm access_programs.cyber.');
  assert.match(message, /blocked this cybersecurity request under the selected access program/);
  assert.doesNotMatch(message, /provider or harness failed/);
  assert.equal(safeDiagnostic('Upstream request failed: ECONNRESET'),
    'Codex provider network connection failed');
});

test('turn usage waits for authoritative thread totals after completion', () => {
  const store = new GraphStore(':memory:');
  try {
    const manager = new ExternalWorkerManager(store) as unknown as {
      onEvent: (job: Record<string, unknown>, event: Record<string, unknown>) => void;
    };
    let closed = 0;
    const job: Record<string, unknown> = { role: 'worker', status: 'running', tool_failure: false,
      session: { close: () => { closed++; } } };
    manager.onEvent(job, { method: 'turn/completed', params: { turn: { status: 'completed' } } });
    manager.onEvent(job, { method: 'rawResponse/completed', params: { usage: {
      totalTokens: 40, inputTokens: 30, cachedInputTokens: 5, cacheWriteInputTokens: 0,
      outputTokens: 10, reasoningOutputTokens: 2 } } });
    assert.equal(job.status, 'running');
    assert.equal(closed, 0);
    manager.onEvent(job, { method: 'thread/tokenUsage/updated', params: { tokenUsage: { total: {
      totalTokens: 55, inputTokens: 40, cachedInputTokens: 8, cacheWriteInputTokens: 0,
      outputTokens: 15, reasoningOutputTokens: 3 } } } });
    assert.equal(job.status, 'completed');
    assert.equal((job.usage as Record<string, number>).totalTokens, 55);
    assert.equal(closed, 1);
  } finally { store.close(); }
});

test('native and external assignments give role-specific safe handoffs to the lead chat', () => {
  const plannerInstructions = buildRoleInstructions('planner');
  const workerInstructions = buildRoleInstructions('worker');
  const planner = buildResearchAssignmentPrompt('planner', 'Synthetic offline workspace only',
    'Plan a bounded check', 'daybreakBlue',
    { max_parallel_workers: 12, active_workers: 8, available_slots: 4 },
    'Existing task graph anchors:\n#7 fact (confirmed): "First route denied"');
  const worker = buildResearchAssignmentPrompt('worker', 'Synthetic offline workspace only',
    'Run a bounded check', undefined, undefined,
    'Relevant task graph ancestry for intent #9:\n#7 hint (active) parent: prior source gate');
  assert.match(planner, /OpenAI access program daybreakBlue/);
  assert.match(plannerInstructions, /Return ONLY one JSON object/);
  assert.match(plannerInstructions, /NEXT_INTENTS/);
  assert.match(plannerInstructions, /FRONTIER_SCOUTS/);
  assert.match(planner, /limit 12; 8 active; 4 available/);
  assert.match(planner, /Fill as many current slots as independent justified finite assignments allow, up to 4/);
  assert.match(planner, /unfilled_slots_reason/);
  assert.match(planner, /#7 fact \(confirmed\)/);
  assert.match(plannerInstructions, /parent_node_ids/);
  assert.match(plannerInstructions, /at most one worker on that prerequisite/);
  assert.match(plannerInstructions, /do not run shell searches, new source reviews, or labs yourself/);
  assert.match(plannerInstructions, /scout need not presuppose an already-proven exploit chain/);
  assert.match(plannerInstructions, /A missing proof of a proposed link is not by itself a reason to leave the worker slot idle/);
  assert.match(plannerInstructions, /bridge will not park an empty campaign in a periodic wait/);
  assert.ok(planner.indexOf('Task worker capacity now') < planner.indexOf('Existing task graph anchors'));
  const nextPlanner = buildResearchAssignmentPrompt('planner', 'Synthetic offline workspace only',
    'Plan a bounded check', 'daybreakBlue',
    { max_parallel_workers: 12, active_workers: 9, available_slots: 3 },
    'Existing task graph anchors:\n#8 fact (confirmed): "Second route denied"');
  assert.equal(planner.split('Task worker capacity now')[0],
    nextPlanner.split('Task worker capacity now')[0]);
  assert.doesNotMatch(planner, /at most five/);
  assert.match(plannerInstructions, /Do not dispatch workers/);
  assert.match(workerInstructions, /actions taken, observed effect/);
  assert.doesNotMatch(worker, /OpenAI access program/);
  assert.doesNotMatch(worker, /Task worker capacity now/);
  assert.match(worker, /#7 hint \(active\) parent: prior source gate/);
  for (const prompt of [planner, worker]) {
    assert.match(prompt, /Scope and permission summary: Synthetic offline workspace only/);
    assert.match(prompt, /Do not promote a lead to a finding without inspected proof/);
  }
  assert.match(plannerInstructions, /Never include credentials, tokens, signed URLs/);
  assert.match(workerInstructions, /Do not include raw request or response bodies, credentials, tokens, signed URLs/);
  assert.match(workerInstructions, /preserve original proof locally/);
  assert.equal((plannerInstructions + planner).match(/Return ONLY one JSON object/g)?.length, 1);
  assert.equal((workerInstructions + worker).match(/Memory outcome:/g)?.length, 1);
  assert.doesNotMatch(planner, /Do not dispatch workers/);
  assert.doesNotMatch(worker, /Memory outcome:/);
  const catalogInstructions = buildRoleInstructions('worker', 'C:/plugin/skills/README.md');
  assert.match(catalogInstructions, /skill catalog at C:\/plugin\/skills\/README\.md/);
  assert.match(catalogInstructions, /read only the relevant specialist skill/);
  assert.match(catalogInstructions, /orchestration skill is for the lead chat/);
});

test('external provider dispatch refuses a Daybreak preference before contacting provider', async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-external-daybreak-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  try {
    const meta = { actor: 'test', provenance: 'synthetic offline' };
    store.upsertProviderProfile({ id: 'p_synthetic', name: 'Synthetic',
      base_url: 'http://127.0.0.1:1234/v1', model: 'test-model' });
    const task = store.createTask({ name: 'External mismatch', description: 'No target',
      goal: 'Refuse implicit fallback', mode: 'offline',
      worker_model: 'api:p_synthetic/test-model', worker_access_program: 'daybreakBlue', ...meta });
    const taskId = String(task.id);
    const intent = store.addNode({ task_id: taskId, kind: 'intent', state: 'open',
      payload: { summary: 'Synthetic intent' }, ...meta });
    const open = store.setTaskStatus({ task_id: taskId, status: 'open', reason: 'Synthetic check',
      expected_version: Number(task.version), ...meta });
    await assert.rejects(new ExternalWorkerManager(store).launch({ task_id: taskId,
      intent_id: String(intent.id), role: 'worker', prompt: 'No action',
      scope_summary: 'Synthetic local policy check only.', workspace_dir: process.cwd(),
      expected_version: Number(open.version) }), /Daybreak Blue cannot be used/);
  } finally {
    store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe external test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});

test('planner and worker OpenAI programs are independent and intent override is versioned', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-openai-access-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  try {
    const meta = { actor: 'test', provenance: 'synthetic offline' };
    const task = store.createTask({ name: 'Separate access modes', description: 'No target',
      goal: 'Check exact saved model and access selection', mode: 'offline',
      planner_model: 'gpt-6.1-sol', planner_access_program: 'standard',
      worker_model: 'gpt-6-luna', worker_access_program: 'daybreakBlue', ...meta });
    const taskId = String(task.id);
    const intent = store.addNode({ task_id: taskId, kind: 'intent', state: 'open',
      payload: { summary: 'Synthetic intent' }, ...meta });
    const plannerInput = { task_id: taskId, role: 'planner' as const,
      expected_version: Number(task.version) };
    const workerInput = { task_id: taskId, role: 'worker' as const, intent_id: String(intent.id),
      expected_version: Number(task.version) };
    const planner = captureOpenAILaunchSelection(store, plannerInput);
    assert.deepEqual([planner.model, planner.access_program], ['gpt-6.1-sol', 'standard']);
    const beforeOverride = captureOpenAILaunchSelection(store, workerInput);
    assert.deepEqual([beforeOverride.model, beforeOverride.access_program], ['gpt-6-luna', 'daybreakBlue']);
    const changed = store.setIntentWorkerModel({ task_id: taskId, intent_id: String(intent.id),
      access_program_override: 'standard', expected_version: Number(intent.version), ...meta });
    assert.equal(changed.worker_access_program_override, 'standard');
    assert.throws(() => assertOpenAILaunchSelectionUnchanged(store, workerInput, beforeOverride),
      /version conflict|changed/);
    const afterOverride = { ...workerInput, expected_version: Number(store.getTask(taskId).version) };
    const selected = captureOpenAILaunchSelection(store, afterOverride);
    assert.equal(selected.model, 'gpt-6-luna');
    assert.equal(selected.access_program, 'standard');
    const nodes = store.explorationGraph(taskId).nodes as Array<{ id: string; requested_worker_access_program: string }>;
    assert.equal(nodes.find(node => node.id === String(intent.id))?.requested_worker_access_program, 'standard');
    store.setIntentWorkerModel({ task_id: taskId, intent_id: String(intent.id),
      access_program_override: null, expected_version: Number(changed.version), ...meta });
    const restored = captureOpenAILaunchSelection(store,
      { ...workerInput, expected_version: Number(store.getTask(taskId).version) });
    assert.equal(restored.access_program, 'daybreakBlue');
    assert.throws(() => store.setTaskModels({ task_id: taskId, planner_access_program: 'unsupported' as never,
      expected_version: Number(store.getTask(taskId).version), ...meta }), /access program/);
  } finally {
    store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe access test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});
