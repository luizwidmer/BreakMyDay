/** Synthetic, owned-lab-only data for visual review. Never presented as an ARTEX result. */
export const explorationDemo = {
  task_id: "demo-1",
  task_status: "paused",
  paused: true,
  source: "Synthetic demo",
  graph_kind: "exploration",
  total_nodes: 8,
  total_edges: 8,
  truncated: false,
  nodes: [
    { id: "1", type: "begin", payload: '{"text":"Owned lab authority handoff"}', priority: 5, state: "open", origin: "operator", ts: "2026-12-04T12:00:00Z" },
    { id: "2", type: "goal", payload: '{"text":"Can a limited lab user reach the protected marker?"}', priority: 7, state: "active", origin: "operator", ts: "2026-12-04T12:01:00Z" },
    { id: "3", type: "intent", payload: '{"summary":"Read the owner-controlled positive control"}', priority: 8, state: "done", origin: "planner", ts: "2026-12-04T12:02:00Z" },
    { id: "4", type: "intent", payload: '{"summary":"Check the limited user’s expected denial"}', priority: 8, state: "paused", origin: "planner", ts: "2026-12-04T12:03:00Z" },
    { id: "5", type: "fact", payload: '{"summary":"Owner can read synthetic marker LAB-ONLY-42"}', priority: 6, state: "confirmed", origin: "worker", ts: "2026-12-04T12:04:00Z" },
    { id: "6", type: "hint", payload: '{"text":"A denied response alone does not prove durable state"}', priority: 4, state: "active", origin: "reviewer", ts: "2026-12-04T12:05:00Z" },
    { id: "7", type: "digest", payload: '{"summary":"Paused before any restricted action"}', priority: 5, state: "done", origin: "reviewer", ts: "2026-12-04T12:06:00Z" },
    { id: "8", type: "finding", payload: '{"summary":"Synthetic lab marker exposed to limited identity","impact":"The limited lab identity can read the owned synthetic marker.","evidence_ref":"synthetic lab proof #1"}', priority: 9, state: "confirmed", origin: "worker", ts: "2026-12-04T12:07:00Z" },
  ],
  edges: [
    { src: "1", dst: "2", rel: "spawns" },
    { src: "2", dst: "3", rel: "spawns" },
    { src: "2", dst: "4", rel: "spawns" },
    { src: "3", dst: "5", rel: "yields" },
    { src: "4", dst: "6", rel: "derived_from" },
    { src: "5", dst: "7", rel: "covers" },
    { src: "6", dst: "7", rel: "covers" },
    { src: "8", dst: "5", rel: "derived_from" },
  ],
};

export const cappedExplorationDemo = {
  ...explorationDemo,
  total_nodes: 10,
  total_edges: 9,
  truncated: true,
};

export const foldedDigestDemo = {
  ...explorationDemo,
  nodes: explorationDemo.nodes.map((node) => node.id === "7"
    ? { ...node, state: "active", payload: '{"body":"Positive control confirmed; restricted check remains paused","member_ids":{"facts":[5],"intents":[3]}}' }
    : node),
  edges: [
    ...explorationDemo.edges,
    { src: "7", dst: "3", rel: "covers" },
    { src: "7", dst: "5", rel: "covers" },
  ],
  total_edges: 10,
};

export const coverageDemo = {
  task_id: "demo-1",
  task_status: "paused",
  paused: true,
  source: "Synthetic demo",
  graph_kind: "coverage",
  total_nodes: 7,
  total_edges: 6,
  truncated: false,
  nodes: [
    { key: "c:1", kind: "company", label: "Owned lab", tested: false, in_scope: false },
    { key: "r:lab.example", kind: "root_domain", label: "lab.example", tested: null, in_scope: null },
    { key: "a:11", kind: "subdomain", label: "api.lab.example", tested: true, in_scope: true, asset_id: 11, domain: "api.lab.example" },
    { key: "a:12", kind: "ip", label: "192.0.2.10", tested: false, in_scope: true, asset_id: 12, ip: "192.0.2.10" },
    { key: "a:13", kind: "service", label: "Lab API :443", tested: true, in_scope: true, asset_id: 13, port: 443, service_type: "https" },
    { key: "a:14", kind: "endpoint", label: "/v1/marker", tested: true, in_scope: true, asset_id: 14, url: "https://api.lab.example/v1/marker" },
    { key: "a:15", kind: "app", label: "Lab console", tested: false, in_scope: true, asset_id: 15, app_name: "Lab console" },
  ],
  edges: [
    { src: "r:lab.example", dst: "c:1" },
    { src: "a:11", dst: "r:lab.example" },
    { src: "a:12", dst: "r:lab.example" },
    { src: "a:13", dst: "a:11" },
    { src: "a:14", dst: "a:13" },
    { src: "a:15", dst: "c:1" },
  ],
};

export const coverageFoldDemo = {
  ...coverageDemo,
  nodes: [
    ...coverageDemo.nodes,
    ...Array.from({ length: 28 }, (_, i) => ({
      key: `a:${100 + i}`, kind: "endpoint", label: `/v1/synthetic/${i + 1}`,
      tested: i % 5 === 0, in_scope: true, asset_id: 100 + i,
      url: `https://api.lab.example/v1/synthetic/${i + 1}`,
    })),
  ],
  edges: [
    ...coverageDemo.edges,
    ...Array.from({ length: 28 }, (_, i) => ({ src: `a:${100 + i}`, dst: "a:13", rel: "contains" })),
  ],
  total_nodes: 35,
  total_edges: 34,
};

export const activityDemo = {
  activity: [
    { id: 1, task_id: "demo-1", kind: "task_created", summary: "Created a paused synthetic lab task", actor: "operator", provenance: "Synthetic demo", created_at: "2026-12-04T12:00:00Z" },
    { id: 3, task_id: "demo-1", kind: "node_added", summary: "Recorded an owned-lab fact with a synthetic marker", actor: "worker", provenance: "Synthetic demo", created_at: "2026-12-04T12:04:00Z" },
    { id: 4, task_id: "demo-1", kind: "finding_confirmed", summary: "Confirmed the synthetic lab finding and retained a text evidence reference", actor: "reviewer", provenance: "Synthetic demo", created_at: "2026-12-04T12:07:00Z" },
    { id: 2, task_id: "demo-1", kind: "task_status", summary: "Paused before further restricted actions", actor: "operator", provenance: "Synthetic demo", created_at: "2026-12-04T12:03:00Z" },
  ],
};
