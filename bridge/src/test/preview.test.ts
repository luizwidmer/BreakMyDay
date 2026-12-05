import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { GraphPreview } from '../preview.js';
import { GraphStore } from '../store.js';

test('shared knowledge is searchable from the dashboard and writes require CSRF and shareable consent', async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-knowledge-preview-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  const preview = new GraphPreview(store, () => '<!doctype html><html><body>Knowledge test</body></html>');
  try {
    const task = store.createTask({ name: 'Synthetic KB task', description: 'Owned fixture',
      goal: 'Review a tenant boundary', mode: 'offline', actor: 'test', provenance: 'synthetic' });
    const link = await preview.open(String(task.id));
    const api = `${link.url}/api`;
    const state = await (await fetch(`${api}/state`)).json() as { csrf_token: string };
    const headers = { 'Content-Type': 'application/json', 'X-Artex-CSRF': state.csrf_token,
      Origin: new URL(link.url).origin };
    const entry = { kind: 'mechanism', title: 'Tenant alias collision',
      summary: 'Two identities may reach one backing alias.',
      applicability: 'An authenticated tenant chooser selects a derived alias.',
      falsifier: 'A later tenant-bound authorization check denies the read.',
      tags: ['tenant','alias'], evidence_level: 'source_supported',
      source_ref: 'https://example.test/source', source_task_id: task.id, shareable: true };
    assert.equal((await fetch(`${api}/knowledge`, { method: 'POST',
      headers: { ...headers, 'X-Artex-CSRF': 'wrong' }, body: JSON.stringify(entry) })).status, 403);
    assert.notEqual((await fetch(`${api}/knowledge`, { method: 'POST', headers,
      body: JSON.stringify({ ...entry, shareable: false }) })).status, 200);
    const save = await fetch(`${api}/knowledge`, { method: 'POST', headers, body: JSON.stringify(entry) });
    const saveText = await save.text();
    assert.equal(save.status, 200, saveText);
    const saved = JSON.parse(saveText) as { id: number; version: number };
    const search = await (await fetch(`${api}/knowledge?query=tenant%20alias`)).json() as
      { entries: Array<{ id: string }> };
    assert.equal(search.entries[0]?.id, saved.id);
    const supersede = await fetch(`${api}/knowledge/update`, { method: 'POST', headers,
      body: JSON.stringify({ id: String(saved.id), expected_version: saved.version, status: 'superseded' }) });
    assert.equal(supersede.status, 200);
    const after = await (await fetch(`${api}/knowledge?query=tenant%20alias`)).json() as
      { entries: unknown[] };
    assert.deepEqual(after.entries, []);
  } finally {
    preview.close(); store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe preview test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});

