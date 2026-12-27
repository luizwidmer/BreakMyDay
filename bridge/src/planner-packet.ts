import { createHash } from 'node:crypto';
import { z } from 'zod';
import { validateText } from './store.js';

const parentNodeId = z.preprocess(value => {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value !== 'string') return value;
  const match = /^\s*#?([1-9][0-9]*)\s*$/.exec(value);
  return match ? match[1] : value;
}, z.string().regex(/^[1-9][0-9]*$/));

const intent = z.object({
  summary: z.string().min(10).max(160),
  parent_node_ids: z.array(parentNodeId).min(1).max(4),
  parent_reason: z.string().min(10).max(500),
  attacker_objective: z.string().min(10).max(500),
  foothold: z.string().min(10).max(500),
  controlled_artifact: z.string().min(10).max(500),
  consumer: z.string().min(10).max(500),
  protected_effect: z.string().min(10).max(500),
  completion_criterion: z.string().min(10).max(700),
  falsifier: z.string().min(10).max(700),
  prior_difference: z.string().min(10).max(700),
  worker_prompt: z.string().min(20).max(4000),
}).strict();

const nextIntents = z.object({
  decision: z.literal('NEXT_INTENTS'),
  rationale: z.string().min(10).max(1200),
  intents: z.array(intent).min(1),
  backlog: z.array(z.string().min(10).max(300)).optional(),
  unfilled_slots_reason: z.string().min(10).max(700).optional(),
}).strict();
// Frontier work resolves a missing link before the planner can name a full
// attacker path. It still needs a finite source boundary and a falsifier.
const frontierScout = z.object({
  summary: z.string().min(10).max(160),
  parent_node_ids: z.array(parentNodeId).min(1).max(4),
  parent_reason: z.string().min(10).max(500),
  attacker_outcome: z.string().min(10).max(500),
  trust_boundary_question: z.string().min(10).max(700),
  source_boundary: z.string().min(10).max(700),
  completion_criterion: z.string().min(10).max(700),
  falsifier: z.string().min(10).max(700),
  prior_difference: z.string().min(10).max(700),
  worker_prompt: z.string().min(20).max(4000),
}).strict();
const frontierScouts = z.object({
  decision: z.literal('FRONTIER_SCOUTS'),
  rationale: z.string().min(10).max(1200),
  scouts: z.array(frontierScout).min(1),
  backlog: z.array(z.string().min(10).max(300)).optional(),
  unfilled_slots_reason: z.string().min(10).max(700).optional(),
}).strict();
const candidate = z.object({
  decision: z.literal('CANDIDATE_FOR_LEAD_REVIEW'),
  rationale: z.string().min(10).max(1200),
  candidate_summary: z.string().min(10).max(1200),
  evidence_path: z.string().min(1).max(1024),
}).strict();
const renewHypotheses = z.object({
  decision: z.literal('RENEW_HYPOTHESES'),
  rationale: z.string().min(10).max(1200),
  pivot: z.string().min(10).max(1200),
}).strict();
const noRoute = z.object({
  decision: z.literal('NO_AUTHORIZED_ROUTE'),
  gate: z.enum(['program_stop', 'missing_authority', 'required_source_unavailable']),
  rationale: z.string().min(10).max(1200),
}).strict();

export const plannerPacketSchema = z.discriminatedUnion('decision',
  [nextIntents, frontierScouts, candidate, renewHypotheses, noRoute]);
export type PlannerPacket = z.infer<typeof plannerPacketSchema>;

