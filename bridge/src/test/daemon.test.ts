import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { daemonEndpoint } from '../daemon-endpoint.js';
import { stopTestDaemon } from './daemon-helper.js';

function client(database: string) {
  const child = spawn(process.execPath, [join(process.cwd(), 'dist', 'index.js')], {
    cwd: process.cwd(), env: { ...process.env, ARTEX_STATE_DB: database, ARTEX_DAEMON_TEST_MODE: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += String(chunk); });
  const exited = once(child, 'exit');
  const lines = createInterface({ input: child.stdout });
  const pending = new Map<number, (message: Record<string, unknown>) => void>();
  lines.on('line', line => {
    try {
      const message = JSON.parse(line) as Record<string, unknown>;
      if (typeof message.id === 'number') {
        pending.get(message.id)?.(message);
        pending.delete(message.id);
      }
    } catch { /* A malformed response becomes a request timeout. */ }
  });
  let sequence = 0;
  return {
    async request(method: string, params: Record<string, unknown> = {}) {
      const id = ++sequence;
      const answer = new Promise<Record<string, unknown>>((resolveAnswer, rejectAnswer) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          rejectAnswer(new Error(`MCP ${method} timed out: ${stderr}`));
        }, 15000);
        pending.set(id, message => { clearTimeout(timer); resolveAnswer(message); });
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      const response = await answer;
      if (response.error) throw new Error(JSON.stringify(response.error));
      return response.result as Record<string, unknown>;
    },
    notify(method: string) { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n'); },
    async close() {
      child.stdin.end();
      child.kill();
      await exited;
      lines.close();
    },
  };
}

test('daemon keeps graph state and its process across MCP client restarts', { timeout: 30000 }, async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-daemon-'));
  const target = resolve(dir);
  if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe daemon test directory');
  const database = join(dir, 'state.sqlite');
  let first: ReturnType<typeof client> | undefined;
  let second: ReturnType<typeof client> | undefined;
  try {
    first = client(database);
    await first.request('initialize', { protocolVersion: '2025-11-25', capabilities: {},
      clientInfo: { name: 'daemon-reconnect-test', version: '1' } });
    first.notify('notifications/initialized');
    const health1 = await first.request('tools/call', { name: 'artex_health', arguments: {} });
    const runtime1 = health1.structuredContent as { persistent_daemon: boolean; daemon_pid: number };
    assert.equal(runtime1.persistent_daemon, true);
    assert.ok(Number.isInteger(runtime1.daemon_pid));
    const created = await first.request('tools/call', { name: 'artex_create_task', arguments: {
      name: 'Durable synthetic task', description: 'Local fixture', goal: 'Survive MCP reconnect',
      mode: 'offline', actor: 'test', provenance: 'synthetic daemon reconnect',
    } });
    const taskId = String((created.structuredContent as { id: number }).id);
    await first.close();
    first = undefined;

    second = client(database);
    await second.request('initialize', { protocolVersion: '2025-11-25', capabilities: {},
      clientInfo: { name: 'daemon-reconnect-test', version: '2' } });
    second.notify('notifications/initialized');
    const health2 = await second.request('tools/call', { name: 'artex_health', arguments: {} });
    assert.equal((health2.structuredContent as { daemon_pid: number }).daemon_pid, runtime1.daemon_pid);
    const task = await second.request('tools/call', { name: 'artex_get_task', arguments: { task_id: taskId } });
    assert.equal((task.structuredContent as { name: string }).name, 'Durable synthetic task');
    const dashboard = await second.request('tools/call', { name: 'artex_dashboard', arguments: {} });
    assert.ok((dashboard.structuredContent as { tasks: Array<{ id: string | number }> }).tasks
      .some(row => String(row.id) === taskId));
  } finally {
    await first?.close();
    await second?.close();
    if (existsSync(daemonEndpoint(database).descriptorPath)) await stopTestDaemon(database);
    rmSync(target, { recursive: true, force: true });
  }
});
