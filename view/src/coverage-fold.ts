import type { DisplayEdge, DisplayNode } from "./graph-data.ts";

export const FOLD_LIMIT = 20;
export const FOLD_STEP = 20;

export function assetKindLabel(kind: string, count: number): string {
  if (count === 1) return kind.replaceAll("_", " ");
  const labels: Record<string, string> = {
    company: "companies", root_domain: "root domains", subdomain: "subdomains",
    ip: "IPs", service: "services", app: "apps", endpoint: "endpoints",
  };
  return labels[kind] ?? `${kind.replaceAll("_", " ")}s`;
}

export interface FoldedCoverage {
  nodes: DisplayNode[];
  edges: DisplayEdge[];
  hiddenByFold: Map<string, DisplayNode[]>;
}

/** Keep a bounded number of children of each type under each visible parent. */
export function foldCoverageGraph(
  nodes: DisplayNode[], edges: DisplayEdge[], expanded: Map<string, number>,
): FoldedCoverage {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map<string, DisplayNode[]>();
  const hasParent = new Set<string>();
  for (const edge of edges) {
    if (edge.label !== "contains") continue;
    const child = byId.get(edge.target);
    if (!child || !byId.has(edge.source)) continue;
    hasParent.add(child.id);
    const items = children.get(edge.source) ?? [];
    items.push(child);
    children.set(edge.source, items);
  }
  const visible = new Set<string>();
  const queue = nodes.filter((node) => !hasParent.has(node.id)).map((node) => node.id);
  queue.forEach((id) => visible.add(id));
  const folds: DisplayNode[] = [];
  const foldEdges: DisplayEdge[] = [];
  const hiddenByFold = new Map<string, DisplayNode[]>();
  for (let i = 0; i < queue.length; i++) {
    const parent = queue[i];
    const groups = new Map<string, DisplayNode[]>();
    for (const child of children.get(parent) ?? []) {
      const items = groups.get(child.kind) ?? [];
      items.push(child);
      groups.set(child.kind, items);
    }
    for (const [kind, items] of groups) {
      items.sort((a, b) => Number(b.state === "Tested") - Number(a.state === "Tested") || a.label.localeCompare(b.label));
      const groupId = `${parent}::${kind}`;
      const limit = expanded.get(groupId) ?? FOLD_LIMIT;
      for (const child of items.slice(0, limit)) {
        if (visible.has(child.id)) continue;
        visible.add(child.id);
        queue.push(child.id);
      }
      const hidden = items.slice(limit);
      if (!hidden.length) continue;
      const id = `fold:${groupId}`;
      folds.push({ id, kind, label: `${hidden.length} more ${assetKindLabel(kind, hidden.length)}`, state: "Fold", inherited: false,
        details: [["Hidden", String(hidden.length)], ["Group", groupId]] });
      foldEdges.push({ source: parent, target: id, label: "contains" });
      hiddenByFold.set(id, hidden);
    }
  }
  return {
    nodes: [...nodes.filter((node) => visible.has(node.id)), ...folds],
    edges: [...edges.filter((edge) => visible.has(edge.source) && visible.has(edge.target)), ...foldEdges],
    hiddenByFold,
  };
}
