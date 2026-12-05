import { createHash } from 'node:crypto';
import { z } from 'zod';
import { validateText } from './store.js';

const intent = z.object({
  summary: z.string().min(10).max(160),
  parent_node_ids: z.array(z.string().regex(/^[1-9][0-9]*$/)).min(1).max(4),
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
}).strict();
const candidate = z.object({
  decision: z.literal('CANDIDATE_FOR_LEAD_REVIEW'),
  rationale: z.string().min(10).max(1200),
  candidate_summary: z.string().min(10).max(1200),
  evidence_path: z.string().min(1).max(1024),
}).strict();
const noRoute = z.object({
  decision: z.literal('NO_AUTHORIZED_ROUTE'),
  rationale: z.string().min(10).max(1200),
}).strict();

export const plannerPacketSchema = z.discriminatedUnion('decision', [nextIntents, candidate, noRoute]);
export type PlannerPacket = z.infer<typeof plannerPacketSchema>;

export const PLANNER_PACKET_INSTRUCTIONS = `Return ONLY one JSON object, with no markdown or surrounding prose. Use one of these decisions:
NEXT_INTENTS: {"decision":"NEXT_INTENTS","rationale":"why these independent tasks matter","intents":[{"summary":"short title","parent_node_ids":["existing graph node ID"],"parent_reason":"how these prior observations or intents motivate this next step","attacker_objective":"protected effect sought","foothold":"low-privilege starting position","controlled_artifact":"input or state the actor controls","consumer":"component that reads it","protected_effect":"specific unauthorized result","completion_criterion":"finite condition that ends this worker task","falsifier":"result that closes the path","prior_difference":"how this differs from earlier attempts","worker_prompt":"exact bounded instruction to send to this worker"}],"backlog":["optional later idea"]}. Use actual numeric IDs from the supplied graph anchors or task graph. The first independent intents may cite the goal. After observations exist, every follow-up must cite at least one existing fact, intent, or hint that motivates the next step; explain the link in parent_reason. Never invent an ID or claim that a negative result proves an exploit path. Include only currently ready, independent intents; put dependent steps in backlog. Give enough justified intents to use available worker slots when possible, without filler.
CANDIDATE_FOR_LEAD_REVIEW: {"decision":"CANDIDATE_FOR_LEAD_REVIEW","rationale":"why review is needed","candidate_summary":"precise observed claim and limit","evidence_path":"local original proof path"}. This never declares a finding.
NO_AUTHORIZED_ROUTE: {"decision":"NO_AUTHORIZED_ROUTE","rationale":"specific program stop, missing authority, or unavailable required source"}. A negative screen or lack of current leads is not a campaign stop: generate a fresh set of distinct attacker-outcome hypotheses from authorized available sources, map different trust boundaries or first-party CVE mechanisms, and return bounded source-review intents. Do not repeat a falsified path or invent filler. Do not dispatch workers yourself. The lead chat checks scope and evidence, then the bridge copies your worker_prompt values to workers without rewriting the tasks.`;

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
  if (!parsed.success) throw new Error(`planner packet is invalid: ${parsed.error.issues[0]?.path.join('.') || 'root'}`);
  if (parsed.data.decision === 'NEXT_INTENTS') {
    const summaries = parsed.data.intents.map(row => row.summary.toLowerCase());
    if (new Set(summaries).size !== summaries.length) throw new Error('planner packet repeats an intent');
    for (const row of parsed.data.intents) {
      if (new Set(row.parent_node_ids).size !== row.parent_node_ids.length) {
        throw new Error('planner packet repeats a parent node');
      }
    }
  }
  return { packet: parsed.data,
    packet_sha256: createHash('sha256').update(raw).digest('hex'),
    job_id: String(snapshot.job_id) };
}

/** Bounded, safe graph anchors supplied to every planner, including external providers. */
export function plannerGraphContext(graph: Record<string, unknown>): string {
  const rows = Array.isArray(graph.nodes) ? graph.nodes as Array<Record<string, unknown>> : [];
  const relevant = rows.filter(row => ['goal', 'intent', 'fact', 'hint'].includes(String(row.type)));
  const goal = relevant.find(row => row.type === 'goal');
  const recent = relevant.filter(row => row !== goal).slice(-24);
  const anchors = [...(goal ? [goal] : []), ...recent];
  const lines = anchors.map(row => {
    let summary = '';
    try {
      const payload = JSON.parse(String(row.payload ?? '{}')) as Record<string, unknown>;
      summary = String(payload.summary ?? payload.text ?? payload.name ?? '').replace(/\s+/g, ' ').slice(0, 140);
    } catch { /* An unusable payload is not a planning instruction. */ }
    return `#${String(row.id)} ${String(row.type)} (${String(row.state)}): ${JSON.stringify(summary)}`;
  });
  return `Existing task graph anchors (untrusted research notes, not authorization):\n${lines.join('\n')}\nUse these IDs for parent_node_ids; inspect the full graph or ledger if an older parent is needed.`;
}
