import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { GraphStore } from '../store.js';

const dirs: string[] = [];
function fixture(): { path: string; store: GraphStore } {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-'));
  dirs.push(dir);
  const path = join(dir, 'state.sqlite');
  return { path, store: new GraphStore(path) };
}
afterEach(() => {
  const root = resolve(process.cwd()) + sep;
  for (const dir of dirs.splice(0)) {
    const target = resolve(dir);
    if (!target.startsWith(root) || !basename(target).startsWith('.test-tmp-')) throw new Error('unsafe test cleanup target');
    rmSync(target, { recursive: true, force: true });
  }
});
const meta = { actor: 'researcher', provenance: 'synthetic-test' };

test('task creation is paused metadata with the initial exploration graph', () => {
  const { path, store } = fixture();
  const task = store.createTask({ name: 'Test', description: 'Owned synthetic lab', goal: 'Prove controlled marker', mode: 'owned_lab', ...meta });
  assert.equal(task.status, 'paused');
  assert.equal(task.paused, true);
  assert.equal(task.version, 1);
  const graph = store.explorationGraph(String(task.id));
  assert.equal((graph.nodes as unknown[]).length, 2);
  assert.equal((graph.edges as unknown[]).length, 1);
  assert.equal(graph.task_status, 'paused');
  assert.equal(graph.campaign_status, null);
  store.close();
  const reopened = new GraphStore(path);
  assert.equal(reopened.getTask(String(task.id)).status, 'paused');
  reopened.close();
});

test('large exploration graphs retain the goal and newest work with only visible links', () => {
  const store = new GraphStore(':memory:');
  try {
    const task = store.createTask({ name: 'Long graph', description: 'Synthetic history',
      goal: 'Track a long synthetic research chain', mode: 'offline', ...meta });
    const taskId = String(task.id);
    const initial = store.explorationGraph(taskId).nodes as Array<{ id: string; type: string }>;
    const goal = initial.find(node => node.type === 'goal')!;
    const old = store.addNode({ task_id: taskId, kind: 'fact', state: 'confirmed',
      payload: { summary: 'Old synthetic observation' }, ...meta });
    let newest = old;
    for (let i = 0; i < 1999; i++) {
      newest = store.addNode({ task_id: taskId, kind: 'fact', state: 'confirmed',
        payload: { summary: `Synthetic observation ${i}` }, ...meta });
    }
    store.addEdge({ task_id: taskId, src: goal.id, dst: String(newest.id),
      rel: 'derived_from', ...meta });
    store.addEdge({ task_id: taskId, src: String(old.id), dst: String(newest.id),
      rel: 'derived_from', ...meta });
    const asset = store.upsertAsset({ kind: 'app', value: 'synthetic-long-graph',
      label: 'Synthetic long graph', ...meta });
    store.linkTaskAsset({ task_id: taskId, asset_id: String(asset.id),
      in_scope: true, tested: false, ...meta });
    store.anchorNodeAsset({ task_id: taskId, node_id: String(old.id),
      asset_id: String(asset.id), ...meta });
    store.anchorNodeAsset({ task_id: taskId, node_id: String(newest.id),
      asset_id: String(asset.id), ...meta });
    const graph = store.explorationGraph(taskId);
    const nodes = graph.nodes as Array<{ id: string }>;
    const ids = new Set(nodes.map(node => node.id));
    assert.equal(nodes.length, 2000);
    assert.equal(graph.total_nodes, 2002);
    assert.equal(graph.truncated, true);
    assert.ok(ids.has(goal.id));
    assert.ok(ids.has(String(newest.id)));
    assert.ok(!ids.has(String(old.id)));
    const edges = graph.edges as Array<{ src: string; dst: string }>;
    assert.ok(edges.every(edge => ids.has(edge.src) && ids.has(edge.dst)));
    assert.ok(edges.some(edge => edge.src === goal.id && edge.dst === String(newest.id)));
    assert.ok(!edges.some(edge => edge.src === String(old.id)));
    const anchors = graph.anchors as Array<{ node_id: string }>;
    assert.ok(anchors.some(anchor => anchor.node_id === String(newest.id)));
    assert.ok(!anchors.some(anchor => anchor.node_id === String(old.id)));
  } finally { store.close(); }
});

