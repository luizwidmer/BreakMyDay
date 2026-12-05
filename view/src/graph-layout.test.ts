import assert from "node:assert/strict";
import test from "node:test";
import { computeLayout, type LayoutEdge, type LayoutNode } from "./graph-layout.ts";

function researchGraph(count: number): { nodes: LayoutNode[]; edges: LayoutEdge[] } {
  const nodes: LayoutNode[] = [{ id: "start" }, { id: "goal" }];
  const edges: LayoutEdge[] = [{ src: "start", dst: "goal" }];
  for (let index = 1; index <= count; index++) {
    nodes.push({ id: `intent-${index}` });
    edges.push({ src: "goal", dst: `intent-${index}` });
  }
  for (let index = 1; index <= count; index++) {
    nodes.push({ id: `fact-${index}` });
    edges.push({ src: `intent-${index}`, dst: `fact-${index}` });
  }
  return { nodes, edges };
}

test("wide research branches paginate horizontally and keep facts with their intent", () => {
  const { nodes, edges } = researchGraph(32);
  const positions = computeLayout(nodes, edges);
  assert.equal(positions.size, nodes.length);
  const intents = nodes.filter((node) => node.id.startsWith("intent-"));
  const columns = new Set(intents.map((node) => positions.get(node.id)!.x));
  assert.equal(columns.size, 4);
  for (const x of columns) {
    const rows = intents.filter((node) => positions.get(node.id)!.x === x).map((node) => positions.get(node.id)!.y);
    assert.equal(rows.length, 8);
    assert.equal(new Set(rows).size, rows.length);
  }
  for (let index = 1; index <= 32; index++) {
    const intent = positions.get(`intent-${index}`)!;
    const fact = positions.get(`fact-${index}`)!;
    assert.equal(fact.x, intent.x + 360);
    assert.equal(fact.y, intent.y);
  }
  assert.ok(positions.get("intent-32")!.x > positions.get("intent-1")!.x + 4000);
  assert.ok(Math.max(...[...positions.values()].map((position) => position.y)) <= 980);
  for (const edge of edges) assert.ok(positions.get(edge.dst)!.x > positions.get(edge.src)!.x);
});

test("existing intent positions stay stable when a new sibling and fact arrive", () => {
  const before = researchGraph(16);
  const after = researchGraph(17);
  const first = computeLayout(before.nodes, before.edges);
  const second = computeLayout(after.nodes, after.edges);
  for (let index = 1; index <= 16; index++) {
    assert.deepEqual(second.get(`intent-${index}`), first.get(`intent-${index}`));
    assert.deepEqual(second.get(`fact-${index}`), first.get(`fact-${index}`));
  }
});

test("new thought-chain depth does not shift earlier branch columns or overlap cards", () => {
  const before = researchGraph(16);
  const after = { nodes: [...before.nodes], edges: [...before.edges] };
  let parent = "fact-1";
  for (let index = 1; index <= 3; index++) {
    const next = `follow-up-${index}`;
    after.nodes.push({ id: next });
    after.edges.push({ src: parent, dst: next });
    parent = next;
  }
  const first = computeLayout(before.nodes, before.edges);
  const second = computeLayout(after.nodes, after.edges);
  for (const node of before.nodes) assert.equal(second.get(node.id)!.x, first.get(node.id)!.x);
  assert.equal(new Set([...second.values()].map(({ x, y }) => `${x},${y}`)).size, second.size);
  for (const edge of after.edges) assert.ok(second.get(edge.dst)!.x > second.get(edge.src)!.x);
});

test("reverse edge cycles do not prevent finite, distinct positions", () => {
  const nodes = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const edges = [{ src: "a", dst: "b" }, { src: "b", dst: "c" }, { src: "c", dst: "a" }];
  const positions = computeLayout(nodes, edges);
  assert.equal(positions.size, 3);
  assert.equal(new Set([...positions.values()].map((position) => `${position.x},${position.y}`)).size, 3);
  for (const position of positions.values()) {
    assert.ok(Number.isFinite(position.x));
    assert.ok(Number.isFinite(position.y));
  }
});
