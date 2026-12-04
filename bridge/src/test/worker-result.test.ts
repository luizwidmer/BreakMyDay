import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workerResult } from '../worker-result.js';

const base = {
  job_id: 'job-synthetic', task_id: '12', intent_id: '42', role: 'worker',
  status: 'completed', requested_model: 'gpt-6-luna', actual_model: 'gpt-6-luna',
  model_provider: 'openai', access_mode: 'approve_for_me',
  final_summary: 'A controlled lab check found no cross-account access.',
  error: '', pending_approval: { command: 'do not expose' },
  file_changes: [{ diff: 'do not expose' }],
};

test('worker result is task-bound and exposes only a finished untrusted report', () => {
  assert.throws(() => workerResult(base, '13'), /selected task/);
  const completed = workerResult(base, '12');
  assert.equal(completed.ready, true);
  assert.equal(completed.report, base.final_summary);
  assert.match(String(completed.report_source), /untrusted.*not verified evidence/);
  assert.equal('pending_approval' in completed, false);
  assert.equal('file_changes' in completed, false);
  const running = workerResult({ ...base, status: 'running' }, '12');
  assert.equal(running.ready, false);
  assert.equal(running.report, null);
  assert.equal(running.error, null);
});

test('credential-like output and signed URLs fail closed', () => {
  for (const final_summary of [
    'Authorization: Bearer synthetic-secret-value',
    'A link https://lab.example/path?access_token=synthetic-value was observed',
    'API key sk-syntheticcredential12345 was printed',
    'Cookie: session=synthetic',
  ]) {
    const result = workerResult({ ...base, final_summary }, '12');
    assert.equal(result.report, null);
    assert.equal(result.report_withheld, true);
    assert.equal(JSON.stringify(result).includes(final_summary), false);
  }
  const result = workerResult({ ...base, requested_model: 'sk-syntheticcredential12345' }, '12');
  assert.equal(result.requested_model, '[withheld]');
});
