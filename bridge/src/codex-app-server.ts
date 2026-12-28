import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';
import type { GraphStore } from './store.js';
import { normalizeModelPreference, normalizeOpenAIAccessProgram, parseExternalModelRef,
  type OpenAIAccessProgram } from './models.js';
import { getProviderForExecution } from './providers.js';
import { startProviderProxy } from './provider-proxy.js';
import { WorkerSlots } from './worker-slots.js';
import { PLANNER_PACKET_INSTRUCTIONS, plannerGraphContext, workerGraphContext } from './planner-packet.js';
import { sharedKnowledgeContext } from './knowledge-context.js';
import { CONTEXT_PROFILES, contextMode } from './context-policy.js';
import { addTokenUsage, parseTokenUsage, type TokenUsage } from './usage.js';
import { PLUGIN_VERSION } from './version.js';

type JobStatus = 'starting' | 'running' | 'waiting_approval' | 'completed' | 'failed' | 'cancelled';
type AccessMode = 'approve_for_me' | 'full_access';
type ReasoningEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra';
type JsonObject = Record<string, unknown>;
type ApprovalDecision = 'accept' | 'decline';

interface PendingApproval {
  approval_id: string;
  request_id: number | string;
  kind: 'command' | 'file';
  command?: string;
  cwd?: string;
  reason?: string;
  files?: Array<{ path: string; kind: string; diff: string }>;
}

interface Job {
  id: string;
  role: 'planner' | 'worker' | 'test';
  access_mode: AccessMode | 'read_only_test';
  status: JobStatus;
  task_id?: string;
  intent_id?: string;
  profile_id: string;
  provider_kind: 'external' | 'openai';
  requested_model: string;
  requested_reasoning_effort?: ReasoningEffort;
  scope_summary?: string;
  workspace_dir?: string;
  reasoning_effort_request_accepted?: boolean;
  requested_access_program?: OpenAIAccessProgram;
  access_program?: OpenAIAccessProgram;
  access_program_request_accepted?: boolean;
  actual_model?: string;
  actual_provider?: string;
  approval_policy?: string;
  approvals_reviewer?: string;
  sandbox?: string;
  thread_id?: string;
  turn_id?: string;
  last_event: string;
  final_summary?: string;
  error?: string;
  tool_roundtrip: boolean;
  tool_failure: boolean;
  prompt_chars: number;
  usage?: TokenUsage;
  usage_from_thread?: boolean;
  pending_turn?: { status: string; error: string };
  usage_grace_timer?: NodeJS.Timeout;
  pending_approval?: PendingApproval;
  file_changes: Map<string, Array<{ path: string; kind: string; diff: string }>>;
  secret_key?: string;
  proxy?: { metrics(): { requests: number; tool_roundtrip: boolean }; close(): Promise<void> };
  codex_home?: string;
  session?: AppServerSession;
  created_at: string;
  updated_at: string;
}

function object(value: unknown): JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {};
}

function bounded(value: unknown, max = 500): string {
  return String(value ?? '').slice(0, max);
}

export function safeDiagnostic(value: unknown): string {
  const message = String(value ?? '').toLowerCase();
  if (/flagged for possible cybersecurity risk|access_programs\.cyber/.test(message)) {
    return 'Codex blocked this cybersecurity request under the selected access program; check this role\'s Daybreak setting or narrow the prompt';
  }
  if (/selected (?:openai )?(?:cyber )?access program|standard is unavailable|daybreakblue is unavailable|daybreak blue is unavailable/.test(message)) {
    return 'Selected OpenAI access program is unavailable for this model or account';
  }
  if (/\b(401|403)\b|unauthori[sz]ed|invalid (api )?key/.test(message)) return 'Provider authentication failed';
  if (/\b429\b|rate.?limit/.test(message)) return 'Provider rate limit reached';
  if (/\b404\b|not found/.test(message)) return 'Provider endpoint or model not found';
  if (/timed? ?out|timeout/.test(message)) return 'Codex provider request timed out';
  if (/econnreset|econnrefused|enetunreach|ehostunreach|eai_again|connection (?:reset|closed|lost|failed)|network (?:error|unavailable)/.test(message)) {
    return 'Codex provider network connection failed';
  }
  return 'Codex provider or harness failed';
}

function hideSecret(job: Job, value: unknown, max: number): string {
  const text = bounded(value, max);
  return job.secret_key ? text.replaceAll(job.secret_key, '[redacted]') : text;
}

function tomlString(value: string): string {
  // Provider IDs, URLs and environment variable names are validated before reaching this.
  return JSON.stringify(value);
}

