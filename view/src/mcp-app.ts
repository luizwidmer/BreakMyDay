import { App, applyDocumentTheme } from "@modelcontextprotocol/ext-apps";
import cytoscape, { type Core } from "cytoscape";
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { cappedExplorationDemo, coverageDemo, coverageFoldDemo, explorationDemo, foldedDigestDemo } from "./demo-fixtures.ts";
import { FOLD_STEP, assetKindLabel, foldCoverageGraph } from "./coverage-fold.ts";
import { parseGraphResult, type DisplayNode, type GraphKind, type GraphSnapshot } from "./graph-data.ts";
import { ExplorationGraph } from "./upstream-exploration-graph.tsx";
import { SettingsPanel } from "./settings.ts";
import { mcpSettingsTransport, previewSettingsTransport, readonlySettingsTransport } from "./settings-transport.ts";
import type { Edge as TaskEdge, ExploreKind, TaskNode } from "./ui-shims.tsx";
import "./style.css";

const app = new App({ name: "BreakMyDay Graphs", version: "0.1.0" });
const demoMode = new URLSearchParams(window.location.search).get("demo") === "1";
const demoCapped = new URLSearchParams(window.location.search).get("capped") === "1";
const demoDigest = new URLSearchParams(window.location.search).get("digest") === "1";
const demoFold = new URLSearchParams(window.location.search).get("fold") === "1";
type OfflineGraphs = { exploration: unknown; coverage: unknown; asset_refs?: Record<string, unknown> };
const offlineElement = document.querySelector<HTMLScriptElement>("#artex-snapshot-data");
let offlineGraphs: OfflineGraphs | null = null;
let offlineError = "";
if (offlineElement) {
  try {
    const parsed: unknown = JSON.parse(offlineElement.textContent ?? "");
    if (!parsed || typeof parsed !== "object" || !("exploration" in parsed) || !("coverage" in parsed)) {
      throw new Error("The offline snapshot is missing exploration or coverage data.");
    }
    offlineGraphs = parsed as OfflineGraphs;
  } catch (error) {
    offlineError = error instanceof Error ? error.message : "The offline snapshot is invalid.";
  }
}
const offlineMode = Boolean(offlineElement);
const previewMode = offlineMode && window.location.hostname === "127.0.0.1"
  && /^\/graph\/[A-Za-z0-9_-]{32}$/.test(window.location.pathname);

function explorationFixture() {
  return demoDigest ? foldedDigestDemo : demoCapped ? cappedExplorationDemo : explorationDemo;
}
const appShell = document.querySelector<HTMLElement>(".app-shell")!;
const graphArea = document.querySelector<HTMLElement>(".graph-area")!;
const graphElement = document.querySelector<HTMLDivElement>("#graph")!;
const emptyElement = document.querySelector<HTMLDivElement>("#empty")!;
const stateElement = document.querySelector<HTMLDivElement>("#state")!;
const truncationElement = document.querySelector<HTMLDivElement>("#truncation")!;
const summaryElement = document.querySelector<HTMLSpanElement>("#summary")!;
const searchElement = document.querySelector<HTMLInputElement>("#search")!;
const explorationTab = document.querySelector<HTMLButtonElement>("#exploration-tab")!;
const coverageTab = document.querySelector<HTMLButtonElement>("#coverage-tab")!;
const settingsTab = document.querySelector<HTMLButtonElement>("#settings-tab")!;
const settingsArea = document.querySelector<HTMLElement>("#settings-area")!;
const searchLabel = document.querySelector<HTMLElement>(".search-label")!;
const fitButton = document.querySelector<HTMLButtonElement>("#fit")!;
const refreshButton = document.querySelector<HTMLButtonElement>("#refresh")!;
const fullscreenButton = document.querySelector<HTMLButtonElement>("#fullscreen")!;
const detailsElement = document.querySelector<HTMLElement>("#details")!;
const detailKind = document.querySelector<HTMLDivElement>("#detail-kind")!;
const detailTitle = document.querySelector<HTMLHeadingElement>("#detail-title")!;
const detailFields = document.querySelector<HTMLElement>("#detail-fields")!;
const coverageLegend = document.querySelector<HTMLElement>("#coverage-legend")!;
const coverageStats = document.querySelector<HTMLElement>("#coverage-stats")!;

let taskId = "";
let mode: GraphKind = "exploration";
let activeTab: GraphKind | "settings" = "exploration";
let graph: Core | null = null;
let flowRoot: Root | null = null;
let fitExploration: (() => void) | null = null;
let snapshot: GraphSnapshot | null = null;
let pending = false;
let foldTaskId = "";
const foldExpanded = new Map<string, number>();

