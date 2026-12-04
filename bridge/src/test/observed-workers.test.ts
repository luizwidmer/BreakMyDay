import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import type { ExternalWorkerManager } from '../codex-app-server.js';
import { ObservedWorkers } from '../observed-workers.js';
import { GraphStore } from '../store.js';

test('external Codex job transitions become bounded graph activity and intent state', async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-worker-observer-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  try {
    const meta = { actor: 'test', provenance: 'synthetic' };
    const task = store.createTask({ name: 'External worker', description: 'Synthetic', goal: 'Finish an intent',
      mode: 'offline', ...meta });
    store.setTaskStatus({ task_id: String(task.id), status: 'open', reason: 'synthetic dispatch',
      expected_version: Number(task.version), ...meta });
    const intent = store.addNode({ task_id: String(task.id), kind: 'intent', state: 'open',
      payload: { summary: 'Synthetic assignment' }, ...meta });
    const snapshot: Record<string, unknown> = { job_id: 'job-1', task_id: String(task.id),
      intent_id: String(intent.id), role: 'worker', status: 'running',
      requested_model: 'test-model', profile_id: 'p_synthetic', access_mode: 'approve_for_me' };
    const fake = { available: () => true, launch: async () => snapshot,
      status: () => snapshot, listJobs: () => ({ jobs: [snapshot] }), cancel: () => snapshot,
      decideApproval: () => snapshot, testProvider: async () => snapshot } as unknown as ExternalWorkerManager;
    const workers = new ObservedWorkers(store, fake);
    await workers.launch({ task_id: String(task.id), intent_id: String(intent.id), role: 'worker',
      prompt: 'Synthetic', scope_summary: 'Synthetic owned test only', workspace_dir: dir,
      expected_version: 2 });
    assert.equal(store.getNode(String(task.id), String(intent.id)).state, 'running');
    workers.status('job-1');
    assert.equal(store.listActivity(String(task.id)).filter(row => row.kind === 'external_codex_worker').length, 1);
    snapshot.status = 'completed';
    await new Promise(resolve => setTimeout(resolve, 1150)); // Observer reconciles without a GUI poll.
    assert.equal(store.getNode(String(task.id), String(intent.id)).state, 'done');
    assert.equal(store.listActivity(String(task.id)).filter(row => row.kind === 'external_codex_worker').length, 2);
    assert.equal(JSON.stringify(store.listActivity(String(task.id))).includes('Synthetic assignment'), false);
  } finally {
    store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe worker test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});
