import type { DisplayEdge, DisplayNode, GraphSnapshot } from "./graph-data.ts";

/** Walk only the authority path that can lead to a finding. */
export function findingLineage(data: GraphSnapshot, findingId: string, maxNodes = 120): {
  nodes: DisplayNode[]; edges: DisplayEdge[]; truncated: boolean;
} {
  const byId = new Map(data.nodes.map((node) => [node.id, node]));
  if (!byId.has(findingId)) return { nodes: [], edges: [], truncated: false };
  const parents = new Map<string, string[]>();
  for (const edge of data.edges) {
    if (edge.label === "covers") continue;
    const child = edge.label === "derived_from" ? edge.source : edge.target;
    const parent = edge.label === "derived_from" ? edge.target : edge.source;
    const list = parents.get(child) ?? [];
    list.push(parent);
    parents.set(child, list);
  }
  const included = new Set([findingId]);
  const queue = [findingId];
  let truncated = false;
  for (let index = 0; index < queue.length; index++) {
    for (const parent of parents.get(queue[index]) ?? []) {
      if (included.has(parent) || !byId.has(parent)) continue;
      if (included.size >= maxNodes) { truncated = true; continue; }
      included.add(parent);
      queue.push(parent);
    }
  }
  const nodes = data.nodes.filter((node) => included.has(node.id));
  const seen = new Set<string>();
  const edges = data.edges.flatMap((edge) => {
    if (edge.label === "covers" || !included.has(edge.source) || !included.has(edge.target)) return [];
    const source = edge.label === "derived_from" ? edge.target : edge.source;
    const target = edge.label === "derived_from" ? edge.source : edge.target;
    const key = `${source}\u0000${target}\u0000${edge.label}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ source, target, label: edge.label }];
  });
  return { nodes, edges, truncated };
}
