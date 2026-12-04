import { homedir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { GraphStore } from './store.js';
import { createMcpServer } from './server.js';

const defaultPath = process.platform === 'win32'
  ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'ARTEX-Codex', 'state.sqlite')
  : join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'artex-codex', 'state.sqlite');
const dbPath = process.env.ARTEX_STATE_DB || defaultPath;
if (!isAbsolute(dbPath)) throw new Error('ARTEX_STATE_DB must be an absolute path');
const store = new GraphStore(dbPath);
serveStdio(() => createMcpServer(store), { onerror: error => console.error(`ARTEX MCP: ${error.message}`) });
process.on('SIGINT', () => { store.close(); process.exit(0); });
process.on('SIGTERM', () => { store.close(); process.exit(0); });
