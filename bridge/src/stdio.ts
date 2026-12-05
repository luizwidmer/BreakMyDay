import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDaemon, readDaemonDescriptor, stateDatabasePath } from './daemon-endpoint.js';

const database = stateDatabasePath();
const serverDir = dirname(fileURLToPath(import.meta.url));
const pluginRoot = dirname(serverDir);

async function tryConnect() {
  return connectDaemon(await readDaemonDescriptor(database));
}

function startDaemon(): void {
  const allowed = new Set(['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP',
    'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'HOMEDRIVE', 'HOMEPATH',
    'USERNAME', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS', 'LANG', 'LC_ALL',
    'CODEX_HOME', 'ARTEX_CODEX_BINARY', 'ARTEX_DAEMON_TEST_MODE',
    'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'NODE_USE_ENV_PROXY']);
  const env: NodeJS.ProcessEnv = { ARTEX_STATE_DB: database };
  for (const [key, value] of Object.entries(process.env)) {
    if (allowed.has(key.toUpperCase()) && value !== undefined) env[key] = value;
  }
  const child = spawn(process.execPath, [join(serverDir, 'daemon.js')], {
    cwd: pluginRoot, env, detached: true, stdio: 'ignore', windowsHide: true,
  });
  child.unref();
}

async function main(): Promise<void> {
  let socket;
  try { socket = await tryConnect(); }
  catch {
    startDaemon();
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      await new Promise(resolveWait => setTimeout(resolveWait, 100));
      try { socket = await tryConnect(); break; }
      catch { /* The daemon may still be starting or another wrapper won the race. */ }
    }
  }
  if (!socket) throw new Error('BreakMyDay daemon did not start');
  socket.on('error', () => { process.exitCode = 1; });
  socket.on('close', () => { process.stdin.unpipe(socket); process.exit(); });
  process.stdin.pipe(socket);
  socket.pipe(process.stdout);
  socket.resume();
}

main().catch(() => {
  console.error('BreakMyDay daemon is unavailable');
  process.exitCode = 1;
});
