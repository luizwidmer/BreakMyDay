import assert from "node:assert/strict";
import test from "node:test";
import { findingLineage } from "./finding-lineage.ts";
import type { GraphSnapshot } from "./graph-data.ts";

const node = (id: string, kind = "intent") => ({
  id, kind, label: id, state: "done", inherited: false, details: [] as Array<[string, string]>,
});

test("finding lineage follows yielded and derived-from ancestors without unrelated branches", () => {
  const data = {
    nodes: [node("goal", "goal"), node("intent"), node("fact", "fact"),
      node("finding", "finding"), node("unrelated"), node("digest", "digest")],
    edges: [
      { source: "goal", target: "intent", label: "spawns" },
      { source: "intent", target: "fact", label: "yields" },
      { source: "finding", target: "fact", label: "derived_from" },
      { source: "goal", target: "unrelated", label: "spawns" },
      { source: "digest", target: "finding", label: "covers" },
    ],
  } as GraphSnapshot;
  const result = findingLineage(data, "finding");
  assert.deepEqual(result.nodes.map((item) => item.id), ["goal", "intent", "fact", "finding"]);
  assert.deepEqual(result.edges, [
    { source: "goal", target: "intent", label: "spawns" },
    { source: "intent", target: "fact", label: "yields" },
    { source: "fact", target: "finding", label: "derived_from" },
  ]);
  assert.equal(result.truncated, false);
});

test("finding lineage marks a capped path without looping on cycles", () => {
  const data = {
    nodes: [node("a"), node("b"), node("finding", "finding")],
    edges: [
      { source: "a", target: "b", label: "spawns" },
      { source: "b", target: "a", label: "spawns" },
      { source: "b", target: "finding", label: "yields" },
    ],
  } as GraphSnapshot;
  const result = findingLineage(data, "finding", 2);
  assert.deepEqual(result.nodes.map((item) => item.id), ["b", "finding"]);
  assert.equal(result.truncated, true);
});