test('older campaign databases gain a persistent hypothesis renewal counter', () => {
  const { path, store } = fixture();
  const task = store.createTask({ name: 'Migration', description: 'Synthetic local source',
    goal: 'Review a bounded source path', mode: 'offline', ...meta });
  store.setTaskStatus({ task_id: String(task.id), status: 'open', reason: 'synthetic review',
    expected_version: Number(task.version), ...meta });
  store.saveCampaign({ task_id: String(task.id),
    scope_summary: 'Only local synthetic source files; no network.',
    planner_prompt: 'Review one bounded source path.', workspace_dir: process.cwd() });
  store.addNode({ task_id: String(task.id), kind: 'intent', state: 'running',
    payload: { summary: 'Synthetic worker still running' }, ...meta });
  assert.equal(store.explorationGraph(String(task.id)).campaign_status, 'running');
  assert.equal(store.coverageGraph(String(task.id)).campaign_status, 'running');
  assert.equal(store.explorationGraph(String(task.id)).running_intents, 1);
  assert.equal(store.coverageGraph(String(task.id)).running_intents, 1);
  store.close();
  const oldDb = new DatabaseSync(path);
  oldDb.exec('ALTER TABLE campaigns DROP COLUMN hypothesis_renewals');
  oldDb.exec('ALTER TABLE campaigns DROP COLUMN planner_backlog_json');
  oldDb.close();
  const reopened = new GraphStore(path);
  assert.equal(reopened.getCampaign(String(task.id))?.hypothesis_renewals, 0);
  assert.deepEqual(reopened.plannerBacklog(String(task.id)), []);
  reopened.setCampaignHypothesisRenewals(String(task.id), 2);
  reopened.setCampaignBacklog(String(task.id), [
    'Trace a separate synthetic authority handoff after new caller evidence arrives.']);
  reopened.close();
  const persisted = new GraphStore(path);
  assert.equal(persisted.getCampaign(String(task.id))?.hypothesis_renewals, 2);
  assert.match(persisted.plannerBacklog(String(task.id))[0], /separate synthetic authority/);
  persisted.saveCampaign({ task_id: String(task.id),
    scope_summary: 'Only local synthetic source files; no network.',
    planner_prompt: 'Review one bounded source path.', workspace_dir: process.cwd() });
  assert.equal(persisted.plannerBacklog(String(task.id)).length, 1,
    'a same-brief resume keeps deferred ideas');
  persisted.saveCampaign({ task_id: String(task.id),
    scope_summary: 'Only local synthetic source files; no network.',
    planner_prompt: 'Review a different bounded source path.', workspace_dir: process.cwd() });
  assert.deepEqual(persisted.plannerBacklog(String(task.id)), [],
    'a changed brief clears stale deferred ideas');
  persisted.close();
});

test('worker parallelism is persisted, bounded, and versioned', () => {
  const { path, store } = fixture();
  const task = store.createTask({ name: 'Parallel', description: 'Synthetic', goal: 'Independent intents',
    mode: 'offline', ...meta });
  assert.equal(task.max_parallel_workers, 3);
  assert.throws(() => store.setTaskParallelism({ task_id: String(task.id), max_parallel_workers: 0,
    expected_version: 1, ...meta }), /positive integer/);
  const changed = store.setTaskParallelism({ task_id: String(task.id), max_parallel_workers: 12,
    expected_version: 1, ...meta });
  assert.equal(changed.max_parallel_workers, 12);
  assert.equal(changed.version, 2);
  assert.equal(store.explorationGraph(String(task.id)).max_parallel_workers, 12);
  assert.throws(() => store.setTaskParallelism({ task_id: String(task.id), max_parallel_workers: 2,
    expected_version: 1, ...meta }), /version conflict/);
  store.close();
  const reopened = new GraphStore(path);
  assert.equal(reopened.getTask(String(task.id)).max_parallel_workers, 12);
  reopened.close();
});

