import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';

const serverPath = process.argv[2];
if (!serverPath || !isAbsolute(serverPath)) {
  throw new Error('Pass the absolute installed server/index.js path');
}
const projectRoot = resolve(import.meta.dirname);
const temp = mkdtempSync(join(projectRoot, '.test-tmp-'));
const resolvedTemp = resolve(temp);
if (!resolvedTemp.startsWith(projectRoot + sep)) throw new Error('Unsafe test directory');
const testDatabase = join(temp, 'state.sqlite');
const pluginRoot = dirname(dirname(serverPath));
const child = spawn(process.execPath, [serverPath], {
  cwd: pluginRoot,
  env: { ...process.env, ARTEX_STATE_DB: testDatabase, ARTEX_DAEMON_TEST_MODE: '1' },
  stdio: ['pipe', 'pipe', 'pipe'],
});
let stderr = '';
child.stderr.on('data', chunk => { stderr += String(chunk); });
const lines = createInterface({ input: child.stdout });
const pending = new Map();
lines.on('line', line => {
  let response;
  try { response = JSON.parse(line); } catch { return; }
  if (typeof response.id === 'number') {
    pending.get(response.id)?.(response);
    pending.delete(response.id);
  }
});
let seq = 0;
async function request(method, params = {}) {
  const id = ++seq;
  const answer = new Promise((resolveAnswer, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`MCP ${method} timed out: ${stderr}`));
    }, 5000);
    pending.set(id, response => { clearTimeout(timer); resolveAnswer(response); });
  });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  const response = await answer;
  if (response.error) throw new Error(`MCP ${method}: ${JSON.stringify(response.error)}`);
  return response.result;
}

try {
  await request('initialize', {
    protocolVersion: '2025-11-25', capabilities: {},
    clientInfo: { name: 'breakmyday-installed-check', version: '0.1.0' },
  });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const listed = await request('tools/list');
  const names = listed.tools.map(tool => tool.name);
  const dashboardTool = listed.tools.find(tool => tool.name === 'artex_dashboard');
  assert.deepEqual(dashboardTool?._meta?.['openai/ui']?.entrypoints,
    [{ type: 'global' }, { type: 'thread' }]);
  for (const name of ['artex_create_task', 'artex_exploration_graph', 'artex_coverage_graph',
    'artex_graph_preview', 'artex_dashboard_preview', 'artex_set_task_models', 'artex_set_task_context_mode',
    'artex_set_intent_worker_model',
    'artex_openai_models', 'artex_launch_openai_worker', 'artex_worker_result',
    'artex_app_openai_models', 'artex_app_launch_openai_worker']) {
    assert.ok(names.includes(name), `${name} missing`);
  }
  for (const skill of ['artex-codex', 'api-pentesting-toolkit', 'bug-bounty-research']) {
    assert.ok(existsSync(join(pluginRoot, 'skills', skill, 'SKILL.md')), `${skill} missing`);
  }
  const health = await request('tools/call', { name: 'artex_health', arguments: {} });
  const manifest = JSON.parse(readFileSync(join(pluginRoot, 'plugin.json'), 'utf8'));
  assert.equal(health.structuredContent.plugin_version, manifest.version);
  assert.equal(health.structuredContent.autonomous_execution, true);
  const created = await request('tools/call', { name: 'artex_create_task', arguments: {
    name: 'Synthetic install check', description: 'Local fixture only',
    goal: 'Check graph persistence without target requests', mode: 'offline',
    planner_model: 'SOL 6.1', worker_model: 'Luna 6',
    actor: 'installer', provenance: 'synthetic package check',
  } });
  assert.equal(created.structuredContent.status, 'paused');
  assert.equal(created.structuredContent.planner_model, 'gpt-6.1-sol');
  assert.equal(created.structuredContent.worker_model, 'gpt-6-luna');
  assert.equal(created.structuredContent.planner_access_program, 'standard');
  assert.equal(created.structuredContent.worker_access_program, 'standard');
  assert.equal(created.structuredContent.context_mode, 'balanced');
  const context = await request('tools/call', { name: 'artex_set_task_context_mode', arguments: {
    task_id: created.structuredContent.id, context_mode: 'lean', expected_version: 1,
    actor: 'installer', provenance: 'synthetic package check',
  } });
  assert.equal(context.structuredContent.context_mode, 'lean');
  const graph = await request('tools/call', { name: 'artex_exploration_graph', arguments: {
    task_id: created.structuredContent.id,
  } });
  assert.equal(graph.structuredContent.paused, true);
  assert.ok(graph.structuredContent.nodes.length >= 2);
  const resource = await request('resources/read', { uri: 'ui://artex/graphs.html' });
  assert.equal(resource.contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.match(resource.contents[0].text, /id="findings-tab"/);
  assert.match(resource.contents[0].text, /id="activity-tab"/);
  assert.match(resource.contents[0].text, /id="context-mode"/);
  assert.match(resource.contents[0].text, /id="pause-all-work"/);
  const dashboard = await request('tools/call', { name: 'artex_dashboard_preview', arguments: {} });
  const dashboardPage = await fetch(dashboard.structuredContent.url);
  assert.equal(dashboardPage.status, 200);
  assert.doesNotMatch(await dashboardPage.text(), /<script id="artex-snapshot-data"/);
  const rootPage = await fetch(new URL('/', dashboard.structuredContent.url));
  assert.equal(rootPage.status, 200);
  assert.match(rootPage.url, /\/dashboard\/[A-Za-z0-9_-]{32}$/);
  const preview = await request('tools/call', { name: 'artex_graph_preview', arguments: {
    task_id: created.structuredContent.id,
  } });
  const page = await fetch(preview.structuredContent.url);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /artex-snapshot-data/);
  console.log('Installed BreakMyDay plugin: bundled skills, model preferences, paused graph, MCP App, and Codex preview passed');
} finally {
  child.stdin.end();
  if (child.exitCode === null && child.signalCode === null) {
    const exit = once(child, 'exit');
    child.kill();
    await exit;
  }
  lines.close();
  const digest = createHash('sha256').update(resolve(testDatabase).toLowerCase()).digest('hex').slice(0, 24);
  const descriptorPath = join(temp, `daemon-${digest}.json`);
  if (existsSync(descriptorPath)) {
    const descriptor = JSON.parse(readFileSync(descriptorPath, 'utf8'));
    await new Promise((resolveStop, rejectStop) => {
      const socket = connect(descriptor.pipe);
      socket.once('error', rejectStop);
      socket.once('connect', () => socket.write(`STOP ${descriptor.token}\n`));
      socket.resume();
      socket.once('close', resolveStop);
    });
    for (let attempt = 0; attempt < 40 && existsSync(descriptorPath); attempt++) await wait(50);
    if (existsSync(descriptorPath)) throw new Error('installed test daemon did not stop');
  }
  rmSync(resolvedTemp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}