export const PLANNER_PACKET_INSTRUCTIONS = `Return ONLY one JSON object, with no markdown or surrounding prose. Use one of these decisions:
NEXT_INTENTS: {"decision":"NEXT_INTENTS","rationale":"why these independent tasks matter","intents":[{"summary":"short title","parent_node_ids":["existing graph node ID"],"parent_reason":"how these prior observations or intents motivate this next step","attacker_objective":"protected effect sought","foothold":"low-privilege starting position","controlled_artifact":"input or state the actor controls","consumer":"component that reads it","protected_effect":"specific unauthorized result","completion_criterion":"finite condition that ends this worker task","falsifier":"result that closes the path","prior_difference":"how this differs from earlier attempts","worker_prompt":"exact bounded instruction to send to this worker"}],"backlog":["optional later idea"]}. Use actual numeric IDs from the supplied graph context or task graph. The first independent intents may cite the goal. After observations exist, every follow-up must cite at least one existing fact, intent, or hint that motivates the next step; explain the link in parent_reason. Compare each proposal with earlier intent footholds, consumers, completion criteria, and result limits across the graph, not just its parent fact or title. In prior_difference, name the specific prior node and the new actor, authority condition, source, or evidence that changes the test; rewording the same unresolved question is a duplicate. Never invent an ID or claim that a negative result proves an exploit path. For source-only screens, point workers to specific graph nodes and relevant local files instead of assigning a full-ledger reread; obey stricter workspace rules before a target request or test harness. Include only currently ready, independent intents; put dependent steps in backlog with the exact evidence or worker result that would unlock them. Do not open multiple downstream variants behind the same unproved authority edge. Give enough justified intents to use available worker slots when possible, without filler. If fewer than the available slots are ready, include unfilled_slots_reason (10-700 characters) naming why the others cannot start now; omit it when all ready slots are used.
 FRONTIER_SCOUTS: {"decision":"FRONTIER_SCOUTS","rationale":"why these source questions matter","scouts":[{"summary":"short title","parent_node_ids":["existing graph node ID"],"parent_reason":"why an earlier observation motivates this question","attacker_outcome":"protected effect the attacker seeks, not an observed effect","trust_boundary_question":"which low-privilege actor, controlled artifact, consumer or authority handoff needs checking","source_boundary":"specific authorized local files or passive first-party source and finite search limit","completion_criterion":"finite condition that ends this scout","falsifier":"result that closes this hypothesis in the named source","prior_difference":"exact prior node and genuinely new condition or source","worker_prompt":"exact bounded source instruction to send to this worker"}],"backlog":["optional later idea"]}. Use this when an attacker path has an unproved link but there is a distinct, finite source question to assign. The scout is an intent in the graph and uses a worker slot. Unknowns may be explicit questions; do not fill them with invented facts. Do not reassign an already screened source boundary without new evidence. Give independent scouts enough to fill justified free slots. Include unfilled_slots_reason when fewer than the free slots are justified.
 For parent_node_ids, use the existing graph's decimal node IDs as strings, without a # prefix or node title. A source-research intent or scout may test whether a proposed actor, grant, project setting, or consumer exists. State unknown fields as hypotheses to verify, name a specific authorized source or feature to inspect, and give a finite search boundary and falsifier. Do not claim the proposed handoff is observed. A missing proof of a proposed link is not by itself a reason to leave the worker slot idle.
 CANDIDATE_FOR_LEAD_REVIEW: {"decision":"CANDIDATE_FOR_LEAD_REVIEW","rationale":"why review is needed","candidate_summary":"precise observed claim and limit","evidence_path":"local original proof path"}. This never declares a finding.
 RENEW_HYPOTHESES: {"decision":"RENEW_HYPOTHESES","rationale":"which current paths were exhausted","pivot":"a distinct attacker, feature, or trust boundary to investigate next"}. Use only while other workers are active and their results may unlock the next question. With zero active workers, choose NEXT_INTENTS, FRONTIER_SCOUTS, or NO_AUTHORIZED_ROUTE instead; the bridge will not park an empty campaign in a periodic wait.
NO_AUTHORIZED_ROUTE: {"decision":"NO_AUTHORIZED_ROUTE","gate":"required_source_unavailable","rationale":"the exact program rule, missing permission, or required unavailable source"}. Choose gate from program_stop, missing_authority, or required_source_unavailable. Use only for a concrete gate that prevents further authorized research. An exhausted hypothesis family is not such a gate. Do not repeat a falsified path or invent filler. Do not dispatch workers yourself. The bridge copies your worker_prompt values to workers without rewriting the tasks.`;

