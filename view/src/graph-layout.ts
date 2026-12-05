/**
 * Lay out an exploration DAG from left to right. A research goal can spawn
 * hundreds of sibling intents, so causal depth alone cannot determine width.
 * Once a column has eight nodes, its next siblings begin a new horizontal
 * page; their descendants stay on that page or a later one.
 */

export interface LayoutNode { id: string }
export interface LayoutEdge { src: string; dst: string }
export interface LayoutPosition { x: number; y: number }

const COL_W = 360;
const ROW_H = 140;
const MAX_ROWS = 8;
const PAGE_STRIDE = 4;

function pushMap(map: Map<string, string[]>, key: string, value: string): void {
  const values = map.get(key);
  if (values) values.push(value);
  else map.set(key, [value]);
}

export function computeLayout(nodes: readonly LayoutNode[], edges: readonly LayoutEdge[]): Map<string, LayoutPosition> {
  const order = nodes.map((node) => node.id);
  const idset = new Set(order);
  const valid = edges.filter((edge) => idset.has(edge.src) && idset.has(edge.dst));
  const edgeKey = (src: string, dst: string) => `${src}\u0000${dst}`;

  const out = new Map<string, string[]>();
  for (const edge of valid) pushMap(out, edge.src, edge.dst);

  // The source graph may contain a reverse relation. Ignore DFS back edges
  // for layout while still rendering all of the source graph's edges.
  const seen = new Map<string, 0 | 1 | 2>();
  const back = new Set<string>();
  for (const root of order) {
    if ((seen.get(root) ?? 0) !== 0) continue;
    const stack: Array<{ id: string; next: number }> = [{ id: root, next: 0 }];
    seen.set(root, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const neighbors = out.get(top.id) ?? [];
      if (top.next >= neighbors.length) {
        seen.set(top.id, 2);
        stack.pop();
        continue;
      }
      const next = neighbors[top.next++];
      const state = seen.get(next) ?? 0;
      if (state === 1) back.add(edgeKey(top.id, next));
      else if (state === 0) {
        seen.set(next, 1);
        stack.push({ id: next, next: 0 });
      }
    }
  }

  const successors = new Map<string, string[]>();
  const predecessors = new Map<string, string[]>();
  const indegree = new Map<string, number>(order.map((id) => [id, 0]));
  for (const edge of valid) {
    if (back.has(edgeKey(edge.src, edge.dst))) continue;
    pushMap(successors, edge.src, edge.dst);
    pushMap(predecessors, edge.dst, edge.src);
    indegree.set(edge.dst, (indegree.get(edge.dst) ?? 0) + 1);
  }

  const layer = new Map<string, number>(order.map((id) => [id, 0]));
  const queue = order.filter((id) => (indegree.get(id) ?? 0) === 0);
  for (let index = 0; index < queue.length; index++) {
    const src = queue[index];
    for (const dst of successors.get(src) ?? []) {
      layer.set(dst, Math.max(layer.get(dst) ?? 0, (layer.get(src) ?? 0) + 1));
      const remaining = (indegree.get(dst) ?? 0) - 1;
      indegree.set(dst, remaining);
      if (remaining === 0) queue.push(dst);
    }
  }

  const maxLayer = Math.max(0, ...layer.values());
  const columns: string[][] = Array.from({ length: maxLayer + 1 }, () => []);
  for (const id of order) columns[layer.get(id) ?? 0].push(id);

  // Sort each layer once by its parents. A reverse sweep would move old
  // intents each time another worker fact arrives during live polling.
  for (let column = 1; column < columns.length; column++) {
    const parentIndex = new Map(columns[column - 1].map((id, index) => [id, index]));
    columns[column] = columns[column]
      .map((id, index) => {
        const ranks = (predecessors.get(id) ?? [])
          .map((parent) => parentIndex.get(parent))
          .filter((rank): rank is number => rank !== undefined);
        return { id, index, rank: ranks.length ? ranks.reduce((sum, value) => sum + value, 0) / ranks.length : index };
      })
      .sort((left, right) => left.rank - right.rank || left.index - right.index)
      .map(({ id }) => id);
  }

  const page = new Map<string, number>();
  const positions = new Map<string, LayoutPosition>();
  // Keep the page stride fixed. Using the graph's current maximum depth would
  // shift every paged branch whenever a new thought-chain level is added.
  const rankBuckets = new Map<number, string[]>();
  for (let column = 0; column < columns.length; column++) {
    let currentPage = 0;
    let row = 0;
    for (const id of columns[column]) {
      const parentPage = Math.max(0, ...(predecessors.get(id) ?? []).map((parent) => page.get(parent) ?? 0));
      if (parentPage > currentPage) {
        currentPage = parentPage;
        row = 0;
      }
      if (row === MAX_ROWS) {
        currentPage++;
        row = 0;
      }
      page.set(id, currentPage);
      const rank = column + currentPage * PAGE_STRIDE;
      const bucket = rankBuckets.get(rank) ?? [];
      bucket.push(id);
      rankBuckets.set(rank, bucket);
      row++;
    }
  }
  for (const [rank, ids] of rankBuckets) {
    const startY = ((MAX_ROWS - ids.length) * ROW_H) / 2;
    ids.forEach((id, index) => {
      positions.set(id, { x: rank * COL_W, y: startY + index * ROW_H });
    });
  }
  return positions;
}
