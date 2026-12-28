import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, isAbsolute } from 'node:path';
import { normalizeModelPreference, normalizeOpenAIAccessProgram, parseExternalModelRef,
  type OpenAIAccessProgram } from './models.js';
import { validateProviderBaseUrl } from './providers.js';
import { addTokenUsage, parseTokenUsage, type TokenUsage } from './usage.js';
import { contextMode, type ContextMode } from './context-policy.js';
import { workerMemory } from './worker-memory.js';

export const NODE_STATES = {
  begin: ['open'],
  goal: ['open', 'met', 'abandoned'],
  intent: ['open', 'running', 'paused', 'done', 'blocked', 'exhausted', 'stopped', 'deleted'],
  fact: ['confirmed', 'dismissed', 'origin'],
  finding: ['confirmed', 'dismissed'],
  hint: ['active', 'consumed'],
  digest: ['active', 'superseded'],
} as const;
export type NodeKind = keyof typeof NODE_STATES;
export type EdgeRel = 'spawns' | 'derived_from' | 'yields' | 'proves' | 'covers';
export type AssetKind = 'company' | 'root_domain' | 'subdomain' | 'ip' | 'service' | 'app' | 'endpoint';
export type KnowledgeKind = 'mechanism' | 'negative' | 'workflow' | 'tooling';
export type KnowledgeEvidence = 'hypothesis' | 'source_supported' | 'lab_observed' | 'production_observed';
export type KnowledgeInput = {
  kind: KnowledgeKind; title: string; summary: string; applicability: string; falsifier: string;
  tags: string[]; evidence_level: KnowledgeEvidence; source_ref: string;
  source_sha256?: string; source_task_id?: string;
};
export type TaskStatus = 'paused' | 'open' | 'done' | 'failed';
export type TaskMode = 'offline' | 'owned_lab' | 'production';
export type Attribution = { actor: string; provenance: string };
export type AssetMetadata = Partial<{
  domain: string; root_domain: string; ip: string; url: string; port: number;
  service_type: string; app_name: string; page_title: string; status_code: number;
}>;

const sensitiveValue = /\b(?:Bearer\s+[A-Za-z0-9._~+/-]{12,}|sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{8,})\b/;
const authParam = /^(?:access_token|refresh_token|id_token|token|api_key|apikey|key|secret|client_secret|password|passwd|signature|sig|x_amz_signature|x_amz_credential|x_amz_security_token|x_goog_signature|x_goog_credential|aws_access_key_id|google_access_id|session|session_id|jwt|auth|authorization|code)$/;

function normalizedKey(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function sensitivePayloadKey(key: string): boolean {
  const normalized = normalizedKey(key);
  if (/^(?:raw|request|response|headers?|body|proof)$/.test(normalized)) return true;
  if (authParam.test(normalized)) return true;
  const parts = normalized.split('_');
  if (parts.some(part => ['password', 'passwd', 'secret', 'token', 'cookie', 'authorization', 'credential', 'signature', 'session', 'jwt', 'apikey'].includes(part))) return true;
  if (/(?:^|_)(?:api|private|access|client)_key(?:_|$)/.test(normalized)) return true;
  if (/(?:^|_)(?:signed|presigned|sas)_url(?:_|$)/.test(normalized)) return true;
  return false;
}

function containsSensitiveQuery(text: string): boolean {
  // URLSearchParams decodes percent-encoded parameter names before inspection.
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'`]+/gi)) {
    try {
      const url = new URL(match[0].replace(/[),.;\]]+$/, ''));
      for (const [name, value] of url.searchParams) {
        if (value && authParam.test(normalizedKey(name))) return true;
      }
    } catch { /* A malformed URL is still checked by the key=value pattern below. */ }
  }
  return /(?:^|[?&#;\s])(?:access[_-]?token|refresh[_-]?token|id[_-]?token|client[_-]?secret|api[_-]?key|password|passwd|x[_-]?amz[_-]?(?:signature|credential|security[_-]?token)|x[_-]?goog[_-]?(?:signature|credential)|aws[_-]?access[_-]?key[_-]?id|signature|sig|session[_-]?id|authorization|auth|jwt|code)\s*=\s*[^&#\s]+/i.test(text);
}

function hasSensitiveValue(text: string): boolean {
  return sensitiveValue.test(text) || containsSensitiveQuery(text);
}
function safeStoredText(raw: unknown): string {
  const text = String(raw ?? '');
  return hasSensitiveValue(text) ? '[redacted]' : text;
}

export function validateText(value: string, label: string, max: number): string {
  const out = value.trim();
  if (!out || out.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(out)) {
    throw new Error(`${label} must contain 1-${max} printable characters`);
  }
  if (hasSensitiveValue(out)) throw new Error(`${label} appears to contain a credential or signed URL`);
  return out;
}

function checkedPayload(payload: Record<string, unknown>): string {
  const walk = (v: unknown, depth: number): void => {
    if (depth > 8) throw new Error('payload nesting exceeds 8 levels');
    if (Array.isArray(v)) { v.forEach(x => walk(x, depth + 1)); return; }
    if (v !== null && typeof v === 'object') {
      for (const [key, value] of Object.entries(v)) {
        if (sensitivePayloadKey(key)) throw new Error(`payload field ${key} is not allowed; store only a safe reference`);
        walk(value, depth + 1);
      }
      return;
    }
    if (typeof v === 'string') {
      if (v.length > 4000 || hasSensitiveValue(v)) throw new Error('payload contains oversized text, a credential, or a signed URL');
    }
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('payload contains a non-finite number');
  };
  walk(payload, 0);
  const json = JSON.stringify(payload);
  if (json.length > 8192) throw new Error('payload exceeds 8192 characters');
  return json;
}
function safeStoredPayload(raw: unknown): string {
  try {
    const parsed = JSON.parse(String(raw)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return '{"summary":"[redacted]"}';
    return checkedPayload(parsed);
  } catch { return '{"summary":"[redacted]"}'; }
}

const assetTextLimits: Record<string, number> = {
  domain: 255, root_domain: 255, ip: 64, url: 1024,
  service_type: 120, app_name: 200, page_title: 300,
};
function checkedAssetMetadata(metadata: AssetMetadata): string {
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (key === 'port') {
      if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > 65535) throw new Error('port must be 1-65535');
      out.port = Number(value);
    } else if (key === 'status_code') {
      if (!Number.isInteger(value) || Number(value) < 100 || Number(value) > 599) throw new Error('status_code must be 100-599');
      out.status_code = Number(value);
    } else if (Object.hasOwn(assetTextLimits, key)) {
      if (typeof value !== 'string') throw new Error(`${key} must be text`);
      out[key] = validateText(value, key, assetTextLimits[key]);
    } else {
      throw new Error(`asset metadata field ${key} is not allowed`);
    }
  }
  return JSON.stringify(out);
}
function safeAssetMetadata(raw: unknown): AssetMetadata {
  try {
    const parsed = JSON.parse(String(raw)) as AssetMetadata;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return JSON.parse(checkedAssetMetadata(parsed)) as AssetMetadata;
  } catch { return {}; }
}
function safeSummary(raw: unknown, kind: string): string {
  try {
    const payload = JSON.parse(String(raw)) as Record<string, unknown>;
    for (const key of ['summary', 'title', 'text', 'name', 'description', 'claim']) {
      const value = payload[key];
      if (typeof value === 'string' && value.trim()) {
        return hasSensitiveValue(value) ? '[redacted]' : value.trim().slice(0, 300);
      }
    }
  } catch { /* Fall through to a neutral label. */ }
  return `${kind} node`;
}

function positiveId(id: string | number, label = 'id'): number {
  const n = typeof id === 'string' && /^\d+$/.test(id) ? Number(id) : id;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n <= 0) throw new Error(`${label} must be a positive integer`);
  return n;
}

function validState(kind: NodeKind, state: string): void {
  if (!(NODE_STATES[kind] as readonly string[]).includes(state)) throw new Error(`invalid ${kind} state: ${state}`);
}

const schema = `
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  goal TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('offline','owned_lab','production')),
  planner_model TEXT NOT NULL DEFAULT 'inherit',
  worker_model TEXT NOT NULL DEFAULT 'inherit',
  max_parallel_workers INTEGER NOT NULL DEFAULT 3 CHECK (max_parallel_workers > 0),
  context_mode TEXT NOT NULL DEFAULT 'balanced' CHECK (context_mode IN ('lean','balanced','detailed')),
  planner_access_program TEXT NOT NULL DEFAULT 'standard' CHECK (planner_access_program IN ('standard','daybreakBlue')),
  worker_access_program TEXT NOT NULL DEFAULT 'standard' CHECK (worker_access_program IN ('standard','daybreakBlue')),
  status TEXT NOT NULL DEFAULT 'paused' CHECK (status IN ('paused','open','done','failed')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS graph_nodes (
  id INTEGER PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('begin','goal','intent','fact','finding','hint','digest')),
  payload TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN -100 AND 100),
  state TEXT NOT NULL,
  origin TEXT NOT NULL,
  actor TEXT NOT NULL,
  provenance TEXT NOT NULL,
  worker_model TEXT,
  worker_access_program_override TEXT CHECK (worker_access_program_override IS NULL OR worker_access_program_override IN ('standard','daybreakBlue')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_graph_nodes_task ON graph_nodes(task_id,id);
CREATE INDEX IF NOT EXISTS idx_graph_nodes_running_intents ON graph_nodes(task_id)
  WHERE kind='intent' AND state='running';
CREATE TABLE IF NOT EXISTS graph_edges (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  src_id INTEGER NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
  dst_id INTEGER NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
  rel TEXT NOT NULL CHECK (rel IN ('spawns','derived_from','yields','proves','covers')),
  actor TEXT NOT NULL,
  provenance TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (src_id <> dst_id),
  PRIMARY KEY (task_id,src_id,rel,dst_id)
);
CREATE INDEX IF NOT EXISTS idx_graph_edges_task_dst ON graph_edges(task_id,dst_id,rel,src_id);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  summary TEXT NOT NULL,
  actor TEXT NOT NULL,
  provenance TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_task ON activity(task_id,id);
CREATE TABLE IF NOT EXISTS assets (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('company','root_domain','subdomain','ip','service','app','endpoint')),
  value TEXT NOT NULL,
  label TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  actor TEXT NOT NULL,
  provenance TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(kind,value)
);
CREATE TABLE IF NOT EXISTS asset_edges (
  src_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  dst_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  rel TEXT NOT NULL CHECK (rel IN ('contains','resolves_to','related_to')),
  actor TEXT NOT NULL,
  provenance TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (src_id <> dst_id),
  PRIMARY KEY(src_id,dst_id,rel)
);
CREATE TABLE IF NOT EXISTS task_assets (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  in_scope INTEGER NOT NULL CHECK (in_scope IN (0,1)),
  tested INTEGER NOT NULL CHECK (tested IN (0,1)),
  actor TEXT NOT NULL,
  provenance TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(task_id,asset_id)
);
CREATE TABLE IF NOT EXISTS node_anchors (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  node_id INTEGER NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
  asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  actor TEXT NOT NULL,
  provenance TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(node_id,asset_id)
);
CREATE INDEX IF NOT EXISTS idx_node_anchors_task_node ON node_anchors(task_id,node_id,asset_id);
CREATE TABLE IF NOT EXISTS provider_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  secret_blob TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS knowledge_entries (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('mechanism','negative','workflow','tooling')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  applicability TEXT NOT NULL,
  falsifier TEXT NOT NULL,
  tags TEXT NOT NULL,
  evidence_level TEXT NOT NULL CHECK (evidence_level IN ('hypothesis','source_supported','lab_observed','production_observed')),
  source_ref TEXT NOT NULL,
  source_sha256 TEXT,
  source_task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','superseded')),
  fingerprint TEXT NOT NULL UNIQUE,
  version INTEGER NOT NULL DEFAULT 1,
  actor TEXT NOT NULL,
  provenance TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(title,summary,applicability,tags);
CREATE TRIGGER IF NOT EXISTS knowledge_entries_ai AFTER INSERT ON knowledge_entries BEGIN
  INSERT INTO knowledge_fts(rowid,title,summary,applicability,tags)
    VALUES(new.id,new.title,new.summary,new.applicability,new.tags);
END;
CREATE TRIGGER IF NOT EXISTS knowledge_entries_au AFTER UPDATE ON knowledge_entries BEGIN
  DELETE FROM knowledge_fts WHERE rowid=old.id;
  INSERT INTO knowledge_fts(rowid,title,summary,applicability,tags)
    VALUES(new.id,new.title,new.summary,new.applicability,new.tags);
END;
CREATE TRIGGER IF NOT EXISTS knowledge_entries_ad AFTER DELETE ON knowledge_entries BEGIN
  DELETE FROM knowledge_fts WHERE rowid=old.id;
END;
CREATE TABLE IF NOT EXISTS campaigns (
  task_id INTEGER PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('running','paused','review','needs_input','error','interrupted')),
  scope_summary TEXT NOT NULL,
  planner_prompt TEXT NOT NULL,
  workspace_dir TEXT NOT NULL,
  planner_effort TEXT,
  worker_effort TEXT,
  hypothesis_renewals INTEGER NOT NULL DEFAULT 0,
  renewal_graph_revision TEXT,
  next_planner_at_ms INTEGER,
  format_retries INTEGER NOT NULL DEFAULT 0,
  planner_backlog_json TEXT NOT NULL DEFAULT '[]',
  last_message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS campaign_jobs (
  job_id TEXT PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('planner','worker')),
  intent_id INTEGER,
  task_version INTEGER,
  usage_json TEXT,
  prompt_chars INTEGER,
  handled INTEGER NOT NULL DEFAULT 0 CHECK (handled IN (0,1)),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campaign_jobs_task ON campaign_jobs(task_id,handled,created_at);
`;