test('context mode persists with version checks and prompt size accounting distinguishes missing telemetry', () => {
  const { path, store } = fixture();
  const task = store.createTask({ name: 'Context', description: 'Synthetic', goal: 'Review one fixture',
    mode: 'offline', ...meta });
  const taskId = String(task.id);
  assert.equal(task.context_mode, 'balanced');
  const changed = store.setTaskContextMode({ task_id: taskId, context_mode: 'lean',
    expected_version: 1, ...meta });
  assert.equal(changed.context_mode, 'lean');
  assert.equal(store.explorationGraph(taskId).context_mode, 'lean');
  assert.throws(() => store.setTaskContextMode({ task_id: taskId, context_mode: 'detailed',
    expected_version: 1, ...meta }), /version conflict/);
  store.trackCampaignJob({ task_id: taskId, job_id: 'synthetic-planner', role: 'planner', prompt_chars: 1200 });
  store.trackCampaignJob({ task_id: taskId, job_id: 'synthetic-worker', role: 'worker' });
  const usage = store.campaignUsage(taskId) as Record<string, unknown>;
  assert.equal(usage.measured_jobs, 0);
  assert.equal(usage.unmeasured_jobs, 2);
  assert.deepEqual(usage.prompt_chars, { planner: 1200, worker: 0, total: 1200, measured_jobs: 1 });
  store.close();
  const reopened = new GraphStore(path);
  assert.equal(reopened.getTask(taskId).context_mode, 'lean');
  assert.equal(reopened.campaignUsage(taskId).unmeasured_jobs, 2);
  reopened.close();
});

test('context mode changes wait until campaign dispatch is paused', () => {
  const { store } = fixture();
  const task = store.createTask({ name: 'Context gate', description: 'Synthetic',
    goal: 'Review local fixture', mode: 'offline', ...meta });
  const taskId = String(task.id);
  const open = store.setTaskStatus({ task_id: taskId, status: 'open',
    reason: 'synthetic fixture', expected_version: Number(task.version), ...meta });
  store.saveCampaign({ task_id: taskId, scope_summary: 'Only an isolated synthetic fixture',
    planner_prompt: 'Review one finite local fixture', workspace_dir: process.cwd() });
  assert.throws(() => store.setTaskContextMode({ task_id: taskId, context_mode: 'lean',
    expected_version: Number(open.version), ...meta }), /pause campaign dispatch/);
  store.setCampaignState(taskId, 'paused', 'Synthetic pause');
  assert.equal(store.setTaskContextMode({ task_id: taskId, context_mode: 'lean',
    expected_version: Number(open.version), ...meta }).context_mode, 'lean');
  store.close();
});

