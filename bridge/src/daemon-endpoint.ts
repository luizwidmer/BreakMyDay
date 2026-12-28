import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { connect, type Socket } from 'node:net';

export interface DaemonDescriptor {
  protocol: 1;
  pipe: string;
  token: string;
  pid: number;
}

export function stateDatabasePath(): string {
  const fallback = process.platform === 'win32'
    ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'ARTEX-Codex', 'state.sqlite')
    : join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'artex-codex', 'state.sqlite');
  const path = process.env.ARTEX_STATE_DB || fallback;
  if (!isAbsolute(path)) throw new Error('ARTEX_STATE_DB must be an absolute path');
  return resolve(path);
}

export function daemonEndpoint(database: string): { pipe: string; descriptorPath: string } {
  const digest = createHash('sha256').update(resolve(database).toLowerCase()).digest('hex').slice(0, 24);
  return {
    pipe: process.platform === 'win32'
      ? `\\\\.\\pipe\\breakmyday-${digest}`
      : join(dirname(database), `breakmyday-${digest}.sock`),
    descriptorPath: join(dirname(database), `daemon-${digest}.json`),
  };
}

export async function readDaemonDescriptor(database: string): Promise<DaemonDescriptor> {
  const endpoint = daemonEndpoint(database);
  const raw = await readFile(endpoint.descriptorPath, 'utf8');
  const value = JSON.parse(raw) as Partial<DaemonDescriptor>;
  if (value.protocol !== 1 || value.pipe !== endpoint.pipe ||
      typeof value.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value.token) ||
      !Number.isSafeInteger(value.pid) || Number(value.pid) < 1) {
    throw new Error('invalid BreakMyDay daemon descriptor');
  }
  return value as DaemonDescriptor;
}

/** Authenticate before any MCP bytes are forwarded over the local socket. */
export async function connectDaemon(descriptor: DaemonDescriptor, timeoutMs = 1500): Promise<Socket> {
  return new Promise<Socket>((resolveSocket, reject) => {
    const socket = connect(descriptor.pipe);
    let settled = false;
    let header = '';
    const closedBeforeAuth = () => fail(new Error('BreakMyDay daemon socket closed during authentication'));
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(error);
    };
    socket.setTimeout(timeoutMs, () => fail(new Error('BreakMyDay daemon connection timed out')));
    socket.once('error', fail);
    socket.once('end', closedBeforeAuth);
    socket.once('close', closedBeforeAuth);
    socket.once('connect', () => socket.write(`AUTH ${descriptor.token}\n`));
    socket.on('data', chunk => {
      if (settled) return;
      header += chunk.toString('utf8');
      if (header.length > 64) return fail(new Error('invalid BreakMyDay daemon handshake'));
      const newline = header.indexOf('\n');
      if (newline < 0) return;
      if (header.slice(0, newline).trim() !== 'OK') return fail(new Error('BreakMyDay daemon authentication failed'));
      settled = true;
      socket.setTimeout(0);
      socket.removeAllListeners('data');
      socket.removeListener('error', fail);
      socket.removeListener('end', closedBeforeAuth);
      socket.removeListener('close', closedBeforeAuth);
      const remainder = header.slice(newline + 1);
      socket.pause();
      if (remainder) socket.unshift(Buffer.from(remainder));
      resolveSocket(socket);
    });
  });
}
