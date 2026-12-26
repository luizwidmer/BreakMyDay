import { McpServer } from '@modelcontextprotocol/server';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { PLUGIN_VERSION } from './version.js';
import type { GraphStore } from './store.js';

const uri = 'ui://breakmyday/knowledge.html';
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const supersede = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;
const appOnly = { ui: { resourceUri: uri, visibility: ['app'] } } as const;

function result(value: Record<string, unknown>) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], structuredContent: value };
}
function guarded(fn: () => Record<string, unknown>) {
  try { return result(fn()); }
  catch (error) {
    return { content: [{ type: 'text' as const,
      text: error instanceof Error ? error.message : 'Knowledge library unavailable' }], isError: true };
  }
}

/** A separate MCP App can open the library while an older campaign daemon runs. */
export function createKnowledgeMcpServer(store: GraphStore, html: () => string): McpServer {
  const server = new McpServer({ name: 'breakmyday-knowledge', version: PLUGIN_VERSION },
    { capabilities: { tools: {}, resources: {} } });

  registerAppTool(server, 'breakmyday_knowledge_library', {
    title: 'Open BreakMyDay Knowledge library',
    description: 'Open a shared, searchable Knowledge tab for all local BreakMyDay tasks. No target is contacted.',
    inputSchema: z.object({}), annotations: readOnly,
    _meta: { ui: { resourceUri: uri },
      'openai/ui': { entrypoints: [{ type: 'global' }, { type: 'thread' }] } },
  }, async () => guarded(() => ({ entries: store.listKnowledge(20) })));

  registerAppTool(server, 'breakmyday_knowledge_search', {
    title: 'Search BreakMyDay Knowledge in app',
    description: 'Search concise source-linked lessons. Entries are hints, not proof or authorization.',
    inputSchema: z.object({ query: z.string().min(1).max(2000),
      limit: z.number().int().min(1).max(20).optional() }),
    annotations: readOnly, _meta: appOnly,
  }, async ({ query, limit }) => guarded(() => ({ entries: store.searchKnowledge(query, limit) })));

  registerAppTool(server, 'breakmyday_knowledge_list', {
    title: 'List BreakMyDay Knowledge in app',
    description: 'Browse recent lessons, including superseded entries.',
    inputSchema: z.object({ limit: z.number().int().min(1).max(200).optional() }),
    annotations: readOnly, _meta: appOnly,
  }, async ({ limit }) => guarded(() => ({ entries: store.listKnowledge(limit) })));

  registerAppTool(server, 'breakmyday_knowledge_add', {
    title: 'Save a shareable BreakMyDay lesson in app',
    description: 'Add a concise lesson approved for use across tasks and configured model providers. Never include raw proof, credentials, private customer data, or a private program brief.',
    inputSchema: z.object({ kind: z.enum(['mechanism','negative','workflow','tooling']),
      title: z.string().min(1).max(160), summary: z.string().min(1).max(900),
      applicability: z.string().min(1).max(500), falsifier: z.string().min(1).max(500),
      tags: z.array(z.string().min(2).max(32)).min(1).max(8),
      evidence_level: z.enum(['hypothesis','source_supported','lab_observed','production_observed']),
      source_ref: z.string().min(1).max(800), source_sha256: z.string().regex(/^[A-Fa-f0-9]{64}$/).optional(),
      source_task_id: z.string().regex(/^[1-9]\d*$/).optional(), shareable: z.literal(true) }),
    annotations: write, _meta: appOnly,
  }, async ({ shareable: _shareable, ...input }) => guarded(() => store.addKnowledge({ ...input,
    actor: 'BreakMyDay Knowledge UI', provenance: 'explicitly shareable MCP App lesson' })));

  registerAppTool(server, 'breakmyday_knowledge_supersede', {
    title: 'Supersede a BreakMyDay lesson in app',
    description: 'Remove an outdated lesson from automatic planner and worker retrieval.',
    inputSchema: z.object({ id: z.string().regex(/^[1-9]\d*$/),
      expected_version: z.number().int().positive() }),
    annotations: supersede, _meta: appOnly,
  }, async ({ id, expected_version }) => guarded(() => store.updateKnowledge({ id,
    expected_version, status: 'superseded', actor: 'BreakMyDay Knowledge UI',
    provenance: 'user superseded lesson in MCP App' })));

  registerAppResource(server, 'BreakMyDay Knowledge library', uri, {
    description: 'Shared research lessons across BreakMyDay tasks.',
  }, async () => ({ contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: html(),
    _meta: { 'openai/ui': { availableDisplayModes: ['fullscreen', 'inline'] } },
  }] }));
  return server;
}
