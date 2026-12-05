import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { daemonEndpoint, readDaemonDescriptor } from '../daemon-endpoint.js';

export async function stopTestDaemon(database: string): Promise<void> {
  const descriptor = await readDaemonDescriptor(database);
  await new Promise<void>((resolveStop, rejectStop) => {
    const socket = connect(descriptor.pipe);
    socket.once('error', rejectStop);
    socket.once('connect', () => socket.write(`STOP ${descriptor.token}\n`));
    socket.resume();
    socket.once('close', resolveStop);
  });
  const path = daemonEndpoint(database).descriptorPath;
  for (let attempt = 0; attempt < 40 && existsSync(path); attempt++) await wait(50);
  if (existsSync(path)) throw new Error('test daemon did not remove its descriptor');
}