function setDisplayMode(fullscreen: boolean): void {
  appShell.classList.toggle("fullscreen", fullscreen);
  fullscreenButton.textContent = fullscreen ? "Collapse" : "Expand";
  fullscreenButton.setAttribute("aria-pressed", String(fullscreen));
}

const palette: Record<string, string> = {
  begin: "#64748b", goal: "#10b981", intent: "#3b82f6", fact: "#f59e0b",
  finding: "#f43f5e", hint: "#8b5cf6", digest: "#14b8a6",
  company: "#64748b", root_domain: "#6366f1", subdomain: "#3b82f6",
  ip: "#0891b2", service: "#f59e0b", app: "#d946ef", endpoint: "#f43f5e",
};

const iconPaths: Record<string, string> = {
  company: '<path d="M3 21h18M5 21V5l7-3 7 3v16M9 9h1m4 0h1M9 13h1m4 0h1M9 17h1m4 0h1"/>',
  root_domain: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 0 0 20M12 2a15 15 0 0 1 0 20"/>',
  subdomain: '<circle cx="12" cy="4" r="2"/><circle cx="4" cy="18" r="2"/><circle cx="20" cy="18" r="2"/><path d="M11 6 5 16m8-10 6 10M6 18h12"/>',
  ip: '<rect x="2" y="3" width="20" height="8" rx="2"/><rect x="2" y="13" width="20" height="8" rx="2"/><path d="M6 7h.01M6 17h.01"/>',
  service: '<circle cx="12" cy="12" r="2"/><path d="M8 8a6 6 0 0 0 0 8m8-8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14m14-14a10 10 0 0 1 0 14"/>',
  app: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 9h20M7 4v5m4-5v5"/>',
  endpoint: '<path d="M9 7H7a5 5 0 0 0 0 10h2m6-10h2a5 5 0 0 1 0 10h-2M8 12h8"/>',
  fold: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
};

function iconUri(kind: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconPaths[kind] ?? iconPaths.fold}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function statusText(data: GraphSnapshot): string {
  const status = data.paused === true || data.taskStatus.toLowerCase() === "paused"
    ? "Paused"
    : data.taskStatus === "unknown" ? "State unknown" : data.taskStatus;
  return `${data.source} · ${status} · graph read only${offlineMode && !previewMode ? " · saved snapshot" : ""}`;
}

function updateTabs(): void {
  for (const [button, selected] of [[explorationTab, activeTab === "exploration"], [coverageTab, activeTab === "coverage"],
    [settingsTab, activeTab === "settings"]] as const) {
    button.classList.toggle("active", selected);
    button.setAttribute("aria-selected", String(selected));
  }
}

function showGraphArea(selectedMode: GraphKind): void {
  activeTab = selectedMode;
  settingsPanel.hide();
  appShell.classList.remove("settings-view");
  graphArea.hidden = false;
  settingsArea.hidden = true;
  searchLabel.hidden = false;
  fitButton.hidden = false;
  refreshButton.hidden = false;
  updateTabs();
}

function showDetails(node: DisplayNode): void {
  detailKind.textContent = `${node.kind} · ${node.state}${node.inherited ? " · inherited" : ""}`;
  detailTitle.textContent = node.label;
  detailFields.replaceChildren();
  for (const [name, value] of node.details) {
    const row = document.createElement("div");
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.textContent = name;
    dd.textContent = value.length > 12000 ? `${value.slice(0, 12000)}…` : value;
    row.append(dt, dd);
    detailFields.append(row);
  }
  detailsElement.hidden = false;
  if (mode === "coverage" && node.assetId) void appendAssetRefs(node);
}

