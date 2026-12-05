import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { stateDatabasePath } from './daemon-endpoint.js';
import { GraphStore } from './store.js';
import { createKnowledgeMcpServer } from './knowledge-server.js';

const here = dirname(fileURLToPath(import.meta.url));
const store = new GraphStore(stateDatabasePath());
function html(): string {
  for (const path of [resolve(here, '../view/knowledge-app.html'),
    resolve(here, '../../view/dist/knowledge-app.html')]) {
    try { return readFileSync(path, 'utf8'); } catch { /* source-tree fallback */ }
  }
  throw new Error('BreakMyDay Knowledge view is missing');
}
process.on('exit', () => store.close());
serveStdio(() => createKnowledgeMcpServer(store, html), {
  onerror: () => { /* Avoid writing research material to a process log. */ },
});