test('localhost graph preview is current and limited to its token', async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-preview-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  const preview = new GraphPreview(store, () => '<!doctype html><html><head></head><body><main id="graph"></main></body></html>');
  try {
    const task = store.createTask({ name: 'Offline preview', description: 'synthetic', goal: 'Display only',
      mode: 'offline', actor: 'test', provenance: 'synthetic' });
    const defaultLink = await preview.open();
    assert.equal(defaultLink.task_id, undefined);
    assert.match(defaultLink.url, /^http:\/\/127\.0\.0\.1:\d+\/dashboard\/[A-Za-z0-9_-]{32}$/);
    const dashboardPage = await fetch(defaultLink.url);
    assert.equal(dashboardPage.status, 200);
    assert.doesNotMatch(await dashboardPage.text(), /artex-snapshot-data/);
    const link = await preview.open(String(task.id));
    assert.match(link.url, /^http:\/\/127\.0\.0\.1:\d+\/graph\/[A-Za-z0-9_-]{32}$/);
    const first = await fetch(link.url);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'no-store, max-age=0');
    assert.equal(first.headers.get('x-frame-options'), 'DENY');
    assert.match(await first.text(), /artex-snapshot-data/);

    store.addNode({ task_id: String(task.id), kind: 'fact', state: 'confirmed',
      payload: { summary: 'new synthetic node' }, actor: 'test', provenance: 'synthetic' });
    const second = await fetch(link.url);
    assert.match(await second.text(), /new synthetic node/);
    store.appendActivity({ task_id: String(task.id), kind: 'test_event', summary: 'first task activity',
      actor: 'test', provenance: 'synthetic' });
    const otherTask = store.createTask({ name: 'Other task', description: 'synthetic', goal: 'Separate activity',
      mode: 'offline', actor: 'test', provenance: 'synthetic' });
    const running = store.addNode({ task_id: String(task.id), kind: 'intent', state: 'running',
      payload: { summary: 'Trace a synthetic boundary' }, actor: 'test', provenance: 'synthetic' });
    store.addNode({ task_id: String(task.id), kind: 'finding', state: 'confirmed',
      payload: { summary: 'Synthetic confirmed effect' }, actor: 'test', provenance: 'synthetic' });
    assert.equal(store.getNode(String(task.id), String(running.id)).state, 'running');
    const overview = await fetch(`${link.url}/api/dashboard`);
    assert.equal(overview.status, 200);
    const dashboard = await overview.json() as { tasks: Array<{ id: string; running_intents: number;
      confirmed_findings: number; active_intents: Array<{ id: string; summary: string; state: string }> }> };
    assert.equal(dashboard.tasks.length, 2);
    const campaign = dashboard.tasks.find(item => item.id === task.id);
    assert.equal(campaign?.running_intents, 1);
    assert.equal(campaign?.confirmed_findings, 1);
    assert.deepEqual(campaign?.active_intents, [{ id: String(running.id),
      summary: 'Trace a synthetic boundary', state: 'running' }]);
    store.appendActivity({ task_id: String(otherTask.id), kind: 'test_event', summary: 'second task activity',
      actor: 'test', provenance: 'synthetic' });
    const activity = await fetch(`${link.url}/api/activity`);
    assert.equal(activity.status, 200);
    assert.equal(activity.headers.get('cache-control'), 'no-store, max-age=0');
    const firstActivity = await activity.json() as { activity: Array<{ summary: string }> };
    assert.ok(firstActivity.activity.some(item => item.summary === 'first task activity'));
    assert.ok(firstActivity.activity.every(item => item.summary !== 'second task activity'));
    const otherActivity = await fetch(`${link.url}/api/activity?task_id=${otherTask.id}`);
    assert.equal(otherActivity.status, 200);
    const secondActivity = await otherActivity.json() as { activity: Array<{ summary: string }> };
    assert.ok(secondActivity.activity.some(item => item.summary === 'second task activity'));
    assert.ok(secondActivity.activity.every(item => item.summary !== 'first task activity'));
    assert.equal((await fetch(`${link.url}/api/activity?task_id=invalid`)).status, 400);
    assert.equal((await fetch(`${link.url}/api/activity?task_id=999999`)).status, 404);
    const tokenUrl = new URL(link.url);
    tokenUrl.pathname = tokenUrl.pathname.replace(/.$/, char => char === 'A' ? 'B' : 'A');
    assert.equal((await fetch(`${tokenUrl}/api/activity`)).status, 404);
    assert.equal((await fetch(link.url + '/invalid')).status, 404);
    const foreignHostStatus = await new Promise<number>((resolve, reject) => {
      httpGet(link.url, { headers: { Host: 'untrusted.invalid' } }, response => {
        response.resume();
        resolve(response.statusCode ?? 0);
      }).on('error', reject);
    });
    assert.equal(foreignHostStatus, 404);
  } finally {
    preview.close();
    store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe preview test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});

test('central dashboard opens with no task or graph snapshot', async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-dashboard-preview-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  const preview = new GraphPreview(store, () => '<!doctype html><html><head></head><body><main id="graph"></main></body></html>');
  try {
    const link = await preview.open();
    assert.match(link.url, /\/dashboard\/[A-Za-z0-9_-]{32}$/);
    const root = await fetch(new URL('/', link.url));
    assert.equal(root.status, 200);
    assert.match(root.url, /\/dashboard\/[A-Za-z0-9_-]{32}$/);
    const page = await fetch(link.url);
    assert.equal(page.status, 200);
    assert.doesNotMatch(await page.text(), /artex-snapshot-data/);
    const overview = await fetch(`${link.url}/api/dashboard`);
    assert.deepEqual((await overview.json() as { tasks: unknown[] }).tasks, []);
    const state = await fetch(`${link.url}/api/state`);
    assert.equal(state.status, 200);
    assert.equal((await state.json() as { task: unknown }).task, null);
  } finally {
    preview.close(); store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe preview test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});

test('active dashboard link renews and expires after inactivity', async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-dashboard-lease-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  const preview = new GraphPreview(store, () => '<!doctype html><html><head></head><body><main id="graph"></main></body></html>');
  const originalNow = Date.now;
  let now = originalNow();
  Date.now = () => now;
  try {
    const link = await preview.open();
    now += 29 * 60 * 1000;
    assert.equal((await fetch(`${link.url}/api/dashboard`)).status, 200);
    now += 2 * 60 * 1000;
    assert.equal((await fetch(`${link.url}/api/dashboard`)).status, 200);
    now += 31 * 60 * 1000;
    assert.equal((await fetch(`${link.url}/api/dashboard`)).status, 404);
  } finally {
    Date.now = originalNow;
    preview.close(); store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe preview test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});