export function parsePlannerPacket(snapshot: Record<string, unknown>, taskId: string): {
  packet: PlannerPacket; packet_sha256: string; job_id: string;
} {
  if (snapshot.task_id !== taskId || snapshot.role !== 'planner') {
    throw new Error('job is not the selected task planner');
  }
  if (snapshot.status !== 'completed') throw new Error('planner job is not completed');
  const raw = snapshot.final_summary;
  if (typeof raw !== 'string') throw new Error('planner returned no packet');
  validateText(raw, 'planner packet', 65536);
  if (raw.includes('[redacted]')) throw new Error('planner packet contains redacted material');
  let decoded: unknown;
  try { decoded = JSON.parse(raw); }
  catch { throw new Error('planner must return one JSON packet without markdown'); }
  const parsed = plannerPacketSchema.safeParse(decoded);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join('.') || 'root';
    // Report only field names, never model-written values or proof material.
    const unexpected = issue?.code === 'unrecognized_keys'
      ? issue.keys.filter(key => /^[a-z][a-z0-9_]{0,59}$/i.test(key)).slice(0, 8)
      : [];
    const bound = issue?.code === 'too_big'
      ? ` (maximum ${issue.maximum}${issue.origin === 'string' ? ' characters' : ' items'})`
      : issue?.code === 'too_small'
        ? ` (minimum ${issue.minimum}${issue.origin === 'string' ? ' characters' : ' items'})`
        : '';
    const parentIdHint = /^intents\.\d+\.parent_node_ids\.\d+$/.test(path)
      ? ' (expected an existing graph node ID containing digits only)' : '';
    const detail = unexpected.length ? ` (unexpected keys: ${unexpected.join(', ')})` : bound || parentIdHint;
    throw new Error(`planner packet is invalid: ${path}${detail}`);
  }
  if (parsed.data.decision === 'NEXT_INTENTS' || parsed.data.decision === 'FRONTIER_SCOUTS') {
    const rows = parsed.data.decision === 'NEXT_INTENTS' ? parsed.data.intents : parsed.data.scouts;
    const summaries = rows.map(row => row.summary.toLowerCase());
    if (new Set(summaries).size !== summaries.length) throw new Error('planner packet repeats an intent');
    for (const row of rows) {
      if (new Set(row.parent_node_ids).size !== row.parent_node_ids.length) {
        throw new Error('planner packet repeats a parent node');
      }
    }
  }
  return { packet: parsed.data,
    packet_sha256: createHash('sha256').update(raw).digest('hex'),
    job_id: String(snapshot.job_id) };
}