function codexBinary(): string | null {
  const explicit = process.env.ARTEX_CODEX_BINARY;
  if (explicit) return isAbsolute(explicit) && existsSync(explicit) ? explicit : null;
  const finder = process.platform === 'win32' ? 'where.exe' : 'which';
  const name = process.platform === 'win32' ? 'codex.exe' : 'codex';
  const found = spawnSync(finder, [name], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
  if (found.status !== 0) return null;
  const path = found.stdout.split(/\r?\n/).map(line => line.trim()).find(line => line && isAbsolute(line) && existsSync(line));
  return path ?? null;
}

function isolatedCodexEnvironment(home: string): NodeJS.ProcessEnv {
  const allowed = new Set(['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP',
    'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'HOMEDRIVE', 'HOMEPATH',
    'USERNAME', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS', 'LANG', 'LC_ALL']);
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (allowed.has(key.toUpperCase()) && value !== undefined) env[key] = value;
  }
  env.CODEX_HOME = home;
  return env;
}

function authenticatedCodexHome(): string {
  const home = process.env.CODEX_HOME || join(homedir(), '.codex');
  if (!isAbsolute(home) || !existsSync(home)) throw new Error('Authenticated Codex home is unavailable');
  return home;
}

type OpenAIModel = { id: string; display_name: string; standard_available: boolean;
  daybreak_blue_available: boolean; supported_reasoning_efforts: string[] };

export function parseOpenAIModels(value: JsonObject): OpenAIModel[] {
  const rows = Array.isArray(value.data) ? value.data.slice(0, 200) : [];
  return rows.map(row => {
    const model = object(row);
    const id = bounded(model.id || model.model, 160);
    const programs = object(model.availableAccessPrograms);
    const cyber = Array.isArray(programs.cyber) ? programs.cyber : [];
    const efforts = Array.isArray(model.supportedReasoningEfforts)
      ? model.supportedReasoningEfforts.map(option => bounded(object(option).reasoningEffort, 30)) : [];
    return { id, display_name: bounded(model.displayName || model.name || id, 160),
      standard_available: cyber.includes('standard'),
      daybreak_blue_available: cyber.includes('daybreakBlue'),
      supported_reasoning_efforts: efforts.filter(Boolean) };
  }).filter(row => /^[A-Za-z0-9][A-Za-z0-9._/-]{0,159}$/.test(row.id));
}

export function openaiTurnAccess(program?: OpenAIAccessProgram): { cyberAccessProgram?: OpenAIAccessProgram } {
  return program ? { cyberAccessProgram: program } : {};
}

function finalHandoffInstructions(role: 'planner' | 'worker'): string {
  if (role === 'planner') {
    return `You manage worker assignments from the supplied graph, brief, and prior results. Plan from the supplied context; do not run shell searches, new source reviews, or labs yourself. Give those finite questions to workers. The active campaign authorizes bounded assignments within its scope, not a scope expansion. Pursue several distinct attacker-to-effect paths. For each, identify the proposed low-privilege foothold, controlled input, authority handoff, and customer effect; label unknown links as hypotheses, not observations. Pivot after a falsifier instead of repeating a crowded family. Fill available slots with independent finite questions. If a link is unknown, use FRONTIER_SCOUTS to assign a bounded source question that establishes or falsifies it; the scout need not presuppose an already-proven exploit chain. If recent hints share one unproved actor, grant, or project setting, spend at most one worker on that prerequisite; use other slots for distinct trust boundaries. When source supports a reachable sink, prefer a bounded permitted lab over another speculative variant. Do not dispatch workers yourself or make target requests. ${PLANNER_PACKET_INSTRUCTIONS} Keep evidence references in JSON fields. Never include credentials, tokens, signed URLs, raw bodies, or unrelated personal data.`;
  }
  return 'Pursue the weakest actor-to-consumer authority handoff and the smallest permitted effect check. Follow the feasible next handoff promptly; after a falsifier, close this path and name a distinct pivot. Work to the finite completion criterion; elapsed time alone is no cutoff. Final: Memory outcome: observed result; Memory limit: unproved condition; Memory reopen: exact new condition. Then briefly give actions taken, observed effect, controls, action count, falsifier, limits, next handoff, and evidence paths, times, and hashes. A lead is not a finding. Do not include raw request or response bodies, credentials, tokens, signed URLs, or unrelated personal data; preserve original proof locally for required review.';
}

export function buildRoleInstructions(role: 'planner' | 'worker', bundledSkillCatalogPath?: string): string {
  return `You are a BreakMyDay ${role} running inside the Codex harness. Complete only the bounded assignment in the user turn. ` +
    `Follow workspace AGENTS.md, the live program brief, and the full prior-attempt ledger before any target request or test harness. ` +
    `For source-only review, use the relevant graph decisions, ledger entries, and linked notes; follow stricter workspace rules if they require a full read. Use scoped source and symbol reads instead of printing large files repeatedly. ` +
    `A graph state or scope summary does not grant authorization. ` +
    (bundledSkillCatalogPath ? `When a specialist skill helps this assignment, use the bundled skill catalog at ${bundledSkillCatalogPath} and read only the relevant specialist skill. The artex-codex orchestration skill is for the lead chat. ` : '') +
    `Stop at the assigned boundary, preserve original production proof for user inspection, and report exact effects and limits. ` +
    finalHandoffInstructions(role);
}

export function buildResearchAssignmentPrompt(role: 'planner' | 'worker', scope: string, prompt: string,
  openaiProgram?: OpenAIAccessProgram,
  capacity?: { max_parallel_workers: number; active_workers: number; available_slots: number },
  graphContext = '', knowledgeContext = ''): string {
  const program = openaiProgram ? ` with OpenAI access program ${openaiProgram}` : '';
  const slots = role === 'planner' && capacity
    ? `Task worker capacity now: limit ${capacity.max_parallel_workers}; ${capacity.active_workers} active; ${capacity.available_slots} available. Fill as many current slots as independent justified finite assignments allow, up to ${capacity.available_slots}. Generate distinct ready hypotheses before leaving slots unused; never add filler. If fewer are ready, include unfilled_slots_reason explaining the blocker. Put dependent ideas in the ranked backlog for later slots. Recheck capacity before dispatch.\n\n`
    : '';
  const context = graphContext ? `${graphContext}\n\n` : '';
  const memory = knowledgeContext ? `${knowledgeContext}\n\n` : '';
  if (role === 'planner') {
    // The packet contract is in stable developer instructions. Keep the user
    // brief ahead of changing capacity and graph lineage for prefix reuse.
    return `BreakMyDay planner assignment${program}. Scope and permission summary: ${scope}\n\n${prompt}\n\n${slots}${memory}${context}Stay within the assigned scope and stop when the bounded work is complete. Do not promote a lead to a finding without inspected proof. Return only the strict planner JSON packet.`;
  }
  return `BreakMyDay ${role} assignment${program}. Scope and permission summary: ${scope}\n\n${slots}${memory}${context}${prompt}\n\nStay within the assigned scope and stop when the bounded work is complete. Do not promote a lead to a finding without inspected proof.`;
}

export function knowledgeForAssignment(store: GraphStore, task: JsonObject, role: 'planner' | 'worker',
  intentId: string | undefined, graph: JsonObject | undefined, maxChars = 1800): string {
  const terms: string[] = [];
  if (role === 'worker' && intentId) {
    try {
      const payload = JSON.parse(String(store.getNode(String(task.id), intentId).payload)) as JsonObject;
      terms.push(String(payload.summary ?? ''), String(payload.controlled_artifact ?? ''),
        String(payload.consumer ?? ''), String(payload.protected_effect ?? ''),
        String(payload.trust_boundary_question ?? ''), String(payload.source_boundary ?? ''));
    } catch { /* The bounded worker prompt remains authoritative. */ }
  } else if (graph && Array.isArray(graph.nodes)) {
    for (const node of (graph.nodes as JsonObject[]).slice(-8).reverse()) {
      try { terms.push(String(object(JSON.parse(String(node.payload))).summary ?? '')); }
      catch { /* An unusable graph payload is not retrieval input. */ }
    }
  }
  terms.push(String(task.name ?? ''), String(task.goal ?? ''));
  return sharedKnowledgeContext(store.searchKnowledge(terms.join(' '), 4), maxChars);
}

export function requireOpenAIModelProgram(models: OpenAIModel[], model: string,
  program: OpenAIAccessProgram): void {
  if (!models.some(row => row.id === model && (program === 'daybreakBlue'
    ? row.daybreak_blue_available : row.standard_available))) {
    throw new Error(`${program} is unavailable for ${model} on this account`);
  }
}

export function requireOpenAIModelEffort(models: OpenAIModel[], model: string,
  effort: ReasoningEffort): void {
  if (!models.some(row => row.id === model && row.supported_reasoning_efforts.includes(effort))) {
    throw new Error(`${effort} reasoning effort is unavailable for ${model} on this account`);
  }
}

function removeIsolatedHome(home: string): void {
  const target = resolve(home);
  const parent = resolve(tmpdir());
  if (target.startsWith(parent + sep) && target.includes('artex-codex-worker-')) {
    rmSync(target, { recursive: true, force: true });
  }
}

class AppServerSession {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, { resolve: (value: JsonObject) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>();
  private seq = 0;
  private buffer = '';
  private exited = false;

  constructor(binary: string, args: string[], env: NodeJS.ProcessEnv,
    private readonly onEvent: (message: JsonObject) => void,
    private readonly onRequest: (message: JsonObject) => void,
    private readonly onExit: (reason: string) => void) {
    this.child = spawn(binary, args, { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk: string) => this.read(chunk));
    // Codex stderr can include provider diagnostics. Never forward it to the graph or UI.
    this.child.stderr.resume();
    this.child.on('error', () => this.finish('Codex app-server could not start'));
    this.child.on('exit', (code, signal) => this.finish(`Codex app-server exited (${code ?? signal ?? 'unknown'})`));
  }

  private read(chunk: string): void {
    this.buffer += chunk;
    let consumed = 0;
    for (;;) {
      const index = this.buffer.indexOf('\n', consumed);
      if (index < 0) break;
      if (index - consumed > 4_000_000) {
        this.close(); this.finish('Codex protocol message exceeded limit'); return;
      }
      const line = this.buffer.slice(consumed, index).trim();
      consumed = index + 1;
      if (!line) continue;
      let message: JsonObject;
      try { message = object(JSON.parse(line)); }
      catch { this.close(); this.finish('Codex protocol returned invalid JSON'); return; }
      if (message.id !== undefined && message.method === undefined) {
        const id = Number(message.id);
        const waiting = this.pending.get(id);
        if (!waiting) continue;
        this.pending.delete(id);
        clearTimeout(waiting.timer);
        if (message.error) waiting.reject(new Error(bounded(object(message.error).message || 'Codex request failed')));
        else waiting.resolve(object(message.result));
      } else if (message.id !== undefined && typeof message.method === 'string') {
        this.onRequest(message);
      } else if (typeof message.method === 'string') {
        this.onEvent(message);
      }
    }
    // Slice once per chunk, rather than copying the remaining stream after
    // every event in a burst of Codex notifications.
    this.buffer = this.buffer.slice(consumed);
    if (this.buffer.length > 4_000_000) {
      this.close(); this.finish('Codex protocol message exceeded limit');
    }
  }

  request(method: string, params: JsonObject, timeoutMs = 30000): Promise<JsonObject> {
    if (this.exited) return Promise.reject(new Error('Codex app-server is closed'));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Codex ${method} timed out`)); }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.write({ id, method, params });
    });
  }

  notify(method: string, params?: JsonObject): void { this.write(params ? { method, params } : { method }); }
  respond(id: number | string, result: JsonObject): void { this.write({ id, result }); }
  reject(id: number | string, message: string): void {
    this.write({ id, error: { code: -32601, message } });
  }
  private write(message: JsonObject): void {
    if (!this.exited && this.child.stdin.writable) this.child.stdin.write(JSON.stringify(message) + '\n');
  }
  close(): void { if (!this.exited) this.child.kill(); }
  private finish(reason: string): void {
    if (this.exited) return;
    this.exited = true;
    for (const waiting of this.pending.values()) { clearTimeout(waiting.timer); waiting.reject(new Error(reason)); }
    this.pending.clear();
    this.onExit(reason);
  }
}

function configuredMcpServers(value: JsonObject): Record<string, unknown> {
  const config = object(value.config);
  if (!value.config) throw new Error('Codex did not return effective configuration');
  const raw = config.mcpServers ?? config.mcp_servers;
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Codex MCP configuration is invalid');
  return raw as Record<string, unknown>;
}

/** Read effective names, then disable every direct MCP server in the actual worker child. */
async function nativeMcpDisableOverrides(binary: string, env: NodeJS.ProcessEnv, cwd: string): Promise<string[]> {
  let session: AppServerSession | undefined;
  try {
    session = new AppServerSession(binary,
      ['app-server', '--stdio', '--disable', 'plugins', '--disable', 'apps',
        '-c', `model_provider=${tomlString('openai')}`], env,
      () => undefined, message => session?.reject(message.id as number | string, 'Unsupported preflight request'),
      () => undefined);
    await session.request('initialize', { clientInfo: { name: 'artex-codex-preflight', version: PLUGIN_VERSION },
      capabilities: { experimentalApi: true, requestAttestation: false } });
    session.notify('initialized');
    const servers = configuredMcpServers(await session.request('config/read', { cwd, includeLayers: false }));
    const names = Object.keys(servers);
    if (names.length > 100 || names.some(name => !/^[A-Za-z0-9_-]{1,100}$/.test(name))) {
      throw new Error('Codex MCP server names cannot be safely disabled');
    }
    return names.flatMap(name => ['-c', `mcp_servers.${name}.enabled=false`]);
  } finally { session?.close(); }
}

async function verifyNativeMcpDisabled(session: AppServerSession, cwd: string): Promise<void> {
  const servers = configuredMcpServers(await session.request('config/read', { cwd, includeLayers: false }));
  if (Object.values(servers).some(value => object(value).enabled !== false)) {
    throw new Error('Codex worker inherited an enabled MCP server');
  }
}

export class ExternalWorkerManager {
  private readonly jobs = new Map<string, Job>();
  private readonly slots = new WorkerSlots();
  private readonly nativePreflights = new Map<string, { until: number; names: Promise<string[]> }>();
  private lastJobPrune = 0;
  constructor(private readonly store: GraphStore, private readonly skillCatalogPath?: string) {}

  private releaseRuntime(job: Job): void {
    // Snapshots retain metadata, not the child process, approval diffs, proxy
    // closure (which holds the external key), or disposable Codex home.
    job.session = undefined;
    job.file_changes.clear();
    job.pending_approval = undefined;
    job.secret_key = undefined;
    const proxy = job.proxy;
    job.proxy = undefined;
    void proxy?.close().catch(() => undefined);
    const home = job.codex_home;
    job.codex_home = undefined;
    if (home) {
      try { removeIsolatedHome(home); } catch { /* no key is stored there */ }
    }
  }

  private pruneJobs(now = Date.now()): void {
    if (this.jobs.size < 100 || now - this.lastJobPrune < 300_000) return;
    this.lastJobPrune = now;
    const terminal = [...this.jobs.values()].filter(job =>
      job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled');
    const byTask = new Map<string, Job[]>();
    for (const job of terminal) {
      const task = job.task_id ?? '';
      const group = byTask.get(task) ?? [];
      group.push(job);
      byTask.set(task, group);
    }
    for (const [taskId, group] of byTask) {
      group.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      let unhandled = new Set<string>();
      try {
        if (taskId) unhandled = new Set(this.store.listCampaignJobs(taskId).map(row => String(row.job_id)));
      } catch { continue; } // Optional pruning must not block dispatch if storage is unavailable.
      for (const job of group.slice(50)) {
        const updatedAt = Date.parse(job.updated_at);
        if (!Number.isFinite(updatedAt) || now - updatedAt < 86_400_000 || unhandled.has(job.id)) continue;
        this.jobs.delete(job.id);
      }
    }
  }

  private preflightKey(binary: string, env: NodeJS.ProcessEnv, cwd: string): string {
    return `${binary}\u0000${env.CODEX_HOME ?? ''}\u0000${cwd}`;
  }

  private nativeOverrides(binary: string, env: NodeJS.ProcessEnv, cwd: string): Promise<string[]> {
    const key = this.preflightKey(binary, env, cwd);
    const cached = this.nativePreflights.get(key);
    if (cached && cached.until > Date.now()) return cached.names;
    // Share one config preflight across simultaneous workers. Every child still
    // reads its own effective config and fails closed if a server became enabled.
    const entry = { until: Date.now() + 30_000,
      names: nativeMcpDisableOverrides(binary, env, cwd) };
    this.nativePreflights.set(key, entry);
    void entry.names.catch(() => {
      if (this.nativePreflights.get(key) === entry) this.nativePreflights.delete(key);
    });
    if (this.nativePreflights.size > 16) {
      for (const [olderKey, older] of this.nativePreflights) {
        if (older.until <= Date.now()) this.nativePreflights.delete(olderKey);
      }
      while (this.nativePreflights.size > 16) {
        this.nativePreflights.delete(this.nativePreflights.keys().next().value!);
      }
    }
    return entry.names;
  }

  available(): boolean { return codexBinary() !== null; }

  async listOpenAIModels(): Promise<Record<string, unknown>> {
    const binary = codexBinary();
    if (!binary) return { available: false, models: [], error: 'Codex executable is unavailable' };
    let session: AppServerSession | undefined;
    try {
      const env = isolatedCodexEnvironment(authenticatedCodexHome());
      const mcpOverrides = await this.nativeOverrides(binary, env, process.cwd());
      session = new AppServerSession(binary,
        ['app-server', '--stdio', '--disable', 'plugins', '--disable', 'apps',
          '-c', `model_provider=${tomlString('openai')}`, ...mcpOverrides], env,
        () => undefined, message => session?.reject(message.id as number | string, 'Unsupported capability request'),
        () => undefined);
      await session.request('initialize', { clientInfo: { name: 'artex-codex', version: PLUGIN_VERSION },
        capabilities: { experimentalApi: true, requestAttestation: false } });
      session.notify('initialized');
      try { await verifyNativeMcpDisabled(session, process.cwd()); }
      catch (error) { this.nativePreflights.delete(this.preflightKey(binary, env, process.cwd())); throw error; }
      const models = parseOpenAIModels(await session.request('model/list', { includeHidden: true, limit: 200 }));
      return { available: models.some(row => row.standard_available || row.daybreak_blue_available), models };
    } catch (error) {
      return { available: false, models: [], error: safeDiagnostic((error as Error).message) };
    } finally { session?.close(); }
  }

  private snapshot(job: Job): Record<string, unknown> {
    const approval = job.pending_approval;
    return {
      job_id: job.id, status: job.status, role: job.role, access_mode: job.access_mode, task_id: job.task_id,
      intent_id: job.intent_id, profile_id: job.profile_id, provider_kind: job.provider_kind,
      requested_model: job.requested_model, requested_access_program: job.requested_access_program,
      requested_reasoning_effort: job.requested_reasoning_effort,
      reasoning_effort_request_accepted: job.reasoning_effort_request_accepted,
      access_program: job.access_program,
      access_program_request_accepted: job.access_program_request_accepted,
      actual_model: job.actual_model, model_provider: job.actual_provider,
      scope_summary: job.scope_summary, workspace_dir: job.workspace_dir,
      approval_policy: job.approval_policy, approvals_reviewer: job.approvals_reviewer,
      sandbox: job.sandbox,
      thread_id: job.thread_id, turn_id: job.turn_id, last_event: job.last_event,
      final_summary: job.final_summary, error: job.error, tool_roundtrip: job.tool_roundtrip,
      tool_failure: job.tool_failure,
      prompt_chars: job.prompt_chars, usage: job.usage ?? null,
      pending_approval: approval ? { approval_id: approval.approval_id, kind: approval.kind,
        command: approval.command, cwd: approval.cwd, reason: approval.reason, files: approval.files } : null,
      ...(job.role === 'test' ? { ok: job.status === 'completed' && job.tool_roundtrip,
        verified_tool_loop: job.status === 'completed' && job.tool_roundtrip } : {}),
      created_at: job.created_at, updated_at: job.updated_at,
    };
  }

  status(id: string): Record<string, unknown> {
    const job = this.jobs.get(id);
    if (!job) throw new Error('external Codex job not found');
    return this.snapshot(job);
  }

  listJobs(taskId: string): Record<string, unknown> {
    if (!/^[1-9]\d*$/.test(taskId)) throw new Error('invalid task ID');
    this.store.getTask(taskId);
    this.pruneJobs();
    return { jobs: [...this.jobs.values()].filter(job => job.task_id === taskId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50)
      .map(job => this.snapshot(job)) };
  }

  capacity(taskId: string): ReturnType<WorkerSlots['capacity']> {
    this.pruneJobs();
    const task = this.store.getTask(taskId);
    return this.slots.capacity(taskId, Number(task.max_parallel_workers), this.jobs.values());
  }

  private update(job: Job, status: JobStatus, event: string): void {
    job.status = status; job.last_event = event; job.updated_at = new Date().toISOString();
    if (status === 'completed' || status === 'failed' || status === 'cancelled') job.secret_key = undefined;
  }

  private async start(profileId: string | null, model: string, prompt: string, cwd: string,
    role: Job['role'], accessMode: AccessMode, taskId?: string, intentId?: string,
    openaiProgram?: OpenAIAccessProgram, reasoningEffort?: ReasoningEffort,
    scopeSummary?: string, signal?: AbortSignal): Promise<Job> {
    if (signal?.aborted) throw new Error('campaign dispatch paused');
    const nativeOpenAI = profileId === null;
    if (nativeOpenAI && !openaiProgram) throw new Error('OpenAI access program must be explicit');
    const binary = codexBinary();
    if (!binary) throw new Error('Codex executable is unavailable');
    if (!isAbsolute(cwd) || !existsSync(cwd)) throw new Error('worker workspace must be an existing absolute path');
    if (process.platform === 'win32' && role !== 'test' && accessMode === 'approve_for_me') {
      const workspace = resolve(cwd).toLowerCase();
      const tempRoot = resolve(tmpdir()).toLowerCase();
      if (workspace === tempRoot || workspace.startsWith(tempRoot + sep)) {
        throw new Error('Codex Windows workspace-write sandbox cannot run from the temp directory; choose a project workspace');
      }
    }
    const profile = nativeOpenAI ? undefined : getProviderForExecution(this.store, profileId);
    const codexHome = nativeOpenAI ? undefined : mkdtempSync(join(tmpdir(), 'artex-codex-worker-'));
    const runCwd = role === 'test' ? codexHome! : cwd;
    let proxy: Awaited<ReturnType<typeof startProviderProxy>> | undefined;
    try {
      if (profile) proxy = await startProviderProxy({ upstream_base_url: profile.base_url,
        api_key: profile.api_key, model, max_requests: role === 'test' ? 4 : undefined });
    } catch (error) { if (codexHome) removeIsolatedHome(codexHome); throw error; }
    if (signal?.aborted) {
      await proxy?.close();
      if (codexHome) removeIsolatedHome(codexHome);
      throw new Error('campaign dispatch paused');
    }
    const id = randomUUID();
    const providerId = nativeOpenAI ? 'openai' : `artex_${randomBytes(6).toString('hex')}`;
    const env = isolatedCodexEnvironment(nativeOpenAI ? authenticatedCodexHome() : codexHome!);
    const mcpOverrides = nativeOpenAI ? await this.nativeOverrides(binary, env, cwd) : [];
    const args = ['app-server', '--stdio', '--disable', 'plugins', '--disable', 'apps',
      ...(proxy ? [
        '-c', `model_providers.${providerId}.name=${tomlString('BreakMyDay external')}`,
        '-c', `model_providers.${providerId}.base_url=${tomlString(proxy.base_url)}`,
        '-c', `model_providers.${providerId}.wire_api=${tomlString('responses')}`,
        '-c', `model_providers.${providerId}.requires_openai_auth=false`,
        '-c', `model_providers.${providerId}.supports_websockets=false`,
      ] : []),
      '-c', `model_provider=${tomlString(providerId)}`,
      ...mcpOverrides,
      '-c', `shell_environment_policy.ignore_default_excludes=false`,
      '-c', `shell_environment_policy.inherit=${tomlString('core')}`,
    ];
    if (role !== 'test' && accessMode === 'approve_for_me') {
      // Set the sandbox at startup. A thread/start override makes the Windows
      // split writable-root profile disagree with its legacy projection.
      args.push('-c', `sandbox_mode=${tomlString('workspace-write')}`);
      if (process.platform === 'win32') {
        // Codex otherwise downgrades workspace-write to read-only on Windows.
        args.push('-c', `windows.sandbox=${tomlString('unelevated')}`);
        args.push('-c', 'sandbox_workspace_write.exclude_tmpdir_env_var=true');
        args.push('-c', 'sandbox_workspace_write.exclude_slash_tmp=true');
      }
    }
    const now = new Date().toISOString();
    const job: Job = { id, role, access_mode: role === 'test' ? 'read_only_test' : accessMode,
      status: 'starting', task_id: taskId, intent_id: intentId,
      profile_id: profileId ?? 'openai', provider_kind: nativeOpenAI ? 'openai' : 'external',
      requested_model: model, requested_access_program: openaiProgram,
      requested_reasoning_effort: reasoningEffort,
      scope_summary: scopeSummary, workspace_dir: role === 'test' ? undefined : cwd,
      last_event: 'Starting Codex harness',
      tool_roundtrip: false, tool_failure: false, prompt_chars: prompt.length,
      file_changes: new Map(), secret_key: profile?.api_key, proxy,
      codex_home: codexHome,
      created_at: now, updated_at: now };
    this.jobs.set(id, job);
    const session = new AppServerSession(binary, args, env,
      message => this.onEvent(job, message), message => this.onRequest(job, message),
      reason => { if (job.pending_turn) this.finalizeTurn(job);
        else if (!['completed', 'failed', 'cancelled'].includes(job.status)) {
        job.error = reason; this.update(job, 'failed', 'Codex harness stopped');
      } this.releaseRuntime(job); });
    job.session = session;
    try {
      await session.request('initialize', { clientInfo: { name: 'artex-codex', title: 'BreakMyDay', version: PLUGIN_VERSION },
        capabilities: { experimentalApi: nativeOpenAI, requestAttestation: false } });
      session.notify('initialized');
      if (signal?.aborted) { this.cancel(job.id); return job; }
      if (nativeOpenAI) {
        try { await verifyNativeMcpDisabled(session, cwd); }
        catch (error) { this.nativePreflights.delete(this.preflightKey(binary, env, cwd)); throw error; }
        const listed = parseOpenAIModels(await session.request('model/list', { includeHidden: true, limit: 200 }));
        requireOpenAIModelProgram(listed, model, openaiProgram!);
        if (reasoningEffort) requireOpenAIModelEffort(listed, model, reasoningEffort);
      }
      if (signal?.aborted) { this.cancel(job.id); return job; }
      const skillCatalogPath = this.skillCatalogPath ?? join(process.cwd(), 'skills', 'README.md');
      const roleInstructions = role === 'test' ? undefined :
        buildRoleInstructions(role, existsSync(skillCatalogPath) ? skillCatalogPath : undefined);
      const thread = await session.request('thread/start', { model, modelProvider: providerId, cwd: runCwd,
        approvalPolicy: role === 'test' || accessMode === 'full_access' ? 'never' : 'on-request',
        approvalsReviewer: role !== 'test' && accessMode === 'approve_for_me' ? 'auto_review' : 'user',
        ...(role === 'test' ? { sandbox: 'read-only' } :
          accessMode === 'full_access' ? { sandbox: 'danger-full-access' } : {}),
        ephemeral: role !== 'test',
        ...(roleInstructions ? { developerInstructions: roleInstructions } : {}) });
      job.thread_id = bounded(object(thread.thread).id, 120);
      job.actual_model = bounded(thread.model, 160);
      job.actual_provider = bounded(thread.modelProvider, 100);
      job.approval_policy = bounded(thread.approvalPolicy, 60);
      job.approvals_reviewer = bounded(thread.approvalsReviewer, 60);
      job.sandbox = bounded(object(thread.sandbox).type, 60);
      if (!job.thread_id || job.actual_model !== model || job.actual_provider !== providerId) {
        throw new Error('Codex did not confirm the requested provider and model');
      }
      const expectedPolicy = role === 'test' || accessMode === 'full_access' ? 'never' : 'on-request';
      const expectedReviewer = role !== 'test' && accessMode === 'approve_for_me' ? 'auto_review' : 'user';
      const expectedSandbox = role === 'test' ? 'readOnly' : accessMode === 'full_access' ? 'dangerFullAccess' : 'workspaceWrite';
      if (job.approval_policy !== expectedPolicy || job.approvals_reviewer !== expectedReviewer ||
          job.sandbox !== expectedSandbox) {
        throw new Error('Codex did not confirm the requested worker access mode');
      }
      if (signal?.aborted) { this.cancel(job.id); return job; }
      const turn = await session.request('turn/start', { threadId: job.thread_id,
        input: [{ type: 'text', text: prompt }],
        ...(reasoningEffort ? { effort: reasoningEffort } : {}),
        ...openaiTurnAccess(nativeOpenAI ? openaiProgram : undefined) }, 30000);
      job.turn_id = bounded(object(turn.turn).id, 120);
      if (!job.turn_id) throw new Error('Codex did not start a worker turn');
      if (reasoningEffort) job.reasoning_effort_request_accepted = true;
      if (nativeOpenAI) {
        const reported = object(turn.turn).cyberAccessProgram;
        if (reported !== undefined && reported !== openaiProgram) {
          throw new Error('Codex reported a different OpenAI access program');
        }
        if (reported === openaiProgram) job.access_program = openaiProgram;
        job.access_program_request_accepted = true;
      }
      if (signal?.aborted && signal.reason === 'stop_all') { this.cancel(job.id); return job; }
      if (!['completed', 'failed', 'cancelled'].includes(job.status)) this.update(job, 'running', 'Codex turn started');
      return job;
    } catch (error) {
      job.error = safeDiagnostic((error as Error).message);
      this.update(job, 'failed', 'Could not start Codex worker');
      session.close();
      return job;
    }
  }

  private finalizeTurn(job: Job): void {
    const outcome = job.pending_turn;
    if (!outcome) return;
    job.pending_turn = undefined;
    if (job.usage_grace_timer) clearTimeout(job.usage_grace_timer);
    job.usage_grace_timer = undefined;
    if (outcome.status === 'completed') {
      if (job.role === 'test' && job.tool_failure) {
        this.update(job, 'failed', 'Codex tool action failed');
      } else if (job.role === 'test' && !job.tool_roundtrip) {
        job.error = 'Provider returned text but did not complete a Codex tool call';
        this.update(job, 'failed', 'Provider tool test failed');
      } else {
        job.error = undefined;
        this.update(job, 'completed', job.tool_failure
          ? 'Codex turn completed with a failed or declined action' : 'Codex turn completed');
      }
    } else {
      job.error = safeDiagnostic(outcome.error || outcome.status || 'Codex turn failed');
      this.update(job, outcome.status === 'interrupted' ? 'cancelled' : 'failed', 'Codex turn ended');
    }
    job.session?.close();
    this.releaseRuntime(job);
  }

  private onEvent(job: Job, message: JsonObject): void {
    const method = String(message.method ?? '');
    const params = object(message.params);
    if (method === 'thread/tokenUsage/updated') {
      const usage = parseTokenUsage(object(object(params.tokenUsage).total));
      if (usage) { job.usage = usage; job.usage_from_thread = true; this.finalizeTurn(job); }
    } else if (method === 'rawResponse/completed') {
      const usage = parseTokenUsage(params.usage);
      if (usage && !job.usage_from_thread) {
        job.usage = addTokenUsage(job.usage ?? null, usage);
      }
    } else if (method === 'item/started') {
      const item = object(params.item);
      if (item.type === 'fileChange') {
        const changes = Array.isArray(item.changes) ? item.changes.slice(0, 30) : [];
        job.file_changes.set(String(item.id), changes.map(change => {
          const file = object(change);
          return { path: hideSecret(job, file.path, 500), kind: bounded(file.kind, 60),
            diff: hideSecret(job, file.diff, 12000) };
        }));
      }
    } else if (method === 'item/completed') {
      const item = object(params.item);
      // The approval request has already consumed this item's reviewable diff.
      // Keep only active file changes during an unbounded worker turn.
      if (item.type === 'fileChange') job.file_changes.delete(String(item.id));
      if (item.type === 'agentMessage') job.final_summary = hideSecret(job, item.text,
        job.role === 'planner' ? 65536 : 4000);
      const action = item.type === 'commandExecution' || item.type === 'fileChange' || item.type === 'mcpToolCall';
      if (action && (item.status === 'failed' || item.status === 'declined')) {
        job.tool_failure = true;
        job.error = `Codex ${bounded(item.type, 60)} action failed or was declined`;
      }
      if ((item.type === 'mcpToolCall' && item.tool === 'list_mcp_resources' && item.status === 'completed') ||
          (item.type === 'commandExecution' && item.status === 'completed' && item.exitCode === 0)) {
        job.tool_roundtrip = true;
      }
      job.last_event = `${bounded(item.status, 30)} ${bounded(item.type, 60)} item`;
    } else if (method === 'turn/completed') {
      const turn = object(params.turn);
      job.pending_approval = undefined;
      if (job.role === 'test' && job.proxy?.metrics().tool_roundtrip) job.tool_roundtrip = true;
      job.pending_turn = { status: String(turn.status ?? 'failed'),
        error: String(object(turn.error).message ?? '') };
      job.last_event = 'Codex turn ended; collecting usage';
      job.usage_grace_timer = setTimeout(() => this.finalizeTurn(job), 1200);
      job.usage_grace_timer.unref();
    } else if (method === 'turn/started') {
      this.update(job, 'running', 'Codex turn started');
    } else if (method === 'error') {
      job.error = safeDiagnostic(object(params.error).message || params.message || 'Codex error');
      // App-server may emit a recoverable error for an individual tool while
      // the turn continues. The terminal turn event or process exit decides
      // whether the job failed.
      job.last_event = 'Codex reported an error during the turn';
    }
    job.updated_at = new Date().toISOString();
  }

  private onRequest(job: Job, message: JsonObject): void {
    const method = String(message.method ?? '');
    const id = message.id as number | string;
    const params = object(message.params);
    if (!job.session || (method !== 'item/commandExecution/requestApproval' && method !== 'item/fileChange/requestApproval')) {
      job.session?.reject(id, 'This BreakMyDay worker does not support that Codex request');
      return;
    }
    if (job.pending_approval) { job.session.reject(id, 'Another approval is pending'); return; }
    const files = method === 'item/fileChange/requestApproval' ? job.file_changes.get(String(params.itemId)) : undefined;
    if (method === 'item/fileChange/requestApproval' && (!files || files.length === 0)) {
      job.session.respond(id, { decision: 'decline' });
      job.last_event = 'Declined file change without reviewable diff';
      return;
    }
    job.pending_approval = { approval_id: randomUUID(), request_id: id,
      kind: method === 'item/commandExecution/requestApproval' ? 'command' : 'file',
      command: method === 'item/commandExecution/requestApproval' ? hideSecret(job, params.command, 2000) : undefined,
      cwd: hideSecret(job, params.cwd, 500), reason: hideSecret(job, params.reason, 500), files };
    this.update(job, 'waiting_approval', 'Codex is waiting for a user approval');
  }

  decideApproval(jobId: string, approvalId: string, decision: ApprovalDecision): Record<string, unknown> {
    const job = this.jobs.get(jobId);
    if (!job || !job.pending_approval || !job.session) throw new Error('approval is no longer pending');
    if (job.pending_approval.approval_id !== approvalId) throw new Error('approval ID mismatch');
    if (decision !== 'accept' && decision !== 'decline') throw new Error('invalid approval decision');
    const pending = job.pending_approval;
    job.pending_approval = undefined;
    job.session.respond(pending.request_id, { decision });
    this.update(job, 'running', decision === 'accept' ? 'User approved Codex action' : 'User declined Codex action');
    return this.snapshot(job);
  }

  async testProvider(profileId: string): Promise<Record<string, unknown>> {
    const profile = this.store.getProviderProfile(profileId);
    const model = String(profile.model);
    const prompt = 'Connection test in a disposable read-only Codex session. Call the get_goal tool exactly once with empty arguments, then reply exactly ARTEX_PROVIDER_OK. Do not read or change files or use the network except this model connection.';
    return this.snapshot(await this.start(profileId, model, prompt, tmpdir(), 'test', 'approve_for_me'));
  }

  async launch(input: { task_id: string; intent_id?: string; role: 'planner' | 'worker';
    prompt: string; scope_summary: string; workspace_dir: string; expected_version: number;
    access_mode?: AccessMode; signal?: AbortSignal }): Promise<Record<string, unknown>> {
    if (input.signal?.aborted) throw new Error('campaign dispatch paused');
    const task = this.store.getTask(input.task_id);
    if (task.status !== 'open' || task.version !== input.expected_version) {
      throw new Error('task must be open at the expected version before dispatch');
    }
    const prompt = input.prompt.trim();
    const scope = input.scope_summary.trim();
    if (!prompt || prompt.length > 12000 || scope.length < 20 || scope.length > 3000) {
      throw new Error('worker needs a bounded prompt and a 20–3000 character scope summary');
    }
    const accessMode = input.access_mode ?? 'approve_for_me';
    if (accessMode !== 'approve_for_me' && accessMode !== 'full_access') throw new Error('invalid worker access mode');
    let ref = String(input.role === 'planner' ? task.planner_model : task.worker_model);
    let program = normalizeOpenAIAccessProgram(String(input.role === 'planner'
      ? task.planner_access_program : task.worker_access_program));
    if (input.role === 'worker') {
      if (!input.intent_id) throw new Error('worker dispatch requires an intent');
      const intent = this.store.getNode(input.task_id, input.intent_id);
      if (intent.kind !== 'intent' || !['open', 'active'].includes(String(intent.state))) {
        throw new Error('worker intent must be open or active');
      }
      if (intent.worker_model != null) ref = String(intent.worker_model);
      if (intent.worker_access_program_override != null) {
        program = normalizeOpenAIAccessProgram(String(intent.worker_access_program_override));
      }
    }
    const parsed = parseExternalModelRef(ref);
    if (!parsed) throw new Error('selected model is not an external provider reference');
    if (program !== 'standard') {
      throw new Error('Daybreak Blue cannot be used with a generic external provider profile');
    }
    const release = this.slots.reserve(input.task_id, input.intent_id, input.role,
      Number(task.max_parallel_workers), this.jobs.values());
    try {
      const capacity = input.role === 'planner' ? this.capacity(input.task_id) : undefined;
      const graph = input.role === 'planner' ? this.store.plannerAnchors(input.task_id) : undefined;
      const policy = CONTEXT_PROFILES[contextMode(task.context_mode)];
      const graphContext = graph
        ? plannerGraphContext(graph, policy.graph_chars, policy.edge_chars)
        : workerGraphContext(this.store.workerAnchors(input.task_id, input.intent_id!),
          input.intent_id!, policy.worker_graph_chars);
      const knowledgeContext = knowledgeForAssignment(this.store, task, input.role, input.intent_id,
        graph, policy.knowledge_chars);
      const prefixedPrompt = buildResearchAssignmentPrompt(input.role, scope, prompt, undefined,
        capacity, graphContext, knowledgeContext);
      return this.snapshot(await this.start(parsed.profile_id, parsed.model, prefixedPrompt,
        input.workspace_dir, input.role, accessMode, input.task_id, input.intent_id,
        undefined, undefined, scope, input.signal));
    } finally { release(); }
  }

  async launchOpenAI(input: { task_id: string; intent_id?: string; role: 'planner' | 'worker';
    prompt: string; scope_summary: string; workspace_dir: string; expected_version: number;
    access_mode?: AccessMode; reasoning_effort?: ReasoningEffort;
    signal?: AbortSignal }): Promise<Record<string, unknown>> {
    if (input.signal?.aborted) throw new Error('campaign dispatch paused');
    const task = this.store.getTask(input.task_id);
    if (task.status !== 'open' || task.version !== input.expected_version) {
      throw new Error('task must be open at the expected version before dispatch');
    }
    const prompt = input.prompt.trim();
    const scope = input.scope_summary.trim();
    if (!prompt || prompt.length > 12000 || scope.length < 20 || scope.length > 3000) {
      throw new Error('worker needs a bounded prompt and a 20–3000 character scope summary');
    }
    const accessMode = input.access_mode ?? 'approve_for_me';
    if (accessMode !== 'approve_for_me' && accessMode !== 'full_access') throw new Error('invalid worker access mode');
    let ref = String(input.role === 'planner' ? task.planner_model : task.worker_model);
    let program = normalizeOpenAIAccessProgram(String(input.role === 'planner'
      ? task.planner_access_program : task.worker_access_program));
    if (input.role === 'worker') {
      if (!input.intent_id) throw new Error('worker dispatch requires an intent');
      const intent = this.store.getNode(input.task_id, input.intent_id);
      if (intent.kind !== 'intent' || !['open', 'active'].includes(String(intent.state))) {
        throw new Error('worker intent must be open or active');
      }
      if (intent.worker_model != null) ref = String(intent.worker_model);
      if (intent.worker_access_program_override != null) {
        program = normalizeOpenAIAccessProgram(String(intent.worker_access_program_override));
      }
    }
    const model = normalizeModelPreference(ref);
    if (model === 'inherit' || parseExternalModelRef(model)) {
      throw new Error('OpenAI worker requires an explicit native OpenAI model');
    }
    const release = this.slots.reserve(input.task_id, input.intent_id, input.role,
      Number(task.max_parallel_workers), this.jobs.values());
    try {
      const capacity = input.role === 'planner' ? this.capacity(input.task_id) : undefined;
      const graph = input.role === 'planner' ? this.store.plannerAnchors(input.task_id) : undefined;
      const policy = CONTEXT_PROFILES[contextMode(task.context_mode)];
      const graphContext = graph
        ? plannerGraphContext(graph, policy.graph_chars, policy.edge_chars)
        : workerGraphContext(this.store.workerAnchors(input.task_id, input.intent_id!),
          input.intent_id!, policy.worker_graph_chars);
      const knowledgeContext = knowledgeForAssignment(this.store, task, input.role, input.intent_id,
        graph, policy.knowledge_chars);
      const prefixedPrompt = buildResearchAssignmentPrompt(input.role, scope, prompt, program,
        capacity, graphContext, knowledgeContext);
      return this.snapshot(await this.start(null, model, prefixedPrompt,
        input.workspace_dir, input.role, accessMode, input.task_id, input.intent_id, program,
        input.reasoning_effort, scope, input.signal));
    } finally { release(); }
  }

  cancel(id: string): Record<string, unknown> {
    const job = this.jobs.get(id);
    if (!job) throw new Error('external Codex job not found');
    if (job.pending_turn) this.finalizeTurn(job);
    if (['completed', 'failed', 'cancelled'].includes(job.status)) return this.snapshot(job);
    if (job.pending_approval) {
      job.session?.respond(job.pending_approval.request_id, { decision: 'decline' });
      job.pending_approval = undefined;
    }
    if (job.thread_id && job.turn_id) {
      void job.session?.request('turn/interrupt', { threadId: job.thread_id, turnId: job.turn_id }, 5000)
        .finally(() => job.session?.close()).catch(() => undefined);
    } else job.session?.close();
    this.update(job, 'cancelled', 'Worker cancelled');
    return this.snapshot(job);
  }
}