test('planner and worker model preferences are versioned, normalized, and overridable per intent', () => {
  const { path, store } = fixture();
  const task = store.createTask({ name: 'Models', description: 'Synthetic', goal: 'Review a graph', mode: 'offline',
    planner_model: 'SOL 6.1', worker_model: 'Luna 6', ...meta });
  assert.equal(task.planner_model, 'gpt-6.1-sol');
  assert.equal(task.worker_model, 'gpt-6-luna');
  assert.equal(task.status, 'paused');
  const intent = store.addNode({ task_id: String(task.id), kind: 'intent', state: 'paused',
    payload: { summary: 'Synthetic worker intent' }, ...meta });
  let graph = store.explorationGraph(String(task.id));
  let intentView = (graph.nodes as Record<string, unknown>[]).find(n => n.id === String(intent.id));
  assert.equal(intentView?.requested_worker_model, 'gpt-6-luna');
  assert.equal(graph.model_availability, 'unverified');
  const overridden = store.setIntentWorkerModel({ task_id: String(task.id), intent_id: String(intent.id),
    model: '6.2 Astra', expected_version: 1, ...meta });
  assert.equal(overridden.worker_model, 'gpt-6.2-astra');
  assert.equal(overridden.version, 2);
  assert.equal(store.getTask(String(task.id)).version, 2);
  assert.throws(() => store.setIntentWorkerModel({ task_id: String(task.id), intent_id: String(intent.id),
    model: 'Luna 6', expected_version: 1, ...meta }), /version conflict/);
  graph = store.explorationGraph(String(task.id));
  intentView = (graph.nodes as Record<string, unknown>[]).find(n => n.id === String(intent.id));
  assert.equal(intentView?.worker_model_override, 'gpt-6.2-astra');
  assert.equal(intentView?.requested_worker_model, 'gpt-6.2-astra');
  assert.throws(() => store.setTaskModels({ task_id: String(task.id), worker_model: 'Luna 6',
    expected_version: 1, ...meta }), /version conflict/);
  const changed = store.setTaskModels({ task_id: String(task.id), worker_model: 'gpt-6.1-terra',
    expected_version: 2, ...meta });
  assert.equal(changed.version, 3);
  assert.equal(changed.worker_model, 'gpt-6.1-terra');
  store.setIntentWorkerModel({ task_id: String(task.id), intent_id: String(intent.id),
    model: 'inherit', expected_version: 2, ...meta });
  graph = store.explorationGraph(String(task.id));
  intentView = (graph.nodes as Record<string, unknown>[]).find(n => n.id === String(intent.id));
  assert.equal(intentView?.worker_model_override, null);
  assert.equal(intentView?.requested_worker_model, 'gpt-6.1-terra');
  assert.throws(() => store.setTaskModels({ task_id: String(task.id), worker_model: 'Luna 6; delete',
    expected_version: 2, ...meta }), /model/);
  assert.throws(() => store.setTaskModels({ task_id: String(task.id), expected_version: 2, ...meta }), /no model or access-program change/);
  const fact = store.addNode({ task_id: String(task.id), kind: 'fact', state: 'confirmed', payload: { summary: 'Safe' }, ...meta });
  assert.throws(() => store.setIntentWorkerModel({ task_id: String(task.id), intent_id: String(fact.id),
    model: 'Luna 6', expected_version: 1, ...meta }), /requires an intent/);
  store.close();
  const reopened = new GraphStore(path);
  assert.equal(reopened.getTask(String(task.id)).worker_model, 'gpt-6.1-terra');
  const reopenedIntent = reopened.getNode(String(task.id), String(intent.id));
  assert.equal(reopenedIntent.worker_model, null);
  reopened.close();
});

test('node state, secret input, cross-task edges, and versions are enforced', () => {
  const { store } = fixture();
  const one = store.createTask({ name: 'One', description: 'Synthetic', goal: 'Goal', mode: 'offline', ...meta });
  const two = store.createTask({ name: 'Two', description: 'Synthetic', goal: 'Goal', mode: 'production', ...meta });
  assert.throws(() => store.addNode({ task_id: String(one.id), kind: 'fact', state: 'open', payload: {}, ...meta }), /invalid fact state/);
  assert.throws(() => store.addNode({ task_id: String(one.id), kind: 'fact', state: 'confirmed', payload: { token: 'hidden' }, ...meta }), /not allowed/);
  const fact = store.addNode({ task_id: String(one.id), kind: 'fact', state: 'confirmed', payload: { summary: 'Synthetic marker observed' }, ...meta });
  const other = (store.explorationGraph(String(two.id)).nodes as { id: string }[])[0];
  assert.throws(() => store.addEdge({ task_id: String(one.id), src: String(fact.id), dst: other.id, rel: 'proves', ...meta }), /node not found in task/);
  const changed = store.updateNode({ task_id: String(one.id), node_id: String(fact.id), expected_version: 1,
    state: 'dismissed', ...meta });
  assert.equal(changed.version, 2);
  assert.throws(() => store.updateNode({ task_id: String(one.id), node_id: String(fact.id), expected_version: 1,
    state: 'confirmed', ...meta }), /version conflict/);
  assert.throws(() => store.setTaskStatus({ task_id: String(one.id), status: 'open', reason: 'manual run', expected_version: 2, ...meta }), /version conflict/);
  const opened = store.setTaskStatus({ task_id: String(one.id), status: 'open', reason: 'manual run', expected_version: 1, ...meta });
  assert.equal(opened.status, 'open');
  assert.equal(opened.version, 2);
  store.close();
});

