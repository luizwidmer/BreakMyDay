import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { basename, join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { daemonEndpoint } from '../daemon-endpoint.js';
import { stopTestDaemon } from './daemon-helper.js';

test('bundled stdio server lists tools, calls health, and serves graph App resource', { timeout: 15000 }, async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-'));
  const target = resolve(dir);
  const root = resolve(process.cwd()) + sep;
  if (!target.startsWith(root) || !basename(target).startsWith('.test-tmp-')) throw new Error('unsafe test target');
  const database = join(dir, 'state.sqlite');
  const child = spawn(process.execPath, [join(process.cwd(), 'dist', 'index.js')], {
    cwd: process.cwd(), env: { ...process.env, ARTEX_STATE_DB: database, ARTEX_DAEMON_TEST_MODE: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += String(chunk); });
  const pending = new Map<number, (response: Record<string, unknown>) => void>();
  const lines = createInterface({ input: child.stdout });
  lines.on('line', line => {
    let response: Record<string, unknown>;
    try { response = JSON.parse(line) as Record<string, unknown>; } catch { return; }
    const id = response.id;
    if (typeof id === 'number') { pending.get(id)?.(response); pending.delete(id); }
  });
  let seq = 0;
  const request = async (method: string, params: Record<string, unknown>) => {
    const id = ++seq;
    const answer = new Promise<Record<string, unknown>>((resolveAnswer, reject) => {
      const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`MCP ${method} timed out: ${stderr}`)); }, 5000);
      pending.set(id, response => { clearTimeout(timeout); resolveAnswer(response); });
    });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    const response = await answer;
    if (response.error) throw new Error(`MCP ${method} error: ${JSON.stringify(response.error)}`);
    return response.result as Record<string, unknown>;
  };
  try {
    const init = await request('initialize', {
      protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'bridge-smoke', version: '0.1.0' },
    });
    assert.ok(init.capabilities);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const listed = await request('tools/list', {});
    const tools = listed.tools as { name: string;
      inputSchema?: { properties?: { role?: { const?: string } }; required?: string[] };
      annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean };
      _meta?: { ui?: { resourceUri?: string; visibility?: string[] };
        'openai/ui'?: { entrypoints?: Array<{ type: string }> } } }[];
    const names = tools.map(t => t.name);
    assert.ok(names.includes('artex_exploration_graph'));
    assert.ok(names.includes('artex_coverage_graph'));
    assert.ok(names.includes('artex_create_task'));
    assert.ok(names.includes('artex_set_task_models'));
    assert.ok(names.includes('artex_set_task_parallelism'));
    assert.ok(names.includes('artex_worker_capacity'));
    assert.ok(names.includes('artex_planner_packet'));
    assert.ok(names.includes('artex_apply_planner_packet'));
    assert.ok(names.includes('artex_start_campaign'));
    assert.ok(names.includes('artex_campaign_status'));
    assert.ok(names.includes('artex_pause_campaign'));
    assert.ok(!names.includes('artex_launch_workers_parallel'));
    for (const name of ['artex_launch_openai_worker', 'artex_launch_external_worker']) {
      const tool = tools.find(t => t.name === name);
      assert.equal(tool?.inputSchema?.properties?.role?.const, 'planner');
      assert.ok(!tool?.inputSchema?.required?.includes('intent_id'));
    }
    assert.ok(names.includes('artex_set_intent_worker_model'));
    assert.ok(names.includes('artex_graph_preview'));
    assert.ok(names.includes('artex_dashboard_preview'));
    assert.ok(names.includes('artex_dashboard'));
    assert.deepEqual(tools.find(t => t.name === 'artex_dashboard')?._meta?.['openai/ui']?.entrypoints,
      [{ type: 'global' }, { type: 'thread' }]);
    assert.ok(names.includes('artex_provider_profiles'));
    assert.ok(names.includes('artex_knowledge_search'));
    assert.ok(names.includes('artex_knowledge_list'));
    assert.ok(names.includes('artex_knowledge_add'));
    assert.ok(names.includes('artex_knowledge_update'));
    assert.ok(names.includes('artex_worker_result'));
    for (const tool of tools) {
      assert.equal(typeof tool.annotations?.readOnlyHint, 'boolean', `${tool.name} readOnlyHint`);
      assert.equal(typeof tool.annotations?.destructiveHint, 'boolean', `${tool.name} destructiveHint`);
      assert.equal(typeof tool.annotations?.openWorldHint, 'boolean', `${tool.name} openWorldHint`);
    }
    const hints = (name: string) => {
      const annotations = tools.find(t => t.name === name)?.annotations;
      assert.ok(annotations, `missing ${name} annotations`);
      return [annotations.readOnlyHint, annotations.destructiveHint, annotations.openWorldHint];
    };
    assert.deepEqual(hints('artex_health'), [true, false, false]);
    assert.deepEqual(hints('artex_worker_result'), [true, false, false]);
    assert.deepEqual(hints('artex_create_task'), [false, false, false]);
    assert.deepEqual(hints('artex_set_task_models'), [false, true, false]);
    assert.deepEqual(hints('artex_planner_packet'), [true, false, false]);
    assert.deepEqual(hints('artex_apply_planner_packet'), [false, true, true]);
    assert.deepEqual(hints('artex_delete_provider_profile'), [false, true, false]);
    assert.deepEqual(hints('artex_test_provider_profile'), [false, false, true]);
    assert.deepEqual(hints('artex_launch_external_worker'), [false, true, true]);
    assert.deepEqual(hints('artex_decide_external_worker_approval'), [false, true, true]);
    for (const name of ['artex_save_provider_profile', 'artex_delete_provider_profile',
      'artex_test_provider_profile', 'artex_app_external_worker_status',
      'artex_app_external_worker_jobs', 'artex_decide_external_worker_approval']) {
      assert.deepEqual(tools.find(t => t.name === name)?._meta?.ui?.visibility, ['app']);
    }
    for (const name of ['artex_exploration_graph', 'artex_coverage_graph']) {
      assert.equal(tools.find(t => t.name === name)?._meta?.ui?.resourceUri, 'ui://artex/graphs.html');
    }
    const health = await request('tools/call', { name: 'artex_health', arguments: {} });
    assert.equal((health.structuredContent as Record<string, unknown>).autonomous_execution, true);
    const emptyDashboard = await request('tools/call', { name: 'artex_dashboard', arguments: {} });
    assert.deepEqual((emptyDashboard.structuredContent as { tasks: unknown[] }).tasks, []);
    const meta = { actor: 'smoke-test', provenance: 'synthetic offline MCP test' };
    const created = await request('tools/call', { name: 'artex_create_task', arguments: {
      name: 'Model smoke', description: 'Synthetic', goal: 'Check preferences', mode: 'offline',
      planner_model: 'SOL 6.1', worker_model: 'Luna 6', ...meta,
    } });
    const task = created.structuredContent as Record<string, unknown>;
    assert.equal(task.planner_model, 'gpt-6.1-sol');
    assert.equal(task.worker_model, 'gpt-6-luna');
    const changed = await request('tools/call', { name: 'artex_set_task_models', arguments: {
      task_id: task.id, worker_model: 'Astra 6.2', expected_version: task.version, ...meta,
    } });
    assert.equal((changed.structuredContent as Record<string, unknown>).worker_model, 'gpt-6.2-astra');
    const parallel = await request('tools/call', { name: 'artex_set_task_parallelism', arguments: {
      task_id: task.id, max_parallel_workers: 4,
      expected_version: (changed.structuredContent as Record<string, unknown>).version, ...meta,
    } });
    assert.equal((parallel.structuredContent as Record<string, unknown>).max_parallel_workers, 4);
    const capacity = await request('tools/call', { name: 'artex_worker_capacity', arguments: { task_id: task.id } });
    assert.equal((capacity.structuredContent as Record<string, unknown>).available_slots, 4);
    const added = await request('tools/call', { name: 'artex_add_node', arguments: {
      task_id: task.id, kind: 'intent', state: 'paused', payload: { summary: 'Synthetic' }, ...meta,
    } });
    const intent = added.structuredContent as Record<string, unknown>;
    const overridden = await request('tools/call', { name: 'artex_set_intent_worker_model', arguments: {
      task_id: task.id, intent_id: String(intent.id), model: 'Luna 6', expected_version: intent.version, ...meta,
    } });
    assert.equal((overridden.structuredContent as Record<string, unknown>).worker_model, 'gpt-6-luna');
    const resource = await request('resources/read', { uri: 'ui://artex/graphs.html' });
    const contents = resource.contents as { text: string; mimeType: string; _meta?: Record<string, unknown> }[];
    assert.equal(contents[0].mimeType, 'text/html;profile=mcp-app');
    assert.ok(contents[0].text.includes('<html'));
    assert.deepEqual((contents[0]._meta?.['openai/ui'] as Record<string, unknown>).availableDisplayModes, ['fullscreen', 'inline']);
    const dashboardPreview = await request('tools/call', { name: 'artex_dashboard_preview', arguments: {} });
    const dashboardPage = dashboardPreview.structuredContent as { url: string };
    assert.match(dashboardPage.url, /\/dashboard\/[A-Za-z0-9_-]{32}$/);
    assert.doesNotMatch(await (await fetch(dashboardPage.url)).text(), /<script id="artex-snapshot-data"/);
    const preview = await request('tools/call', { name: 'artex_graph_preview', arguments: { task_id: task.id } });
    const page = preview.structuredContent as { url: string; read_only: boolean };
    assert.equal(page.read_only, false);
    const response = await fetch(page.url);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /artex-snapshot-data/);
  } finally {
    child.stdin.end();
    const exit = once(child, 'exit');
    child.kill();
    await exit;
    lines.close();
    if (existsSync(daemonEndpoint(database).descriptorPath)) await stopTestDaemon(database);
    rmSync(target, { recursive: true, force: true });
  }
});