function toolObject(result: unknown): Record<string, unknown> | null {
  if (!result || typeof result !== "object") return null;
  const value = result as { structuredContent?: unknown; content?: Array<{ type?: string; text?: string }> };
  if (value.structuredContent && typeof value.structuredContent === "object") return value.structuredContent as Record<string, unknown>;
  const text = value.content?.find((item) => item.type === "text")?.text;
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

const settingsTransport = previewMode
  ? previewSettingsTransport(window.location.pathname)
  : offlineMode
    ? readonlySettingsTransport(offlineGraphs?.exploration)
    : demoMode
      ? readonlySettingsTransport(explorationFixture())
      : mcpSettingsTransport((name, args) => app.callServerTool({ name, arguments: args }));
const settingsPanel = new SettingsPanel(settingsTransport, (selectedTaskId, previewUrl) => {
  taskId = selectedTaskId;
  if (previewMode) {
    const next = previewUrl ? new URL(previewUrl, window.location.href) : new URL(window.location.href);
    next.searchParams.set("task_id", selectedTaskId);
    window.history.replaceState(null, "", next.pathname + next.search);
  }
}, (state) => {
  const selected = state.task;
  if (activeTab === "settings") {
    stateElement.textContent = selected
      ? `${selected.name} · ${selected.status || "state unknown"} · model settings`
      : "BreakMyDay model settings · no task selected";
    stateElement.classList.toggle("paused", selected?.status === "paused");
    stateElement.classList.remove("error");
    summaryElement.textContent = selected ? `Model settings · task #${selected.id}` : "Model settings · choose or create a task";
  }
});

async function showSettings(): Promise<void> {
  activeTab = "settings";
  appShell.classList.add("settings-view");
  graphArea.hidden = true;
  settingsArea.hidden = false;
  searchLabel.hidden = true;
  fitButton.hidden = true;
  refreshButton.hidden = true;
  truncationElement.hidden = true;
  updateTabs();
  summaryElement.textContent = `Model settings · ${taskId ? `task #${taskId}` : "choose or create a task"}`;
  await settingsPanel.show(taskId);
}

async function appendAssetRefs(node: DisplayNode): Promise<void> {
  try {
    const data = demoMode ? {
      intents: [{ id: "3", summary: "Read the owner control", state: "done" }],
      facts: [{ id: "5", summary: "Synthetic marker confirmed", state: "confirmed" }],
      findings: [], truncated: false,
    } : offlineMode ? offlineGraphs?.asset_refs?.[node.assetId ?? ""] as Record<string, unknown> | undefined
      : toolObject(await app.callServerTool({ name: "artex_asset_refs", arguments: { task_id: taskId, asset_id: node.assetId } }));
    if (!data || detailsElement.hidden || detailTitle.textContent !== node.label) return;
    for (const kind of ["intents", "facts", "findings"] as const) {
      const items = data[kind];
      if (!Array.isArray(items) || !items.length) continue;
      const heading = document.createElement("h3");
      heading.textContent = `Related ${kind}`;
      heading.className = "asset-refs-title";
      detailFields.append(heading);
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const ref = item as Record<string, unknown>;
        const row = document.createElement("div");
        const dt = document.createElement("dt");
        const dd = document.createElement("dd");
        dt.textContent = `#${String(ref.id ?? "")}`;
        dd.textContent = `${String(ref.summary ?? "")} · ${String(ref.state ?? "")}`;
        row.append(dt, dd);
        detailFields.append(row);
      }
    }
    if (data.truncated === true) {
      const warning = document.createElement("p");
      warning.className = "asset-refs-warning";
      warning.textContent = "Linked research notes are capped; open the full graph to inspect all refs.";
      detailFields.append(warning);
    }
  } catch {
    // The asset details remain usable when this optional read tool is unavailable.
  }
}

function showFoldDetails(id: string, hidden: DisplayNode[], data: GraphSnapshot): void {
  detailKind.textContent = "Folded asset group";
  detailTitle.textContent = `${hidden.length} more ${assetKindLabel(hidden[0]?.kind ?? "asset", hidden.length)}`;
  detailFields.replaceChildren();
  for (const node of hidden.slice(0, 30)) {
    const row = document.createElement("div");
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.textContent = node.state;
    dd.textContent = node.label;
    row.append(dt, dd);
    detailFields.append(row);
  }
  const button = document.createElement("button");
  button.type = "button";
  button.className = "show-more";
  button.textContent = `Show more (+${FOLD_STEP})`;
  button.addEventListener("click", () => {
    const groupId = id.slice("fold:".length);
    foldExpanded.set(groupId, (foldExpanded.get(groupId) ?? 20) + FOLD_STEP);
    draw(data);
  });
  detailFields.append(button);
  detailsElement.hidden = false;
}