test('localhost settings require origin, CSRF and task versions', async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-settings-'));
  const store = new GraphStore(join(dir, 'state.sqlite'));
  let confirmAllowed = true;
  const preview = new GraphPreview(store, () => '<!doctype html><html><head></head><body><main id="graph"></main></body></html>',
    undefined, async () => confirmAllowed);
  try {
    const task = store.createTask({ name: 'Settings test', description: 'Synthetic', goal: 'Choose a model',
      mode: 'offline', actor: 'test', provenance: 'synthetic' });
    const link = await preview.open(String(task.id));
    const api = `${link.url}/api`;
    const stateResponse = await fetch(`${api}/state`);
    assert.equal(stateResponse.status, 200);
    const state = await stateResponse.json() as { csrf_token: string; external_workers_available: boolean;
      task: { id: string; version: number }; providers: unknown[] };
    assert.equal(state.task.id, task.id);
    assert.equal(state.external_workers_available, false);
    assert.deepEqual(state.providers, []);
    const body = JSON.stringify({ task_id: task.id, worker_model: 'Luna 6', expected_version: 1 });
    const headers = { 'Content-Type': 'application/json', 'X-Artex-CSRF': state.csrf_token,
      Origin: new URL(link.url).origin };
    assert.equal((await fetch(`${api}/task-models`, { method: 'POST', body,
      headers: { ...headers, Origin: 'https://evil.example.test' } })).status, 403);
    assert.equal((await fetch(`${api}/task-models`, { method: 'POST', body,
      headers: { ...headers, 'X-Artex-CSRF': 'wrong' } })).status, 403);
    assert.equal((await fetch(`${api}/task-models`, { method: 'POST', body, headers })).status, 200);
    assert.equal(store.getTask(String(task.id)).worker_model, 'gpt-6-luna');
    assert.equal((await fetch(`${api}/task-models`, { method: 'POST', body, headers })).status, 409);
    const parallelBody = JSON.stringify({ task_id: task.id, max_parallel_workers: 4, expected_version: 2 });
    assert.equal((await fetch(`${api}/task-parallelism`, { method: 'POST', body: parallelBody, headers })).status, 200);
    assert.equal(store.getTask(String(task.id)).max_parallel_workers, 4);
    assert.equal((await fetch(`${api}/task-parallelism`, { method: 'POST', body: parallelBody, headers })).status, 409);
    const contextBody = JSON.stringify({ task_id: task.id, context_mode: 'lean', expected_version: 3 });
    assert.equal((await fetch(`${api}/task-context-mode`, { method: 'POST', body: contextBody, headers })).status, 200);
    assert.equal(store.getTask(String(task.id)).context_mode, 'lean');
    assert.equal((await fetch(`${api}/task-context-mode`, { method: 'POST', body: contextBody, headers })).status, 409);
    assert.equal((await fetch(`${api}/state`, { method: 'OPTIONS' })).status, 404);
    const key = 'synthetic-local-settings-key';
    const save = await fetch(`${api}/providers`, { method: 'POST', headers,
      body: JSON.stringify({ name: 'Loopback synthetic', base_url: 'http://127.0.0.1:4555/v1',
        model: 'test-model', api_key: key }) });
    assert.equal(save.status, 200);
    const saveText = await save.text();
    assert.equal(saveText.includes(key), false);
    const profile = JSON.parse(saveText).provider as { id: string; version: number; has_api_key: boolean };
    assert.equal(profile.has_api_key, true);
    confirmAllowed = false;
    const refused = await fetch(`${api}/providers`, { method: 'POST', headers,
      body: JSON.stringify({ id: profile.id, name: 'Loopback synthetic',
        base_url: 'https://other.example.test/v1', model: 'test-model', expected_version: profile.version }) });
    assert.equal(refused.status, 403);
    confirmAllowed = true;
    const changed = await fetch(`${api}/providers`, { method: 'POST', headers,
      body: JSON.stringify({ id: profile.id, name: 'Loopback synthetic',
        base_url: 'https://other.example.test/v1', model: 'test-model', expected_version: profile.version }) });
    assert.equal(changed.status, 200);
    assert.equal((await changed.json()).provider.has_api_key, false);
    const stateText = await (await fetch(`${api}/state`)).text();
    assert.equal(stateText.includes(key), false);
  } finally {
    preview.close(); store.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe settings test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});
