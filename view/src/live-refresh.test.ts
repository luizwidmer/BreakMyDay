import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIVE_REFRESH_MS, IDLE_REFRESH_MS, liveRefreshDelay } from './live-refresh.js';

test('live work retains fast refresh while paused views reduce full graph reads', () => {
  const base = { viewingDashboard: false, dashboardHasActiveWork: false, consecutiveFailures: 0 };
  assert.equal(liveRefreshDelay({ ...base, taskStatus: 'open' }), ACTIVE_REFRESH_MS);
  assert.equal(liveRefreshDelay({ ...base, taskStatus: 'paused' }), IDLE_REFRESH_MS);
  assert.equal(liveRefreshDelay({ ...base, taskStatus: 'done' }), IDLE_REFRESH_MS);
  assert.equal(liveRefreshDelay({ ...base, taskStatus: 'open', campaignStatus: 'paused' }), IDLE_REFRESH_MS);
  assert.equal(liveRefreshDelay({ ...base, taskStatus: 'open', campaignStatus: 'paused',
    graphHasActiveWork: true }), ACTIVE_REFRESH_MS);
  assert.equal(liveRefreshDelay({ ...base, taskStatus: 'open', campaignStatus: 'needs_input' }), IDLE_REFRESH_MS);
  assert.equal(liveRefreshDelay({ ...base, taskStatus: 'open', campaignStatus: 'running' }), ACTIVE_REFRESH_MS);
  assert.equal(liveRefreshDelay({ ...base, viewingDashboard: true }), IDLE_REFRESH_MS);
  assert.equal(liveRefreshDelay({ ...base, viewingDashboard: true, dashboardHasActiveWork: true }),
    ACTIVE_REFRESH_MS);
});

test('failed graph reads back off and a successful read resets to the live interval', () => {
  const base = { viewingDashboard: false, dashboardHasActiveWork: true, taskStatus: 'open' };
  assert.equal(liveRefreshDelay({ ...base, consecutiveFailures: 1 }), 5_000);
  assert.equal(liveRefreshDelay({ ...base, consecutiveFailures: 2 }), 10_000);
  assert.equal(liveRefreshDelay({ ...base, consecutiveFailures: 5 }), 30_000);
  assert.equal(liveRefreshDelay({ ...base, consecutiveFailures: 0 }), ACTIVE_REFRESH_MS);
});