function applySearch(): void {
  if (snapshot?.kind === "exploration") {
    renderExploration(snapshot);
    const query = searchElement.value.trim().toLocaleLowerCase();
    if (!query) updateSummary(snapshot);
    else {
      const matches = snapshot.nodes.filter((node) => [node.id, node.kind, node.state, node.label]
        .join(" ").toLocaleLowerCase().includes(query));
      summaryElement.textContent = `${matches.length} of ${snapshot.nodes.length} returned nodes match · ${snapshot.totalNodes} total nodes`;
    }
    return;
  }
  if (!graph) return;
  const query = searchElement.value.trim().toLocaleLowerCase();
  const nodes = graph.nodes();
  nodes.removeClass("dimmed match");
  graph.edges().removeClass("dimmed");
  if (!query) {
    if (snapshot) updateSummary(snapshot);
    return;
  }
  const matches = nodes.filter((node) => {
    const text = [node.id(), node.data("kind"), node.data("label"), node.data("state")]
      .join(" ").toLocaleLowerCase();
    return text.includes(query);
  });
  nodes.not(matches).addClass("dimmed");
  matches.addClass("match");
  graph.edges().filter((edge) => edge.source().hasClass("dimmed") || edge.target().hasClass("dimmed"))
    .addClass("dimmed");
  summaryElement.textContent = `${matches.length} of ${nodes.length} rendered nodes match · ${snapshot?.totalNodes ?? nodes.length} total nodes`;
  if (matches.length === 1) graph.animate({ center: { eles: matches }, zoom: Math.max(graph.zoom(), 1) }, { duration: 250 });
}

function renderExploration(data: GraphSnapshot): void {
  if (!flowRoot) {
    graphElement.replaceChildren();
    flowRoot = createRoot(graphElement);
  }
  const nodes: TaskNode[] = data.nodes.map((node) => ({
    id: node.id, type: node.kind as ExploreKind, payload: node.payload,
    priority: node.priority ?? 0, state: node.state, origin: node.origin ?? "",
    ts: node.ts ?? "", source_task_id: node.sourceTaskId || undefined,
    inherited: node.inherited,
  }));
  const edges: TaskEdge[] = data.edges.map((edge) => ({ src: edge.source, dst: edge.target, rel: edge.label }));
  flowRoot.render(React.createElement(ExplorationGraph, {
    nodes, edges, className: "h-full", searchQuery: searchElement.value,
    onReady: (fitView: () => void) => { fitExploration = fitView; },
  }));
}

function updateSummary(data: GraphSnapshot): void {
  const kind = data.kind === "coverage" ? "asset coverage" : "exploration";
  const skipped = data.skippedEdges ? ` · ${data.skippedEdges} edges with unavailable endpoints not drawn` : "";
  summaryElement.textContent = `${kind} · ${data.returnedNodes} returned / ${data.totalNodes} total nodes · ${data.returnedEdges} returned / ${data.totalEdges} total edges${skipped}`;
}

