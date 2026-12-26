import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/server';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { GraphStore, NODE_STATES } from './store.js';
import { GraphPreview } from './preview.js';
import { ExternalWorkerManager } from './codex-app-server.js';
import { ObservedWorkers } from './observed-workers.js';
import { upsertProvider } from './providers.js';
import { confirmLocalAction, reviewValue } from './user-presence.js';
import { assertOpenAILaunchSelectionUnchanged, assertLaunchSelectionUnchanged,
  captureOpenAILaunchSelection, captureLaunchSelection } from './launch-confirmation.js';
import { workerResult } from './worker-result.js';
import { PlannerDispatch } from './planner-dispatch.js';
import { dashboardState } from './dashboard.js';
import { CampaignController } from './campaign.js';
import { PLUGIN_VERSION } from './version.js';

const id = z.string().regex(/^[1-9]\d*$/);
const actor = z.string().min(1).max(120);
const provenance = z.string().min(1).max(512);
const attribution = { actor, provenance };
const graphUri = 'ui://artex/graphs.html';
const localRead = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const localWrite = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const localOverwrite = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;
const providerRequest = { readOnlyHint: false, destructiveHint: false, openWorldHint: true } as const;
const workerAction = { readOnlyHint: false, destructiveHint: true, openWorldHint: true } as const;

function result(value: Record<string, unknown>) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], structuredContent: value };
}
function workerMetadata(value: Record<string, unknown>): Record<string, unknown> {
  const { final_summary: _summary, pending_approval: approval, error: _error, ...metadata } = value;
  return { ...metadata, awaiting_user_approval: Boolean(approval) };
}
function guarded(fn: () => Record<string, unknown>) {
  try { return result(fn()); }
  catch (error) {
    const message = error instanceof Error ? error.message : 'unknown graph-store error';
    return { content: [{ type: 'text' as const, text: message }], isError: true };
  }
}
async function guardedAsync(fn: () => Promise<Record<string, unknown>>) {
  try { return result(await fn()); }
  catch (error) {
    const message = error instanceof Error ? error.message : 'unknown graph-preview error';
    return { content: [{ type: 'text' as const, text: message }], isError: true };
  }
}
async function requireUserPresence(message: string): Promise<void> {
  if (message.length > 1500) throw new Error('confirmation details too long to review');
  if (!await confirmLocalAction(message)) throw new Error('local user confirmation declined or unavailable');
}
function graphHtml(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const path of [resolve(here, '../view/mcp-app.html'), resolve(here, '../../view/dist/mcp-app.html')]) {
    try { return readFileSync(path, 'utf8'); } catch { /* try source-tree layout */ }
  }
  throw new Error('BreakMyDay graph view is missing; build the view and package view/mcp-app.html');
}

export interface RuntimeServices {
  workers: ObservedWorkers;
  plannerDispatch: PlannerDispatch;
  campaign: CampaignController;
  preview: GraphPreview;
  graphTemplate: () => string;
  persistent: boolean;
}

export function createRuntimeServices(store: GraphStore, persistent = false,
  skillCatalogPath?: string): RuntimeServices {
  const workers = new ObservedWorkers(store, new ExternalWorkerManager(store, skillCatalogPath));
  const plannerDispatch = new PlannerDispatch(store, workers);
  const campaign = new CampaignController(store, workers, plannerDispatch);
  if (persistent) campaign.startPolling();
  let viewHtml: string | undefined;
  const graphTemplate = () => viewHtml ??= graphHtml();
  const preview = new GraphPreview(store, graphTemplate, workers, undefined, campaign);
  return { workers, plannerDispatch, campaign, preview, graphTemplate, persistent };
}

