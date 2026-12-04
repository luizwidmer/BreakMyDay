import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { assertLaunchSelectionUnchanged, captureLaunchSelection } from '../launch-confirmation.js';
import { upsertProvider } from '../providers.js';
import { GraphStore } from '../store.js';

test('Full access confirmation binds intent model and provider endpoint versions', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-launch-confirm-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  try {
    const meta = { actor: 'test', provenance: 'synthetic' };
    upsertProvider(store, { id: 'p_synthetic', name: 'Synthetic',
      base_url: 'http://127.0.0.1:4555/v1', model: 'model-a' });
    const task = store.createTask({ name: 'Synthetic', description: 'Offline', goal: 'Check confirmation',
      mode: 'offline', worker_model: 'api:p_synthetic/model-a', ...meta });
    const intent = store.addNode({ task_id: String(task.id), kind: 'intent', state: 'open',
      payload: { summary: 'Bounded test' }, ...meta });
    const input = { task_id: String(task.id), intent_id: String(intent.id),
      role: 'worker' as const, expected_version: Number(task.version) };
    const first = captureLaunchSelection(store, input);
    assert.equal(first.model, 'model-a');
    assertLaunchSelectionUnchanged(store, input, first);
    store.setIntentWorkerModel({ task_id: String(task.id), intent_id: String(intent.id),
      model: 'api:p_synthetic/model-b', expected_version: Number(intent.version), ...meta });
    assert.throws(() => assertLaunchSelectionUnchanged(store, input, first), /version conflict|changed/);
    const freshInput = { ...input, expected_version: Number(store.getTask(String(task.id)).version) };
    const second = captureLaunchSelection(store, freshInput);
    assert.equal(second.model, 'model-b');
    upsertProvider(store, { id: 'p_synthetic', name: 'Synthetic',
      base_url: 'http://127.0.0.1:4666/v1', model: 'model-a', expected_version: 1 });
    assert.throws(() => assertLaunchSelectionUnchanged(store, freshInput, second), /version conflict|changed/);
  } finally {
    store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe confirmation test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});
