export interface ActivityEntry {
  id: number;
  taskId: string;
  kind: string;
  summary: string;
  actor: string;
  provenance: string;
  createdAt: string;
}

type JsonObject = Record<string, unknown>;

function object(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function boundedText(value: unknown, limit: number): string {
  return typeof value === "string" ? value.slice(0, limit) : "";
}

function unwrap(result: unknown): JsonObject {
  if (!object(result) || result.isError === true) throw new Error("Activity could not be loaded.");
  if (Array.isArray(result.activity)) return result;
  const structured = object(result.structuredContent) ? result.structuredContent : null;
  if (structured && Array.isArray(structured.activity)) return structured;
  if (structured && object(structured.data) && Array.isArray(structured.data.activity)) return structured.data;
  if (Array.isArray(result.content)) {
    for (const item of result.content) {
      if (!object(item) || item.type !== "text" || typeof item.text !== "string") continue;
      try {
        const parsed: unknown = JSON.parse(item.text);
        if (object(parsed) && Array.isArray(parsed.activity)) return parsed;
      } catch { /* Another block may contain the activity JSON. */ }
    }
  }
  throw new Error("Activity response did not contain a list.");
}

/** Parse the read-only task timeline and reject any cross-task row. */
export function parseActivityResult(result: unknown, requestedTaskId: string): ActivityEntry[] {
  const data = unwrap(result);
  const rows = data.activity as unknown[];
  const parsed: ActivityEntry[] = [];
  for (const row of rows) {
    if (!object(row)) continue;
    const id = typeof row.id === "number" ? row.id : Number(row.id);
    if (!Number.isSafeInteger(id) || id < 0) continue;
    const rowTaskId = String(row.task_id ?? "");
    if (rowTaskId !== requestedTaskId) throw new Error("Activity response included a different task.");
    parsed.push({
      id,
      taskId: rowTaskId,
      kind: boundedText(row.kind, 80) || "activity",
      summary: boundedText(row.summary, 2000),
      actor: boundedText(row.actor, 160),
      provenance: boundedText(row.provenance, 300),
      createdAt: boundedText(row.created_at, 80),
    });
  }
  return parsed.sort((a, b) => b.id - a.id).slice(0, 100);
}
