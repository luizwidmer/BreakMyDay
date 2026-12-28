import assert from "node:assert/strict";
import test from "node:test";
import { graphPayload, parseGraphResult, shortLabel } from "./graph-data.ts";

test("live graph signature includes campaign state and ignores transport wrapping", () => {
  const base = { task_id: "9", nodes: [], edges: [], campaign_status: "running" };
  const running = graphPayload({ structuredContent: base });
  const wrapped = graphPayload({ content: [{ type: "text", text: JSON.stringify(base) }] });
  const paused = graphPayload({ structuredContent: { ...base, campaign_status: "paused" } });
  assert.equal(running.signature, wrapped.signature);
  assert.notEqual(running.signature, paused.signature);
  assert.throws(() => graphPayload({ isError: true, structuredContent: base }));
});

test("parses ARTEX exploration DTOs from MCP structured content", () => {
  const graph = parseGraphResult({
    structuredContent: {
      task_id: "3", task_status: "paused", campaign_status: "paused", running_intents: 2, paused: true,
      nodes: [
        { id: "1", type: "goal", payload: '{"text":"Check an owned lab"}', state: "active", origin: "human", ts: "2026-12-04T00:00:00Z" },
        { id: "2", type: "intent", payload: '{"summary":"Verify owner control"}', state: "done", origin: "planner", ts: "2026-12-04T00:00:01Z" },
      ],
      edges: [{ src: "1", dst: "2", rel: "spawns" }, { src: "2", dst: "999", rel: "yields" }],
    },
  }, "exploration");
  assert.equal(graph.nodes[0].label, "Check an owned lab");
  assert.equal(graph.edges[0].label, "spawns");
  assert.equal(graph.skippedEdges, 1);
  assert.equal(graph.paused, true);
  assert.equal(graph.campaignStatus, "paused");
  assert.equal(graph.runningIntents, 2);
});

test("parses coverage child-to-parent edges and scope status", () => {
  const graph = parseGraphResult({ content: [{ type: "text", text: JSON.stringify({
    task_id: "4", nodes: [
      { key: "c:1", kind: "company", label: "Lab", tested: false, in_scope: false },
      { key: "a:2", kind: "root_domain", label: "lab.example", tested: true, in_scope: true },
    ], edges: [{ src: "a:2", dst: "c:1", rel: "related_to" }],
  }) }] }, "coverage");
  assert.deepEqual(graph.edges[0], { source: "c:1", target: "a:2", label: "related_to" });
  assert.equal(graph.nodes[0].state, "Out of scope");
  assert.equal(graph.nodes[1].state, "Tested");
});

test("uses graph_kind for an empty coverage graph and shows snapshot totals", () => {
  const graph = parseGraphResult({ structuredContent: {
    graph_kind: "coverage", task_id: "6", nodes: [], edges: [],
    total_nodes: 0, total_edges: 0, truncated: false,
  } }, "exploration");
  assert.equal(graph.kind, "coverage");
  assert.equal(graph.totalNodes, 0);
  assert.equal(graph.truncated, false);
});

test("keeps unknown scope and records capped totals", () => {
  const graph = parseGraphResult({ structuredContent: {
    graph_kind: "coverage", nodes: [
      { key: "a:1", kind: "root_domain", label: "lab.example", in_scope: null, tested: null },
      { key: "a:2", kind: "subdomain", label: "api.lab.example", in_scope: true, tested: false },
    ], edges: [{ src: "a:2", dst: "a:1", rel: "resolves_to" }],
    total_nodes: 2500, total_edges: 5100, truncated: true,
  } }, "exploration");
  assert.equal(graph.kind, "coverage");
  assert.equal(graph.nodes[0].state, "Scope unclassified");
  assert.equal(graph.edges[0].label, "resolves_to");
  assert.equal(graph.returnedNodes, 2);
  assert.equal(graph.totalNodes, 2500);
  assert.equal(graph.totalEdges, 5100);
  assert.equal(graph.truncated, true);
});

test("rejects error results and normalizes long labels", () => {
  assert.throws(() => parseGraphResult({ isError: true }, "exploration"));
  assert.equal(shortLabel("hello\n  world"), "hello world");
  assert.equal(shortLabel("abcdef", 4), "abc…");
});
