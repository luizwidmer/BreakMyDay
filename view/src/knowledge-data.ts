export type KnowledgeEntry = {
  id: string; version: number; status: string; kind: string; title: string;
  summary: string; applicability: string; falsifier: string; tags: string[];
  evidenceLevel: string; sourceRef: string; sourceTaskId: string | null;
};

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

export function parseKnowledgeResult(result: unknown): KnowledgeEntry[] {
  const envelope = object(result);
  let data = object(envelope.structuredContent);
  if (!Object.keys(data).length && Array.isArray(envelope.content)) {
    const block = envelope.content.find((row: unknown) => object(row).type === 'text');
    try { data = object(JSON.parse(String(object(block).text ?? ''))); } catch { /* invalid tool result */ }
  }
  if (!Object.keys(data).length) data = envelope;
  if (!Array.isArray(data.entries)) throw new Error('Knowledge entries are unavailable.');
  return data.entries.map((item: unknown) => {
    const row = object(item);
    return { id: String(row.id ?? ''), version: Number(row.version) || 1,
      status: String(row.status ?? ''), kind: String(row.kind ?? ''),
      title: String(row.title ?? ''), summary: String(row.summary ?? ''),
      applicability: String(row.applicability ?? ''), falsifier: String(row.falsifier ?? ''),
      tags: Array.isArray(row.tags) ? row.tags.map(String).slice(0, 8) : [],
      evidenceLevel: String(row.evidence_level ?? ''), sourceRef: String(row.source_ref ?? ''),
      sourceTaskId: row.source_task_id == null ? null : String(row.source_task_id) };
  }).filter(row => row.id && row.title);
}