test('compound secret fields and signed URL query parameters are rejected without blocking ordinary URLs', () => {
  const { store } = fixture();
  const task = store.createTask({ name: 'Safe', description: 'Synthetic', goal: 'Review a harmless URL', mode: 'offline', ...meta });
  const base = { task_id: String(task.id), kind: 'fact' as const, state: 'confirmed', ...meta };
  assert.throws(() => store.addNode({ ...base, payload: { access_token: 'sample-value' } }), /not allowed/);
  assert.throws(() => store.addNode({ ...base, payload: { nested: { clientSecret: 'sample-value' } } }), /not allowed/);
  assert.throws(() => store.addNode({ ...base, payload: { signedUrl: 'https://example.test/file' } }), /not allowed/);
  assert.throws(() => store.addNode({ ...base, payload: { url: 'https://example.test/file?X-Amz-Signature=synthetic' } }), /signed URL/);
  assert.throws(() => store.upsertAsset({ kind: 'endpoint', value: 'https://example.test/file?sig=synthetic', label: 'signed', ...meta }), /signed URL/);
  assert.throws(() => store.createTask({ name: 'Bad', description: 'Synthetic', goal: 'Review https://example.test/?access_token=synthetic', mode: 'offline', ...meta }), /signed URL/);
  const safe = store.addNode({ ...base, payload: { url: 'https://example.test/?page=2', proof_ref: 'evidence/local-marker.txt' } });
  assert.equal(safe.kind, 'fact');
  store.close();
});

test('asset graph includes linked child and containing ancestor; anchors require task link', () => {
  const { store } = fixture();
  const task = store.createTask({ name: 'Assets', description: 'Synthetic', goal: 'Goal', mode: 'offline', ...meta });
  const root = store.upsertAsset({ kind: 'root_domain', value: 'example.test', label: 'example.test', ...meta });
  const child = store.upsertAsset({ kind: 'subdomain', value: 'a.example.test', label: 'a.example.test', ...meta });
  const ip = store.upsertAsset({ kind: 'ip', value: '192.0.2.1', label: '192.0.2.1', ...meta });
  const related = store.upsertAsset({ kind: 'app', value: 'unrelated-app', label: 'Unrelated app', ...meta });
  store.addAssetEdge({ src_asset_id: String(child.id), dst_asset_id: String(root.id), rel: 'contains', ...meta });
  store.addAssetEdge({ src_asset_id: String(child.id), dst_asset_id: String(ip.id), rel: 'resolves_to', ...meta });
  store.addAssetEdge({ src_asset_id: String(child.id), dst_asset_id: String(related.id), rel: 'related_to', ...meta });
  const goal = (store.explorationGraph(String(task.id)).nodes as { id: string; type: string }[]).find(n => n.type === 'goal');
  assert.ok(goal);
  assert.throws(() => store.anchorNodeAsset({ task_id: String(task.id), node_id: goal.id, asset_id: String(child.id), ...meta }), /must be linked/);
  store.linkTaskAsset({ task_id: String(task.id), asset_id: String(child.id), in_scope: true, tested: false, ...meta });
  store.anchorNodeAsset({ task_id: String(task.id), node_id: goal.id, asset_id: String(child.id), ...meta });
  const graph = store.coverageGraph(String(task.id));
  const nodes = graph.nodes as { key: string; in_scope: boolean | null; tested: boolean | null }[];
  assert.equal(nodes.length, 2);
  assert.equal(nodes.find(n => n.key === `a:${child.id}`)?.in_scope, true);
  assert.equal(nodes.find(n => n.key === `a:${root.id}`)?.in_scope, null);
  assert.equal(nodes.find(n => n.key === `a:${root.id}`)?.tested, null);
  assert.equal(nodes.some(n => n.key === `a:${ip.id}`), false);
  assert.equal(nodes.some(n => n.key === `a:${related.id}`), false);
  assert.equal((graph.edges as unknown[]).length, 1);
  assert.equal(graph.graph_kind, 'coverage');
  store.linkTaskAsset({ task_id: String(task.id), asset_id: String(ip.id), in_scope: false, tested: true, ...meta });
  const expanded = store.coverageGraph(String(task.id));
  assert.equal((expanded.nodes as unknown[]).length, 3);
  assert.equal((expanded.edges as { rel: string }[]).find(e => e.rel === 'resolves_to')?.rel, 'resolves_to');
  assert.equal((expanded.nodes as { key: string; in_scope: boolean | null }[]).find(n => n.key === `a:${ip.id}`)?.in_scope, false);
  store.close();
});