type Row = Record<string, unknown>;
function asRow(value: unknown): Row { return value as Row; }
function knowledgeRow(value: unknown): Row {
  const row = asRow(value);
  return { ...row, tags: String(row.tags).split(' ').filter(Boolean),
    source_task_id: row.source_task_id == null ? null : String(row.source_task_id) };
}
const knowledgeStopWords = new Set(['about','after','also','and','are','can','check','code',
  'does','each','first','for','from','into','its','local','not','only','our','out','path',
  'planner','protected','research','review','scope','source','task','test','that','the',
  'their','then','this','through','under','use','using','what','when','where','which','with',
  'worker','workers']);
function knowledgeQuery(value: string): string {
  const words = [...new Set((value.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])
    .filter(word => !knowledgeStopWords.has(word)))].slice(0, 32);
  return words.map(word => `"${word}"`).join(' OR ');
}

function boundedPlannerBacklog(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const items: string[] = [];
  let chars = 0;
  for (const raw of value.slice(0, 12)) {
    if (typeof raw !== 'string') continue;
    let idea: string;
    try { idea = validateText(raw, 'planner backlog idea', 300); }
    catch { continue; }
    if (chars + idea.length > 1800) break;
    items.push(idea);
    chars += idea.length;
  }
  return items;
}

export class GraphStore {
  private db: DatabaseSync;
  constructor(path: string) {
    if (path !== ':memory:' && !isAbsolute(path)) throw new Error('state database path must be absolute');
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path, { timeout: 5000 });
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;');
    this.db.exec(schema);
    const assetColumns = this.db.prepare('PRAGMA table_info(assets)').all();
    if (!assetColumns.some(column => column.name === 'metadata_json')) {
      this.db.exec("ALTER TABLE assets ADD COLUMN metadata_json TEXT NOT NULL DEFAULT '{}'");
    }
    const taskColumns = this.db.prepare('PRAGMA table_info(tasks)').all();
    if (!taskColumns.some(column => column.name === 'planner_model')) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN planner_model TEXT NOT NULL DEFAULT 'inherit'");
    }
    if (!taskColumns.some(column => column.name === 'worker_model')) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN worker_model TEXT NOT NULL DEFAULT 'inherit'");
    }
    if (!taskColumns.some(column => column.name === 'max_parallel_workers')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN max_parallel_workers INTEGER NOT NULL DEFAULT 3 CHECK (max_parallel_workers > 0)');
    }
    if (!taskColumns.some(column => column.name === 'context_mode')) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN context_mode TEXT NOT NULL DEFAULT 'balanced' CHECK (context_mode IN ('lean','balanced','detailed'))");
    }
    if (!taskColumns.some(column => column.name === 'planner_access_program')) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN planner_access_program TEXT NOT NULL DEFAULT 'standard' CHECK (planner_access_program IN ('standard','daybreakBlue'))");
    }
    if (!taskColumns.some(column => column.name === 'worker_access_program')) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN worker_access_program TEXT NOT NULL DEFAULT 'standard' CHECK (worker_access_program IN ('standard','daybreakBlue'))");
    }
    const nodeColumns = this.db.prepare('PRAGMA table_info(graph_nodes)').all();
    if (!nodeColumns.some(column => column.name === 'worker_model')) {
      this.db.exec('ALTER TABLE graph_nodes ADD COLUMN worker_model TEXT');
    }
    if (!nodeColumns.some(column => column.name === 'worker_access_program_override')) {
      this.db.exec("ALTER TABLE graph_nodes ADD COLUMN worker_access_program_override TEXT CHECK (worker_access_program_override IS NULL OR worker_access_program_override IN ('standard','daybreakBlue'))");
    }
    const campaignJobColumns = this.db.prepare('PRAGMA table_info(campaign_jobs)').all();
    if (!campaignJobColumns.some(column => column.name === 'task_version')) {
      this.db.exec('ALTER TABLE campaign_jobs ADD COLUMN task_version INTEGER');
    }
    if (!campaignJobColumns.some(column => column.name === 'usage_json')) {
      this.db.exec('ALTER TABLE campaign_jobs ADD COLUMN usage_json TEXT');
    }
    if (!campaignJobColumns.some(column => column.name === 'prompt_chars')) {
      this.db.exec('ALTER TABLE campaign_jobs ADD COLUMN prompt_chars INTEGER');
    }
    const campaignColumns = this.db.prepare('PRAGMA table_info(campaigns)').all();
    if (!campaignColumns.some(column => column.name === 'hypothesis_renewals')) {
      this.db.exec('ALTER TABLE campaigns ADD COLUMN hypothesis_renewals INTEGER NOT NULL DEFAULT 0');
    }
    if (!campaignColumns.some(column => column.name === 'format_retries')) {
      this.db.exec('ALTER TABLE campaigns ADD COLUMN format_retries INTEGER NOT NULL DEFAULT 0');
    }
    if (!campaignColumns.some(column => column.name === 'planner_backlog_json')) {
      this.db.exec("ALTER TABLE campaigns ADD COLUMN planner_backlog_json TEXT NOT NULL DEFAULT '[]'");
    }
    if (!campaignColumns.some(column => column.name === 'renewal_graph_revision')) {
      this.db.exec('ALTER TABLE campaigns ADD COLUMN renewal_graph_revision TEXT');
    }
    if (!campaignColumns.some(column => column.name === 'next_planner_at_ms')) {
      this.db.exec('ALTER TABLE campaigns ADD COLUMN next_planner_at_ms INTEGER');
    }
  }
  close(): void { this.db.close(); }
  repairWorkerMemoryCapsules(): number {
    return this.tx(() => {
      const rows = this.db.prepare("SELECT id,task_id,payload FROM graph_nodes WHERE kind='hint' AND origin='worker'")
        .all().map(asRow);
      let repaired = 0;
      for (const row of rows) {
        let payload: Record<string, unknown>;
        try { payload = JSON.parse(String(row.payload)) as Record<string, unknown>; }
        catch { continue; }
        if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
            typeof payload.report !== 'string') continue;
        const parsed = workerMemory(payload.report);
        const outcome = String(payload.memory_outcome ?? '');
        const limit = String(payload.memory_limit ?? '');
        const reopen = String(payload.memory_reopen ?? '');
        const malformed = [outcome, limit, reopen].some(value => /^\*\*Memory (?:outcome|limit|reopen)/i.test(value));
        if (!malformed && (limit || !parsed.limit) && (reopen || !parsed.reopen)) continue;
        let updated: string;
        try { updated = checkedPayload({ ...payload, memory_outcome: parsed.outcome || outcome,
          memory_limit: parsed.limit || limit, memory_reopen: parsed.reopen || reopen }); }
        catch { continue; }
        this.db.prepare('UPDATE graph_nodes SET payload=?,version=version+1,updated_at=? WHERE id=?')
          .run(updated, this.now(), Number(row.id));
        this.activity(Number(row.task_id), 'worker_memory_repaired', `Recovered worker capsule in hint ${row.id}`,
          { actor: 'BreakMyDay migration', provenance: 'stored worker report' });
        repaired++;
      }
      return repaired;
    });
  }
  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  private now(): string { return new Date().toISOString(); }
  private attribution(meta: Attribution): Attribution {
    return {
      actor: validateText(meta.actor, 'actor', 120),
      provenance: validateText(meta.provenance, 'provenance', 512),
    };
  }
  private requireTask(taskId: string | number): Row {
    const row = this.db.prepare('SELECT * FROM tasks WHERE id=?').get(positiveId(taskId, 'task_id'));
    if (!row) throw new Error('task not found');
    return asRow(row);
  }
  private activity(taskId: number, kind: string, summary: string, meta: Attribution): void {
    this.db.prepare('INSERT INTO activity(task_id,kind,summary,actor,provenance,created_at) VALUES(?,?,?,?,?,?)')
      .run(taskId, kind, summary, meta.actor, meta.provenance, this.now());
  }
  getCampaign(taskIdInput: string | number): Row | null {
    const taskId = positiveId(taskIdInput, 'task_id');
    this.requireTask(taskId);
    const row = this.db.prepare('SELECT * FROM campaigns WHERE task_id=?').get(taskId);
    return row ? { ...asRow(row), task_id: String(taskId) } : null;
  }
  graphRevision(taskIdInput: string | number): string {
    const taskId = positiveId(taskIdInput, 'task_id');
    this.requireTask(taskId);
    const row = asRow(this.db.prepare(`SELECT COALESCE(MAX(id),0) AS last_id,
      COALESCE(SUM(version),0) AS version_sum FROM graph_nodes WHERE task_id=?`).get(taskId));
    return `${String(row.last_id)}:${String(row.version_sum)}`;
  }
  plannerBacklog(taskIdInput: string | number): string[] {
    const campaign = this.getCampaign(taskIdInput);
    if (!campaign) return [];
    try { return boundedPlannerBacklog(JSON.parse(String(campaign.planner_backlog_json ?? '[]'))); }
    catch { return []; }
  }
  setCampaignBacklog(taskIdInput: string | number, ideas: string[]): string[] {
    const taskId = positiveId(taskIdInput, 'task_id');
    const backlog = boundedPlannerBacklog(ideas);
    return this.tx(() => {
      if (!this.getCampaign(taskId)) throw new Error('campaign not found');
      this.db.prepare('UPDATE campaigns SET planner_backlog_json=?,updated_at=? WHERE task_id=?')
        .run(JSON.stringify(backlog), this.now(), taskId);
      this.activity(taskId, 'campaign_backlog_updated', `${backlog.length} deferred planner ideas retained`,
        { actor: 'BreakMyDay campaign', provenance: 'validated planner packet' });
      return backlog;
    });
  }
  listRunningCampaigns(): Row[] {
    return this.db.prepare("SELECT * FROM campaigns WHERE status='running' ORDER BY task_id")
      .all().map(row => ({ ...row, task_id: String(row.task_id) }));
  }
  listNonrunningCampaignsWithJobs(): Row[] {
    return this.db.prepare(`SELECT c.* FROM campaigns c WHERE c.status<>'running'
      AND EXISTS (SELECT 1 FROM campaign_jobs j WHERE j.task_id=c.task_id AND j.handled=0)
      ORDER BY c.task_id`).all().map(row => ({ ...row, task_id: String(row.task_id) }));
  }
  saveCampaign(input: { task_id: string; scope_summary: string; planner_prompt: string;
    workspace_dir: string; planner_effort?: string; worker_effort?: string }): Row {
    const taskId = positiveId(input.task_id, 'task_id');
    const scope = validateText(input.scope_summary, 'campaign scope', 2000);
    if (scope.length < 20) throw new Error('campaign scope needs at least 20 characters');
    const prompt = validateText(input.planner_prompt, 'campaign planner instruction', 4000);
    const workspace = validateText(input.workspace_dir, 'campaign workspace', 1024);
    for (const effort of [input.planner_effort, input.worker_effort]) {
      if (effort !== undefined && !['low','medium','high','xhigh','max','ultra'].includes(effort)) {
        throw new Error('invalid campaign reasoning effort');
      }
    }
    return this.tx(() => {
      const task = this.requireTask(taskId);
      if (task.status !== 'open') throw new Error('task must be open before campaign starts');
      const now = this.now();
      this.db.prepare(`INSERT INTO campaigns(task_id,status,scope_summary,planner_prompt,workspace_dir,
        planner_effort,worker_effort,hypothesis_renewals,format_retries,last_message,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(task_id) DO UPDATE SET status='running',scope_summary=excluded.scope_summary,
        planner_prompt=excluded.planner_prompt,workspace_dir=excluded.workspace_dir,
        planner_effort=excluded.planner_effort,worker_effort=excluded.worker_effort,
        hypothesis_renewals=0,renewal_graph_revision=NULL,next_planner_at_ms=NULL,format_retries=0,
        planner_backlog_json=CASE WHEN campaigns.scope_summary=excluded.scope_summary
          AND campaigns.planner_prompt=excluded.planner_prompt THEN campaigns.planner_backlog_json ELSE '[]' END,
        last_message=excluded.last_message,updated_at=excluded.updated_at`)
        .run(taskId, 'running', scope, prompt, workspace, input.planner_effort ?? null,
          input.worker_effort ?? null, 0, 0, 'Planner is managing the worker queue.', now, now);
      this.activity(taskId, 'campaign_started', 'Autonomous planner campaign started with Approve for me',
        { actor: 'BreakMyDay campaign', provenance: 'explicit campaign start' });
      return this.getCampaign(taskId)!;
    });
  }
  setCampaignState(taskIdInput: string | number, status: string, message: string): Row {
    const taskId = positiveId(taskIdInput, 'task_id');
    if (!['running','paused','review','needs_input','error','interrupted'].includes(status)) {
      throw new Error('invalid campaign status');
    }
    const safe = validateText(message, 'campaign message', 1200);
    return this.tx(() => {
      if (!this.getCampaign(taskId)) throw new Error('campaign not found');
      this.db.prepare('UPDATE campaigns SET status=?,last_message=?,updated_at=? WHERE task_id=?')
        .run(status, safe, this.now(), taskId);
      this.activity(taskId, `campaign_${status}`, safe,
        { actor: 'BreakMyDay campaign', provenance: 'persistent planner loop' });
      return this.getCampaign(taskId)!;
    });
  }
  setCampaignFormatRetries(taskIdInput: string | number, count: number): void {
    const taskId = positiveId(taskIdInput, 'task_id');
    if (!Number.isSafeInteger(count) || count < 0 || count > 3) throw new Error('invalid campaign retry count');
    this.db.prepare('UPDATE campaigns SET format_retries=?,updated_at=? WHERE task_id=?')
      .run(count, this.now(), taskId);
  }
  setCampaignHypothesisRenewals(taskIdInput: string | number, count: number): void {
    const taskId = positiveId(taskIdInput, 'task_id');
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('invalid hypothesis renewal count');
    this.db.prepare(`UPDATE campaigns SET hypothesis_renewals=?,
      renewal_graph_revision=CASE WHEN ?=0 THEN NULL ELSE renewal_graph_revision END,
      next_planner_at_ms=CASE WHEN ?=0 THEN NULL ELSE next_planner_at_ms END,
      updated_at=? WHERE task_id=?`).run(count, count, count, this.now(), taskId);
  }
  setCampaignRenewal(taskIdInput: string | number, count: number, revision: string,
    nextAt: number, message: string, waiting: boolean): Row {
    const taskId = positiveId(taskIdInput, 'task_id');
    if (!Number.isSafeInteger(count) || count < 1) throw new Error('invalid hypothesis renewal count');
    if (!/^\d+:\d+$/.test(revision)) throw new Error('invalid graph revision');
    if (!Number.isSafeInteger(nextAt) || nextAt < 1) throw new Error('invalid next planner time');
    const safe = validateText(message, 'campaign message', 1200);
    return this.tx(() => {
      if (!this.getCampaign(taskId)) throw new Error('campaign not found');
      this.db.prepare(`UPDATE campaigns SET status='running',hypothesis_renewals=?,
        renewal_graph_revision=?,next_planner_at_ms=?,last_message=?,updated_at=? WHERE task_id=?`)
        .run(count, revision, nextAt, safe, this.now(), taskId);
      this.activity(taskId, waiting ? 'campaign_waiting_for_evidence' : 'campaign_running',
        safe, { actor: 'BreakMyDay campaign', provenance: 'persistent planner loop' });
      return this.getCampaign(taskId)!;
    });
  }
  clearCampaignRenewalGate(taskIdInput: string | number, newEvidence: boolean): void {
    const taskId = positiveId(taskIdInput, 'task_id');
    this.db.prepare(`UPDATE campaigns SET next_planner_at_ms=NULL,
      hypothesis_renewals=CASE WHEN ? THEN 0 ELSE hypothesis_renewals END,
      renewal_graph_revision=CASE WHEN ? THEN NULL ELSE renewal_graph_revision END,
      updated_at=? WHERE task_id=?`).run(newEvidence ? 1 : 0, newEvidence ? 1 : 0, this.now(), taskId);
  }
  reconcileCampaignsAfterRestart(): void {
    const campaigns = this.db.prepare(`SELECT task_id,status,last_message,next_planner_at_ms,hypothesis_renewals FROM campaigns
      WHERE status='running' OR task_id IN (SELECT task_id FROM campaign_jobs WHERE handled=0)`)
      .all().map(asRow);
    for (const campaign of campaigns) {
      const taskId = Number(campaign.task_id);
      const pending = this.listCampaignJobs(taskId);
      for (const job of pending) this.markCampaignJobUnrecoverable(taskId, String(job.job_id),
        'daemon restart reconciliation');
      if (campaign.status === 'running' && !pending.length &&
          Number(campaign.next_planner_at_ms ?? 0) > 0) {
        // Old versions parked empty campaigns for an hour. Surface that stale
        // state as an input gate; only the new single short retry survives.
        if (Number(campaign.hypothesis_renewals ?? 0) >= 2) {
          this.clearCampaignRenewalGate(String(taskId), false);
          this.setCampaignState(String(taskId), 'needs_input',
            `Previous planner turns produced no worker assignment. Review the missing source or authorization: ${String(campaign.last_message ?? '').slice(0, 850)}`);
        }
        continue;
      }
      if (campaign.status === 'running') {
        this.setCampaignState(String(taskId), 'interrupted',
          `Daemon restarted; ${pending.length} unfinished job(s) could not be recovered. Inspect local artifacts before resuming.`);
      } else if (pending.length) {
        const notice = `Daemon restarted; ${pending.length} unfinished job(s) could not be recovered. Outcomes are unknown; inspect local artifacts. `;
        this.setCampaignState(String(taskId), String(campaign.status),
          notice + String(campaign.last_message ?? '').slice(0, 1200 - notice.length));
      }
    }
  }
  markCampaignJobUnrecoverable(taskIdInput: string | number, jobIdInput: string,
    provenance: string): boolean {
    const taskId = positiveId(taskIdInput, 'task_id');
    const jobId = validateText(jobIdInput, 'campaign job id', 128);
    const meta = { actor: 'BreakMyDay daemon', provenance: validateText(provenance, 'provenance', 512) };
    return this.tx(() => {
      const job = this.db.prepare('SELECT role,intent_id FROM campaign_jobs WHERE task_id=? AND job_id=? AND handled=0')
        .get(taskId, jobId) as Row | undefined;
      if (!job) return false;
      this.db.prepare('UPDATE campaign_jobs SET handled=1 WHERE job_id=? AND task_id=?')
        .run(jobId, taskId);
      if (job.role === 'worker' && job.intent_id != null) {
        const intent = this.db.prepare('SELECT id,kind,state FROM graph_nodes WHERE id=? AND task_id=?')
          .get(Number(job.intent_id), taskId) as Row | undefined;
        if (intent?.kind === 'intent' && intent.state === 'running') {
          this.db.prepare(`UPDATE graph_nodes SET state='stopped',version=version+1,
            actor=?,provenance=?,updated_at=? WHERE id=? AND task_id=?`)
            .run(meta.actor, meta.provenance, this.now(), Number(intent.id), taskId);
          this.activity(taskId, 'node_updated',
            `intent node ${String(intent.id)}: running -> stopped`, meta);
        }
      }
      this.activity(taskId, 'campaign_job_interrupted',
        `${String(job.role)} job ${jobId.slice(0, 100)} could not be recovered; outcome unknown`, meta);
      return true;
    });
  }
  invalidatePendingCampaignPlanners(taskIdInput: string | number,
    provenance = 'dispatch pause'): number {
    const taskId = positiveId(taskIdInput, 'task_id');
    const source = validateText(provenance, 'provenance', 512);
    return this.tx(() => {
      const changed = Number(this.db.prepare(`UPDATE campaign_jobs SET task_version=NULL
        WHERE task_id=? AND role='planner' AND handled=0 AND task_version IS NOT NULL`)
        .run(taskId).changes);
      if (changed) this.activity(taskId, 'campaign_planner_invalidated',
        `${changed} pending planner packet(s) invalidated; resume requires a fresh plan`,
        { actor: 'BreakMyDay campaign', provenance: source });
      return changed;
    });
  }
  trackCampaignJob(input: { task_id: string; job_id: string; role: 'planner' | 'worker';
    intent_id?: string; task_version?: number; prompt_chars?: number }): void {
    const taskId = positiveId(input.task_id, 'task_id');
    const jobId = validateText(input.job_id, 'campaign job id', 128);
    const intentId = input.intent_id ? positiveId(input.intent_id, 'intent_id') : null;
    if (input.prompt_chars !== undefined && (!Number.isSafeInteger(input.prompt_chars) || input.prompt_chars < 0)) {
      throw new Error('prompt_chars must be a nonnegative integer');
    }
    this.tx(() => {
      this.requireTask(taskId);
      this.db.prepare('INSERT OR IGNORE INTO campaign_jobs(job_id,task_id,role,intent_id,task_version,prompt_chars,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(jobId, taskId, input.role, intentId, input.task_version ?? null,
          input.prompt_chars ?? null, this.now());
    });
  }
  listCampaignJobs(taskIdInput: string | number, unhandledOnly = true): Row[] {
    const taskId = positiveId(taskIdInput, 'task_id');
    this.requireTask(taskId);
    return this.db.prepare(`SELECT * FROM campaign_jobs WHERE task_id=? ${unhandledOnly ? 'AND handled=0' : ''}
      ORDER BY created_at,job_id`).all(taskId).map(asRow);
  }
  markCampaignJobHandled(jobId: string): void {
    this.db.prepare('UPDATE campaign_jobs SET handled=1 WHERE job_id=?').run(jobId);
  }
  recordCampaignUsage(jobId: string, value: unknown): void {
    const usage = parseTokenUsage(value);
    if (!usage) return;
    this.db.prepare('UPDATE campaign_jobs SET usage_json=? WHERE job_id=?')
      .run(JSON.stringify(usage), validateText(jobId, 'campaign job id', 128));
  }
  campaignUsage(taskIdInput: string | number): Record<string, unknown> {
    const taskId = positiveId(taskIdInput, 'task_id');
    this.requireTask(taskId);
    const rows = this.db.prepare('SELECT role,usage_json,prompt_chars FROM campaign_jobs WHERE task_id=?').all(taskId).map(asRow);
    let planner: TokenUsage | null = null;
    let worker: TokenUsage | null = null;
    let measured = 0;
    let plannerPromptChars = 0;
    let workerPromptChars = 0;
    let promptMeasured = 0;
    for (const row of rows) {
      if (Number.isSafeInteger(row.prompt_chars) && Number(row.prompt_chars) >= 0) {
        promptMeasured++;
        if (row.role === 'planner') plannerPromptChars += Number(row.prompt_chars);
        else workerPromptChars += Number(row.prompt_chars);
      }
      if (typeof row.usage_json !== 'string') continue;
      let usage: TokenUsage | null = null;
      try { usage = parseTokenUsage(JSON.parse(row.usage_json)); } catch { /* legacy row */ }
      if (!usage) continue;
      measured++;
      if (row.role === 'planner') planner = addTokenUsage(planner, usage);
      else worker = addTokenUsage(worker, usage);
    }
    return { planner, worker, total: planner || worker
      ? addTokenUsage(planner, worker ?? { totalTokens: 0, inputTokens: 0,
        cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 0,
        reasoningOutputTokens: 0 }) : null,
      measured_jobs: measured, unmeasured_jobs: rows.length - measured,
      prompt_chars: { planner: plannerPromptChars, worker: workerPromptChars,
        total: plannerPromptChars + workerPromptChars, measured_jobs: promptMeasured } };
  }
  createTask(input: { name: string; description: string; goal: string; mode: TaskMode;
    planner_model?: string; worker_model?: string;
    planner_access_program?: OpenAIAccessProgram; worker_access_program?: OpenAIAccessProgram } & Attribution): Row {
    const name = validateText(input.name, 'name', 160);
    const description = validateText(input.description, 'description', 4000);
    const goal = validateText(input.goal, 'goal', 4000);
    const plannerModel = normalizeModelPreference(input.planner_model ?? 'inherit');
    const workerModel = normalizeModelPreference(input.worker_model ?? 'inherit');
    const plannerAccess = normalizeOpenAIAccessProgram(input.planner_access_program ?? 'standard');
    const workerAccess = normalizeOpenAIAccessProgram(input.worker_access_program ?? 'standard');
    const meta = this.attribution(input);
    const now = this.now();
    return this.tx(() => {
      for (const model of [plannerModel, workerModel]) {
        const external = parseExternalModelRef(model);
        if (external) this.getProviderProfile(external.profile_id);
      }
      const id = Number(this.db.prepare('INSERT INTO tasks(name,description,goal,mode,planner_model,worker_model,planner_access_program,worker_access_program,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .run(name, description, goal, input.mode, plannerModel, workerModel, plannerAccess, workerAccess, 'paused', now, now).lastInsertRowid);
      const beginId = Number(this.db.prepare('INSERT INTO graph_nodes(task_id,kind,payload,state,origin,actor,provenance,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(id, 'begin', checkedPayload({ description }), 'open', 'codex', meta.actor, meta.provenance, now, now).lastInsertRowid);
      const goalId = Number(this.db.prepare('INSERT INTO graph_nodes(task_id,kind,payload,state,origin,actor,provenance,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(id, 'goal', checkedPayload({ text: goal }), 'open', 'codex', meta.actor, meta.provenance, now, now).lastInsertRowid);
      this.db.prepare('INSERT INTO graph_edges(task_id,src_id,dst_id,rel,actor,provenance,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(id, beginId, goalId, 'spawns', meta.actor, meta.provenance, now);
      this.activity(id, 'task_created', `Created paused ${input.mode} task; planner ${plannerModel} (${plannerAccess}); workers ${workerModel} (${workerAccess})`, meta);
      return this.getTask(id);
    });
  }
  getTask(taskId: string | number): Row {
    const row = this.requireTask(taskId);
    return { ...row, id: String(row.id), name: safeStoredText(row.name),
      description: safeStoredText(row.description), goal: safeStoredText(row.goal),
      planner_model: safeStoredText(row.planner_model), worker_model: safeStoredText(row.worker_model),
      planner_access_program: row.planner_access_program,
      worker_access_program: row.worker_access_program,
      paused: row.status === 'paused' };
  }
  listTasks(limit = 50): Row[] {
    const rows = this.db.prepare('SELECT * FROM tasks ORDER BY id DESC LIMIT ?').all(Math.min(Math.max(limit, 1), 200));
    return rows.map(row => ({ ...row, id: String(row.id), name: safeStoredText(row.name),
      description: safeStoredText(row.description), goal: safeStoredText(row.goal),
      planner_model: safeStoredText(row.planner_model), worker_model: safeStoredText(row.worker_model),
      planner_access_program: row.planner_access_program,
      worker_access_program: row.worker_access_program,
      paused: row.status === 'paused' }));
  }
  dashboard(): { tasks: Row[] } {
    const counts = this.db.prepare(`SELECT task_id,
      SUM(CASE WHEN kind='intent' AND state='running' THEN 1 ELSE 0 END) AS running_intents,
      SUM(CASE WHEN kind='intent' AND state='open' THEN 1 ELSE 0 END) AS queued_intents,
      SUM(CASE WHEN kind='finding' AND state='confirmed' THEN 1 ELSE 0 END) AS confirmed_findings,
      MAX(updated_at) AS last_graph_at
      FROM graph_nodes GROUP BY task_id`).all().map(asRow);
    const byTask = new Map(counts.map(row => [String(row.task_id), row]));
    const activity = this.db.prepare('SELECT task_id, MAX(created_at) AS last_activity_at FROM activity GROUP BY task_id')
      .all().map(asRow);
    const activityByTask = new Map(activity.map(row => [String(row.task_id), row]));
    const checkpoints = this.db.prepare(`SELECT a.task_id,a.summary,a.created_at FROM activity a
      JOIN (SELECT task_id, MAX(id) AS last_id FROM activity WHERE kind='checkpoint' GROUP BY task_id) latest
      ON latest.last_id=a.id`).all().map(asRow);
    const checkpointByTask = new Map(checkpoints.map(row => [String(row.task_id), row]));
    const activeIntentRows = this.db.prepare(`SELECT id,state,payload FROM graph_nodes
      WHERE task_id=? AND kind='intent' AND state IN ('running','open')
      ORDER BY CASE state WHEN 'running' THEN 0 ELSE 1 END, updated_at DESC LIMIT 64`);
    const tasks: Row[] = this.listTasks(200).map(task => {
      const count = byTask.get(String(task.id));
      const activeIntents = activeIntentRows.all(String(task.id)).map(asRow).map(row => {
        let summary = 'Untitled assignment';
        try {
          const payload = JSON.parse(String(row.payload)) as Record<string, unknown>;
          summary = safeStoredText(payload.summary ?? payload.title ?? summary).slice(0, 180);
        } catch { /* Keep a neutral label for older payloads. */ }
        return { id: String(row.id), state: String(row.state), summary };
      });
      const lastActivity = activityByTask.get(String(task.id));
      const checkpoint = checkpointByTask.get(String(task.id));
      return { ...task,
        running_intents: Number(count?.running_intents ?? 0),
        queued_intents: Number(count?.queued_intents ?? 0),
        confirmed_findings: Number(count?.confirmed_findings ?? 0),
        active_intents: activeIntents,
        checkpoint_summary: checkpoint ? safeStoredText(checkpoint.summary).slice(0, 600) : null,
        checkpoint_at: checkpoint ? String(checkpoint.created_at) : null,
        last_activity_at: [task.updated_at, count?.last_graph_at, lastActivity?.last_activity_at]
          .map(value => String(value ?? '')).sort().at(-1) };
    });
    tasks.sort((a, b) => {
      const rank = (status: unknown) => status === 'open' ? 0 : status === 'paused' ? 1 : 2;
      return rank(a.status) - rank(b.status)
        || String(b.last_activity_at).localeCompare(String(a.last_activity_at))
        || Number(b.id) - Number(a.id);
    });
    return { tasks };
  }
  listProviderProfiles(): Row[] {
    return this.db.prepare('SELECT id,name,base_url,model,secret_blob IS NOT NULL AS has_api_key,version,created_at,updated_at FROM provider_profiles ORDER BY name,id LIMIT 100')
      .all().map(asRow).map(row => ({ ...row, has_api_key: row.has_api_key === 1 }));
  }
  getProviderProfile(profileId: string): Row {
    if (!/^[a-z][a-z0-9_-]{0,31}$/.test(profileId)) throw new Error('invalid provider profile ID');
    const row = this.db.prepare('SELECT id,name,base_url,model,secret_blob IS NOT NULL AS has_api_key,version,created_at,updated_at FROM provider_profiles WHERE id=?').get(profileId);
    if (!row) throw new Error('provider profile not found');
    return { ...asRow(row), has_api_key: row.has_api_key === 1 };
  }
  getProviderSecretBlob(profileId: string): string | null {
    this.getProviderProfile(profileId);
    const row = asRow(this.db.prepare('SELECT secret_blob FROM provider_profiles WHERE id=?').get(profileId));
    return row.secret_blob == null ? null : String(row.secret_blob);
  }
  upsertProviderProfile(input: { id: string; name: string; base_url: string; model: string;
    secret_blob?: string; expected_version?: number }): Row {
    if (!/^[a-z][a-z0-9_-]{0,31}$/.test(input.id)) throw new Error('invalid provider profile ID');
    const name = validateText(input.name, 'provider name', 80);
    const model = validateText(input.model, 'provider model', 120);
    if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(model)) throw new Error('invalid provider model ID');
    const baseUrl = validateProviderBaseUrl(input.base_url);
    if (input.secret_blob !== undefined && !/^dpapi:[A-Za-z0-9+/]+={0,2}$/.test(input.secret_blob)) throw new Error('invalid encrypted key');
    return this.tx(() => {
      const existing = this.db.prepare('SELECT version,base_url,secret_blob FROM provider_profiles WHERE id=?').get(input.id);
      if (existing) {
        if (input.expected_version !== existing.version) throw new Error('provider profile version conflict');
        const secret = input.secret_blob !== undefined ? input.secret_blob
          : existing.base_url !== baseUrl ? null : existing.secret_blob;
        this.db.prepare('UPDATE provider_profiles SET name=?,base_url=?,model=?,secret_blob=?,version=version+1,updated_at=? WHERE id=?')
          .run(name, baseUrl, model, secret, this.now(), input.id);
        const prefix = `api:${input.id}/`;
        const now = this.now();
        this.db.prepare('UPDATE tasks SET version=version+1,updated_at=? WHERE substr(planner_model,1,?)=? OR substr(worker_model,1,?)=? OR id IN (SELECT task_id FROM graph_nodes WHERE worker_model IS NOT NULL AND substr(worker_model,1,?)=?)')
          .run(now, prefix.length, prefix, prefix.length, prefix, prefix.length, prefix);
        this.db.prepare('UPDATE graph_nodes SET version=version+1,updated_at=? WHERE worker_model IS NOT NULL AND substr(worker_model,1,?)=?')
          .run(now, prefix.length, prefix);
      } else {
        if (input.expected_version !== undefined) throw new Error('provider profile does not exist');
        const now = this.now();
        this.db.prepare('INSERT INTO provider_profiles(id,name,base_url,model,secret_blob,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
          .run(input.id, name, baseUrl, model, input.secret_blob ?? null, now, now);
      }
      return this.getProviderProfile(input.id);
    });
  }
  deleteProviderProfile(profileId: string, expectedVersion: number): Row {
    return this.tx(() => {
      const profile = this.getProviderProfile(profileId);
      if (profile.version !== expectedVersion) throw new Error('provider profile version conflict');
      const prefix = `api:${profileId}/`;
      const referenced = this.db.prepare('SELECT 1 FROM tasks WHERE substr(planner_model,1,?)=? OR substr(worker_model,1,?)=? LIMIT 1')
        .get(prefix.length, prefix, prefix.length, prefix)
        || this.db.prepare('SELECT 1 FROM graph_nodes WHERE worker_model IS NOT NULL AND substr(worker_model,1,?)=? LIMIT 1')
          .get(prefix.length, prefix);
      if (referenced) throw new Error('provider profile is used by a task or intent');
      this.db.prepare('DELETE FROM provider_profiles WHERE id=?').run(profileId);
      return { id: profileId, deleted: true };
    });
  }
  setTaskStatus(input: { task_id: string; status: TaskStatus; reason: string; expected_version: number } & Attribution): Row {
    const taskId = positiveId(input.task_id, 'task_id');
    const reason = validateText(input.reason, 'reason', 1000);
    const meta = this.attribution(input);
    return this.tx(() => {
      const task = this.requireTask(taskId);
      if (task.version !== input.expected_version) throw new Error('task version conflict');
      if (task.status === 'done' || task.status === 'failed') throw new Error('terminal task cannot be reopened');
      this.db.prepare('UPDATE tasks SET status=?,version=version+1,updated_at=? WHERE id=?')
        .run(input.status, this.now(), taskId);
      this.activity(taskId, 'task_status', `${String(task.status)} -> ${input.status}: ${reason}`, meta);
      return this.getTask(taskId);
    });
  }
  setTaskModels(input: { task_id: string; planner_model?: string; worker_model?: string;
    planner_access_program?: OpenAIAccessProgram; worker_access_program?: OpenAIAccessProgram;
    expected_version: number } & Attribution): Row {
    const taskId = positiveId(input.task_id, 'task_id');
    if (input.planner_model === undefined && input.worker_model === undefined &&
        input.planner_access_program === undefined && input.worker_access_program === undefined) {
      throw new Error('no model or access-program change supplied');
    }
    const plannerModel = input.planner_model === undefined ? undefined : normalizeModelPreference(input.planner_model);
    const workerModel = input.worker_model === undefined ? undefined : normalizeModelPreference(input.worker_model);
    const plannerAccess = input.planner_access_program === undefined ? undefined : normalizeOpenAIAccessProgram(input.planner_access_program);
    const workerAccess = input.worker_access_program === undefined ? undefined : normalizeOpenAIAccessProgram(input.worker_access_program);
    const meta = this.attribution(input);
    return this.tx(() => {
      const task = this.requireTask(taskId);
      if (task.version !== input.expected_version) throw new Error('task version conflict');
      if (task.status === 'done' || task.status === 'failed') throw new Error('terminal task model settings cannot be changed');
      const nextPlanner = plannerModel ?? String(task.planner_model);
      const nextWorker = workerModel ?? String(task.worker_model);
      const nextPlannerAccess = plannerAccess ?? String(task.planner_access_program);
      const nextWorkerAccess = workerAccess ?? String(task.worker_access_program);
      for (const model of [nextPlanner, nextWorker]) {
        const external = parseExternalModelRef(model);
        if (external) this.getProviderProfile(external.profile_id);
      }
      this.db.prepare('UPDATE tasks SET planner_model=?,worker_model=?,planner_access_program=?,worker_access_program=?,version=version+1,updated_at=? WHERE id=?')
        .run(nextPlanner, nextWorker, nextPlannerAccess, nextWorkerAccess, this.now(), taskId);
      this.activity(taskId, 'models_changed', `Requested planner ${nextPlanner} (${nextPlannerAccess}); workers ${nextWorker} (${nextWorkerAccess})`, meta);
      return this.getTask(taskId);
    });
  }
  setTaskParallelism(input: { task_id: string; max_parallel_workers: number;
    expected_version: number } & Attribution): Row {
    const taskId = positiveId(input.task_id, 'task_id');
    if (!Number.isSafeInteger(input.max_parallel_workers) || input.max_parallel_workers < 1) {
      throw new Error('max_parallel_workers must be a positive integer');
    }
    const meta = this.attribution(input);
    return this.tx(() => {
      const task = this.requireTask(taskId);
      if (task.version !== input.expected_version) throw new Error('task version conflict');
      if (task.status === 'done' || task.status === 'failed') throw new Error('terminal task parallelism cannot be changed');
      this.db.prepare('UPDATE tasks SET max_parallel_workers=?,version=version+1,updated_at=? WHERE id=?')
        .run(input.max_parallel_workers, this.now(), taskId);
      this.activity(taskId, 'parallelism_changed', `Worker limit set to ${input.max_parallel_workers}`, meta);
      return this.getTask(taskId);
    });
  }
  setTaskContextMode(input: { task_id: string; context_mode: ContextMode;
    expected_version: number } & Attribution): Row {
    const taskId = positiveId(input.task_id, 'task_id');
    const mode = contextMode(input.context_mode);
    const meta = this.attribution(input);
    return this.tx(() => {
      const task = this.requireTask(taskId);
      if (task.version !== input.expected_version) throw new Error('task version conflict');
      if (task.status === 'done' || task.status === 'failed') throw new Error('terminal task context mode cannot be changed');
      if (this.getCampaign(String(taskId))?.status === 'running') {
        throw new Error('pause campaign dispatch before changing its context mode');
      }
      this.db.prepare('UPDATE tasks SET context_mode=?,version=version+1,updated_at=? WHERE id=?')
        .run(mode, this.now(), taskId);
      this.activity(taskId, 'context_mode_changed', `Context mode set to ${mode}`, meta);
      return this.getTask(taskId);
    });
  }
  addNode(input: { task_id: string; kind: NodeKind; state: string; payload: Record<string, unknown>; priority?: number; origin?: string } & Attribution): Row {
    const taskId = positiveId(input.task_id, 'task_id');
    validState(input.kind, input.state);
    const payload = checkedPayload(input.payload);
    const meta = this.attribution(input);
    const origin = validateText(input.origin ?? 'codex', 'origin', 120);
    const priority = input.priority ?? 0;
    if (!Number.isInteger(priority) || priority < -100 || priority > 100) throw new Error('priority must be -100 to 100');
    return this.tx(() => {
      this.requireTask(taskId);
      const now = this.now();
      const id = Number(this.db.prepare('INSERT INTO graph_nodes(task_id,kind,payload,priority,state,origin,actor,provenance,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(taskId, input.kind, payload, priority, input.state, origin, meta.actor, meta.provenance, now, now).lastInsertRowid);
      this.activity(taskId, 'node_added', `${input.kind} node ${id} (${input.state})`, meta);
      return this.getNode(taskId, id);
    });
  }
  addPlannerIntents(input: { task_id: string; goal_id: string;
    intents: Array<{ payload: Record<string, unknown>; parent_node_ids: string[] }> } & Attribution): Row[] {
    const taskId = positiveId(input.task_id, 'task_id');
    const goalId = positiveId(input.goal_id, 'goal_id');
    if (!input.intents.length) throw new Error('planner packet has no intents');
    const intents = input.intents.map(intent => ({
      payload: checkedPayload(intent.payload),
      parents: intent.parent_node_ids.map(id => positiveId(id, 'parent_node_id')),
    }));
    const meta = this.attribution(input);
    return this.tx(() => {
      this.requireTask(taskId);
      const goal = this.getNode(taskId, goalId);
      if (goal.kind !== 'goal' || goal.state !== 'open') throw new Error('task has no open goal node');
      const hasPriorFact = Number(asRow(this.db.prepare("SELECT COUNT(*) AS n FROM graph_nodes WHERE task_id=? AND kind='fact' AND state!='origin'").get(taskId)).n) > 0;
      const validated = intents.map(intent => {
        if (!intent.parents.length || intent.parents.length > 4 ||
            new Set(intent.parents).size !== intent.parents.length) {
          throw new Error('planner intent needs one to four distinct existing parents');
        }
        const parents = intent.parents.map(id => this.getNode(taskId, id));
        if (parents.some(parent => !['goal', 'intent', 'fact', 'hint'].includes(String(parent.kind)))) {
          throw new Error('planner intent parent must be a goal, intent, fact, or hint');
        }
        if (hasPriorFact && parents.every(parent => parent.kind === 'goal')) {
          throw new Error('follow-up intent must cite a prior fact, intent, or hint');
        }
        return { ...intent, parents };
      });
      return validated.map(intent => {
        const now = this.now();
        const nodeId = Number(this.db.prepare('INSERT INTO graph_nodes(task_id,kind,payload,priority,state,origin,actor,provenance,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
          .run(taskId, 'intent', intent.payload, 0, 'open', 'planner', meta.actor, meta.provenance, now, now).lastInsertRowid);
        this.activity(taskId, 'node_added', `intent node ${nodeId} (open)`, meta);
        for (const parent of intent.parents) {
          this.db.prepare('INSERT INTO graph_edges(task_id,src_id,dst_id,rel,actor,provenance,created_at) VALUES(?,?,?,?,?,?,?)')
            .run(taskId, Number(parent.id), nodeId, 'spawns', meta.actor, meta.provenance, now);
          this.activity(taskId, 'edge_added', `${parent.id} -spawns-> ${nodeId}`, meta);
        }
        return this.getNode(taskId, nodeId);
      });
    });
  }
  getNode(taskId: string | number, nodeId: string | number): Row {
    const row = this.db.prepare('SELECT * FROM graph_nodes WHERE task_id=? AND id=?').get(positiveId(taskId, 'task_id'), positiveId(nodeId, 'node_id'));
    if (!row) throw new Error('node not found in task');
    return { ...row, worker_model: row.worker_model == null ? null : safeStoredText(row.worker_model),
      worker_access_program_override: row.worker_access_program_override ?? null };
  }
  setIntentWorkerModel(input: { task_id: string; intent_id: string; model?: string;
    access_program_override?: OpenAIAccessProgram | null;
    expected_version: number } & Attribution): Row {
    const taskId = positiveId(input.task_id, 'task_id');
    const nodeId = positiveId(input.intent_id, 'intent_id');
    if (input.model === undefined && input.access_program_override === undefined) {
      throw new Error('no intent model or access-program change supplied');
    }
    const model = input.model === undefined ? undefined : normalizeModelPreference(input.model);
    const accessOverride = input.access_program_override == null ? input.access_program_override
      : normalizeOpenAIAccessProgram(input.access_program_override);
    const meta = this.attribution(input);
    return this.tx(() => {
      const node = this.getNode(taskId, nodeId);
      if (node.kind !== 'intent') throw new Error('worker model override requires an intent node');
      if (node.version !== input.expected_version) throw new Error('node version conflict');
      const override = model === undefined ? node.worker_model as string | null : model === 'inherit' ? null : model;
      const nextAccessOverride = accessOverride === undefined
        ? node.worker_access_program_override as OpenAIAccessProgram | null : accessOverride;
      if (override) {
        const external = parseExternalModelRef(override);
        if (external) this.getProviderProfile(external.profile_id);
      }
      this.db.prepare('UPDATE graph_nodes SET worker_model=?,worker_access_program_override=?,actor=?,provenance=?,version=version+1,updated_at=? WHERE id=? AND task_id=?')
        .run(override, nextAccessOverride, meta.actor, meta.provenance, this.now(), nodeId, taskId);
      this.db.prepare('UPDATE tasks SET version=version+1,updated_at=? WHERE id=?').run(this.now(), taskId);
      this.activity(taskId, 'intent_model_changed', `Intent ${nodeId} worker model ${override ?? 'task default'}; access ${nextAccessOverride ?? 'task default'}`, meta);
      return this.getNode(taskId, nodeId);
    });
  }
  updateNode(input: { task_id: string; node_id: string; expected_version: number; state?: string; payload?: Record<string, unknown>; priority?: number } & Attribution): Row {
    const taskId = positiveId(input.task_id, 'task_id');
    const nodeId = positiveId(input.node_id, 'node_id');
    const meta = this.attribution(input);
    if (input.state === undefined && input.payload === undefined && input.priority === undefined) throw new Error('no node change supplied');
    return this.tx(() => {
      const node = this.getNode(taskId, nodeId);
      if (node.version !== input.expected_version) throw new Error('node version conflict');
      const kind = node.kind as NodeKind;
      const state = input.state ?? String(node.state);
      validState(kind, state);
      const payload = input.payload === undefined ? String(node.payload) : checkedPayload(input.payload);
      const priority = input.priority ?? Number(node.priority);
      if (!Number.isInteger(priority) || priority < -100 || priority > 100) throw new Error('priority must be -100 to 100');
      this.db.prepare('UPDATE graph_nodes SET state=?,payload=?,priority=?,actor=?,provenance=?,version=version+1,updated_at=? WHERE id=? AND task_id=?')
        .run(state, payload, priority, meta.actor, meta.provenance, this.now(), nodeId, taskId);
      this.activity(taskId, 'node_updated', `${kind} node ${nodeId}: ${String(node.state)} -> ${state}`, meta);
      return this.getNode(taskId, nodeId);
    });
  }
  addEdge(input: { task_id: string; src: string; dst: string; rel: EdgeRel } & Attribution): Row {
    const taskId = positiveId(input.task_id, 'task_id');
    const src = positiveId(input.src, 'src');
    const dst = positiveId(input.dst, 'dst');
    if (src === dst) throw new Error('self edge is not allowed');
    const meta = this.attribution(input);
    return this.tx(() => {
      this.getNode(taskId, src); this.getNode(taskId, dst);
      const created = this.db.prepare('INSERT OR IGNORE INTO graph_edges(task_id,src_id,dst_id,rel,actor,provenance,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(taskId, src, dst, input.rel, meta.actor, meta.provenance, this.now()).changes > 0;
      if (created) this.activity(taskId, 'edge_added', `${src} -${input.rel}-> ${dst}`, meta);
      return { task_id: String(taskId), src: String(src), dst: String(dst), rel: input.rel, created };
    });
  }
  plannerAnchors(taskIdInput: string | number, limit = 160): Row {
    const taskId = positiveId(taskIdInput, 'task_id');
    this.requireTask(taskId);
    const count = Math.min(Math.max(limit, 1), 200);
    const totalNodes = Number(asRow(this.db.prepare("SELECT COUNT(*) AS n FROM graph_nodes WHERE task_id=? AND kind IN ('goal','intent','fact','hint')")
      .get(taskId)).n);
    const goal = this.db.prepare("SELECT id,kind AS type,payload,state FROM graph_nodes WHERE task_id=? AND kind='goal' ORDER BY id LIMIT 1")
      .get(taskId) as Row | undefined;
    const recent = this.db.prepare("SELECT id,kind AS type,payload,state FROM graph_nodes WHERE task_id=? AND kind IN ('intent','fact','hint') ORDER BY id DESC LIMIT ?")
      .all(taskId, count).reverse().map(asRow);
    const selected = [...(goal ? [asRow(goal)] : []), ...recent];
    const ids = selected.map(row => Number(row.id));
    const placeholders = ids.map(() => '?').join(',');
    const edgeRows = ids.length
      ? this.db.prepare(`SELECT src_id,dst_id,rel FROM graph_edges WHERE task_id=?
          AND src_id IN (${placeholders}) AND dst_id IN (${placeholders})
          ORDER BY src_id,dst_id LIMIT 2001`).all(taskId, ...ids, ...ids).map(asRow)
      : [];
    return { nodes: selected.map(row => ({
      id: String(row.id), type: String(row.type), state: String(row.state),
      payload: safeStoredPayload(row.payload),
    })), edges: edgeRows.slice(0, 2000).map(row => ({
      src: String(row.src_id), dst: String(row.dst_id), rel: String(row.rel),
    })), total_nodes: totalNodes, omitted_nodes: Math.max(0, totalNodes - selected.length),
      omitted_edges: Math.max(0, edgeRows.length - 2000) };
  }
  workerAnchors(taskIdInput: string | number, intentIdInput: string | number): Row {
    const taskId = positiveId(taskIdInput, 'task_id');
    const intentId = positiveId(intentIdInput, 'intent_id');
    const intent = this.getNode(taskId, intentId);
    if (intent.kind !== 'intent') throw new Error('worker context requires an intent');
    const parentEdges = this.db.prepare("SELECT src_id,dst_id,rel FROM graph_edges WHERE task_id=? AND dst_id=? AND rel='spawns' ORDER BY src_id LIMIT 4")
      .all(taskId, intentId).map(asRow);
    const parentIds = parentEdges.map(edge => Number(edge.src_id));
    const relatedEdges = parentIds.length ? this.db.prepare(`SELECT src_id,dst_id,rel FROM graph_edges WHERE task_id=?
      AND ((src_id IN (${parentIds.map(() => '?').join(',')}) AND rel IN ('yields','proves','derived_from'))
        OR (dst_id IN (${parentIds.map(() => '?').join(',')}) AND rel IN ('yields','derived_from')))
      ORDER BY created_at DESC LIMIT 12`).all(taskId, ...parentIds, ...parentIds).map(asRow) : [];
    const relatedIds = [...new Set(relatedEdges.flatMap(edge => [Number(edge.src_id), Number(edge.dst_id)]))]
      .filter(id => id !== intentId && !parentIds.includes(id)).slice(0, 12);
    const ids = [intentId, ...parentIds, ...relatedIds];
    const rows = this.db.prepare(`SELECT id,kind AS type,payload,state FROM graph_nodes WHERE task_id=?
      AND id IN (${ids.map(() => '?').join(',')})`).all(taskId, ...ids).map(asRow);
    const byId = new Map(rows.map(row => [Number(row.id), row]));
    return { nodes: ids.flatMap(id => {
      const row = byId.get(id);
      return row ? [{ id: String(id), type: String(row.type), state: String(row.state),
        payload: safeStoredPayload(row.payload) }] : [];
    }), edges: [...parentEdges, ...relatedEdges].map(edge => ({
      src: String(edge.src_id), dst: String(edge.dst_id), rel: String(edge.rel),
    })) };
  }
  explorationGraph(taskIdInput: string | number): Row {
    const task = this.getTask(taskIdInput);
    const taskId = positiveId(taskIdInput, 'task_id');
    const runningIntents = Number(asRow(this.db.prepare("SELECT COUNT(*) AS n FROM graph_nodes WHERE task_id=? AND kind='intent' AND state='running'").get(taskId)).n);
    const totalNodes = Number(asRow(this.db.prepare('SELECT COUNT(*) AS n FROM graph_nodes WHERE task_id=?').get(taskId)).n);
    const totalEdges = Number(asRow(this.db.prepare('SELECT COUNT(*) AS n FROM graph_edges WHERE task_id=?').get(taskId)).n);
    // Pin the root and show the newest nodes once a long campaign exceeds the
    // bounded snapshot. The old first-page query hid all future research.
    const pinned = totalNodes > 2000
      ? this.db.prepare("SELECT * FROM graph_nodes WHERE task_id=? AND kind IN ('begin','goal') ORDER BY id LIMIT 2")
        .all(taskId).map(asRow) : [];
    const recent = totalNodes > 2000
      ? this.db.prepare('SELECT * FROM graph_nodes WHERE task_id=? ORDER BY id DESC LIMIT ?')
        .all(taskId, 2000 - pinned.length).map(asRow)
      : this.db.prepare('SELECT * FROM graph_nodes WHERE task_id=? ORDER BY id LIMIT 2000')
        .all(taskId).map(asRow);
    const visibleRows = [...new Map([...pinned, ...recent].map(row => [Number(row.id), row])).values()]
      .sort((a, b) => Number(a.id) - Number(b.id));
    const pinnedIds = pinned.map(row => Number(row.id));
    const floor = totalNodes > 2000 ? Math.min(...recent.map(row => Number(row.id))) : 0;
    const visible = (column: string) => `(${column}>=?${pinnedIds.length
      ? ` OR ${column} IN (${pinnedIds.map(() => '?').join(',')})` : ''})`;
    const nodes = visibleRows.map(n => ({
      id: String(n.id), type: n.kind, payload: safeStoredPayload(n.payload), priority: n.priority, state: n.state,
      origin: n.origin, actor: n.actor, provenance: n.provenance, version: n.version, ts: n.created_at,
      worker_model_override: n.kind === 'intent' && n.worker_model != null ? safeStoredText(n.worker_model) : null,
      requested_worker_model: n.kind === 'intent' ? (n.worker_model == null ? task.worker_model : safeStoredText(n.worker_model)) : null,
      worker_access_program_override: n.kind === 'intent' ? n.worker_access_program_override ?? null : null,
      requested_worker_access_program: n.kind === 'intent'
        ? n.worker_access_program_override ?? task.worker_access_program : null,
    }));
    const rootEdges = totalNodes > 2000 && pinnedIds.length > 1
      ? this.db.prepare(`SELECT src_id,dst_id,rel FROM graph_edges WHERE task_id=?
          AND src_id IN (${pinnedIds.map(() => '?').join(',')})
          AND dst_id IN (${pinnedIds.map(() => '?').join(',')})`)
        .all(taskId, ...pinnedIds, ...pinnedIds) : [];
    const recentEdgeRows = totalNodes > 2000
      ? this.db.prepare(`SELECT src_id,dst_id,rel FROM graph_edges WHERE task_id=?
          AND ${visible('src_id')} AND ${visible('dst_id')}
          ORDER BY dst_id DESC LIMIT ?`).all(taskId, floor, ...pinnedIds, floor, ...pinnedIds,
          5000 - rootEdges.length)
      : this.db.prepare('SELECT src_id,dst_id,rel FROM graph_edges WHERE task_id=? ORDER BY dst_id DESC LIMIT 5000')
        .all(taskId);
    const edgeRows = [...new Map([...rootEdges, ...recentEdgeRows]
      .map(edge => [`${edge.src_id}:${edge.rel}:${edge.dst_id}`, edge])).values()];
    const edges = edgeRows.sort((a, b) => Number(a.src_id) - Number(b.src_id)
      || Number(a.dst_id) - Number(b.dst_id))
      .map(e => ({ src: String(e.src_id), dst: String(e.dst_id), rel: e.rel }));
    const anchorRows = totalNodes > 2000
      ? this.db.prepare(`SELECT node_id,asset_id FROM node_anchors WHERE task_id=? AND ${visible('node_id')}
          ORDER BY node_id DESC LIMIT 5000`).all(taskId, floor, ...pinnedIds)
      : this.db.prepare('SELECT node_id,asset_id FROM node_anchors WHERE task_id=? ORDER BY node_id DESC LIMIT 5000')
        .all(taskId);
    const anchors = anchorRows.sort((a, b) => Number(a.node_id) - Number(b.node_id)
      || Number(a.asset_id) - Number(b.asset_id))
      .map(a => ({ node_id: String(a.node_id), asset_id: String(a.asset_id) }));
    return { graph_kind: 'exploration', task_id: String(taskId), task_status: task.status,
      campaign_status: this.getCampaign(taskId)?.status ?? null,
      running_intents: runningIntents,
      paused: task.paused, task_version: task.version,
      planner_model: task.planner_model, worker_model: task.worker_model,
      max_parallel_workers: task.max_parallel_workers,
      context_mode: task.context_mode,
      planner_access_program: task.planner_access_program, worker_access_program: task.worker_access_program,
      model_availability: 'unverified',
      nodes, edges, anchors, total_nodes: totalNodes, total_edges: totalEdges,
      truncated: totalNodes > nodes.length || totalEdges > edges.length, source: 'local ARTEX Codex graph' };
  }
  appendActivity(input: { task_id: string; kind: string; summary: string } & Attribution): Row {
    const taskId = positiveId(input.task_id, 'task_id');
    const kind = validateText(input.kind, 'kind', 64);
    if (!/^[a-z][a-z0-9_]*$/.test(kind)) throw new Error('activity kind must be snake_case');
    const summary = validateText(input.summary, 'summary', 2000);
    const meta = this.attribution(input);
    return this.tx(() => {
      this.requireTask(taskId);
      const id = Number(this.db.prepare('INSERT INTO activity(task_id,kind,summary,actor,provenance,created_at) VALUES(?,?,?,?,?,?)')
        .run(taskId, kind, summary, meta.actor, meta.provenance, this.now()).lastInsertRowid);
      return asRow(this.db.prepare('SELECT * FROM activity WHERE id=?').get(id));
    });
  }
  listActivity(taskIdInput: string | number, limit = 100): Row[] {
    const taskId = positiveId(taskIdInput, 'task_id'); this.requireTask(taskId);
    return this.db.prepare('SELECT * FROM activity WHERE task_id=? ORDER BY id DESC LIMIT ?').all(taskId, Math.min(Math.max(limit, 1), 200))
      .map(row => ({ ...row, summary: safeStoredText(row.summary) }));
  }
  addKnowledge(input: KnowledgeInput & Attribution): Row {
    if (!['mechanism','negative','workflow','tooling'].includes(input.kind)) throw new Error('invalid knowledge kind');
    if (!['hypothesis','source_supported','lab_observed','production_observed'].includes(input.evidence_level)) {
      throw new Error('invalid knowledge evidence level');
    }
    const title = validateText(input.title, 'knowledge title', 160);
    const summary = validateText(input.summary, 'knowledge summary', 900);
    const applicability = validateText(input.applicability, 'knowledge applicability', 500);
    const falsifier = validateText(input.falsifier, 'knowledge falsifier', 500);
    const sourceRef = validateText(input.source_ref, 'knowledge source reference', 800);
    if (/(^|[\\/])(?:evidence|credentials|secrets)(?:[\\/]|$)/i.test(sourceRef)) {
      throw new Error('shared knowledge cannot point to raw evidence or credential directories');
    }
    if (!Array.isArray(input.tags) || input.tags.length < 1 || input.tags.length > 8) {
      throw new Error('knowledge needs 1-8 tags');
    }
    const tags = [...new Set(input.tags.map(tag => tag.toLowerCase().trim()))];
    if (tags.some(tag => !/^[a-z0-9][a-z0-9_-]{1,31}$/.test(tag))) throw new Error('invalid knowledge tag');
    const sha = input.source_sha256?.toLowerCase();
    if (sha && !/^[a-f0-9]{64}$/.test(sha)) throw new Error('invalid source SHA-256');
    const sourceTask = input.source_task_id ? positiveId(input.source_task_id, 'source_task_id') : null;
    if (sourceTask != null) this.requireTask(sourceTask);
    const meta = this.attribution(input);
    const fingerprint = createHash('sha256').update(JSON.stringify([
      input.kind, title.toLowerCase(), summary, applicability, falsifier, tags,
      input.evidence_level, sourceRef.toLowerCase(), sha ?? null,
    ])).digest('hex');
    return this.tx(() => {
      const existing = this.db.prepare('SELECT * FROM knowledge_entries WHERE fingerprint=?').get(fingerprint);
      if (existing) return knowledgeRow(existing);
      const now = this.now();
      const result = this.db.prepare(`INSERT INTO knowledge_entries(kind,title,summary,applicability,
        falsifier,tags,evidence_level,source_ref,source_sha256,source_task_id,status,fingerprint,
        actor,provenance,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(input.kind, title, summary, applicability, falsifier, tags.join(' '),
          input.evidence_level, sourceRef, sha ?? null, sourceTask, 'active', fingerprint,
          meta.actor, meta.provenance, now, now);
      return knowledgeRow(this.db.prepare('SELECT * FROM knowledge_entries WHERE id=?')
        .get(Number(result.lastInsertRowid)));
    });
  }
  listKnowledge(limit = 50): Row[] {
    const count = Math.min(Math.max(limit, 1), 200);
    return this.db.prepare('SELECT * FROM knowledge_entries ORDER BY id DESC LIMIT ?').all(count)
      .map(knowledgeRow);
  }
  searchKnowledge(query: string, limit = 5): Row[] {
    const match = knowledgeQuery(query);
    if (!match) return [];
    const count = Math.min(Math.max(limit, 1), 20);
    return this.db.prepare(`SELECT k.* FROM knowledge_fts
      JOIN knowledge_entries k ON k.id=knowledge_fts.rowid
      WHERE knowledge_fts MATCH ? AND k.status='active'
      ORDER BY bm25(knowledge_fts, 8.0, 4.0, 2.0, 6.0), k.id DESC LIMIT ?`)
      .all(match, count).map(knowledgeRow);
  }
  updateKnowledge(input: { id: string; expected_version: number;
    status?: 'active' | 'superseded'; summary?: string; applicability?: string;
    falsifier?: string; evidence_level?: KnowledgeEvidence } & Attribution): Row {
    const id = positiveId(input.id, 'knowledge ID');
    const meta = this.attribution(input);
    return this.tx(() => {
      const row = this.db.prepare('SELECT * FROM knowledge_entries WHERE id=?').get(id);
      if (!row) throw new Error('knowledge entry not found');
      const prior = asRow(row);
      if (Number(prior.version) !== input.expected_version) throw new Error('knowledge entry changed; refresh before editing');
      const status = input.status ?? String(prior.status);
      const evidence = input.evidence_level ?? String(prior.evidence_level);
      if (!['active','superseded'].includes(status) ||
          !['hypothesis','source_supported','lab_observed','production_observed'].includes(evidence)) {
        throw new Error('invalid knowledge status or evidence level');
      }
      const summary = input.summary === undefined ? String(prior.summary)
        : validateText(input.summary, 'knowledge summary', 900);
      const applicability = input.applicability === undefined ? String(prior.applicability)
        : validateText(input.applicability, 'knowledge applicability', 500);
      const falsifier = input.falsifier === undefined ? String(prior.falsifier)
        : validateText(input.falsifier, 'knowledge falsifier', 500);
      const fingerprint = createHash('sha256').update(JSON.stringify([
        String(prior.kind), String(prior.title).toLowerCase(), summary, applicability, falsifier,
        String(prior.tags).split(' ').filter(Boolean), evidence,
        String(prior.source_ref).toLowerCase(), prior.source_sha256 ?? null,
      ])).digest('hex');
      this.db.prepare(`UPDATE knowledge_entries SET summary=?,applicability=?,falsifier=?,
        evidence_level=?,status=?,fingerprint=?,version=version+1,actor=?,provenance=?,updated_at=? WHERE id=?`)
        .run(summary, applicability, falsifier, evidence, status, fingerprint,
          meta.actor, meta.provenance, this.now(), id);
      return knowledgeRow(this.db.prepare('SELECT * FROM knowledge_entries WHERE id=?').get(id));
    });
  }
  upsertAsset(input: { kind: AssetKind; value: string; label: string; metadata?: AssetMetadata } & Attribution): Row {
    const value = validateText(input.value, 'asset value', 512);
    const label = validateText(input.label, 'asset label', 256);
    const metadata = input.metadata === undefined ? '{}' : checkedAssetMetadata(input.metadata);
    const meta = this.attribution(input);
    return this.tx(() => {
      const now = this.now();
      this.db.prepare('INSERT INTO assets(kind,value,label,metadata_json,actor,provenance,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(kind,value) DO UPDATE SET label=excluded.label,metadata_json=CASE WHEN ?=1 THEN excluded.metadata_json ELSE assets.metadata_json END,actor=excluded.actor,provenance=excluded.provenance,updated_at=excluded.updated_at')
        .run(input.kind, value, label, metadata, meta.actor, meta.provenance, now, now, Number(input.metadata !== undefined));
      const row = asRow(this.db.prepare('SELECT * FROM assets WHERE kind=? AND value=?').get(input.kind, value));
      const { metadata_json, ...rest } = row;
      return { ...rest, value: safeStoredText(rest.value), label: safeStoredText(rest.label), metadata: safeAssetMetadata(metadata_json) };
    });
  }
  listAssets(limit = 100, kind?: AssetKind): Row[] {
    const bounded = Math.min(Math.max(limit, 1), 200);
    const rows = kind
      ? this.db.prepare('SELECT * FROM assets WHERE kind=? ORDER BY id DESC LIMIT ?').all(kind, bounded).map(asRow)
      : this.db.prepare('SELECT * FROM assets ORDER BY id DESC LIMIT ?').all(bounded).map(asRow);
    return rows.map(row => {
      const { metadata_json, ...rest } = row;
      return { ...rest, value: safeStoredText(rest.value), label: safeStoredText(rest.label), metadata: safeAssetMetadata(metadata_json) };
    });
  }
  private requireAsset(assetId: string | number): Row {
    const row = this.db.prepare('SELECT * FROM assets WHERE id=?').get(positiveId(assetId, 'asset_id'));
    if (!row) throw new Error('asset not found');
    return asRow(row);
  }
  addAssetEdge(input: { src_asset_id: string; dst_asset_id: string; rel: 'contains' | 'resolves_to' | 'related_to' } & Attribution): Row {
    const src = positiveId(input.src_asset_id, 'src_asset_id');
    const dst = positiveId(input.dst_asset_id, 'dst_asset_id');
    if (src === dst) throw new Error('self asset edge is not allowed');
    const meta = this.attribution(input);
    return this.tx(() => {
      this.requireAsset(src); this.requireAsset(dst);
      const created = this.db.prepare('INSERT OR IGNORE INTO asset_edges(src_id,dst_id,rel,actor,provenance,created_at) VALUES(?,?,?,?,?,?)')
        .run(src, dst, input.rel, meta.actor, meta.provenance, this.now()).changes > 0;
      return { src: `a:${src}`, dst: `a:${dst}`, rel: input.rel, created };
    });
  }
  linkTaskAsset(input: { task_id: string; asset_id: string; in_scope: boolean; tested: boolean } & Attribution): Row {
    const taskId = positiveId(input.task_id, 'task_id');
    const assetId = positiveId(input.asset_id, 'asset_id');
    const meta = this.attribution(input);
    return this.tx(() => {
      this.requireTask(taskId); this.requireAsset(assetId);
      this.db.prepare('INSERT INTO task_assets(task_id,asset_id,in_scope,tested,actor,provenance,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(task_id,asset_id) DO UPDATE SET in_scope=excluded.in_scope,tested=excluded.tested,actor=excluded.actor,provenance=excluded.provenance,updated_at=excluded.updated_at')
        .run(taskId, assetId, Number(input.in_scope), Number(input.tested), meta.actor, meta.provenance, this.now());
      return { task_id: String(taskId), asset_id: String(assetId), in_scope: input.in_scope, tested: input.tested };
    });
  }
  anchorNodeAsset(input: { task_id: string; node_id: string; asset_id: string } & Attribution): Row {
    const taskId = positiveId(input.task_id, 'task_id');
    const nodeId = positiveId(input.node_id, 'node_id');
    const assetId = positiveId(input.asset_id, 'asset_id');
    const meta = this.attribution(input);
    return this.tx(() => {
      this.getNode(taskId, nodeId); this.requireAsset(assetId);
      const linked = this.db.prepare('SELECT 1 FROM task_assets WHERE task_id=? AND asset_id=?').get(taskId, assetId);
      if (!linked) throw new Error('asset must be linked to the task before anchoring');
      const created = this.db.prepare('INSERT OR IGNORE INTO node_anchors(task_id,node_id,asset_id,actor,provenance,created_at) VALUES(?,?,?,?,?,?)')
        .run(taskId, nodeId, assetId, meta.actor, meta.provenance, this.now()).changes > 0;
      return { task_id: String(taskId), node_id: String(nodeId), asset_id: String(assetId), created };
    });
  }
  assetRefs(taskIdInput: string | number, assetIdInput: string | number): Row {
    const taskId = positiveId(taskIdInput, 'task_id');
    const assetId = positiveId(assetIdInput, 'asset_id');
    this.requireTask(taskId); this.requireAsset(assetId);
    const where = `FROM node_anchors anchor JOIN graph_nodes node ON node.id=anchor.node_id
      WHERE anchor.task_id=? AND anchor.asset_id=? AND node.task_id=?
      AND node.kind IN ('intent','fact','finding')`;
    const total = Number(asRow(this.db.prepare(`SELECT COUNT(*) AS n ${where}`).get(taskId, assetId, taskId)).n);
    const rows = this.db.prepare(`SELECT node.id,node.kind,node.state,node.payload,node.origin,node.created_at,node.version
      ${where} ORDER BY node.id LIMIT 200`).all(taskId, assetId, taskId);
    const groups: Record<'intent' | 'fact' | 'finding', Row[]> = { intent: [], fact: [], finding: [] };
    for (const row of rows) {
      const kind = row.kind as 'intent' | 'fact' | 'finding';
      groups[kind].push({ id: String(row.id), kind, state: row.state,
        summary: safeSummary(row.payload, kind), origin: row.origin, ts: row.created_at, version: row.version });
    }
    return { task_id: String(taskId), asset_id: String(assetId), intents: groups.intent,
      facts: groups.fact, findings: groups.finding, total, truncated: total > rows.length };
  }
  coverageGraph(taskIdInput: string | number): Row {
    const task = this.getTask(taskIdInput);
    const taskId = positiveId(taskIdInput, 'task_id');
    const runningIntents = Number(asRow(this.db.prepare("SELECT COUNT(*) AS n FROM graph_nodes WHERE task_id=? AND kind='intent' AND state='running'").get(taskId)).n);
    const visible = `WITH RECURSIVE visible(id) AS (
      SELECT asset_id FROM task_assets WHERE task_id=?
      UNION SELECT e.dst_id FROM asset_edges e JOIN visible v ON e.src_id=v.id WHERE e.rel='contains'
    )`;
    const totalNodes = Number(asRow(this.db.prepare(`${visible} SELECT COUNT(*) AS n FROM visible`).get(taskId)).n);
    const rows = this.db.prepare(`${visible} SELECT a.*,ta.in_scope,ta.tested FROM assets a JOIN visible v ON v.id=a.id LEFT JOIN task_assets ta ON ta.asset_id=a.id AND ta.task_id=? ORDER BY a.id LIMIT 2000`).all(taskId, taskId);
    const nodes = rows.map(a => ({ key: `a:${a.id}`, kind: a.kind, label: safeStoredText(a.label),
      value: safeStoredText(a.value), asset_id: a.id, ...safeAssetMetadata(a.metadata_json),
      tested: a.tested == null ? null : a.tested === 1,
      in_scope: a.in_scope == null ? null : a.in_scope === 1 }));
    const edgeSelect = `${visible} SELECT src_id,dst_id,rel FROM asset_edges
      WHERE src_id IN (SELECT id FROM visible) AND dst_id IN (SELECT id FROM visible)
      ORDER BY src_id,dst_id LIMIT 5000`;
    const edges = this.db.prepare(edgeSelect).all(taskId)
      .map(e => ({ src: `a:${e.src_id}`, dst: `a:${e.dst_id}`, rel: e.rel }));
    const totalEdges = Number(asRow(this.db.prepare(`${visible} SELECT COUNT(*) AS n FROM asset_edges
      WHERE src_id IN (SELECT id FROM visible) AND dst_id IN (SELECT id FROM visible)`).get(taskId)).n);
    return { graph_kind: 'coverage', task_id: String(taskId), task_status: task.status,
      campaign_status: this.getCampaign(taskId)?.status ?? null,
      running_intents: runningIntents,
      paused: task.paused, task_version: task.version,
      planner_model: task.planner_model, worker_model: task.worker_model,
      max_parallel_workers: task.max_parallel_workers,
      planner_access_program: task.planner_access_program, worker_access_program: task.worker_access_program,
      model_availability: 'unverified',
      nodes, edges, total_nodes: totalNodes, total_edges: totalEdges,
      truncated: totalNodes > nodes.length || totalEdges > edges.length, source: 'local ARTEX Codex asset graph' };
  }
}
