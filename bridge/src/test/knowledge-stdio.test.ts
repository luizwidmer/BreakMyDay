import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { GraphStore } from '../store.js';

test('Knowledge MCP App reads shared SQLite without interrupting a running campaign',
  { timeout: 15000 }, async () => {
    const dir = mkdtempSync(join(process.cwd(), '.test-tmp-knowledge-app-'));
    const database = join(dir, 'state.sqlite');
    const meta = { actor: 'test', provenance: 'synthetic knowledge fixture' };
    const store = new GraphStore(database);
    const task = store.createTask({ name: 'Synthetic campaign', description: 'Local fixture only',
      goal: 'Inspect one synthetic authority handoff', mode: 'offline',
      planner_model: 'gpt-6-sol', worker_model: 'gpt-6-luna', ...meta });
    store.setTaskStatus({ task_id: String(task.id), status: 'open', reason: 'synthetic test',
      expected_version: Number(task.version), ...meta });
    store.saveCampaign({ task_id: String(task.id), workspace_dir: dir,
      scope_summary: 'Local synthetic fixture only; never contact a target.',
      planner_prompt: 'Inspect the synthetic source boundary.' });
    store.trackCampaignJob({ task_id: String(task.id), job_id: 'fixture-worker',
      role: 'worker', intent_id: '2' });
    store.close();

    const child = spawn(process.execPath, [join(process.cwd(), 'dist', 'knowledge.js')], {
      cwd: process.cwd(), env: { ...process.env, ARTEX_STATE_DB: database },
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
        const timer = setTimeout(() => { pending.delete(id);
          reject(new Error(`MCP ${method} timed out: ${stderr}`)); }, 5000);
        pending.set(id, response => { clearTimeout(timer); resolveAnswer(response); });
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      const response = await answer;
      if (response.error) throw new Error(`MCP ${method}: ${JSON.stringify(response.error)}`);
      return response.result as Record<string, unknown>;
    };
    try {
      await request('initialize', { protocolVersion: '2025-11-25', capabilities: {},
        clientInfo: { name: 'knowledge-smoke', version: '0.1.0' } });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
      const listed = await request('tools/list', {});
      const tools = listed.tools as Array<{ name: string; _meta?: { ui?: { resourceUri?: string } } }>;
      const opener = tools.find(row => row.name === 'breakmyday_knowledge_library');
      assert.ok(opener);
      assert.equal(opener?._meta?.ui?.resourceUri, 'ui://breakmyday/knowledge.html');
      const opened = await request('tools/call', { name: opener.name, arguments: {} });
      assert.deepEqual((opened.structuredContent as { entries: unknown[] }).entries, []);
      const resource = await request('resources/read', { uri: 'ui://breakmyday/knowledge.html' });
      const contents = resource.contents as Array<{ mimeType: string; text: string }>;
      assert.equal(contents[0].mimeType, 'text/html;profile=mcp-app');
      assert.match(contents[0].text, /Knowledge library/);
      const data = { kind: 'mechanism', title: 'Synthetic tenant alias',
        summary: 'A derived alias may select one backing object for two tenants.',
        applicability: 'Only in a synthetic tenant chooser.',
        falsifier: 'The final read checks the exact identity.', tags: ['tenant','alias'],
        evidence_level: 'hypothesis', source_ref: 'Synthetic local note', shareable: true };
      const added = await request('tools/call', { name: 'breakmyday_knowledge_add', arguments: data });
      assert.equal(added.isError, undefined);
      const search = await request('tools/call', { name: 'breakmyday_knowledge_search',
        arguments: { query: 'tenant alias' } });
      assert.equal((search.structuredContent as { entries: unknown[] }).entries.length, 1);
      const audit = new GraphStore(database);
      assert.equal(audit.getCampaign(String(task.id))?.status, 'running');
      assert.equal(audit.listCampaignJobs(String(task.id)).length, 1);
      audit.close();
    } finally {
      child.stdin.end();
      const exited = once(child, 'exit');
      child.kill();
      await exited;
      lines.close();
      const target = resolve(dir);
      if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe test cleanup');
      rmSync(target, { recursive: true, force: true });
    }
  });
