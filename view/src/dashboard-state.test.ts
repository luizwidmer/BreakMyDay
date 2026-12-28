import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dashboardVisualState, type DashboardStateInput } from './dashboard-state.js';

const base: DashboardStateInput = {
  status: 'open', campaignStatus: 'not_started', plannerRunning: false,
  plannerAttention: null, running: 0, queued: 0,
};

test('dashboard labels the actual work state instead of showing every open task as active', () => {
  assert.deepEqual(dashboardVisualState(base), { label: 'Ready', tone: 'idle' });
  assert.deepEqual(dashboardVisualState({ ...base, campaignStatus: 'running' }),
    { label: 'Awaiting dispatch', tone: 'idle' });
  assert.deepEqual(dashboardVisualState({ ...base, campaignStatus: 'running', plannerRunning: true }),
    { label: 'Planner running', tone: 'active' });
  assert.deepEqual(dashboardVisualState({ ...base, campaignStatus: 'running', running: 2 }),
    { label: '2 workers running', tone: 'active' });
  assert.deepEqual(dashboardVisualState({ ...base, campaignStatus: 'waiting_for_evidence' }),
    { label: 'Waiting for evidence', tone: 'idle' });
});

test('dashboard distinguishes paused dispatch from workers finishing', () => {
  assert.deepEqual(dashboardVisualState({ ...base, campaignStatus: 'paused' }),
    { label: 'Paused', tone: 'paused' });
  assert.deepEqual(dashboardVisualState({ ...base, campaignStatus: 'paused', running: 1 }),
    { label: 'Workers finishing', tone: 'active' });
  assert.deepEqual(dashboardVisualState({ ...base, status: 'paused', plannerRunning: true }),
    { label: 'Planner finishing', tone: 'active' });
});

test('dashboard surfaces decisions and stopped campaigns', () => {
  assert.deepEqual(dashboardVisualState({ ...base, campaignStatus: 'needs_input' }),
    { label: 'Needs input', tone: 'attention' });
  assert.deepEqual(dashboardVisualState({ ...base, campaignStatus: 'review' }),
    { label: 'Review needed', tone: 'attention' });
  assert.deepEqual(dashboardVisualState({ ...base, campaignStatus: 'interrupted' }),
    { label: 'Campaign stopped', tone: 'failed' });
  assert.deepEqual(dashboardVisualState({ ...base, status: 'done' }),
    { label: 'Complete', tone: 'complete' });
});