function draw(data: GraphSnapshot): void {
  snapshot = data;
  mode = data.kind;
  graphArea.classList.toggle("coverage-mode", data.kind === "coverage");
  updateTabs();
  stateElement.textContent = statusText(data);
  stateElement.classList.toggle("paused", data.paused === true || data.taskStatus.toLowerCase() === "paused");
  stateElement.classList.remove("error");
  truncationElement.hidden = !data.truncated;
  if (data.truncated) {
    truncationElement.textContent = `Capped snapshot: ${data.returnedNodes} of ${data.totalNodes} nodes and ${data.returnedEdges} of ${data.totalEdges} edges returned. Some graph structure is unavailable in this view.`;
  }
  detailsElement.hidden = true;
  coverageLegend.hidden = data.kind !== "coverage";
  graph?.destroy();
  graph = null;

  if (data.kind === "exploration") {
    emptyElement.hidden = true;
    renderExploration(data);
    updateSummary(data);
    applySearch();
    return;
  }
  flowRoot?.unmount();
  flowRoot = null;
  fitExploration = null;
  graphElement.replaceChildren();
  if (foldTaskId !== data.taskId) {
    foldTaskId = data.taskId;
    foldExpanded.clear();
  }
  const inScope = data.nodes.filter((node) => node.state === "Tested" || node.state === "Untested").length;
  const tested = data.nodes.filter((node) => node.state === "Tested").length;
  const unclassified = data.nodes.filter((node) => node.state === "Scope unclassified").length;
  coverageStats.textContent = `In scope ${inScope} · Tested ${tested}${unclassified ? ` · Unclassified ${unclassified}` : ""}`;

  emptyElement.hidden = data.nodes.length > 0;
  if (data.nodes.length === 0) {
    emptyElement.textContent = `No ${mode === "coverage" ? "asset coverage" : "exploration"} nodes for task ${data.taskId || "this task"}.`;
    updateSummary(data);
    return;
  }

  const folded = foldCoverageGraph(data.nodes, data.edges, foldExpanded);
  const nodes = folded.nodes.map((node) => ({
    data: {
      id: node.id, kind: node.kind, label: node.label, state: node.state,
      color: node.state === "Tested" ? palette[node.kind] ?? "#64748b"
        : node.state === "Untested" ? "#94a3b8"
          : node.state === "Out of scope" ? "#e2e8f0" : "#cbd5e1",
      icon: iconUri(node.state === "Fold" ? "fold" : node.kind),
      size: ({ company: 46, root_domain: 38, subdomain: 30, ip: 28,
        service: 26, app: 26, endpoint: 22 } as Record<string, number>)[node.kind] ?? 26,
      ...(node.state === "Fold" ? { fold: true } : {}),
    },
  }));
  const edges = folded.edges.map((edge, index) => ({
    data: { id: `e:${index}:${edge.source}:${edge.target}`, source: edge.source, target: edge.target, label: edge.label },
  }));
  graph = cytoscape({
    container: graphElement,
    elements: [...nodes, ...edges],
    style: [
      { selector: "node", style: {
        "background-color": "data(color)", "border-color": "#64748b", "border-width": 1.5,
        "background-image": "data(icon)", "background-width": "55%", "background-height": "55%",
        "background-fit": "contain", "background-clip": "node",
        label: "data(label)", color: "#263247", "font-size": 10,
        "text-valign": "bottom", "text-margin-y": 8, "text-wrap": "ellipsis", "text-max-width": "150px",
        width: "data(size)", height: "data(size)", "text-background-color": "#ffffff", "text-background-opacity": 0.8,
        "text-background-padding": "3px", "text-background-shape": "roundrectangle",
      } },
      { selector: "node[state = 'Out of scope'], node[state = 'Scope unclassified'], node[fold]", style: { "border-style": "dashed" } },
      { selector: "node[state = 'Tested']", style: { "border-color": "#0f766e", "border-width": 2 } },
      { selector: "edge", style: {
        width: 1.2, "line-color": "#cbd5e1", "curve-style": "bezier", opacity: 0.8,
      } },
      { selector: "node.dimmed, edge.dimmed", style: { opacity: 0.13 } },
      { selector: "node.match", style: { "border-color": "#f59e0b", "border-width": 4, opacity: 1 } },
      { selector: "node:selected", style: { "border-color": "#0f172a", "border-width": 4 } },
    ],
    minZoom: 0.1,
    maxZoom: 3,
    wheelSensitivity: 0.18,
  });
  graph.on("tap", "node", (event) => {
    const id = event.target.id();
    const hidden = folded.hiddenByFold.get(id);
    if (hidden) showFoldDetails(id, hidden, data);
    else {
      const node = data.nodes.find((item) => item.id === id);
      if (node) showDetails(node);
    }
  });
  graph.on("tap", (event) => {
    if (event.target === graph) detailsElement.hidden = true;
  });
  if (demoMode) {
    (window as Window & { __artexDemoGraph?: { tapNode: (id: string) => void } }).__artexDemoGraph = {
      tapNode: (id: string) => { graph?.getElementById(id).emit("tap"); },
    };
  }
  graph.layout({
    name: "cose",
    randomize: false,
    nodeRepulsion: 10000,
    idealEdgeLength: 55,
    numIter: 600,
    animate: false,
  }).run();
  graph.fit(undefined, 34);
  if (graph.zoom() > 1) {
    graph.zoom(1);
    graph.center();
  }
  updateSummary(data);
  applySearch();
}