/** Bounded, safe research lineage supplied to every planner, including external providers. */
export function plannerGraphContext(graph: Record<string, unknown>,
  nodeBudget = 14_000, edgeBudget = 1_600): string {
  const rows = Array.isArray(graph.nodes) ? graph.nodes as Array<Record<string, unknown>> : [];
  const relevant = rows.filter(row => ['goal', 'intent', 'fact', 'hint'].includes(String(row.type)));
  const edges = Array.isArray(graph.edges) ? graph.edges as Array<Record<string, unknown>> : [];
  const recentIds = new Set(relevant.slice(-6).map(row => String(row.id)));
  for (const row of relevant) {
    if (row.type === 'intent' && row.state === 'running') recentIds.add(String(row.id));
  }
  type Detail = 'full' | 'compact' | 'index' | 'micro';
  const line = (row: Record<string, unknown>, detail: Detail): string => {
    if (detail === 'index' || detail === 'micro') {
      try {
        const payload = JSON.parse(String(row.payload ?? '{}')) as Record<string, unknown>;
        const signature = row.type === 'hint'
          ? payload.memory_outcome ?? payload.summary ?? payload.report
          : payload.summary ?? payload.text ?? payload.name;
        if (detail === 'micro') {
          return `#${String(row.id)} ${String(row.type).slice(0, 1)}:${String(row.state)} ${JSON.stringify(String(signature ?? '').replace(/\s+/g, ' ').slice(0, 16))}`;
        }
        return `#${String(row.id)} ${String(row.type)} (${String(row.state)}): ${JSON.stringify(String(signature ?? '').replace(/\s+/g, ' ').slice(0, 44))}`;
      } catch { return detail === 'micro'
        ? `#${String(row.id)} ${String(row.type).slice(0, 1)}:${String(row.state)}`
        : `#${String(row.id)} ${String(row.type)} (${String(row.state)})`; }
    }
    const recent = detail === 'full';
    const fields: string[] = [];
    try {
      const payload = JSON.parse(String(row.payload ?? '{}')) as Record<string, unknown>;
      const add = (key: string, value: unknown, length: number) => {
        if (value == null || value === '') return;
        fields.push(`${key}=${JSON.stringify(String(value).replace(/\s+/g, ' ').slice(0, length))}`);
      };
      if (row.type !== 'hint' || (!payload.memory_outcome && !payload.report)) {
        add('summary', payload.summary ?? payload.text ?? payload.name,
          recent ? 160 : detail === 'compact' ? 110 : 75);
      }
      if (row.type === 'intent') {
        if (recent) {
          add('foothold', payload.foothold, 120);
          add('controlled_artifact', payload.controlled_artifact, 100);
          add('consumer', payload.consumer, 100);
          add('protected_effect', payload.protected_effect, 130);
          add('attacker_outcome', payload.attacker_outcome, 130);
          add('trust_boundary_question', payload.trust_boundary_question, 160);
          add('source_boundary', payload.source_boundary, 140);
          add('completion_criterion', payload.completion_criterion, 180);
          add('prior_difference', payload.prior_difference, 130);
        } else {
          add('effect', payload.protected_effect ?? payload.attacker_outcome, 95);
          add('question', payload.trust_boundary_question, 95);
          add('source', payload.source_boundary, 90);
          add('end', payload.completion_criterion, 110);
          add('difference', payload.prior_difference, 90);
        }
      } else if (row.type === 'fact' || row.type === 'hint') {
        const limit = payload.memory_limit ?? payload.limit ?? payload.limits;
        add('limit', limit, recent ? 160 : detail === 'compact' ? 110 : 55);
        if (row.type === 'hint') {
          add('unverified_outcome', payload.memory_outcome ?? payload.report,
            recent ? 180 : detail === 'compact' ? 140 : 80);
          if (recent) add('unverified_worker_report', payload.report, 220);
          add('reopen_when', payload.memory_reopen, recent ? 120 : 80);
        }
        if (recent) add('next_decision', payload.next_decision, 90);
      }
    } catch { /* An unusable payload is not a planning instruction. */ }
    return `#${String(row.id)} ${String(row.type)} (${String(row.state)}): ${fields.join(' ')}`;
  };
  const goal = relevant.find(row => row.type === 'goal');
  const others = relevant.filter(row => row !== goal);
  const selected = others.map(row => ({ row, detail: recentIds.has(String(row.id))
    ? 'full' as Detail : 'compact' as Detail, text: '' }));
  let size = goal ? line(goal, 'full').length : 0;
  for (const item of selected) {
    item.text = line(item.row, item.detail);
    size += item.text.length + 1;
  }
  // Keep an index of older decisions before omitting them. Recent reports and
  // running intents retain their fuller context.
  for (const item of selected) {
    if (size <= nodeBudget) break;
    if (item.detail !== 'compact') continue;
    const shorter = line(item.row, 'index');
    size -= item.text.length - shorter.length;
    item.detail = 'index';
    item.text = shorter;
  }
  // A second, shorter index preserves older node IDs on large graphs before
  // dropping any ancestry. The full node and attempt ledger remain queryable.
  for (const item of selected) {
    if (size <= nodeBudget) break;
    if (item.detail !== 'index') continue;
    const shorter = line(item.row, 'micro');
    size -= item.text.length - shorter.length;
    item.detail = 'micro';
    item.text = shorter;
  }
  while (size > nodeBudget && selected.length > 0) {
    const index = selected.findIndex(item => item.detail !== 'full');
    const [removed] = selected.splice(index < 0 ? 0 : index, 1);
    size -= removed.text.length + 1;
  }
  const included = [...(goal ? [goal] : []), ...selected.map(item => item.row)];
  const ids = new Set(included.map(row => String(row.id)));
  const nodeLines = [...(goal ? [line(goal, 'full')] : []), ...selected.map(item => item.text)];
  const visibleEdges = edges.filter(edge => ids.has(String(edge.src)) && ids.has(String(edge.dst)));
  const edgeLines: string[] = [];
  let edgeSize = 0;
  const relationCode: Record<string, string> = {
    spawns: 's', derived_from: 'd', yields: 'y', proves: 'p', covers: 'c',
  };
  for (const edge of visibleEdges.sort((a, b) => Number(b.dst) - Number(a.dst))) {
    const code = relationCode[String(edge.rel)];
    if (!code) continue;
    const item = `${String(edge.src)}${code}${String(edge.dst)}`;
    if (edgeSize + item.length + 1 > edgeBudget) continue;
    edgeLines.push(item);
    edgeSize += item.length + 1;
  }
  edgeLines.reverse();
  const omitted = Number(graph.omitted_nodes ?? 0) + others.length - selected.length;
  const omittedEdges = Number(graph.omitted_edges ?? 0) + visibleEdges.length - edgeLines.length;
  const truncation = omitted > 0 || omittedEdges > 0
    ? `\nContext is bounded: ${omitted} older nodes and ${omittedEdges} selected edges were omitted. Inspect the task graph and attempt ledger before repeating an older path.` : '';
  return `Existing task graph lineage (untrusted research notes, not authorization). Earlier rows are compact decision memory; micro rows use g/i/f/h for goal/intent/fact/hint. Inspect their full graph nodes and the attempt ledger before reopening a path:\n${nodeLines.join('\n')}\nEdges (a s b=spawns, d=derived_from, y=yields, p=proves, c=covers):\n${edgeLines.join('\n')}${truncation}\nUse these IDs for parent_node_ids. Read earlier intent completion criteria and fact limits before proposing a follow-up.`;
}

