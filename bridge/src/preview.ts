import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildDashboardHtml, buildSnapshotHtml } from '../../view/scripts/export-snapshot.mjs';
import { upsertProvider } from './providers.js';
import type { GraphStore, TaskMode, KnowledgeKind, KnowledgeEvidence } from './store.js';
import type { ObservedWorkers } from './observed-workers.js';
import { confirmLocalAction, reviewValue } from './user-presence.js';
import { assertOpenAILaunchSelectionUnchanged, assertLaunchSelectionUnchanged,
  captureOpenAILaunchSelection, captureLaunchSelection } from './launch-confirmation.js';
import type { OpenAIAccessProgram } from './models.js';
import { dashboardState } from './dashboard.js';
import type { CampaignController } from './campaign.js';

const LIFETIME_MS = 30 * 60 * 1000;
const MAX_LINKS = 32;
const MAX_BODY_BYTES = 16 * 1024;
type Link = { taskId?: string; expires: number; csrf: string; testJobs: Set<string> };

function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid request body');
  return value as Record<string, unknown>;
}
function stringField(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`invalid ${name}`);
  return value;
}
function optionalString(value: unknown, name: string, max: number): string | undefined {
  return value === undefined ? undefined : stringField(value, name, max);
}
function accessProgramField(value: unknown): OpenAIAccessProgram | undefined {
  if (value === undefined) return undefined;
  if (value !== 'standard' && value !== 'daybreakBlue') throw new Error('invalid OpenAI access program');
  return value;
}
function versionField(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new Error('invalid expected_version');
  return value;
}
function idField(value: unknown, name: string): string {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) throw new Error(`invalid ${name}`);
  return value;
}
function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, {
    'Cache-Control': 'no-store, max-age=0', 'Content-Type': 'application/json; charset=utf-8',
    'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY', 'Cross-Origin-Resource-Policy': 'same-origin',
  });
  res.end(JSON.stringify(value));
}
async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) throw new Error('JSON content type required');
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error('request body too large');
    chunks.push(chunk);
  }
  try { return objectBody(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
  catch { throw new Error('invalid JSON object'); }
}

/** A short-lived local settings and graph page served by the existing MCP process. */
export class GraphPreview {
  private server?: Server;
  private port?: number;
  private links = new Map<string, Link>();
  private confirmationPending = false;

  constructor(private readonly store: GraphStore, private readonly template: () => string,
    private readonly workers?: ObservedWorkers,
    private readonly confirm: (message: string) => Promise<boolean> = confirmLocalAction,
    private readonly campaign?: CampaignController) {}

  async open(requestedTaskId?: string): Promise<{ task_id?: string; url: string; expires_at: string; read_only: false }> {
    if (requestedTaskId) this.store.getTask(requestedTaskId);
    if (!this.server) await this.listen();
    const now = Date.now();
    for (const [key, value] of this.links) if (value.expires <= now) this.links.delete(key);
    while (this.links.size >= MAX_LINKS) this.links.delete(this.links.keys().next().value!);
    const token = randomBytes(24).toString('base64url');
    const expires = now + LIFETIME_MS;
    this.links.set(token, { taskId: requestedTaskId, expires, csrf: randomBytes(24).toString('base64url'), testJobs: new Set() });
    return { ...(requestedTaskId ? { task_id: requestedTaskId } : {}),
      url: `http://127.0.0.1:${this.port}/${requestedTaskId ? 'graph' : 'dashboard'}/${token}`,
      expires_at: new Date(expires).toISOString(), read_only: false };
  }

  close(): void {
    this.links.clear();
    this.server?.close();
    this.server = undefined;
    this.port = undefined;
  }

  private selectedTask(url: URL, link: Link): string {
    const taskId = url.searchParams.get('task_id') ?? link.taskId ?? String(this.store.dashboard().tasks[0]?.id ?? '');
    if (!/^[1-9]\d*$/.test(taskId)) throw new Error('invalid task_id');
    this.store.getTask(taskId);
    return taskId;
  }
  private state(url: URL, link: Link): Record<string, unknown> {
    const taskId = url.searchParams.get('task_id') ?? link.taskId ?? String(this.store.dashboard().tasks[0]?.id ?? '');
    const graph = taskId ? this.store.explorationGraph(this.selectedTask(url, link)) : null;
    const intents = ((graph?.nodes ?? []) as Array<Record<string, unknown>>).filter(node => node.type === 'intent').map(node => {
      let summary = 'Intent';
      try {
        const payload = JSON.parse(String(node.payload)) as Record<string, unknown>;
        summary = String(payload.summary ?? payload.title ?? payload.text ?? 'Intent').slice(0, 300);
      } catch { /* Keep neutral label. */ }
      return { id: node.id, summary, state: node.state, version: node.version,
        worker_model_override: node.worker_model_override, requested_worker_model: node.requested_worker_model,
        worker_access_program_override: node.worker_access_program_override,
        requested_worker_access_program: node.requested_worker_access_program };
    });
    return { csrf_token: link.csrf, task: taskId ? this.store.getTask(taskId) : null,
      campaign: taskId ? this.campaign?.status(taskId) ?? this.store.getCampaign(taskId) : null,
      tasks: this.store.listTasks(200).map(task => ({ id: task.id, name: task.name, mode: task.mode,
        status: task.status, version: task.version, planner_model: task.planner_model, worker_model: task.worker_model,
        max_parallel_workers: task.max_parallel_workers, context_mode: task.context_mode,
        planner_access_program: task.planner_access_program, worker_access_program: task.worker_access_program })),
      intents, providers: this.store.listProviderProfiles(),
      external_workers_available: this.workers?.available() ?? false,
      default_workspace_dir: process.cwd() };
  }
  private async requirePresence(message: string): Promise<void> {
    if (message.length > 1500) throw new Error('confirmation details too long to review');
    if (this.confirmationPending) throw new Error('local confirmation already pending');
    this.confirmationPending = true;
    try {
      if (!await this.confirm(message)) throw new Error('local user confirmation declined or unavailable');
    } finally { this.confirmationPending = false; }
  }
  private jobForSelectedTask(jobId: string, url: URL, link: Link): Record<string, unknown> {
    if (!this.workers) throw new Error('external workers unavailable');
    const job = this.workers.status(jobId);
    if (job.role === 'test' && link.testJobs.has(jobId)) return job;
    if (job.task_id !== this.selectedTask(url, link)) throw new Error('job not found for selected task');
    return job;
  }

  private async route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const host = `127.0.0.1:${this.port}`;
    if (req.headers.host !== host) return json(res, 404, { error: 'unavailable' });
    let url: URL;
    try { url = new URL(req.url ?? '', `http://${host}`); }
    catch { return json(res, 404, { error: 'unavailable' }); }
    if (req.method === 'GET' && url.pathname === '/' && !url.search) {
      const link = await this.open();
      res.writeHead(302, {
        'Cache-Control': 'no-store, max-age=0', 'Location': new URL(link.url).pathname,
        'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      });
      res.end();
      return;
    }
    const match = /^\/(dashboard|graph)\/([A-Za-z0-9_-]{32})(?:\/api(?:\/(.*))?)?$/.exec(url.pathname);
    if (!match) return json(res, 404, { error: 'unavailable' });
    const token = match[2]!;
    const link = this.links.get(token);
    if (!link || link.expires <= Date.now()) return json(res, 404, { error: 'unavailable' });
    link.expires = Date.now() + LIFETIME_MS;
    const route = match[3];
    if (req.method === 'GET' && route === undefined) {
      try {
        const html = match[1] === 'dashboard' ? buildDashboardHtml(this.template()) : (() => {
          const taskId = this.selectedTask(url, link);
          return buildSnapshotHtml(this.template(), this.store.explorationGraph(taskId),
            this.store.coverageGraph(taskId), { editablePreview: true });
        })();
        res.writeHead(200, {
          'Cache-Control': 'no-store, max-age=0', 'Content-Type': 'text/html; charset=utf-8',
          'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY', 'Cross-Origin-Resource-Policy': 'same-origin',
        });
        res.end(html);
      } catch { json(res, 404, { error: 'task not found' }); }
      return;
    }
    if (req.method === 'GET' && route === 'state') return json(res, 200, this.state(url, link));
    if (req.method === 'GET' && route === 'dashboard') return json(res, 200, dashboardState(this.store, this.workers));
    if (req.method === 'GET' && route === 'exploration') return json(res, 200,
      this.store.explorationGraph(this.selectedTask(url, link)));
    if (req.method === 'GET' && route === 'coverage') return json(res, 200,
      this.store.coverageGraph(this.selectedTask(url, link)));
    if (req.method === 'GET' && route === 'activity') return json(res, 200,
      { activity: this.store.listActivity(this.selectedTask(url, link), 100) });
    if (req.method === 'GET' && route === 'knowledge') {
      const query = url.searchParams.get('query')?.trim() ?? '';
      if (query.length > 2000) throw new Error('knowledge query is too long');
      return json(res, 200, { entries: query
        ? this.store.searchKnowledge(query, 20) : this.store.listKnowledge(100) });
    }
    if (req.method === 'GET' && route === 'openai-models') {
      if (!this.workers) throw new Error('Codex workers unavailable');
      return json(res, 200, await this.workers.listOpenAIModels());
    }
    if (req.method === 'GET' && route === 'external-workers') {
      if (!this.workers) throw new Error('external workers unavailable');
      return json(res, 200, this.workers.listJobs(this.selectedTask(url, link)));
    }
    if (req.method === 'GET' && route === 'campaign') {
      return json(res, 200, this.campaign?.status(this.selectedTask(url, link)) ??
        { status: 'unavailable' });
    }
    if (req.method === 'GET' && /^external-workers\/[A-Za-z0-9_-]+$/.test(route ?? '')) {
      if (!this.workers) throw new Error('external workers unavailable');
      return json(res, 200, this.jobForSelectedTask(route!.split('/')[1]!, url, link));
    }
    if (!['POST', 'DELETE'].includes(req.method ?? '')) return json(res, 404, { error: 'unavailable' });
    if (req.headers.origin !== `http://${host}` || req.headers['x-artex-csrf'] !== link.csrf) {
      return json(res, 403, { error: 'origin or CSRF check failed' });
    }
    const body = await readBody(req);
    const actor = 'local-settings';
    const provenance = 'authenticated localhost settings';
    if (req.method === 'POST' && route === 'knowledge') {
      if (body.shareable !== true) throw new Error('shared knowledge requires explicit shareable confirmation');
      if (!Array.isArray(body.tags) || body.tags.some(tag => typeof tag !== 'string')) {
        throw new Error('knowledge tags must be strings');
      }
      return json(res, 200, this.store.addKnowledge({
        kind: body.kind as KnowledgeKind,
        title: stringField(body.title, 'title', 160),
        summary: stringField(body.summary, 'summary', 900),
        applicability: stringField(body.applicability, 'applicability', 500),
        falsifier: stringField(body.falsifier, 'falsifier', 500),
        tags: body.tags as string[], evidence_level: body.evidence_level as KnowledgeEvidence,
        source_ref: stringField(body.source_ref, 'source_ref', 800),
        source_sha256: optionalString(body.source_sha256, 'source_sha256', 64),
        source_task_id: body.source_task_id === undefined ? undefined
          : idField(body.source_task_id, 'source_task_id'), actor, provenance,
      }));
    }
    if (req.method === 'POST' && route === 'knowledge/update') {
      return json(res, 200, this.store.updateKnowledge({ id: idField(body.id, 'id'),
        expected_version: versionField(body.expected_version),
        status: body.status as 'active' | 'superseded', actor, provenance }));
    }
    if (req.method === 'POST' && route === 'campaign') {
      if (!this.campaign) throw new Error('persistent campaign unavailable');
      const effort = (value: unknown): 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra' | undefined => {
        if (value === undefined || value === '') return undefined;
        if (value === 'low' || value === 'medium' || value === 'high' || value === 'xhigh'
          || value === 'max' || value === 'ultra') return value;
        throw new Error('invalid campaign reasoning effort');
      };
      const taskId = idField(body.task_id, 'task_id');
      if (taskId !== this.selectedTask(url, link)) throw new Error('campaign task mismatch');
      return json(res, 200, this.campaign.start({ task_id: taskId,
        scope_summary: stringField(body.scope_summary, 'scope_summary', 2000),
        planner_prompt: stringField(body.planner_prompt, 'planner_prompt', 4000),
        workspace_dir: stringField(body.workspace_dir, 'workspace_dir', 1024),
        planner_effort: effort(body.planner_effort), worker_effort: effort(body.worker_effort) }));
    }
    if (req.method === 'POST' && route === 'campaign/pause') {
      if (!this.campaign) throw new Error('persistent campaign unavailable');
      const taskId = idField(body.task_id, 'task_id');
      if (taskId !== this.selectedTask(url, link)) throw new Error('campaign task mismatch');
      if (body.stop_running !== undefined && typeof body.stop_running !== 'boolean') {
        throw new Error('stop_running must be a boolean');
      }
      return json(res, 200, this.campaign.pause(taskId,
        stringField(body.reason, 'reason', 1200), body.stop_running === true));
    }
    if (req.method === 'POST' && route === 'tasks') {
      if (!['offline', 'owned_lab', 'production'].includes(String(body.mode))) throw new Error('invalid mode');
      const task = this.store.createTask({ name: stringField(body.name, 'name', 160),
        description: stringField(body.description, 'description', 4000),
        goal: stringField(body.goal, 'goal', 4000), mode: body.mode as TaskMode,
        planner_model: optionalString(body.planner_model, 'planner_model', 160),
        worker_model: optionalString(body.worker_model, 'worker_model', 160),
        planner_access_program: accessProgramField(body.planner_access_program),
        worker_access_program: accessProgramField(body.worker_access_program), actor, provenance });
      return json(res, 201, { task, preview_url: `/dashboard/${token}?task_id=${task.id}` });
    }
    if (req.method === 'POST' && route === 'task-models') {
      const task = this.store.setTaskModels({ task_id: idField(body.task_id, 'task_id'),
        planner_model: optionalString(body.planner_model, 'planner_model', 160),
        worker_model: optionalString(body.worker_model, 'worker_model', 160),
        planner_access_program: accessProgramField(body.planner_access_program),
        worker_access_program: accessProgramField(body.worker_access_program),
        expected_version: versionField(body.expected_version), actor, provenance });
      return json(res, 200, { task });
    }
    if (req.method === 'POST' && route === 'task-parallelism') {
      if (typeof body.max_parallel_workers !== 'number' || !Number.isSafeInteger(body.max_parallel_workers) ||
          body.max_parallel_workers < 1) {
        throw new Error('max_parallel_workers must be a positive integer');
      }
      const task = this.store.setTaskParallelism({ task_id: idField(body.task_id, 'task_id'),
        max_parallel_workers: body.max_parallel_workers,
        expected_version: versionField(body.expected_version), actor, provenance });
      return json(res, 200, { task });
    }
    if (req.method === 'POST' && route === 'task-context-mode') {
      if (body.context_mode !== 'lean' && body.context_mode !== 'balanced' && body.context_mode !== 'detailed') {
        throw new Error('context mode must be lean, balanced, or detailed');
      }
      const task = this.store.setTaskContextMode({ task_id: idField(body.task_id, 'task_id'),
        context_mode: body.context_mode, expected_version: versionField(body.expected_version),
        actor, provenance });
      return json(res, 200, { task });
    }
    if (req.method === 'POST' && route === 'task-status') {
      if (body.status !== 'open' && body.status !== 'paused') throw new Error('invalid task status');
      const task = this.store.setTaskStatus({ task_id: idField(body.task_id, 'task_id'),
        status: body.status, reason: stringField(body.reason, 'reason', 1000),
        expected_version: versionField(body.expected_version), actor, provenance });
      return json(res, 200, { task });
    }
    if (req.method === 'POST' && route === 'intent-model') {
      const intent = this.store.setIntentWorkerModel({ task_id: idField(body.task_id, 'task_id'),
        intent_id: idField(body.intent_id, 'intent_id'),
        model: optionalString(body.worker_model ?? body.model, 'worker_model', 160),
        access_program_override: body.access_program_override === null ? null
          : accessProgramField(body.access_program_override),
        expected_version: versionField(body.expected_version), actor, provenance });
      return json(res, 200, { intent });
    }
    if (req.method === 'POST' && route === 'providers') {
      const name = stringField(body.name, 'name', 80);
      const baseUrl = stringField(body.base_url, 'base_url', 2048);
      const model = stringField(body.model, 'model', 120);
      const profileId = optionalString(body.id, 'id', 32);
      await this.requirePresence(`Save provider profile ${reviewValue(profileId ?? '(new)')}\nName: ${reviewValue(name)}\nEndpoint: ${reviewValue(baseUrl)}\nModel: ${reviewValue(model)}\nAPI key entered: ${body.api_key ? 'Yes' : 'No'}`);
      const provider = upsertProvider(this.store, {
        id: profileId, name, base_url: baseUrl, model,
        api_key: optionalString(body.api_key, 'api_key', 1024),
        expected_version: body.expected_version === undefined ? undefined : versionField(body.expected_version),
      });
      return json(res, 200, { provider });
    }
    const providerMatch = /^providers\/([a-z][a-z0-9_-]{0,31})$/.exec(route ?? '');
    if (req.method === 'DELETE' && providerMatch) {
      const profile = this.store.getProviderProfile(providerMatch[1]!);
      await this.requirePresence(`Delete provider profile ${reviewValue(profile.id)}\nName: ${reviewValue(profile.name)}\nEndpoint: ${reviewValue(profile.base_url)}\nThe stored API key will be deleted.`);
      return json(res, 200, this.store.deleteProviderProfile(providerMatch[1]!, versionField(body.expected_version)));
    }
    const testMatch = /^providers\/([a-z][a-z0-9_-]{0,31})\/test$/.exec(route ?? '');
    if (req.method === 'POST' && testMatch) {
      if (!this.workers) throw new Error('external workers unavailable');
      const profile = this.store.getProviderProfile(testMatch[1]!);
      await this.requirePresence(`Test provider ${reviewValue(profile.id)}\nEndpoint: ${reviewValue(profile.base_url)}\nModel: ${reviewValue(profile.model)}\nCodex will send a synthetic tool-use prompt with the stored API key. This may incur provider usage.`);
      const job = await this.workers.testProvider(testMatch[1]!);
      if (typeof job.job_id === 'string') link.testJobs.add(job.job_id);
      return json(res, 200, job);
    }
    if (req.method === 'POST' && route === 'external-workers') {
      if (!this.workers) throw new Error('external workers unavailable');
      if (body.role !== 'planner' && body.role !== 'worker') throw new Error('invalid worker role');
      if (body.access_mode !== undefined && body.access_mode !== 'approve_for_me' && body.access_mode !== 'full_access') {
        throw new Error('invalid access mode');
      }
      const role: 'planner' | 'worker' = body.role;
      const taskId = idField(body.task_id, 'task_id');
      const expectedVersion = versionField(body.expected_version);
      const prompt = stringField(body.prompt, 'prompt', 4000);
      const scopeSummary = stringField(body.scope_summary, 'scope_summary', 2000);
      const workspaceDir = stringField(body.workspace_dir, 'workspace_dir', 1024);
      if (body.access_mode === 'full_access') {
        const selectionInput = { task_id: taskId, role,
          intent_id: body.intent_id === undefined ? undefined : idField(body.intent_id, 'intent_id'),
          expected_version: expectedVersion };
        const selection = captureLaunchSelection(this.store, selectionInput);
        const promptHash = createHash('sha256').update(prompt).digest('hex');
        await this.requirePresence(`Launch a Codex ${body.role} with FULL ACCESS (no sandbox or approvals)\nTask: ${reviewValue(selection.task_name)} (${taskId})\nIntent: ${reviewValue(selection.intent_id ?? '(planner)')}\nModel: ${reviewValue(selection.model)}\nProvider endpoint: ${reviewValue(selection.endpoint)}\nWorkspace: ${reviewValue(workspaceDir)}\nScope: ${reviewValue(scopeSummary.slice(0, 300))}\nPrompt excerpt: ${reviewValue(prompt.slice(0, 500))}${prompt.length > 500 ? ' [more in GUI]' : ''}\nPrompt SHA-256: ${promptHash}`);
        assertLaunchSelectionUnchanged(this.store, selectionInput, selection);
      }
      return json(res, 202, await this.workers.launch({ task_id: taskId,
        intent_id: body.intent_id === undefined ? undefined : idField(body.intent_id, 'intent_id'),
        role,
        prompt, scope_summary: scopeSummary, workspace_dir: workspaceDir,
        expected_version: expectedVersion,
        access_mode: body.access_mode === 'full_access' ? 'full_access' : 'approve_for_me' }));
    }
    if (req.method === 'POST' && route === 'openai-workers') {
      if (!this.workers) throw new Error('Codex workers unavailable');
      if (body.role !== 'planner' && body.role !== 'worker') throw new Error('invalid worker role');
      if (body.access_mode !== undefined && body.access_mode !== 'approve_for_me' && body.access_mode !== 'full_access') {
        throw new Error('invalid access mode');
      }
      const role: 'planner' | 'worker' = body.role;
      const taskId = idField(body.task_id, 'task_id');
      const intentId = body.intent_id === undefined ? undefined : idField(body.intent_id, 'intent_id');
      const expectedVersion = versionField(body.expected_version);
      const prompt = stringField(body.prompt, 'prompt', 4000);
      const scopeSummary = stringField(body.scope_summary, 'scope_summary', 2000);
      const workspaceDir = stringField(body.workspace_dir, 'workspace_dir', 1024);
      const reasoningEffort = body.reasoning_effort === undefined ? undefined : String(body.reasoning_effort);
      if (reasoningEffort !== undefined && !['low', 'medium', 'high', 'xhigh', 'max', 'ultra'].includes(reasoningEffort)) {
        throw new Error('invalid reasoning effort');
      }
      if (body.access_mode === 'full_access') {
        const selectionInput = { task_id: taskId, role, intent_id: intentId, expected_version: expectedVersion };
        const selection = captureOpenAILaunchSelection(this.store, selectionInput);
        const promptHash = createHash('sha256').update(prompt).digest('hex');
        await this.requirePresence(`Launch a Codex ${role} with FULL ACCESS (no sandbox or approvals)\nTask: ${reviewValue(selection.task_name)} (${taskId})\nIntent: ${reviewValue(selection.intent_id ?? '(planner)')}\nOpenAI model: ${reviewValue(selection.model)}\nReasoning effort: ${reviewValue(reasoningEffort ?? '(model default)')}\nAccess program: ${reviewValue(selection.access_program)} (eligibility checked before turn)\nWorkspace: ${reviewValue(workspaceDir)}\nScope: ${reviewValue(scopeSummary.slice(0, 300))}\nPrompt excerpt: ${reviewValue(prompt.slice(0, 500))}${prompt.length > 500 ? ' [more in GUI]' : ''}\nPrompt SHA-256: ${promptHash}`);
        assertOpenAILaunchSelectionUnchanged(this.store, selectionInput, selection);
      }
      return json(res, 202, await this.workers.launchOpenAI({ task_id: taskId, intent_id: intentId,
        role, prompt, scope_summary: scopeSummary, workspace_dir: workspaceDir,
        expected_version: expectedVersion,
        access_mode: body.access_mode === 'full_access' ? 'full_access' : 'approve_for_me',
        reasoning_effort: reasoningEffort as 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra' | undefined }));
    }
    const cancelMatch = /^external-workers\/([A-Za-z0-9_-]+)\/cancel$/.exec(route ?? '');
    if (req.method === 'POST' && cancelMatch) {
      if (!this.workers) throw new Error('external workers unavailable');
      this.jobForSelectedTask(cancelMatch[1]!, url, link);
      return json(res, 200, this.workers.cancel(cancelMatch[1]!));
    }
    const approvalMatch = /^external-workers\/([A-Za-z0-9_-]+)\/approval$/.exec(route ?? '');
    if (req.method === 'POST' && approvalMatch) {
      if (!this.workers) throw new Error('external workers unavailable');
      if (body.decision !== 'accept' && body.decision !== 'decline') throw new Error('invalid approval decision');
      const job = this.jobForSelectedTask(approvalMatch[1]!, url, link);
      if (body.decision === 'accept') {
        const approval = job.pending_approval as Record<string, unknown> | undefined;
        if (!approval || approval.approval_id !== body.approval_id) throw new Error('approval is no longer pending');
        const files = Array.isArray(approval.files) ? JSON.stringify(approval.files).slice(0, 800) : '';
        await this.requirePresence(`Approve one Codex ${reviewValue(approval.kind)} action for task ${reviewValue(job.task_id)}\nJob: ${reviewValue(job.job_id)}\nCommand: ${reviewValue(approval.command ?? '(file change)')}\nWorking directory: ${reviewValue(approval.cwd ?? '')}\nReason: ${reviewValue(approval.reason ?? '')}\nFiles: ${reviewValue(files)}`);
      }
      return json(res, 200, this.workers.decideApproval(approvalMatch[1]!,
        stringField(body.approval_id, 'approval_id', 128), body.decision));
    }
    json(res, 404, { error: 'unavailable' });
  }

  private async listen(): Promise<void> {
    const server = createServer((req, res) => {
      this.route(req, res).catch(error => {
        if (res.headersSent) return res.end();
        const message = error instanceof Error ? error.message : 'settings error';
        const status = /local confirmation already pending/.test(message) ? 429
          : /local user confirmation declined or unavailable/.test(message) ? 403
          : /not found|unavailable/.test(message) ? 404 : /version conflict/.test(message) ? 409 : 400;
        json(res, status, { error: message });
      });
    });
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
      });
      this.server = server;
      this.port = (server.address() as AddressInfo).port;
      server.unref();
    } catch (error) { server.close(); throw error; }
  }
}