async function load(selectedMode: GraphKind): Promise<void> {
  mode = selectedMode;
  showGraphArea(selectedMode);
  if (previewMode) {
    if (!taskId || pending) return;
    pending = true;
    try {
      const response = await fetch(`${window.location.pathname}/api/${selectedMode}?task_id=${encodeURIComponent(taskId)}`,
        { credentials: "same-origin", cache: "no-store" });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(`Local graph request failed (${response.status}).`);
      draw(parseGraphResult(result, selectedMode, taskId));
    } catch (error) {
      stateElement.textContent = "Local graph unavailable";
      stateElement.classList.add("error");
      emptyElement.hidden = false;
      emptyElement.textContent = error instanceof Error ? error.message : "Could not load the selected task graph.";
    } finally { pending = false; }
    return;
  }
  if (offlineMode) {
    if (!offlineGraphs) return;
    const value = offlineGraphs[selectedMode];
    draw(parseGraphResult(value, selectedMode));
    return;
  }
  if (demoMode) {
    draw(parseGraphResult(selectedMode === "coverage" ? demoFold ? coverageFoldDemo : coverageDemo : explorationFixture(), selectedMode));
    return;
  }
  if (!taskId || pending) return;
  pending = true;
  stateElement.textContent = "Loading local graph state…";
  stateElement.classList.remove("error");
  try {
    const tool = mode === "coverage" ? "artex_coverage_graph" : "artex_exploration_graph";
    const result = await app.callServerTool({ name: tool, arguments: { task_id: taskId } });
    draw(parseGraphResult(result, selectedMode, taskId));
  } catch (error) {
    stateElement.textContent = "Graph unavailable · read only";
    stateElement.classList.add("error");
    truncationElement.hidden = true;
    emptyElement.hidden = false;
    emptyElement.textContent = error instanceof Error ? error.message : "Unable to load graph.";
  } finally {
    pending = false;
  }
}

explorationTab.addEventListener("click", () => { void load("exploration"); });
coverageTab.addEventListener("click", () => { void load("coverage"); });
settingsTab.addEventListener("click", () => { void showSettings(); });
document.querySelector<HTMLButtonElement>("#refresh")!.addEventListener("click", () => { void load(mode); });
if (offlineMode && !previewMode) document.querySelector<HTMLButtonElement>("#refresh")!.textContent = "Redraw";
document.querySelector<HTMLButtonElement>("#fit")!.addEventListener("click", () => {
  if (mode === "exploration") fitExploration?.();
  else graph?.fit(undefined, 34);
});
fullscreenButton.addEventListener("click", async () => {
  const fullscreen = !appShell.classList.contains("fullscreen");
  if (demoMode || offlineMode) {
    setDisplayMode(fullscreen);
    return;
  }
  const target = fullscreen ? "fullscreen" : "inline";
  const host = app.getHostContext();
  if (host?.availableDisplayModes && !host.availableDisplayModes.includes(target)) {
    stateElement.textContent = "Fullscreen unavailable in this host · read only";
    return;
  }
  try {
    const result = await app.requestDisplayMode({ mode: target });
    setDisplayMode(result.mode === "fullscreen");
  } catch {
    stateElement.textContent = "Fullscreen unavailable in this host · read only";
  }
});
document.querySelector<HTMLButtonElement>("#close-details")!.addEventListener("click", () => { detailsElement.hidden = true; });
searchElement.addEventListener("input", applySearch);

app.ontoolinput = (input) => {
  const args = input.arguments as { task_id?: unknown } | undefined;
  if (typeof args?.task_id === "string" || typeof args?.task_id === "number") taskId = String(args.task_id);
};
app.ontoolresult = (result) => {
  try {
    const parsed = parseGraphResult(result, mode, taskId);
    if (parsed.taskId) taskId = parsed.taskId;
    draw(parsed);
  } catch (error) {
    stateElement.textContent = "Graph unavailable · read only";
    stateElement.classList.add("error");
    truncationElement.hidden = true;
    emptyElement.textContent = error instanceof Error ? error.message : "Unable to load graph.";
    emptyElement.hidden = false;
  }
};
app.onhostcontextchanged = (context) => {
  if (context.theme) applyDocumentTheme(context.theme);
  if (context.displayMode) setDisplayMode(context.displayMode === "fullscreen");
};
app.onteardown = async () => {
  graph?.destroy();
  graph = null;
  flowRoot?.unmount();
  flowRoot = null;
  return {};
};

if (offlineMode) {
  if (offlineGraphs) {
    try {
      const initial = parseGraphResult(offlineGraphs.exploration, "exploration");
      taskId = initial.taskId;
      draw(initial);
    } catch (error) {
      offlineError = error instanceof Error ? error.message : "The offline snapshot is invalid.";
    }
  }
  if (offlineError) {
    stateElement.textContent = "Offline graph unavailable · read only";
    stateElement.classList.add("error");
    emptyElement.textContent = offlineError;
    emptyElement.hidden = false;
  }
} else if (demoMode) {
  taskId = "demo-1";
  draw(parseGraphResult(explorationFixture(), "exploration"));
} else {
  void app.connect().catch((error) => {
    stateElement.textContent = "View disconnected";
    stateElement.classList.add("error");
    emptyElement.textContent = error instanceof Error ? error.message : "Could not connect to host.";
    emptyElement.hidden = false;
  });
}
