import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { normalizeModelPreference, parseExternalModelRef } from '../models.js';
import { getProviderForExecution, upsertProvider, validateProviderBaseUrl } from '../providers.js';
import { GraphStore } from '../store.js';

test('provider URLs reject credentials, unsafe HTTP and query strings', () => {
  assert.equal(validateProviderBaseUrl('https://api.example.test/v1/'), 'https://api.example.test/v1');
  assert.equal(validateProviderBaseUrl('http://127.0.0.1:4555/v1'), 'http://127.0.0.1:4555/v1');
  for (const url of ['http://api.example.test/v1', 'https://user:pass@api.example.test/v1',
    'https://api.example.test/v1?key=hello', 'https://api.example.test/v1#fragment',
    'file:///tmp/provider', 'http://127.0.0.1.example.test/v1']) {
    assert.throws(() => validateProviderBaseUrl(url));
  }
});

test('external model references preserve provider and model ID', () => {
  assert.equal(normalizeModelPreference('api:p_test/Meta-Llama/Model-1'), 'api:p_test/Meta-Llama/Model-1');
  assert.deepEqual(parseExternalModelRef('api:p_test/Meta-Llama/Model-1'),
    { profile_id: 'p_test', model: 'Meta-Llama/Model-1' });
  assert.equal(parseExternalModelRef('Luna 6'), null);
  assert.throws(() => normalizeModelPreference('api:p_test/evil model; echo bad'));
});

test('provider profiles migrate into existing SQLite, protect the key, and use profile versions', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-provider-'));
  const path = join(dir, 'state.sqlite');
  let store: GraphStore | undefined;
  try {
    // Simulates the prior graph database before provider profiles were added.
    const old = new DatabaseSync(path);
    old.exec('CREATE TABLE legacy_marker (id INTEGER PRIMARY KEY, value TEXT NOT NULL); INSERT INTO legacy_marker(value) VALUES (\'kept\');');
    old.close();
    store = new GraphStore(path);
    assert.deepEqual(store.listProviderProfiles(), []);
    const profileInput = { id: 'p_synthetic', name: 'Synthetic', base_url: 'http://127.0.0.1:4555/v1',
      model: 'test-model' };
    if (process.platform === 'win32') {
      const key = 'synthetic-local-key-for-offline-test';
      const profile = upsertProvider(store, { ...profileInput, api_key: key });
      assert.equal(profile.has_api_key, true);
      assert.equal(JSON.stringify(profile).includes(key), false);
      assert.equal(JSON.stringify(store.listProviderProfiles()).includes(key), false);
      const db = new DatabaseSync(path);
      const row = db.prepare('SELECT secret_blob FROM provider_profiles WHERE id=?').get('p_synthetic');
      assert.ok(row && typeof row.secret_blob === 'string');
      assert.equal(String(row.secret_blob).includes(key), false);
      assert.equal(db.prepare('SELECT value FROM legacy_marker').get()?.value, 'kept');
      db.close();
      assert.equal(getProviderForExecution(store, 'p_synthetic').api_key, key);
      assert.throws(() => upsertProvider(store!, { ...profileInput, expected_version: 99 }), /version conflict/);
      const updated = upsertProvider(store, { ...profileInput, name: 'Synthetic updated', expected_version: 1 });
      assert.equal(updated.version, 2);
      const task = store.createTask({ name: 'Synthetic task', description: 'Offline', goal: 'Use local model',
        mode: 'offline', worker_model: 'api:p_synthetic/test-model', actor: 'test', provenance: 'synthetic' });
      assert.equal(task.worker_model, 'api:p_synthetic/test-model');
      const changedProvider = upsertProvider(store, { ...profileInput,
        name: 'Updated again', expected_version: 2 });
      assert.equal(changedProvider.version, 3);
      assert.equal(store.getTask(String(task.id)).version, 2);
      const changedEndpoint = upsertProvider(store, { ...profileInput,
        base_url: 'https://other.example.test/v1', expected_version: 3 });
      assert.equal(changedEndpoint.has_api_key, false);
      assert.equal(changedEndpoint.version, 4);
      assert.equal(store.getTask(String(task.id)).version, 3);
      assert.throws(() => getProviderForExecution(store!, 'p_synthetic'), /no API key/);
      const rebound = upsertProvider(store, { ...profileInput, base_url: 'https://other.example.test/v1',
        api_key: 'new-synthetic-key', expected_version: 4 });
      assert.equal(rebound.has_api_key, true);
      assert.equal(getProviderForExecution(store, 'p_synthetic').api_key, 'new-synthetic-key');
      assert.throws(() => store!.deleteProviderProfile('p_synthetic', 5), /used by a task/);
    }
  } finally {
    store?.close();
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe provider test cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});
