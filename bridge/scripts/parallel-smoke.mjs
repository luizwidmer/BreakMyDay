// Optional local integration check. Uses synthetic prompts and a disposable DB.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const bridgeRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(bridgeRoot, '..');
const tempDir = mkdtempSync(join(tmpdir(), 'breakmyday-parallel-smoke-'));
const child = spawn(process.execPath, [join(bridgeRoot, 'dist', 'index.js')], {
  cwd: repoRoot, env: { ...process.env, ARTEX_STATE_DB: join(tempDir, 'state.sqlite') },
  windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
});
let sequence = 0;
let buffer = '';
const pending = new Map();
child.stdout.on('data', chunk => {
  buffer += chunk.toString();
  let end;
  while ((end = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, end).trim();
    buffer = buffer.slice(end + 1);
    if (!line) continue;
    let message;
    try { message = JSON.parse(line); } catch { continue; }
    if (message.id !== undefined) pending.get(message.id)?.(message);
    pending.delete(message.id);
  }
});
child.on('exit', code => {
  for (const settle of pending.values()) settle({ error: { message: `MCP process exited ${code}` } });
  pending.clear();
});
function request(method, params = {}, timeoutMs = 30_000) {
  return new Promise((resolveAnswer, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} startup timed out`)); }, timeoutMs);
    pending.set(id, message => {
      clearTimeout(timer);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolveAnswer(message.result);
    });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}
async function call(name, args = {}, timeoutMs) {
  const response = await request('tools/call', { name, arguments: args }, timeoutMs);
  if (response.isError) throw new Error(JSON.stringify(response.content));
  return response.structuredContent;
}

try {
  await request('initialize', { protocolVersion: '2025-06-18', capabilities: {},
    clientInfo: { name: 'breakmyday-parallel-smoke', version: '1' } });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const attribution = { actor: 'parallel-smoke', provenance: 'synthetic local integration check' };
  const task = await call('artex_create_task', { name: 'Synthetic parallel smoke',
    description: 'Disposable local test of two Codex workers', goal: 'Both independent workers finish',
    mode: 'offline', planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...attribution });
  const open = await call('artex_set_task_status', { task_id: task.id, status: 'open',
    reason: 'Run synthetic offline integration check', expected_version: task.version, ...attribution });
  const intents = [];
  for (const marker of ['ALPHA', 'BETA']) {
    intents.push(await call('artex_add_node', { task_id: task.id, kind: 'intent', state: 'open',
      payload: { summary: `Return the synthetic ${marker} marker`, completion_criteria: `Reply ${marker}_READY and stop` },
      ...attribution }));
  }
  const batch = await call('artex_launch_workers_parallel', { task_id: task.id,
    expected_version: open.version, workspace_dir: repoRoot,
    scope_summary: 'Synthetic offline model routing test only; no target requests, file edits, or external services except the model connection.',
    assignments: intents.map((intent, index) => ({ intent_id: String(intent.id),
      reasoning_effort: 'max', prompt: `This is a disposable local routing check. Do not call tools or edit files. Reply exactly ${index === 0 ? 'ALPHA' : 'BETA'}_READY, then finish.` })) }, 300_000);
  assert.equal(batch.failed.length, 0, JSON.stringify(batch.failed));
  assert.equal(batch.started.length, 2);
  const ids = batch.started.map(item => item.job.job_id);
  assert.equal(new Set(ids).size, 2);
  const initial = await call('artex_worker_capacity', { task_id: task.id });
  assert.equal(initial.max_parallel_workers, 3);
  const terminal = new Map();
  while (terminal.size < ids.length) {
    for (const id of ids) {
      if (terminal.has(id)) continue;
      const status = await call('artex_external_worker_status', { job_id: id });
      if (['completed', 'failed', 'cancelled'].includes(status.status)) terminal.set(id, status.status);
    }
    if (terminal.size < ids.length) await new Promise(resolve => setTimeout(resolve, 1000));
  }
  assert.ok([...terminal.values()].every(status => status === 'completed'), JSON.stringify([...terminal]));
  const reports = await Promise.all(ids.map(job_id => call('artex_worker_result', { task_id: task.id, job_id })));
  assert.ok(reports.some(result => result.report?.includes('ALPHA_READY')));
  assert.ok(reports.some(result => result.report?.includes('BETA_READY')));
  console.log(JSON.stringify({ ok: true, started: batch.started.length,
    job_ids: ids, terminal: [...terminal.values()], task_limit: initial.max_parallel_workers }));
} finally {
  if (child.exitCode === null) {
    child.kill();
    await new Promise(resolve => { child.once('exit', resolve); setTimeout(resolve, 5000); });
  }
  const root = resolve(tmpdir()) + sep;
  const target = resolve(tempDir);
  if (!target.startsWith(root) || !target.slice(root.length).startsWith('breakmyday-parallel-smoke-')) {
    throw new Error('unsafe smoke cleanup path');
  }
  rmSync(target, { recursive: true, force: true });
}
