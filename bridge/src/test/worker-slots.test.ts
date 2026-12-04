import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WorkerSlots, type SlotJob } from '../worker-slots.js';

test('parallel slots reserve before async startup and reject duplicate intents', () => {
  const slots = new WorkerSlots();
  const releaseA = slots.reserve('1', '10', 'worker', 2, []);
  const releaseB = slots.reserve('1', '11', 'worker', 2, []);
  assert.deepEqual(slots.capacity('1', 2, []), {
    max_parallel_workers: 2, active_workers: 2, available_slots: 0, global_active_workers: 2,
  });
  assert.throws(() => slots.reserve('1', '10', 'worker', 2, []), /already has an active worker/);
  assert.throws(() => slots.reserve('1', '12', 'worker', 2, []), /capacity reached/);
  const starting: SlotJob[] = [{ task_id: '1', intent_id: '10', role: 'worker', status: 'starting' }];
  assert.equal(slots.capacity('1', 2, starting).active_workers, 2);
  releaseA();
  assert.equal(slots.capacity('1', 2, starting).active_workers, 2);
  starting[0]!.status = 'completed';
  assert.equal(slots.capacity('1', 2, starting).available_slots, 1);
  releaseB();
});

test('planner is single-run per task and another task does not impose a global worker cap', () => {
  const slots = new WorkerSlots();
  const releasePlanner = slots.reserve('1', undefined, 'planner', 3, []);
  assert.throws(() => slots.reserve('1', undefined, 'planner', 3, []), /planner is already running/);
  const jobs: SlotJob[] = Array.from({ length: 8 }, (_, index) => ({
    task_id: String(index + 2), intent_id: String(index + 20), role: 'worker', status: 'running',
  }));
  assert.equal(slots.capacity('1', 12, jobs).available_slots, 12);
  jobs[0]!.status = 'cancelled';
  const releaseWorker = slots.reserve('1', '10', 'worker', 3, jobs);
  assert.equal(slots.capacity('1', 3, jobs).global_active_workers, 8);
  releaseWorker();
  releasePlanner();
});