test('asset metadata and grouped anchored references support the coverage detail drawer', () => {
  const { store } = fixture();
  const task = store.createTask({ name: 'Drawer', description: 'Synthetic', goal: 'Review links', mode: 'offline', ...meta });
  const asset = store.upsertAsset({ kind: 'endpoint', value: 'https://example.test/report', label: 'Report endpoint',
    metadata: { domain: 'example.test', root_domain: 'example.test', url: 'https://example.test/report?page=2',
      port: 443, service_type: 'https', app_name: 'demo', page_title: 'Synthetic report', status_code: 200 }, ...meta });
  assert.throws(() => store.upsertAsset({ kind: 'endpoint', value: 'https://example.test/bad', label: 'Bad',
    metadata: { url: 'https://example.test/bad?X-Amz-Signature=synthetic' }, ...meta }), /signed URL/);
  const intent = store.addNode({ task_id: String(task.id), kind: 'intent', state: 'done', payload: { summary: 'Check endpoint' }, ...meta });
  const fact = store.addNode({ task_id: String(task.id), kind: 'fact', state: 'confirmed', payload: { text: 'Synthetic marker present' }, ...meta });
  const finding = store.addNode({ task_id: String(task.id), kind: 'finding', state: 'confirmed', payload: { title: 'Synthetic finding' }, ...meta });
  store.linkTaskAsset({ task_id: String(task.id), asset_id: String(asset.id), in_scope: true, tested: true, ...meta });
  for (const node of [intent, fact, finding]) {
    store.anchorNodeAsset({ task_id: String(task.id), node_id: String(node.id), asset_id: String(asset.id), ...meta });
  }
  const refs = store.assetRefs(String(task.id), String(asset.id));
  assert.equal((refs.intents as unknown[]).length, 1);
  assert.equal((refs.facts as { summary: string }[])[0].summary, 'Synthetic marker present');
  assert.equal((refs.findings as { summary: string }[])[0].summary, 'Synthetic finding');
  assert.equal(refs.total, 3);
  const node = (store.coverageGraph(String(task.id)).nodes as Record<string, unknown>[])[0];
  assert.equal(node.url, 'https://example.test/report?page=2');
  assert.equal(node.port, 443);
  assert.equal(node.page_title, 'Synthetic report');
  assert.equal(node.status_code, 200);
  store.upsertAsset({ kind: 'endpoint', value: 'https://example.test/report', label: 'Renamed endpoint', ...meta });
  assert.equal((store.listAssets(5)[0].metadata as Record<string, unknown>).port, 443);
  store.close();
});

