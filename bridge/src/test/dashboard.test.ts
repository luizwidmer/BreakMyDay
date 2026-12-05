import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { dashboardState } from '../dashboard.js';
import type { ObservedWorkers } from '../observed-workers.js';
import { GraphStore } from '../store.js';

test('dashboard identifies a running planner even before it creates an intent', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-dashboard-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  try {
    const task = store.createTask({ name: 'Synthetic campaign', description: 'Local only',
      goal: 'Trace one boundary', mode: 'offline', actor: 'test', provenance: 'synthetic' });
    const workers = { listJobs: (taskId: string) => ({ jobs: taskId === task.id
      ? [{ role: 'planner', status: 'running' }] : [] }) } as unknown as ObservedWorkers;
    const snapshot = dashboardState(store, workers);
    assert.equal(snapshot.tasks.find(row => row.id === task.id)?.planner_running, true);
    assert.equal(snapshot.tasks.find(row => row.id === task.id)?.running_intents, 0);
  } finally {
    store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe dashboard test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});
