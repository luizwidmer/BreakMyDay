import assert from "node:assert/strict";
import test from "node:test";
import { parseActivityResult } from "./activity-data.ts";

const rows = [
  { id: 2, task_id: 7, kind: "node_added", summary: "Added fact", actor: "worker", provenance: "lab", created_at: "2026-12-04T12:02:00Z" },
  { id: 5, task_id: 7, kind: "task_status", summary: "Paused", actor: "operator", provenance: "lab", created_at: "2026-12-04T12:05:00Z" },
];

test("activity parses MCP content and sorts newest first", () => {
  const result = parseActivityResult({ content: [{ type: "text", text: JSON.stringify({ activity: rows }) }] }, "7");
  assert.deepEqual(result.map((entry) => entry.id), [5, 2]);
  assert.equal(result[0].summary, "Paused");
});

test("activity refuses rows from another task", () => {
  assert.throws(() => parseActivityResult({ activity: [...rows, { ...rows[0], task_id: 8 }] }, "7"),
    /different task/);
});

test("activity rejects tool errors and missing lists", () => {
  assert.throws(() => parseActivityResult({ isError: true, activity: rows }, "7"));
  assert.throws(() => parseActivityResult({ ok: true }, "7"), /did not contain a list/);
});