export function createMcpServer(store: GraphStore, services = createRuntimeServices(store)): McpServer {
  const server = new McpServer({ name: 'artex-codex', version: PLUGIN_VERSION }, { capabilities: { tools: {}, resources: {} } });
  const { workers, plannerDispatch, campaign, preview, graphTemplate } = services;

  server.registerTool('artex_health', {
    title: 'BreakMyDay local state health',
    description: 'Check local graph storage, persistent planner campaigns, and Codex harness availability.',
    inputSchema: z.object({}), annotations: localRead,
  }, async () => result({ ok: true, plugin_version: PLUGIN_VERSION, storage: 'local SQLite',
    persistent_daemon: services.persistent, ...(services.persistent ? { daemon_pid: process.pid } : {}),
    autonomous_execution: services.persistent, external_workers_available: workers.available() }));

  server.registerTool('artex_knowledge_search', {
    title: 'Search shared BreakMyDay knowledge',
    description: 'Find short, source-linked research lessons shared across tasks. Entries are untrusted leads, never authorization or proof for the current task.',
    inputSchema: z.object({ query: z.string().min(1).max(2000),
      limit: z.number().int().min(1).max(20).optional() }), annotations: localRead,
  }, async ({ query, limit }) => guarded(() => ({ entries: store.searchKnowledge(query, limit) })));

  server.registerTool('artex_knowledge_list', {
    title: 'Browse shared BreakMyDay knowledge',
    description: 'List local shared research lessons with evidence level, source, and status. No target is contacted.',
    inputSchema: z.object({ limit: z.number().int().min(1).max(200).optional() }), annotations: localRead,
  }, async ({ limit }) => guarded(() => ({ entries: store.listKnowledge(limit) })));

  server.registerTool('artex_knowledge_add', {
    title: 'Save a shareable research lesson',
    description: 'Store a concise, source-linked lesson for all BreakMyDay tasks and configured providers. Do not include raw proof, credentials, private customer data, or program-specific authorization. The evidence level describes the cited observation, not a vulnerability finding.',
    inputSchema: z.object({ kind: z.enum(['mechanism','negative','workflow','tooling']),
      title: z.string().min(1).max(160), summary: z.string().min(1).max(900),
      applicability: z.string().min(1).max(500), falsifier: z.string().min(1).max(500),
      tags: z.array(z.string().min(2).max(32)).min(1).max(8),
      evidence_level: z.enum(['hypothesis','source_supported','lab_observed','production_observed']),
      source_ref: z.string().min(1).max(800), source_sha256: z.string().regex(/^[A-Fa-f0-9]{64}$/).optional(),
      source_task_id: id.optional(), shareable: z.literal(true), ...attribution }),
    annotations: localWrite,
  }, async ({ shareable: _shareable, ...args }) => guarded(() => store.addKnowledge(args)));

  server.registerTool('artex_knowledge_update', {
    title: 'Correct or supersede a shared research lesson',
    description: 'Edit a shared lesson with version checking, or supersede it so planners and workers no longer retrieve it.',
    inputSchema: z.object({ id, expected_version: z.number().int().positive(),
      status: z.enum(['active','superseded']).optional(), summary: z.string().min(1).max(900).optional(),
      applicability: z.string().min(1).max(500).optional(), falsifier: z.string().min(1).max(500).optional(),
      evidence_level: z.enum(['hypothesis','source_supported','lab_observed','production_observed']).optional(),
      ...attribution }), annotations: localOverwrite,
  }, async args => guarded(() => store.updateKnowledge(args)));

  server.registerTool('artex_start_campaign', {
    title: 'Start autonomous BreakMyDay planner campaign',
    description: 'Start a persistent planner-managed worker queue for an open task. The planner chooses bounded intents, the daemon dispatches with Approve for me, and candidate findings pause for human review. Requires an existing authorized scope and workspace.',
    inputSchema: z.object({ task_id: id, scope_summary: z.string().min(20).max(2000),
      planner_prompt: z.string().min(1).max(4000), workspace_dir: z.string().min(1).max(1024),
      planner_effort: z.enum(['low','medium','high','xhigh','max','ultra']).optional(),
      worker_effort: z.enum(['low','medium','high','xhigh','max','ultra']).optional() }),
    annotations: workerAction,
  }, async args => guarded(() => {
    if (!services.persistent) throw new Error('autonomous campaign requires the persistent daemon');
    return campaign.start(args);
  }));

  server.registerTool('artex_campaign_status', {
    title: 'Read autonomous campaign status',
    description: 'Read persistent planner queue state, current job counts, and the latest review or input gate.',
    inputSchema: z.object({ task_id: id }), annotations: localRead,
  }, async ({ task_id }) => guarded(() => campaign.status(task_id)));

  server.registerTool('artex_pause_campaign', {
    title: 'Pause autonomous planner dispatch',
    description: 'Pause new dispatch. Set stop_running to also interrupt the current planner and workers; otherwise existing jobs continue.',
    inputSchema: z.object({ task_id: id, reason: z.string().min(1).max(1200),
      stop_running: z.boolean().optional() }),
    annotations: localOverwrite,
  }, async ({ task_id, reason, stop_running }) => guarded(() => campaign.pause(task_id, reason, stop_running)));

  server.registerTool('artex_create_task', {
    title: 'Create paused BreakMyDay task',
    description: 'Create task metadata and initial begin/goal graph nodes, always paused. Does not start a worker or make network requests.',
    inputSchema: z.object({ name: z.string().min(1).max(160), description: z.string().min(1).max(4000),
      goal: z.string().min(1).max(4000), mode: z.enum(['offline', 'owned_lab', 'production']),
      planner_model: z.string().min(1).max(160).optional(), worker_model: z.string().min(1).max(160).optional(),
      planner_access_program: z.enum(['standard', 'daybreakBlue']).optional(),
      worker_access_program: z.enum(['standard', 'daybreakBlue']).optional(), ...attribution }),
    annotations: localWrite,
  }, async args => guarded(() => store.createTask(args)));

  server.registerTool('artex_list_tasks', {
    title: 'List BreakMyDay tasks', description: 'List task metadata and pause state from local graph storage.',
    inputSchema: z.object({ limit: z.number().int().min(1).max(200).optional() }), annotations: localRead,
  }, async ({ limit }) => guarded(() => ({ tasks: store.listTasks(limit).map(t => ({
    id: t.id, name: t.name, mode: t.mode, status: t.status, paused: t.paused, version: t.version, updated_at: t.updated_at,
  })) })));

  server.registerTool('artex_get_task', {
    title: 'Get BreakMyDay task', description: 'Read task metadata, model preferences, and current version; model availability is not confirmed by this tool.',
    inputSchema: z.object({ task_id: id }), annotations: localRead,
  }, async ({ task_id }) => guarded(() => store.getTask(task_id)));

  registerAppTool(server, 'artex_dashboard', {
    title: 'Open BreakMyDay dashboard',
    description: 'List every local task with its current planner and worker assignments, confirmed findings, and links to live graphs. No task ID is needed and no target is contacted.',
    inputSchema: z.object({}), annotations: localRead,
    _meta: { ui: { resourceUri: graphUri },
      'openai/ui': { entrypoints: [{ type: 'global' }, { type: 'thread' }] } },
  }, async () => guarded(() => dashboardState(store, workers)));

  server.registerTool('artex_set_task_models', {
    title: 'Set BreakMyDay planner and worker models',
    description: 'Store independent planner/worker models and OpenAI access programs. Standard and Daybreak Blue are explicit per role; eligibility is checked at dispatch.',
    inputSchema: z.object({ task_id: id, planner_model: z.string().min(1).max(160).optional(),
      worker_model: z.string().min(1).max(160).optional(),
      planner_access_program: z.enum(['standard', 'daybreakBlue']).optional(),
      worker_access_program: z.enum(['standard', 'daybreakBlue']).optional(),
      expected_version: z.number().int().positive(), ...attribution }),
    annotations: localOverwrite,
  }, async args => guarded(() => store.setTaskModels(args)));

  server.registerTool('artex_set_task_parallelism', {
    title: 'Set BreakMyDay parallel worker limit',
    description: 'Set how many independent worker intents may run at once in a task. Existing runs continue; new dispatches obey the positive integer limit.',
    inputSchema: z.object({ task_id: id, max_parallel_workers: z.number().int().positive(),
      expected_version: z.number().int().positive(), ...attribution }), annotations: localOverwrite,
  }, async args => guarded(() => store.setTaskParallelism(args)));

  server.registerTool('artex_set_task_context_mode', {
    title: 'Set BreakMyDay context mode',
    description: 'Choose Lean, Balanced, or Detailed task graph and shared knowledge context for future planner and worker turns. Scope and evidence instructions remain complete.',
    inputSchema: z.object({ task_id: id, context_mode: z.enum(['lean', 'balanced', 'detailed']),
      expected_version: z.number().int().positive(), ...attribution }), annotations: localOverwrite,
  }, async args => guarded(() => store.setTaskContextMode(args)));

  server.registerTool('artex_set_task_status', {
    title: 'Set BreakMyDay task status',
    description: 'Change task status metadata after explicit operator decision; never launches a worker. Requires the current version.',
    inputSchema: z.object({ task_id: id, status: z.enum(['paused', 'open', 'done', 'failed']),
      reason: z.string().min(1).max(1000), expected_version: z.number().int().positive(), ...attribution }),
    annotations: localOverwrite,
  }, async args => guarded(() => store.setTaskStatus(args)));

  server.registerTool('artex_pause_task', {
    title: 'Pause BreakMyDay task metadata',
    description: 'Mark a task paused; does not signal or manage a separate Codex worker.',
    inputSchema: z.object({ task_id: id, reason: z.string().min(1).max(1000), ...attribution }),
    annotations: localOverwrite,
  }, async args => guarded(() => {
    const task = store.getTask(args.task_id);
    if (task.status === 'paused') return task;
    return store.setTaskStatus({ ...args, status: 'paused', expected_version: Number(task.version) });
  }));

  registerAppTool(server, 'artex_exploration_graph', {
    title: 'BreakMyDay exploration graph',
    description: 'Read the bounded live local graph snapshot for a task. Read-only; node payloads are short research notes, not raw proof.',
    inputSchema: z.object({ task_id: id }), annotations: localRead,
    _meta: { ui: { resourceUri: graphUri } },
  }, async ({ task_id }) => guarded(() => store.explorationGraph(task_id)));

  registerAppTool(server, 'artex_coverage_graph', {
    title: 'BreakMyDay asset coverage graph',
    description: 'Read task-linked asset nodes and their containing ancestors. Read-only; never contacts the assets.',
    inputSchema: z.object({ task_id: id }), annotations: localRead,
    _meta: { ui: { resourceUri: graphUri } },
  }, async ({ task_id }) => guarded(() => store.coverageGraph(task_id)));

  server.registerTool('artex_graph_preview', {
    title: 'Open BreakMyDay graph in Codex panel',
    description: 'Return a short-lived bearer localhost URL for a selected task graph. Omit task_id to open the central dashboard without loading a graph. The URL exposes same-origin settings routes; privileged actions require a Windows Yes confirmation. Opening the page does not contact a target.',
    inputSchema: z.object({ task_id: id.optional() }),
    annotations: localWrite,
  }, async ({ task_id }) => guardedAsync(() => preview.open(task_id)));

  server.registerTool('artex_dashboard_preview', {
    title: 'Open BreakMyDay fallback dashboard preview',
    description: 'Fallback for hosts that cannot open the BreakMyDay MCP App entrypoint. Opens a central dashboard without a task ID or graph snapshot and returns a local bearer URL. Does not contact a target.',
    inputSchema: z.object({}), annotations: localWrite,
  }, async () => guardedAsync(() => preview.open()));

  server.registerTool('artex_provider_profiles', {
    title: 'List BreakMyDay model providers',
    description: 'List public provider profile metadata and whether a key is stored. Never returns a key.',
    inputSchema: z.object({}), annotations: localRead,
  }, async () => guarded(() => ({ providers: store.listProviderProfiles(),
    external_workers_available: workers.available(), default_workspace_dir: process.cwd() })));

  registerAppTool(server, 'artex_save_provider_profile', {
    title: 'Save BreakMyDay model provider in app',
    description: 'App-only settings action. Encrypts an API key for the current Windows user. Never returns the key.',
    inputSchema: z.object({ id: z.string().max(32).optional(), name: z.string().min(1).max(80),
      base_url: z.string().min(1).max(2048), model: z.string().min(1).max(120),
      api_key: z.string().min(1).max(1024).optional(), expected_version: z.number().int().positive().optional() }),
    annotations: localOverwrite,
    _meta: { ui: { resourceUri: graphUri, visibility: ['app'] } },
  }, async args => guardedAsync(async () => {
    await requireUserPresence(`Save provider profile ${reviewValue(args.id ?? '(new)')}\nName: ${reviewValue(args.name)}\nEndpoint: ${reviewValue(args.base_url)}\nModel: ${reviewValue(args.model)}\nAPI key entered: ${args.api_key ? 'Yes' : 'No'}`);
    return { provider: upsertProvider(store, args) };
  }));

  registerAppTool(server, 'artex_delete_provider_profile', {
    title: 'Delete BreakMyDay model provider in app',
    description: 'App-only settings action. Requires matching profile version and no task references.',
    inputSchema: z.object({ profile_id: z.string().max(32), expected_version: z.number().int().positive() }),
    annotations: localOverwrite,
    _meta: { ui: { resourceUri: graphUri, visibility: ['app'] } },
  }, async ({ profile_id, expected_version }) => guardedAsync(async () => {
    const profile = store.getProviderProfile(profile_id);
    await requireUserPresence(`Delete provider profile ${reviewValue(profile.id)}\nName: ${reviewValue(profile.name)}\nEndpoint: ${reviewValue(profile.base_url)}\nThe stored API key will be deleted.`);
    return store.deleteProviderProfile(profile_id, expected_version);
  }));

  registerAppTool(server, 'artex_test_provider_profile', {
    title: 'Test BreakMyDay model provider in app',
    description: 'App-only user-triggered Codex harness connection test to the configured provider. May incur provider usage.',
    inputSchema: z.object({ profile_id: z.string().max(32) }),
    annotations: providerRequest,
    _meta: { ui: { resourceUri: graphUri, visibility: ['app'] } },
  }, async ({ profile_id }) => guardedAsync(async () => {
    const profile = store.getProviderProfile(profile_id);
    await requireUserPresence(`Test provider ${reviewValue(profile.id)}\nEndpoint: ${reviewValue(profile.base_url)}\nModel: ${reviewValue(profile.model)}\nCodex will send a synthetic tool-use prompt with the stored API key. This may incur provider usage.`);
    return workers.testProvider(profile_id);
  }));

  server.registerTool('artex_openai_models', {
    title: 'Check OpenAI model and Daybreak availability',
    description: 'Read this account’s Codex model list, supported reasoning efforts, and Standard/Daybreak Blue eligibility. Does not start a model turn or grant access.',
    inputSchema: z.object({}), annotations: localRead,
  }, async () => guardedAsync(() => workers.listOpenAIModels()));

  registerAppTool(server, 'artex_app_openai_models', {
    title: 'Show OpenAI model availability in app',
    description: 'App-only read of this account’s Codex model list and Standard/Daybreak Blue eligibility.',
    inputSchema: z.object({}), annotations: localRead,
    _meta: { ui: { resourceUri: graphUri, visibility: ['app'] } },
  }, async () => guardedAsync(() => workers.listOpenAIModels()));

  server.registerTool('artex_launch_openai_worker', {
    title: 'Launch native OpenAI planner',
    description: 'Starts the configured planner in a Codex harness with the selected Standard or Daybreak Blue program and optional reasoning effort. Chat-driven workers launch only from a reviewed planner packet.',
    inputSchema: z.object({ task_id: id, role: z.literal('planner'),
      prompt: z.string().min(1).max(4000), scope_summary: z.string().min(1).max(2000),
      workspace_dir: z.string().min(1).max(1024), expected_version: z.number().int().positive(),
      reasoning_effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']).optional() }),
    annotations: workerAction,
  }, async args => guardedAsync(async () => {
    if (campaign.status(args.task_id).status === 'running') {
      throw new Error('autonomous campaign already manages this task planner');
    }
    return workerMetadata(await workers.launchOpenAI({ ...args, access_mode: 'approve_for_me' }));
  }));

  registerAppTool(server, 'artex_app_launch_openai_worker', {
    title: 'Launch OpenAI worker in app',
    description: 'App-only user action. Exact model and selected Standard or Daybreak Blue program are checked. Approve for me is default; Full access is an explicit one-run override.',
    inputSchema: z.object({ task_id: id, intent_id: id.optional(), role: z.enum(['planner', 'worker']),
      prompt: z.string().min(1).max(4000), scope_summary: z.string().min(1).max(2000),
      workspace_dir: z.string().min(1).max(1024), expected_version: z.number().int().positive(),
      access_mode: z.enum(['approve_for_me', 'full_access']).optional(),
      reasoning_effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']).optional() }),
    annotations: workerAction,
    _meta: { ui: { resourceUri: graphUri, visibility: ['app'] } },
  }, async args => guardedAsync(async () => {
    if (args.access_mode === 'full_access') {
      const selection = captureOpenAILaunchSelection(store, args);
      const hash = createHash('sha256').update(args.prompt).digest('hex');
      await requireUserPresence(`Launch a Codex ${args.role} with FULL ACCESS (no sandbox or approvals)\nTask: ${reviewValue(selection.task_name)} (${args.task_id})\nIntent: ${reviewValue(selection.intent_id ?? '(planner)')}\nOpenAI model: ${reviewValue(selection.model)}\nReasoning effort: ${reviewValue(args.reasoning_effort ?? '(model default)')}\nAccess program: ${reviewValue(selection.access_program)} (eligibility checked before turn)\nWorkspace: ${reviewValue(args.workspace_dir)}\nScope: ${reviewValue(args.scope_summary.slice(0, 300))}\nPrompt excerpt: ${reviewValue(args.prompt.slice(0, 500))}${args.prompt.length > 500 ? ' [more in GUI]' : ''}\nPrompt SHA-256: ${hash}`);
      assertOpenAILaunchSelectionUnchanged(store, args, selection);
    }
    return workers.launchOpenAI(args);
  }));

  server.registerTool('artex_launch_external_worker', {
    title: 'Launch external provider planner',
    description: 'Starts the configured external planner in a Codex harness. The provider receives the bounded prompt and may incur usage. Chat-driven workers launch only from a reviewed planner packet.',
    inputSchema: z.object({ task_id: id, role: z.literal('planner'),
      prompt: z.string().min(1).max(4000), scope_summary: z.string().min(1).max(2000),
      workspace_dir: z.string().min(1).max(1024), expected_version: z.number().int().positive() }),
    annotations: workerAction,
  }, async args => guardedAsync(async () => {
    if (campaign.status(args.task_id).status === 'running') {
      throw new Error('autonomous campaign already manages this task planner');
    }
    return workerMetadata(await workers.launch({ ...args, access_mode: 'approve_for_me' }));
  }));

  registerAppTool(server, 'artex_app_launch_external_worker', {
    title: 'Launch external Codex worker in app',
    description: 'App-only user action. Approve for me is the default. Full access is an explicit per-run choice that removes sandbox and approval checks.',
    inputSchema: z.object({ task_id: id, intent_id: id.optional(), role: z.enum(['planner', 'worker']),
      prompt: z.string().min(1).max(4000), scope_summary: z.string().min(1).max(2000),
      workspace_dir: z.string().min(1).max(1024), expected_version: z.number().int().positive(),
      access_mode: z.enum(['approve_for_me', 'full_access']).optional() }),
    annotations: workerAction,
    _meta: { ui: { resourceUri: graphUri, visibility: ['app'] } },
  }, async args => guardedAsync(async () => {
    if (args.access_mode === 'full_access') {
      const selection = captureLaunchSelection(store, args);
      const hash = createHash('sha256').update(args.prompt).digest('hex');
      await requireUserPresence(`Launch a Codex ${args.role} with FULL ACCESS (no sandbox or approvals)\nTask: ${reviewValue(selection.task_name)} (${args.task_id})\nIntent: ${reviewValue(selection.intent_id ?? '(planner)')}\nModel: ${reviewValue(selection.model)}\nProvider endpoint: ${reviewValue(selection.endpoint)}\nWorkspace: ${reviewValue(args.workspace_dir)}\nScope: ${reviewValue(args.scope_summary.slice(0, 300))}\nPrompt excerpt: ${reviewValue(args.prompt.slice(0, 500))}${args.prompt.length > 500 ? ' [more in GUI]' : ''}\nPrompt SHA-256: ${hash}`);
      assertLaunchSelectionUnchanged(store, args, selection);
    }
    return workers.launch(args);
  }));

  server.registerTool('artex_external_worker_status', {
    title: 'Read external Codex worker status',
    description: 'Read bounded job status and approval request metadata. Never returns an API key or raw proof.',
    inputSchema: z.object({ job_id: z.string().min(1).max(128) }), annotations: localRead,
  }, async ({ job_id }) => guarded(() => workerMetadata(workers.status(job_id))));

  server.registerTool('artex_worker_result', {
    title: 'Read completed BreakMyDay worker report',
    description: 'Read job status and, after completion, a bounded untrusted planner or worker summary. Requires matching task and job IDs. A report is not proof; inspect original evidence before recording a finding. Suspected credentials are withheld.',
    inputSchema: z.object({ task_id: id, job_id: z.string().min(1).max(128) }),
    annotations: localRead,
  }, async ({ task_id, job_id }) => guarded(() => workerResult(workers.status(job_id), task_id)));

  server.registerTool('artex_planner_packet', {
    title: 'Review planner-authored worker queue',
    description: 'Read a completed planner JSON decision and its exact hash before dispatch. The main chat checks scope and evidence; it does not rewrite the planner’s assignments.',
    inputSchema: z.object({ task_id: id, job_id: z.string().min(1).max(128) }),
    annotations: localRead,
  }, async ({ task_id, job_id }) => guarded(() => plannerDispatch.inspect(task_id, job_id)));

  server.registerTool('artex_apply_planner_packet', {
    title: 'Dispatch planner-authored worker queue',
    description: 'After reviewing the exact planner packet and authorized scope, create its graph intents and launch its worker prompts unchanged. Requires its hash and current task version; uses Approve for me. No lead-chat task selection or prompt rewriting.',
    inputSchema: z.object({ task_id: id, job_id: z.string().min(1).max(128),
      packet_sha256: z.string().regex(/^[a-f0-9]{64}$/), expected_version: z.number().int().positive(),
      worker_reasoning_effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']).optional() }),
    annotations: workerAction,
  }, async args => guardedAsync(() => {
    if (campaign.status(args.task_id).status === 'running') {
      throw new Error('autonomous campaign already manages planner packets for this task');
    }
    return plannerDispatch.apply(args);
  }));

  server.registerTool('artex_external_worker_jobs', {
    title: 'List external Codex worker jobs',
    description: 'Read bounded status metadata for recent jobs in one task. Raw output and approval details remain app-only.',
    inputSchema: z.object({ task_id: id }), annotations: localRead,
  }, async ({ task_id }) => guarded(() => ({ jobs: (workers.listJobs(task_id).jobs as Array<Record<string, unknown>>)
    .map(workerMetadata) })));

  server.registerTool('artex_worker_capacity', {
    title: 'Read BreakMyDay worker capacity',
    description: 'Show this task’s active worker count and available parallel slots before dispatch.',
    inputSchema: z.object({ task_id: id }), annotations: localRead,
  }, async ({ task_id }) => guarded(() => workers.capacity(task_id)));

  registerAppTool(server, 'artex_app_external_worker_jobs', {
    title: 'Show external worker jobs in app',
    description: 'App-only task job list including bounded approval details for direct user review.',
    inputSchema: z.object({ task_id: id }), annotations: localRead,
    _meta: { ui: { resourceUri: graphUri, visibility: ['app'] } },
  }, async ({ task_id }) => guarded(() => workers.listJobs(task_id)));

  registerAppTool(server, 'artex_app_external_worker_status', {
    title: 'Show external worker status in app',
    description: 'App-only bounded job status including current approval request for direct user review.',
    inputSchema: z.object({ job_id: z.string().min(1).max(128) }), annotations: localRead,
    _meta: { ui: { resourceUri: graphUri, visibility: ['app'] } },
  }, async ({ job_id }) => guarded(() => workers.status(job_id)));

  server.registerTool('artex_cancel_external_worker', {
    title: 'Cancel external Codex worker',
    description: 'Interrupt a running external Codex worker session.',
    inputSchema: z.object({ job_id: z.string().min(1).max(128) }),
    annotations: localOverwrite,
  }, async ({ job_id }) => guarded(() => workerMetadata(workers.cancel(job_id))));

  registerAppTool(server, 'artex_app_cancel_external_worker', {
    title: 'Cancel external Codex worker in app',
    description: 'App-only user action to stop one running worker in the selected task.',
    inputSchema: z.object({ job_id: z.string().min(1).max(128), task_id: id }),
    annotations: localOverwrite,
    _meta: { ui: { resourceUri: graphUri, visibility: ['app'] } },
  }, async ({ job_id, task_id }) => guarded(() => {
    const job = workers.status(job_id);
    if (job.task_id !== task_id) throw new Error('worker is not in the selected task');
    return workers.cancel(job_id);
  }));

  registerAppTool(server, 'artex_decide_external_worker_approval', {
    title: 'Decide external worker approval in app',
    description: 'App-only decision for one bounded Codex tool approval request. Never exposed to a worker model.',
    inputSchema: z.object({ job_id: z.string().min(1).max(128), approval_id: z.string().min(1).max(128),
      decision: z.enum(['accept', 'decline']) }),
    annotations: workerAction,
    _meta: { ui: { resourceUri: graphUri, visibility: ['app'] } },
  }, async ({ job_id, approval_id, decision }) => guardedAsync(async () => {
    if (decision === 'accept') {
      const job = workers.status(job_id);
      const approval = job.pending_approval as Record<string, unknown> | undefined;
      if (!approval || approval.approval_id !== approval_id) throw new Error('approval is no longer pending');
      const files = Array.isArray(approval.files) ? JSON.stringify(approval.files).slice(0, 800) : '';
      await requireUserPresence(`Approve one Codex ${reviewValue(approval.kind)} action for task ${reviewValue(job.task_id ?? '(test)')}\nJob: ${reviewValue(job.job_id)}\nCommand: ${reviewValue(approval.command ?? '(file change)')}\nWorking directory: ${reviewValue(approval.cwd ?? '')}\nReason: ${reviewValue(approval.reason ?? '')}\nFiles: ${reviewValue(files)}`);
    }
    return workers.decideApproval(job_id, approval_id, decision);
  }));

  registerAppResource(server, 'BreakMyDay graphs', graphUri, {
    description: 'Read-only exploration and asset coverage graph viewer for local BreakMyDay Codex state.',
  }, async () => ({ contents: [{ uri: graphUri, mimeType: RESOURCE_MIME_TYPE, text: graphTemplate(),
    _meta: { 'openai/ui': { availableDisplayModes: ['fullscreen', 'inline'] } },
  }] }));

  server.registerTool('artex_add_node', {
    title: 'Add BreakMyDay graph node',
    description: 'Record a bounded research node with actor and provenance. Never executes an intent.',
    inputSchema: z.object({ task_id: id, kind: z.enum(Object.keys(NODE_STATES) as [keyof typeof NODE_STATES, ...(keyof typeof NODE_STATES)[]]),
      state: z.string().min(1).max(24), payload: z.record(z.string(), z.unknown()),
      priority: z.number().int().min(-100).max(100).optional(), origin: z.string().min(1).max(120).optional(), ...attribution }),
    annotations: localWrite,
  }, async args => guarded(() => store.addNode(args)));

  server.registerTool('artex_update_node', {
    title: 'Update BreakMyDay graph node',
    description: 'Update a node by ID and expected version. The graph change records actor and provenance; no code runs.',
    inputSchema: z.object({ task_id: id, node_id: id, expected_version: z.number().int().positive(),
      state: z.string().min(1).max(24).optional(), payload: z.record(z.string(), z.unknown()).optional(),
      priority: z.number().int().min(-100).max(100).optional(), ...attribution }),
    annotations: localOverwrite,
  }, async args => guarded(() => store.updateNode(args)));

  server.registerTool('artex_set_intent_worker_model', {
    title: 'Set model and OpenAI access for one BreakMyDay worker intent',
    description: 'Override a task worker model and/or OpenAI access program for one intent. Use model inherit or access_program_override null to clear an override. Stores a preference, not a running worker.',
    inputSchema: z.object({ task_id: id, intent_id: id, model: z.string().min(1).max(160).optional(),
      access_program_override: z.enum(['standard', 'daybreakBlue']).nullable().optional(),
      expected_version: z.number().int().positive(), ...attribution }),
    annotations: localOverwrite,
  }, async args => guarded(() => store.setIntentWorkerModel(args)));

  server.registerTool('artex_add_edge', {
    title: 'Link BreakMyDay graph nodes',
    description: 'Add one typed edge between nodes in the same task. Does not execute a workflow.',
    inputSchema: z.object({ task_id: id, src: id, dst: id,
      rel: z.enum(['spawns', 'derived_from', 'yields', 'proves', 'covers']), ...attribution }),
    annotations: localWrite,
  }, async args => guarded(() => store.addEdge(args)));

  server.registerTool('artex_append_activity', {
    title: 'Append BreakMyDay activity',
    description: 'Add an attributed audit note. Store safe summaries and local proof references only.',
    inputSchema: z.object({ task_id: id, kind: z.string().min(1).max(64), summary: z.string().min(1).max(2000), ...attribution }),
    annotations: localWrite,
  }, async args => guarded(() => store.appendActivity(args)));

  server.registerTool('artex_list_activity', {
    title: 'List BreakMyDay activity', description: 'Read recent attributed activity for one task.',
    inputSchema: z.object({ task_id: id, limit: z.number().int().min(1).max(200).optional() }), annotations: localRead,
  }, async ({ task_id, limit }) => guarded(() => ({ activity: store.listActivity(task_id, limit) })));

  server.registerTool('artex_upsert_asset', {
    title: 'Record BreakMyDay asset',
    description: 'Store an asset label in the local shared asset graph; no network request is made.',
    inputSchema: z.object({ kind: z.enum(['company', 'root_domain', 'subdomain', 'ip', 'service', 'app', 'endpoint']),
      value: z.string().min(1).max(512), label: z.string().min(1).max(256),
      metadata: z.object({
        domain: z.string().min(1).max(255).optional(), root_domain: z.string().min(1).max(255).optional(),
        ip: z.string().min(1).max(64).optional(), url: z.string().min(1).max(1024).optional(),
        port: z.number().int().min(1).max(65535).optional(),
        service_type: z.string().min(1).max(120).optional(), app_name: z.string().min(1).max(200).optional(),
        page_title: z.string().min(1).max(300).optional(), status_code: z.number().int().min(100).max(599).optional(),
      }).strict().optional(), ...attribution }),
    annotations: localOverwrite,
  }, async args => guarded(() => store.upsertAsset(args)));

  server.registerTool('artex_list_assets', {
    title: 'List BreakMyDay assets', description: 'List bounded metadata records from the shared local asset graph.',
    inputSchema: z.object({ limit: z.number().int().min(1).max(200).optional(),
      kind: z.enum(['company', 'root_domain', 'subdomain', 'ip', 'service', 'app', 'endpoint']).optional() }),
    annotations: localRead,
  }, async ({ limit, kind }) => guarded(() => ({ assets: store.listAssets(limit, kind) })));

  server.registerTool('artex_add_asset_edge', {
    title: 'Link BreakMyDay assets', description: 'Record a typed edge between existing asset nodes without contacting them.',
    inputSchema: z.object({ src_asset_id: id, dst_asset_id: id,
      rel: z.enum(['contains', 'resolves_to', 'related_to']), ...attribution }),
    annotations: localWrite,
  }, async args => guarded(() => store.addAssetEdge(args)));

  server.registerTool('artex_link_task_asset', {
    title: 'Link BreakMyDay task to asset',
    description: 'Record task scope and coverage flags as metadata. This does not authorize or execute target traffic.',
    inputSchema: z.object({ task_id: id, asset_id: id, in_scope: z.boolean(), tested: z.boolean(), ...attribution }),
    annotations: localOverwrite,
  }, async args => guarded(() => store.linkTaskAsset(args)));

  server.registerTool('artex_anchor_node_asset', {
    title: 'Anchor BreakMyDay node to asset',
    description: 'Link a task graph node to an asset already linked to that task.',
    inputSchema: z.object({ task_id: id, node_id: id, asset_id: id, ...attribution }),
    annotations: localWrite,
  }, async args => guarded(() => store.anchorNodeAsset(args)));

  server.registerTool('artex_asset_refs', {
    title: 'BreakMyDay asset references',
    description: 'Read up to 200 short summaries of intents, facts, and findings anchored to one task asset.',
    inputSchema: z.object({ task_id: id, asset_id: id }), annotations: localRead,
  }, async ({ task_id, asset_id }) => guarded(() => store.assetRefs(task_id, asset_id)));

  return server;
}