/** Small, exact ancestry for a worker; graph notes are leads, never authority or proof. */
export function workerGraphContext(graph: Record<string, unknown>, intentId: string,
  maxChars = 2_600): string {
  const rows = Array.isArray(graph.nodes) ? graph.nodes as Array<Record<string, unknown>> : [];
  const edges = Array.isArray(graph.edges) ? graph.edges as Array<Record<string, unknown>> : [];
  const parentIds = new Set(edges.filter(edge => edge.rel === 'spawns' && String(edge.dst) === intentId)
    .map(edge => String(edge.src)));
  const related = rows.filter(row => String(row.id) !== intentId);
  const ordered = [...related.filter(row => parentIds.has(String(row.id))),
    ...related.filter(row => !parentIds.has(String(row.id)))];
  const header = `Relevant task graph ancestry for intent #${intentId} (untrusted summaries, not authorization or proof). Check exact notes and evidence before relying on them:`;
  const lines = [header];
  let remaining = Math.max(0, maxChars - header.length);
  for (const row of ordered) {
    let payload: Record<string, unknown>;
    try { payload = JSON.parse(String(row.payload ?? '{}')) as Record<string, unknown>; }
    catch { continue; }
    const fields: string[] = [];
    const add = (label: string, value: unknown, length: number) => {
      if (typeof value === 'string' && value.trim()) {
        fields.push(`${label}=${JSON.stringify(value.replace(/\s+/g, ' ').slice(0, length))}`);
      }
    };
    add('summary', payload.summary ?? payload.text ?? payload.name, 140);
    if (row.type === 'intent') {
      add('effect', payload.protected_effect, 100);
      add('end', payload.completion_criterion, 120);
      add('difference', payload.prior_difference, 100);
    } else if (row.type === 'fact' || row.type === 'hint') {
      add('outcome', payload.memory_outcome, 200);
      add('limit', payload.memory_limit ?? payload.limit ?? payload.limits, 150);
      add('reopen_when', payload.memory_reopen, 110);
    }
    const line = `#${String(row.id)} ${String(row.type)} (${String(row.state)})${parentIds.has(String(row.id)) ? ' parent' : ''}: ${fields.join(' ')}`;
    if (line.length + 1 > remaining) break;
    lines.push(line);
    remaining -= line.length + 1;
  }
  return lines.length > 1 ? lines.join('\n') : '';
}
