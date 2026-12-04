import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { startProviderProxy } from '../provider-proxy.js';

test('provider proxy keeps key out of Codex, fixes route/model and blocks redirects', async () => {
  const key = 'synthetic-loopback-key';
  let requests = 0;
  let authorization = '';
  let redirect = false;
  const mock = createServer((req, res) => {
    requests++;
    authorization = String(req.headers.authorization ?? '');
    if (redirect) {
      res.writeHead(302, { Location: 'https://untrusted.example.test/receive' });
      return res.end();
    }
    assert.equal(req.method, 'POST');
    assert.equal(req.url, '/v1/responses');
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('data: {"type":"response.completed"}\n\n');
  });
  await new Promise<void>(resolve => mock.listen(0, '127.0.0.1', resolve));
  const port = (mock.address() as AddressInfo).port;
  const proxy = await startProviderProxy({ upstream_base_url: `http://127.0.0.1:${port}/v1`,
    api_key: key, model: 'test-model', max_requests: 4 });
  try {
    assert.equal(proxy.base_url.includes(key), false);
    const models = await fetch(`${proxy.base_url}/models?client_version=synthetic`);
    assert.equal(models.status, 200);
    assert.equal((await models.json()).data[0].id, 'test-model');
    assert.equal(requests, 0);
    const wrong = await fetch(`${proxy.base_url}/responses`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'other-model' }) });
    assert.equal(wrong.status, 400);
    assert.equal(requests, 0);
    const response = await fetch(`${proxy.base_url}/responses`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'test-model', stream: true }) });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /response.completed/);
    assert.equal(authorization, `Bearer ${key}`);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
    assert.equal(requests, 1);
    const roundtrip = await fetch(`${proxy.base_url}/responses`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'test-model',
        input: [{ type: 'function_call', name: 'get_goal', call_id: 'call_1', arguments: '{}' },
          { type: 'function_call_output', call_id: 'call_1', output: '{"goal":null}' }] }) });
    assert.equal(roundtrip.status, 200);
    await roundtrip.text();
    assert.equal(proxy.metrics().tool_roundtrip, true);
    assert.equal(requests, 2);
    redirect = true;
    const redirected = await fetch(`${proxy.base_url}/responses`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'test-model' }) });
    assert.equal(redirected.status, 502);
    assert.equal((await redirected.text()).includes(key), false);
    assert.equal(requests, 3);
    const capped = await fetch(`${proxy.base_url}/responses`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'test-model' }) });
    assert.equal(capped.status, 429);
    assert.equal(proxy.metrics().requests, 5);
    assert.equal(requests, 3);
  } finally {
    await proxy.close();
    await new Promise<void>(resolve => mock.close(() => resolve()));
  }
});

test('normal provider workers have no default model-request cutoff', async () => {
  let upstreamRequests = 0;
  const mock = createServer((_req, res) => {
    upstreamRequests++;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"id":"synthetic","object":"response","output":[]}');
  });
  await new Promise<void>(resolve => mock.listen(0, '127.0.0.1', resolve));
  const port = (mock.address() as AddressInfo).port;
  const proxy = await startProviderProxy({ upstream_base_url: `http://127.0.0.1:${port}/v1`,
    api_key: 'synthetic-loopback-key', model: 'test-model' });
  try {
    for (let index = 0; index < 129; index++) {
      const response = await fetch(`${proxy.base_url}/responses`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: '{"model":"test-model"}' });
      assert.equal(response.status, 200);
      await response.text();
    }
    assert.equal(upstreamRequests, 129);
    assert.equal(proxy.metrics().requests, 129);
  } finally {
    await proxy.close();
    await new Promise<void>(resolve => mock.close(() => resolve()));
  }
});
