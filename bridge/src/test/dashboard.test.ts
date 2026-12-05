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

test('dashboard keeps the reviewed next step and clears planner review attention', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-dashboard-'));
  const path = join(dir, 'state.sqlite');
  const store = new GraphStore(path);
  try {
    const task = store.createTask({ name: 'Synthetic campaign', description: 'Local only',
      goal: 'Trace one boundary', mode: 'offline', actor: 'test', provenance: 'synthetic' });
    const workers = { listJobs: () => ({ jobs: [{ role: 'planner', status: 'completed',
      updated_at: '2020-01-01T00:00:00.000Z' }] }) } as unknown as ObservedWorkers;
    assert.equal(dashboardState(store, workers).tasks[0]?.planner_attention, 'review');
    store.appendActivity({ task_id: String(task.id), kind: 'checkpoint',
      summary: 'Source screen closed; next: run the isolated lab.', actor: 'test', provenance: 'review' });
    const reviewed = dashboardState(store, workers).tasks[0];
    assert.equal(reviewed?.planner_attention, null);
    assert.equal(reviewed?.checkpoint_summary, 'Source screen closed; next: run the isolated lab.');
    store.close();
    const reopened = new GraphStore(path);
    try {
      assert.equal(reopened.dashboard().tasks[0]?.checkpoint_summary,
        'Source screen closed; next: run the isolated lab.');
    } finally { reopened.close(); }
  } finally {
    try { store.close(); } catch { /* Already closed before persistence readback. */ }
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe dashboard test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});