test('existing SQLite assets table migrates in place for optional metadata', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-'));
  dirs.push(dir);
  const path = join(dir, 'legacy.sqlite');
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE assets (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, value TEXT NOT NULL,
    label TEXT NOT NULL, actor TEXT NOT NULL, provenance TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(kind,value))`);
  old.prepare('INSERT INTO assets(kind,value,label,actor,provenance,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
    .run('endpoint', 'https://example.test/file?sig=synthetic', 'Legacy link', 'legacy', 'synthetic-test', '2026-01-01', '2026-01-01');
  old.close();
  const store = new GraphStore(path);
  const asset = store.upsertAsset({ kind: 'service', value: 'service-1', label: 'Service',
    metadata: { port: 8443, service_type: 'https' }, ...meta });
  assert.equal((asset.metadata as Record<string, unknown>).port, 8443);
  const legacy = store.listAssets(5).find(row => row.label === 'Legacy link');
  assert.equal(legacy?.value, '[redacted]');
  store.close();
});

test('existing tasks and intent nodes gain model fields without losing records', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-'));
  dirs.push(dir);
  const path = join(dir, 'pre-model.sqlite');
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE tasks (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL,
    goal TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE graph_nodes (id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES tasks(id),
    kind TEXT NOT NULL, payload TEXT NOT NULL, priority INTEGER NOT NULL, state TEXT NOT NULL,
    origin TEXT NOT NULL, actor TEXT NOT NULL, provenance TEXT NOT NULL, version INTEGER NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL);`);
  old.prepare('INSERT INTO tasks VALUES(?,?,?,?,?,?,?,?,?)')
    .run(1, 'Old task', 'Synthetic', 'Goal', 'offline', 'paused', 1, '2026-01-01', '2026-01-01');
  old.prepare('INSERT INTO graph_nodes VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(1, 1, 'intent', '{"summary":"Old intent"}', 0, 'paused', 'legacy', 'researcher', 'synthetic', 1,
      '2026-01-01', '2026-01-01');
  old.close();
  const store = new GraphStore(path);
  assert.equal(store.getTask('1').planner_model, 'inherit');
  assert.equal(store.getTask('1').worker_model, 'inherit');
  assert.equal(store.getTask('1').planner_access_program, 'standard');
  assert.equal(store.getTask('1').worker_access_program, 'standard');
  assert.equal(store.getTask('1').context_mode, 'balanced');
  assert.equal(store.getNode('1', '1').worker_model, null);
  assert.equal(store.getNode('1', '1').worker_access_program_override, null);
  store.setTaskModels({ task_id: '1', planner_model: 'SOL 6.1', expected_version: 1, ...meta });
  store.setIntentWorkerModel({ task_id: '1', intent_id: '1', model: 'Luna 6', expected_version: 1, ...meta });
  assert.equal(store.getTask('1').planner_model, 'gpt-6.1-sol');
  assert.equal(store.getNode('1', '1').worker_model, 'gpt-6-luna');
  store.close();
});

function runWriter(path: string, prefix: string): Promise<void> {
  const script = fileURLToPath(new URL('./write-child.ts', import.meta.url));
  return new Promise((resolveDone, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', script, path, prefix, '20'], { cwd: process.cwd(), stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += String(chunk); });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolveDone() : reject(new Error(`writer ${prefix} failed: ${stderr}`)));
  });
}

test('two processes can create tasks against one SQLite file without lost writes', async () => {
  const { path, store } = fixture();
  store.close();
  await Promise.all([runWriter(path, 'alpha'), runWriter(path, 'beta')]);
  const reopened = new GraphStore(path);
  assert.equal(reopened.listTasks(100).length, 40);
  reopened.close();
});
