import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { validateProviderBaseUrl } from './providers.js';

const MAX_REQUEST_BYTES = 1024 * 1024;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const MAX_EXPLICIT_REQUESTS = 10_000;
const REQUEST_TIMEOUT_MS = 120_000;

function outputHasGoal(value: unknown): boolean {
  if (typeof value === 'string') {
    try { return outputHasGoal(JSON.parse(value)); } catch { return false; }
  }
  if (Array.isArray(value)) return value.some(outputHasGoal);
  if (!value || typeof value !== 'object') return false;
  const object = value as Record<string, unknown>;
  return Object.hasOwn(object, 'goal') || outputHasGoal(object.content);
}

function hasGoalToolRoundtrip(payload: Record<string, unknown>): boolean {
  const input = Array.isArray(payload.input) ? payload.input as Array<Record<string, unknown>> : [];
  const callIds = new Set(input.filter(item => item.type === 'function_call' && item.name === 'get_goal')
    .map(item => item.call_id).filter((id): id is string => typeof id === 'string'));
  return input.some(item => item.type === 'function_call_output' &&
    typeof item.call_id === 'string' && callIds.has(item.call_id) && outputHasGoal(item.output));
}

function fail(res: ServerResponse, status: number, message: string): void {
  if (res.headersSent) { res.destroy(); return; }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify({ error: { type: 'provider_proxy_error', message } }));
}

async function bodyFrom(req: IncomingMessage): Promise<Buffer> {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
    throw new Error('JSON request required');
  }
  if (Number(req.headers['content-length']) > MAX_REQUEST_BYTES) throw new Error('provider request too large');
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_REQUEST_BYTES) throw new Error('provider request too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** In-process key broker for a separate Codex harness. It never executes model tools. */
export async function startProviderProxy(input: { upstream_base_url: string; api_key: string;
  model?: string; max_requests?: number }):
  Promise<{ base_url: string; metrics(): { requests: number; tool_roundtrip: boolean }; close(): Promise<void> }> {
  const upstreamBase = validateProviderBaseUrl(input.upstream_base_url);
  if (!input.api_key || input.api_key.length > 1024) throw new Error('provider API key is unavailable');
  if (input.model !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$/.test(input.model)) {
    throw new Error('invalid provider model');
  }
  const maxRequests = input.max_requests;
  if (maxRequests !== undefined && (!Number.isSafeInteger(maxRequests) || maxRequests < 1 ||
      maxRequests > MAX_EXPLICIT_REQUESTS)) {
    throw new Error('invalid provider request cap');
  }
  const token = randomBytes(24).toString('base64url');
  const target = `${upstreamBase}/responses`;
  let key = input.api_key;
  let port = 0;
  let requests = 0;
  let toolRoundtrip = false;
  let closed = false;
  const active = new Set<AbortController>();
  const server = createServer((req, res) => {
    const handler = async () => {
      if (closed || req.headers.host !== `127.0.0.1:${port}`) {
        return fail(res, 404, 'provider proxy route unavailable');
      }
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
      if (req.method === 'GET' && url.pathname === `/${token}/models`) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        return res.end(JSON.stringify({ object: 'list', data: input.model ?
          [{ id: input.model, object: 'model', owned_by: 'artex' }] : [] }));
      }
      if (req.method !== 'POST' || req.url !== `/${token}/responses`) {
        return fail(res, 404, 'provider proxy route unavailable');
      }
      requests++;
      if (maxRequests !== undefined && requests > maxRequests) return fail(res, 429, 'provider request limit reached');
      const body = await bodyFrom(req);
      let payload: Record<string, unknown>;
      try { payload = JSON.parse(body.toString('utf8')) as Record<string, unknown>; }
      catch { return fail(res, 400, 'invalid provider request JSON'); }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
        (input.model !== undefined && payload.model !== input.model)) {
        return fail(res, 400, 'provider request model mismatch');
      }
      if (hasGoalToolRoundtrip(payload)) toolRoundtrip = true;
      const controller = new AbortController();
      active.add(controller);
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      res.once('close', () => controller.abort());
      try {
        const upstream = await fetch(target, { method: 'POST', body: body.toString('utf8'),
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json',
            Accept: 'text/event-stream, application/json' },
          redirect: 'manual', signal: controller.signal });
        if (upstream.status >= 300 && upstream.status < 400) {
          return fail(res, 502, 'provider redirect rejected');
        }
        if (!upstream.ok) return fail(res, upstream.status,
          `provider returned HTTP ${upstream.status}`);
        const contentType = upstream.headers.get('content-type') ?? 'application/json';
        if (!/^(?:text\/event-stream|application\/json)(?:\s*;|$)/i.test(contentType)) {
          return fail(res, 502, 'provider returned an unsupported content type');
        }
        res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff', 'Connection': 'keep-alive' });
        if (!upstream.body) return res.end();
        const reader = upstream.body.getReader();
        let received = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          if (received > MAX_RESPONSE_BYTES) { controller.abort(); res.destroy(); return; }
          if (!res.write(Buffer.from(value))) {
            await new Promise<void>(resolve => {
              const done = () => { res.off('drain', done); res.off('close', done); resolve(); };
              res.once('drain', done);
              res.once('close', done);
            });
            if (res.destroyed) { controller.abort(); return; }
          }
        }
        res.end();
      } finally {
        clearTimeout(timer);
        active.delete(controller);
      }
    };
    handler().catch(() => fail(res, 502, 'provider request failed'));
  });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
    });
    port = (server.address() as AddressInfo).port;
    server.unref();
  } catch (error) { server.close(); throw error; }
  return {
    base_url: `http://127.0.0.1:${port}/${token}`,
    metrics: () => ({ requests, tool_roundtrip: toolRoundtrip }),
    close: async () => {
      if (closed) return;
      closed = true;
      key = '';
      for (const controller of active) controller.abort();
      await new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
}
