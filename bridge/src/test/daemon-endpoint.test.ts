import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { connectDaemon, daemonEndpoint } from '../daemon-endpoint.js';

test('a closed authentication socket rejects so a cold wrapper can retry', { timeout: 3000 }, async () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-auth-'));
  const target = resolve(dir);
  if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe daemon test directory');
  const { pipe } = daemonEndpoint(join(dir, 'state.sqlite'));
  const server = createServer(socket => {
    socket.once('data', () => socket.destroy());
  });
  let timeout: NodeJS.Timeout | undefined;
  try {
    await new Promise<void>((resolveListen, rejectListen) => {
      server.once('error', rejectListen);
      server.listen(pipe, () => {
        server.off('error', rejectListen);
        resolveListen();
      });
    });
    await assert.rejects(Promise.race([
      connectDaemon({ protocol: 1, pipe, token: 'x'.repeat(43), pid: process.pid }, 2000),
      new Promise<never>((_, rejectTimeout) => {
        timeout = setTimeout(() => rejectTimeout(new Error('authentication close was not observed')), 500);
      }),
    ]), /closed during authentication/);
  } finally {
    if (timeout) clearTimeout(timeout);
    await new Promise<void>(resolveClose => server.close(() => resolveClose()));
    rmSync(target, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
});
