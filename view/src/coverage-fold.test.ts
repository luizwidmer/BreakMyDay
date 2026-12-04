import assert from "node:assert/strict";
import test from "node:test";
import { FOLD_STEP, assetKindLabel, foldCoverageGraph } from "./coverage-fold.ts";
import type { DisplayEdge, DisplayNode } from "./graph-data.ts";

const node = (id: string, kind = "endpoint", state = "Untested"): DisplayNode =>
  ({ id, kind, label: id, state, inherited: false, details: [] });

test("folds more than twenty children and reveals the next batch", () => {
  const nodes = [node("root", "root_domain"), ...Array.from({ length: 45 }, (_, i) => node(`child-${i}`))];
  const edges: DisplayEdge[] = nodes.slice(1).map((child) => ({ source: "root", target: child.id, label: "contains" }));
  const first = foldCoverageGraph(nodes, edges, new Map());
  assert.equal(first.nodes.length, 22);
  assert.equal(first.nodes.find((item) => item.id === "fold:root::endpoint")?.label, "25 more endpoints");
  assert.equal(first.hiddenByFold.get("fold:root::endpoint")?.length, 25);
  const expanded = foldCoverageGraph(nodes, edges, new Map([["root::endpoint", 20 + FOLD_STEP]]));
  assert.equal(expanded.nodes.length, 42);
  assert.equal(expanded.hiddenByFold.get("fold:root::endpoint")?.length, 5);
});

test("pluralizes asset kinds in fold details", () => {
  assert.equal(assetKindLabel("endpoint", 9), "endpoints");
  assert.equal(assetKindLabel("company", 2), "companies");
  assert.equal(assetKindLabel("root_domain", 1), "root domain");
});

test("keeps non-containment relations without assigning false parents", () => {
  const nodes = [node("root", "root_domain"), node("child"), node("peer")];
  const edges: DisplayEdge[] = [
    { source: "root", target: "child", label: "contains" },
    { source: "child", target: "peer", label: "resolves_to" },
  ];
  const result = foldCoverageGraph(nodes, edges, new Map());
  assert.equal(result.nodes.length, 3);
  assert.equal(result.edges[1].label, "resolves_to");
});
