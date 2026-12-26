import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Socket } from 'node:net';
import { dirname } from 'node:path';
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { daemonEndpoint, stateDatabasePath } from './daemon-endpoint.js';
import { createMcpServer, createRuntimeServices } from './server.js';
import { GraphStore } from './store.js';
import { snapshotBundledSkills } from './skill-snapshot.js';
import { PLUGIN_VERSION } from './version.js';

const database = stateDatabasePath();
const endpoint = daemonEndpoint(database);
const token = randomBytes(32).toString('base64url');
let store: GraphStore | undefined;
let services: ReturnType<typeof createRuntimeServices> | undefined;
const testMode = process.env.ARTEX_DAEMON_TEST_MODE === '1';
let stopping = false;

async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  services?.preview.close();
  services?.campaign.close();
  await new Promise<void>(resolveStop => listener.close(() => resolveStop()));
  try {
    const descriptor = JSON.parse(await readFile(endpoint.descriptorPath, 'utf8')) as { token?: string };
    if (descriptor.token === token) await rm(endpoint.descriptorPath, { force: true });
  } catch { /* A later daemon may own the descriptor. */ }
  store?.close();
  process.exit(0);
}

function accept(socket: Socket): void {
  const activeStore = store;
  const activeServices = services;
  if (!activeStore || !activeServices) { socket.destroy(); return; }
  socket.setNoDelay(true);
  let header = '';
  const timer = setTimeout(() => socket.destroy(), 3000);
  const onData = (chunk: Buffer) => {
    header += chunk.toString('utf8');
    if (header.length > 512) { socket.destroy(); return; }
    const newline = header.indexOf('\n');
    if (newline < 0) return;
    clearTimeout(timer);
    socket.pause();
    socket.off('data', onData);
    const first = header.slice(0, newline).trim();
    const remainder = header.slice(newline + 1);
    if (testMode && first === `STOP ${token}`) {
      socket.end('BYE\n');
      void stop();
      return;
    }
    if (first !== `AUTH ${token}`) { socket.destroy(); return; }
    socket.write('OK\n');
    if (remainder) socket.unshift(Buffer.from(remainder));
    const transport = new StdioServerTransport(socket, socket);
    serveStdio(() => createMcpServer(activeStore, activeServices), { transport,
      onerror: () => { /* Never write provider or graph data to a detached daemon log. */ } });
    socket.resume();
  };
  socket.on('data', onData);
  socket.once('close', () => clearTimeout(timer));
}

const listener = createServer(accept);
try {
  await mkdir(dirname(endpoint.descriptorPath), { recursive: true });
  await new Promise<void>((resolveListen, rejectListen) => {
    listener.once('error', rejectListen);
    listener.listen(endpoint.pipe, () => {
      listener.off('error', rejectListen);
      resolveListen();
    });
  });
  // Only the process that owns the pipe may reconcile in-memory jobs. A losing
  // daemon must not mark live work from the existing owner as interrupted.
  store = new GraphStore(database);
  store.reconcileCampaignsAfterRestart();
  store.repairWorkerMemoryCapsules();
  const skillCatalog = testMode ? undefined : snapshotBundledSkills(process.cwd(), database, PLUGIN_VERSION);
  services = createRuntimeServices(store, true, skillCatalog);
  await writeFile(endpoint.descriptorPath, JSON.stringify({
    protocol: 1, pipe: endpoint.pipe, token, pid: process.pid,
  }), { mode: 0o600 });
} catch {
  services?.preview.close();
  services?.campaign.close();
  store?.close();
  if (listener.listening) await new Promise<void>(resolveClose => listener.close(() => resolveClose()));
  process.exit(1);
}
process.on('SIGTERM', () => { void stop(); });
process.on('SIGINT', () => { void stop(); });
