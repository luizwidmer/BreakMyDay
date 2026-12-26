import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { GraphStore } from '../store.js';
import { sharedKnowledgeContext } from '../knowledge-context.js';
import { workerMemory } from '../worker-memory.js';
import { knowledgeForAssignment } from '../codex-app-server.js';

test('shared research knowledge persists, retrieves narrowly, and can be superseded', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-knowledge-'));
  const path = join(dir, 'state.sqlite');
  try {
    let store = new GraphStore(path);
    const meta = { actor: 'test curator', provenance: 'synthetic source note' };
    const source = store.createTask({ name: 'Source task', description: 'Synthetic source review',
      goal: 'Trace a tenant boundary', mode: 'offline', ...meta });
    const another = store.createTask({ name: 'Other task', description: 'Independent synthetic review',
      goal: 'Trace a different tenant boundary', mode: 'offline', ...meta });
    const input = { kind: 'mechanism' as const, title: 'Tenant alias identity collision',
      summary: 'A normalized tenant name and hash may select one backing alias for two identities.',
      applicability: 'An authenticated tenant chooser reaches a name-derived object store.',
      falsifier: 'The final object access checks the selected tenant identity independently.',
      tags: ['tenant', 'alias', 'identity'], evidence_level: 'source_supported' as const,
      source_ref: 'https://example.test/first-party/source', source_task_id: String(source.id), ...meta };
    const created = store.addKnowledge(input);
    assert.equal(store.addKnowledge(input).id, created.id);
    assert.equal(store.listKnowledge().length, 1);
    assert.equal(store.searchKnowledge('tenant alias backing identity')[0]?.id, created.id);
    assert.ok(store.getTask(String(another.id)));
    const context = sharedKnowledgeContext(store.searchKnowledge('tenant alias identity'));
    assert.match(context, /K#\d+ \[source_supported\]/);
    assert.match(context, /not authorization or proof/);
    assert.ok(context.length < 1800);
    store.close();
    store = new GraphStore(path);
    assert.equal(store.searchKnowledge('tenant alias')[0]?.id, created.id);
    const updated = store.updateKnowledge({ id: String(created.id), expected_version: Number(created.version),
      status: 'superseded', ...meta });
    assert.equal(updated.version, 2);
    assert.deepEqual(store.searchKnowledge('tenant alias'), []);
    assert.equal(store.listKnowledge()[0]?.status, 'superseded');
    assert.throws(() => store.updateKnowledge({ id: String(created.id), expected_version: 1,
      status: 'active', ...meta }), /changed/);
    store.close();
  } finally {
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});

test('shared knowledge rejects raw proof references and credential-like content', () => {
  const store = new GraphStore(':memory:');
  try {
    const base = { kind: 'negative' as const, title: 'Synthetic negative',
      summary: 'The local synthetic authority gate denied a read.',
      applicability: 'Owned fixture only.', falsifier: 'A later privileged read succeeds.',
      tags: ['fixture'], evidence_level: 'lab_observed' as const,
      source_ref: 'research/synthetic/RESULT.md', actor: 'test', provenance: 'synthetic fixture' };
    assert.throws(() => store.addKnowledge({ ...base,
      source_ref: 'evidence/raw/response.json' }), /raw evidence/);
    assert.throws(() => store.addKnowledge({ ...base,
      summary: 'Token sk-syntheticcredential12345 grants access.' }), /credential/);
  } finally { store.close(); }
});

test('worker result capsules keep a bounded outcome and an exact reopen condition', () => {
  const capsule = workerMemory('Memory outcome: Source gate denies the low-privilege actor.\n' +
    'Memory limit: No protected customer effect was reached.\n' +
    'Memory reopen: New first-party caller route grants the actor a trusted token.\n' +
    'Additional detailed report follows.');
  assert.equal(capsule.outcome, 'Source gate denies the low-privilege actor.');
  assert.match(capsule.reopen, /first-party caller route/);
  const markdown = workerMemory('- **Memory outcome:** The actor could not reach the build.\n' +
    '- **Memory limit:** The project role and approval rules remain unknown.\n' +
    '- **Memory reopen:** A first-party grant exposes the project to that actor.');
  assert.equal(markdown.outcome, 'The actor could not reach the build.');
  assert.match(markdown.limit, /project role and approval rules/);
  assert.match(markdown.reopen, /first-party grant/);
  assert.ok(workerMemory('A plain legacy report.').outcome.includes('plain legacy report'));
});

test('stored Markdown worker capsules are repaired without changing their original report', () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic worker report' };
    const task = store.createTask({ name: 'Capsule repair', description: 'Synthetic fixture',
      goal: 'Review one authority handoff', mode: 'offline', ...meta });
    const report = '**Memory outcome:** The first source route is denied.\n' +
      '**Memory limit:** The caller grant remains unknown.\n' +
      '**Memory reopen:** A first-party grant is found.';
    const hint = store.addNode({ task_id: String(task.id), kind: 'hint', state: 'active',
      origin: 'worker', payload: { report, memory_outcome: '**Memory outcome:** The first source route is denied.',
        memory_limit: '', memory_reopen: '' }, ...meta });
    assert.equal(store.repairWorkerMemoryCapsules(), 1);
    const repaired = JSON.parse(String(store.getNode(String(task.id), String(hint.id)).payload));
    assert.equal(repaired.report, report);
    assert.equal(repaired.memory_outcome, 'The first source route is denied.');
    assert.equal(repaired.memory_limit, 'The caller grant remains unknown.');
    assert.equal(repaired.memory_reopen, 'A first-party grant is found.');
    assert.equal(store.repairWorkerMemoryCapsules(), 0);
  } finally { store.close(); }
});

test('planner and worker retrieve intent-specific knowledge before a long task goal', () => {
  const store = new GraphStore(':memory:');
  try {
    const meta = { actor: 'test', provenance: 'synthetic source note' };
    const task = store.createTask({ name: 'Research', description: 'Synthetic source review',
      goal: Array.from({ length: 40 }, (_, index) => `generic${index}`).join(' '),
      mode: 'offline', ...meta });
    const intent = store.addNode({ task_id: String(task.id), kind: 'intent', state: 'open',
      payload: { summary: 'Trace a tenant alias collision', controlled_artifact: 'tenant alias',
        consumer: 'object store', protected_effect: 'cross-tenant read' }, ...meta });
    const entry = store.addKnowledge({ kind: 'mechanism', title: 'Tenant alias identity collision',
      summary: 'A name-derived alias may select one backing object for two identities.',
      applicability: 'Tenant chooser reaches a name-derived object store.',
      falsifier: 'A later tenant check denies the read.', tags: ['tenant', 'alias'],
      evidence_level: 'source_supported', source_ref: 'https://example.test/source', ...meta });
    const worker = knowledgeForAssignment(store, store.getTask(String(task.id)), 'worker',
      String(intent.id), undefined);
    const planner = knowledgeForAssignment(store, store.getTask(String(task.id)), 'planner',
      undefined, store.plannerAnchors(String(task.id)));
    assert.match(worker, new RegExp(`K#${entry.id} `));
    assert.match(planner, new RegExp(`K#${entry.id} `));
  } finally { store.close(); }
});
