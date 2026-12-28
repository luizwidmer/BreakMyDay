/** Data contract shared by the ARTEX-style local graph tools and this read-only view. */
export type GraphKind = "exploration" | "coverage";

export interface DisplayNode {
  id: string;
  kind: string;
  label: string;
  state: string;
  inherited: boolean;
  payload?: string;
  priority?: number;
  origin?: string;
  ts?: string;
  sourceTaskId?: string;
  assetId?: string;
  details: Array<[string, string]>;
}

export interface DisplayEdge {
  source: string;
  target: string;
  label: string;
}

export interface GraphSnapshot {
  kind: GraphKind;
  taskId: string;
  source: string;
  taskStatus: string;
  campaignStatus: string;
  runningIntents: number;
  paused: boolean | null;
  nodes: DisplayNode[];
  edges: DisplayEdge[];
  skippedEdges: number;
  returnedNodes: number;
  returnedEdges: number;
  totalNodes: number;
  totalEdges: number;
  truncated: boolean;
}

type JsonObject = Record<string, unknown>;

function object(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function str(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function bool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function count(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? Math.max(value, fallback) : fallback;
}

function graphKind(value: unknown, fallback: GraphKind): GraphKind {
  return value === "exploration" || value === "coverage" ? value : fallback;
}

function textLabel(payload: unknown): string {
  const value = str(payload);
  if (!value) return "";
  try {
    const parsed: unknown = JSON.parse(value);
    if (object(parsed)) {
      for (const key of ["text", "summary", "title", "description", "goal", "reason", "hypothesis"]) {
        const candidate = str(parsed[key]);
        if (candidate) return candidate;
      }
    }
  } catch {
    // ARTEX can store plain text as well as JSON payloads.
  }
  return value;
}

export function shortLabel(value: string, max = 74): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length > max ? `${normalized.slice(0, max - 1)}…` : normalized;
}

function explorationNode(raw: unknown): DisplayNode | null {
  if (!object(raw)) return null;
  const id = str(raw.id);
  const kind = str(raw.type);
  if (!id || !kind) return null;
  const label = shortLabel(textLabel(raw.payload) || `${kind} ${id}`);
  const state = str(raw.state);
  const details = ([
    ["ID", id], ["Type", kind], ["State", state], ["Origin", str(raw.origin)],
    ["Priority", str(raw.priority)], ["Created", str(raw.ts)],
    ["Source task", str(raw.source_task_id)], ["Payload", str(raw.payload)],
  ] as Array<[string, string]>).filter(([, value]) => Boolean(value));
  return {
    id, kind, label, state, inherited: raw.inherited === true,
    payload: str(raw.payload),
    priority: typeof raw.priority === "number" ? raw.priority : 0,
    origin: str(raw.origin), ts: str(raw.ts), sourceTaskId: str(raw.source_task_id),
    details,
  };
}

function coverageNode(raw: unknown): DisplayNode | null {
  if (!object(raw)) return null;
  const id = str(raw.key);
  const kind = str(raw.kind);
  if (!id || !kind) return null;
  const state = raw.in_scope === true
    ? raw.tested === true ? "Tested" : "Untested"
    : raw.in_scope === false ? "Out of scope" : "Scope unclassified";
  const details = ([
    ["Key", id], ["Type", kind], ["Status", state], ["Label", str(raw.label)], ["Value", str(raw.value)],
    ["Asset ID", str(raw.asset_id)], ["Domain", str(raw.domain)],
    ["Root domain", str(raw.root_domain)], ["IP", str(raw.ip)],
    ["Port", str(raw.port)], ["URL", str(raw.url)],
    ["Service", str(raw.service_type)], ["App", str(raw.app_name)],
    ["Page title", str(raw.page_title)], ["HTTP status", str(raw.status_code)],
  ] as Array<[string, string]>).filter(([, value]) => Boolean(value));
  return {
    id,
    kind,
    label: shortLabel(str(raw.label) || `${kind} ${id}`),
    state,
    inherited: false,
    assetId: str(raw.asset_id),
    details,
  };
}

function unwrapResult(result: unknown): JsonObject {
  if (object(result) && result.isError === true) {
    throw new Error("The graph tool returned an error.");
  }
  if (object(result) && object(result.structuredContent)) {
    const data = result.structuredContent;
    if (Array.isArray(data.nodes) && Array.isArray(data.edges)) return data;
    if (object(data.data) && Array.isArray(data.data.nodes) && Array.isArray(data.data.edges)) return data.data;
  }
  if (object(result) && Array.isArray(result.content)) {
    for (const item of result.content) {
      if (!object(item) || item.type !== "text" || typeof item.text !== "string") continue;
      try {
        const parsed: unknown = JSON.parse(item.text);
        if (object(parsed)) return parsed;
      } catch {
        // The next content block may contain the JSON payload.
      }
    }
  }
  if (object(result) && Array.isArray(result.nodes) && Array.isArray(result.edges)) return result;
  throw new Error("The graph tool did not return nodes and edges.");
}

/** Compare live graph content before allocating display nodes for an unchanged DTO. */
export function graphPayload(result: unknown): { raw: JsonObject; signature: string } {
  const raw = unwrapResult(result);
  if (!Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) {
    throw new Error("The graph response is missing nodes or edges.");
  }
  return { raw, signature: JSON.stringify(raw) };
}

/** Parse both the current local graph-state tools and the upstream ARTEX DTOs. */
export function parseGraphResult(result: unknown, kind: GraphKind, requestedTaskId = ""): GraphSnapshot {
  const raw = unwrapResult(result);
  if (!Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) {
    throw new Error("The graph response is missing nodes or edges.");
  }
  const resolvedKind = graphKind(raw.graph_kind, kind);
  const nodes = raw.nodes
    .map(resolvedKind === "coverage" ? coverageNode : explorationNode)
    .filter((node): node is DisplayNode => node !== null);
  const ids = new Set(nodes.map((node) => node.id));
  let skippedEdges = 0;
  const edges: DisplayEdge[] = [];
  for (const edge of raw.edges) {
    if (!object(edge)) continue;
    const src = str(edge.src);
    const dst = str(edge.dst);
    if (!ids.has(src) || !ids.has(dst)) {
      skippedEdges++;
      continue;
    }
    // Coverage is child → parent in ARTEX; reverse for a top-down layout.
    edges.push(resolvedKind === "coverage"
      ? { source: dst, target: src, label: str(edge.rel) || "contains" }
      : { source: src, target: dst, label: str(edge.rel) });
  }
  const totalNodes = count(raw.total_nodes, raw.nodes.length);
  const totalEdges = count(raw.total_edges, raw.edges.length);
  return {
    kind: resolvedKind,
    taskId: str(raw.task_id) || requestedTaskId,
    source: str(raw.source) || "Local graph state",
    taskStatus: str(raw.task_status) || "unknown",
    campaignStatus: str(raw.campaign_status) || "unknown",
    runningIntents: count(raw.running_intents, 0),
    paused: bool(raw.paused),
    nodes,
    edges,
    skippedEdges,
    returnedNodes: raw.nodes.length,
    returnedEdges: raw.edges.length,
    totalNodes,
    totalEdges,
    truncated: raw.truncated === true || totalNodes > raw.nodes.length || totalEdges > raw.edges.length,
  };
}
