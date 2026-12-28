import { App } from "@modelcontextprotocol/ext-apps";
import { applyHostAppearance } from "./appearance.ts";
import cytoscape, { type Core } from "cytoscape";
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { activityDemo, cappedExplorationDemo, coverageDemo, coverageFoldDemo, explorationDemo, foldedDigestDemo } from "./demo-fixtures.ts";
import { parseActivityResult, type ActivityEntry } from "./activity-data.ts";
import { parseKnowledgeResult, type KnowledgeEntry } from "./knowledge-data.ts";
import { dashboardVisualState } from "./dashboard-state.ts";
import { liveRefreshDelay } from "./live-refresh.ts";
import { FOLD_STEP, assetKindLabel, foldCoverageGraph } from "./coverage-fold.ts";
import { findingLineage } from "./finding-lineage.ts";
import { graphPayload, parseGraphResult, type DisplayNode, type GraphKind, type GraphSnapshot } from "./graph-data.ts";
import { ExplorationGraph } from "./upstream-exploration-graph.tsx";
import { SettingsPanel } from "./settings.ts";
import { setupNavigation } from "./navigation.ts";
import { mcpSettingsTransport, previewSettingsTransport, readonlySettingsTransport } from "./settings-transport.ts";
import type { Edge as TaskEdge, ExploreKind, TaskNode } from "./ui-shims.tsx";
import "./style.css";

const app = new App({ name: "BreakMyDay Graphs", version: "0.1.0" },
  { availableDisplayModes: ["inline", "fullscreen"] });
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
const previewMode = window.location.hostname === "127.0.0.1"
  && /^\/(?:dashboard|graph)\/[A-Za-z0-9_-]{32}$/.test(window.location.pathname);
const readOnlyLabel = offlineMode && !previewMode ? "Saved snapshot · read only"
  : demoMode ? "Synthetic demo · read only" : "";

function explorationFixture() {
  return demoDigest ? foldedDigestDemo : demoCapped ? cappedExplorationDemo : explorationDemo;
}
const appShell = document.querySelector<HTMLElement>(".app-shell")!;
const selectView = setupNavigation(appShell);
selectView("dashboard");
const dashboardSummary = document.querySelector<HTMLElement>("#dashboard-summary")!;
const dashboardError = document.querySelector<HTMLElement>("#dashboard-error")!;
const dashboardTasks = document.querySelector<HTMLElement>("#dashboard-tasks")!;
const dashboardSearch = document.querySelector<HTMLInputElement>("#dashboard-search")!;
const dashboardTab = document.querySelector<HTMLButtonElement>("#dashboard-tab")!;
const graphArea = document.querySelector<HTMLElement>(".graph-area")!;
const graphElement = document.querySelector<HTMLDivElement>("#graph")!;
const emptyElement = document.querySelector<HTMLDivElement>("#empty")!;
const stateElement = document.querySelector<HTMLDivElement>("#state")!;
const truncationElement = document.querySelector<HTMLDivElement>("#truncation")!;
const summaryElement = document.querySelector<HTMLSpanElement>("#summary")!;
const searchElement = document.querySelector<HTMLInputElement>("#search")!;
const explorationTab = document.querySelector<HTMLButtonElement>("#exploration-tab")!;
const coverageTab = document.querySelector<HTMLButtonElement>("#coverage-tab")!;
const findingsTab = document.querySelector<HTMLButtonElement>("#findings-tab")!;
const activityTab = document.querySelector<HTMLButtonElement>("#activity-tab")!;
const knowledgeTab = document.querySelector<HTMLButtonElement>("#knowledge-tab")!;
const settingsTab = document.querySelector<HTMLButtonElement>("#settings-tab")!;
const findingsCount = document.querySelector<HTMLElement>("#findings-count")!;
const findingsList = document.querySelector<HTMLElement>("#findings-list")!;
const findingLineageArea = document.querySelector<HTMLElement>("#finding-lineage")!;
const findingLineageTitle = document.querySelector<HTMLElement>("#finding-lineage-title")!;
const findingLineageDescription = document.querySelector<HTMLElement>("#finding-lineage-description")!;
const findingLineageGraph = document.querySelector<HTMLElement>("#finding-lineage-graph")!;
const activityCount = document.querySelector<HTMLElement>("#activity-count")!;
const activitySearch = document.querySelector<HTMLInputElement>("#activity-search")!;
const activityList = document.querySelector<HTMLElement>("#activity-list")!;
const knowledgeSearch = document.querySelector<HTMLInputElement>("#knowledge-search")!;
const knowledgeStatus = document.querySelector<HTMLElement>("#knowledge-status")!;
const knowledgeList = document.querySelector<HTMLElement>("#knowledge-list")!;
const knowledgeForm = document.querySelector<HTMLFormElement>("#knowledge-form")!;
if (readOnlyLabel) {
  knowledgeForm.closest("details")!.hidden = true;
  knowledgeSearch.closest<HTMLElement>(".knowledge-search-row")!.hidden = true;
}
const graphControls = document.querySelector<HTMLElement>(".graph-controls")!;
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
type ViewMode = GraphKind | "findings" | "activity";
let activeTab: ViewMode | "settings" | "dashboard" | "knowledge" = "dashboard";
let graph: Core | null = null;
let flowRoot: Root | null = null;
let explorationInput: { snapshot: GraphSnapshot; nodes: TaskNode[]; edges: TaskEdge[] } | null = null;
let lineageRoot: Root | null = null;
let fitExploration: (() => void) | null = null;
let snapshot: GraphSnapshot | null = null;
let liveGraphRead: { taskId: string; view: ViewMode; signature: string } | null = null;
let pending = false;
let queuedMode: ViewMode | null = null;
let activityEntries: ActivityEntry[] = [];
let foldTaskId = "";
const foldExpanded = new Map<string, number>();
let liveTimer: number | undefined;
let liveRunning = false;
let liveClosed = false;
let liveFailures = 0;
let findingsSignature = "";
let selectedFindingId = "";
let findingsTaskId = "";
type DashboardTask = { id: string; name: string; goal: string; mode: string; status: string;
  plannerModel: string; workerModel: string; workerLimit: number; running: number;
  queued: number; findings: number; lastActivityAt: string; plannerRunning: boolean;
  plannerAttention: "review" | "failed" | null; checkpointSummary: string; checkpointAt: string;
  campaignStatus: string; campaignMessage: string;
  usage: { measuredJobs: number; unmeasuredJobs: number; input: number; cached: number; output: number;
    promptChars: number; promptJobs: number };
  activeIntents: Array<{ id: string; state: string; summary: string }> };
let dashboardItems: DashboardTask[] = [];
let dashboardSignature = "";
let dashboardLoading = false;

function setDisplayMode(fullscreen: boolean): void {
  appShell.classList.toggle("fullscreen", fullscreen);
  fullscreenButton.title = fullscreen ? "Collapse" : "Expand";
  fullscreenButton.querySelector("span")!.textContent = fullscreenButton.title;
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
  const status = data.paused === true || data.taskStatus.toLowerCase() === "paused" || data.campaignStatus === "paused"
    ? data.runningIntents > 0 ? `Dispatch paused · ${data.runningIntents} worker${data.runningIntents === 1 ? "" : "s"} finishing`
      : "Paused"
    : data.taskStatus === "unknown" ? "State unknown" : data.taskStatus;
  if (offlineMode && !previewMode) return `${data.source} · ${status} · ${readOnlyLabel}`;
  return demoMode ? `${readOnlyLabel} · ${status}` : `${data.source} · ${status} · graph read only · live`;
}

function showArea(view: typeof activeTab): void {
  activeTab = view;
  selectView(view);
  if (view !== "settings") settingsPanel.hide();
  clearFindingLineage();
  graphControls.hidden = view !== "exploration" && view !== "coverage";
  refreshButton.hidden = view === "settings" || (view === "knowledge" && Boolean(readOnlyLabel))
    || (view === "activity" && offlineMode && !previewMode);
  truncationElement.hidden = true;
  stateElement.classList.remove("error", "paused");
}

function showKnowledgeArea(): void {
  showArea("knowledge");
  stateElement.textContent = readOnlyLabel || "Shared across tasks";
  knowledgeStatus.hidden = Boolean(readOnlyLabel);
  void refreshKnowledge();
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

async function readKnowledge(query: string): Promise<KnowledgeEntry[]> {
  if (demoMode || (offlineMode && !previewMode)) return [];
  if (previewMode) {
    const suffix = query ? `?query=${encodeURIComponent(query)}` : "";
    const response = await fetch(`${window.location.pathname}/api/knowledge${suffix}`,
      { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) throw new Error(`Local knowledge request failed (${response.status}).`);
    return parseKnowledgeResult(await response.json());
  }
  const result = await app.callServerTool({ name: query ? "artex_knowledge_search" : "artex_knowledge_list",
    arguments: query ? { query, limit: 20 } : { limit: 100 } });
  if (result.isError) {
    const detail = result.content?.find(block => block.type === "text");
    throw new Error(detail?.type === "text" ? detail.text : "Knowledge request failed.");
  }
  return parseKnowledgeResult(result);
}

async function writeKnowledge(route: "knowledge" | "knowledge/update", name: string,
  args: Record<string, unknown>): Promise<void> {
  if (previewMode) {
    const stateResponse = await fetch(`${window.location.pathname}/api/state`,
      { credentials: "same-origin", cache: "no-store" });
    if (!stateResponse.ok) throw new Error("Local settings session expired.");
    const state = await stateResponse.json() as { csrf_token?: string; csrf?: string };
    const response = await fetch(`${window.location.pathname}/api/${route}`, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-Artex-CSRF": state.csrf_token ?? state.csrf ?? "" },
      body: JSON.stringify(args),
    });
    if (!response.ok) {
      const result = await response.json() as { error?: string };
      throw new Error(result.error || `Knowledge write failed (${response.status}).`);
    }
    return;
  }
  const result = await app.callServerTool({ name, arguments: {
    ...args, actor: "BreakMyDay UI", provenance: "MCP App shared knowledge editor" } });
  if (result.isError) {
    const detail = result.content?.find(block => block.type === "text");
    throw new Error(detail?.type === "text" ? detail.text : "Knowledge write failed.");
  }
}

function renderKnowledge(entries: KnowledgeEntry[]): void {
  knowledgeList.replaceChildren();
  knowledgeStatus.textContent = `${entries.length} lesson${entries.length === 1 ? "" : "s"} ${knowledgeSearch.value.trim() ? "matched" : "in the recent archive"}.`;
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.textContent = demoMode || (offlineMode && !previewMode)
      ? "Shared knowledge requires a live BreakMyDay connection."
      : "No matching lessons yet. Add a shareable, source-linked decision below.";
    knowledgeList.append(empty);
  }
  for (const entry of entries) {
    const card = document.createElement("article");
    card.className = "knowledge-card";
    const title = document.createElement("h3");
    title.textContent = entry.title;
    card.append(title);
    for (const [label, value] of [["Lesson", entry.summary], ["Applies", entry.applicability],
      ["Falsifier", entry.falsifier], ["Source", entry.sourceRef]] as const) {
      const p = document.createElement("p");
      const strong = document.createElement("strong");
      strong.textContent = `${label}: `;
      p.append(strong, value);
      card.append(p);
    }
    const meta = document.createElement("div");
    meta.className = "knowledge-card-meta";
    for (const value of [`#${entry.id}`, entry.kind.replaceAll("_", " "),
      entry.evidenceLevel.replaceAll("_", " "), entry.status,
      ...entry.tags]) {
      const chip = document.createElement("span");
      chip.textContent = value;
      meta.append(chip);
    }
    card.append(meta);
    if (entry.status === "active" && !demoMode && !(offlineMode && !previewMode)) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary";
      button.textContent = "Supersede lesson";
      button.addEventListener("click", () => { void (async () => {
        button.disabled = true;
        try {
          await writeKnowledge("knowledge/update", "artex_knowledge_update",
            { id: entry.id, expected_version: entry.version, status: "superseded" });
          await refreshKnowledge();
        } catch (error) {
          knowledgeStatus.textContent = error instanceof Error ? error.message : "Could not supersede lesson.";
          button.disabled = false;
        }
      })(); });
      card.append(button);
    }
    knowledgeList.append(card);
  }
}

async function refreshKnowledge(): Promise<void> {
  knowledgeStatus.textContent = "Loading shared knowledge…";
  try { renderKnowledge(await readKnowledge(knowledgeSearch.value.trim())); }
  catch (error) {
    knowledgeStatus.textContent = error instanceof Error ? error.message : "Knowledge is unavailable.";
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
    stateElement.textContent = readOnlyLabel || (selected
      ? `${selected.name} · ${selected.status || "state unknown"} · model settings`
      : "Model settings · no task selected");
    stateElement.classList.toggle("paused", selected?.status === "paused");
    stateElement.classList.remove("error");
    summaryElement.textContent = selected ? `Model settings · task #${selected.id}` : "Model settings · choose or create a task";
  }
});

function dashboardTask(value: unknown): DashboardTask | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const usage = row.campaign_usage && typeof row.campaign_usage === "object"
    ? row.campaign_usage as Record<string, unknown> : {};
  const usageTotal = usage.total && typeof usage.total === "object"
    ? usage.total as Record<string, unknown> : {};
  const promptUsage = usage.prompt_chars && typeof usage.prompt_chars === "object"
    ? usage.prompt_chars as Record<string, unknown> : {};
  const id = String(row.id ?? "");
  if (!id) return null;
  const number = (input: unknown): number => {
    const result = Number(input);
    return Number.isSafeInteger(result) && result >= 0 ? result : 0;
  };
  const activeIntents = Array.isArray(row.active_intents) ? row.active_intents.slice(0, 64)
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map(item => ({ id: String(item.id ?? ""), state: String(item.state ?? ""),
      summary: String(item.summary ?? "Untitled assignment").slice(0, 180) })) : [];
  return { id, name: String(row.name ?? `Task #${id}`), goal: String(row.goal ?? ""),
    mode: String(row.mode ?? ""), status: String(row.status ?? "unknown"),
    plannerModel: String(row.planner_model ?? "inherit"), workerModel: String(row.worker_model ?? "inherit"),
    workerLimit: number(row.max_parallel_workers), running: number(row.running_intents),
    queued: number(row.queued_intents), findings: number(row.confirmed_findings),
    lastActivityAt: String(row.last_activity_at ?? row.updated_at ?? ""),
    plannerRunning: row.planner_running === true,
    plannerAttention: row.planner_attention === "review" || row.planner_attention === "failed"
      ? row.planner_attention : null,
    campaignStatus: row.campaign_waiting_for_evidence === true
      ? "waiting_for_evidence" : String(row.campaign_status ?? "not_started"),
    campaignMessage: String(row.campaign_message ?? "").slice(0, 1200),
    usage: { measuredJobs: number(usage.measured_jobs), unmeasuredJobs: number(usage.unmeasured_jobs),
      input: number(usageTotal.inputTokens), cached: number(usageTotal.cachedInputTokens),
      output: number(usageTotal.outputTokens), promptChars: number(promptUsage.total),
      promptJobs: number(promptUsage.measured_jobs) },
    checkpointSummary: typeof row.checkpoint_summary === "string" ? row.checkpoint_summary.slice(0, 600) : "",
    checkpointAt: typeof row.checkpoint_at === "string" ? row.checkpoint_at : "",
    activeIntents };
}

async function readDashboard(): Promise<DashboardTask[]> {
  let result: unknown;
  if (previewMode) {
    const response = await fetch(`${window.location.pathname}/api/dashboard`,
      { credentials: "same-origin", cache: "no-store" });
    result = await response.json();
    if (!response.ok) throw new Error(`Local dashboard request failed (${response.status}).`);
  } else if (offlineMode || demoMode) {
    const state = await settingsTransport.read(taskId);
    result = { tasks: state.tasks };
  } else {
    result = await app.callServerTool({ name: "artex_dashboard", arguments: {} });
  }
  const data = toolObject(result) ?? result as Record<string, unknown>;
  if (!Array.isArray(data?.tasks)) throw new Error("BreakMyDay did not return a task list.");
  return data.tasks.map(dashboardTask).filter((item): item is DashboardTask => item !== null);
}

function dashboardButton(label: string, task: DashboardTask, view: ViewMode | "settings"): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.view = view;
  button.textContent = label;
  button.setAttribute("aria-label", `${label} for ${task.name}`);
  button.addEventListener("click", () => {
    taskId = task.id;
    if (previewMode) {
      const next = new URL(window.location.href);
      next.searchParams.set("task_id", task.id);
      window.history.replaceState(null, "", next.pathname + next.search);
    }
    if (view === "settings") void showSettings();
    else void load(view);
  });
  return button;
}

function renderDashboard(): void {
  const query = dashboardSearch.value.trim().toLowerCase();
  const items = dashboardItems.filter(item => !query || [item.name, item.goal, item.mode, item.status,
    dashboardVisualState(item).label,
    item.id, item.checkpointSummary, item.campaignStatus, item.campaignMessage]
    .some(value => value.toLowerCase().includes(query)));
  const focused = document.activeElement;
  const focusedCard = focused?.closest<HTMLElement>(".dashboard-card");
  const focusedView = focused?.getAttribute("data-view");
  const clearing = focused?.matches(".dashboard-empty button");
  const total = dashboardItems.length;
  const open = dashboardItems.filter(item => item.status === "open").length;
  const running = dashboardItems.reduce((sum, item) => sum + item.running, 0);
  const planners = dashboardItems.filter(item => item.plannerRunning).length;
  const findings = dashboardItems.reduce((sum, item) => sum + item.findings, 0);
  if (query) {
    dashboardSummary.textContent = `Showing ${items.length} of ${total} task${total === 1 ? "" : "s"}`;
  } else {
    const summary = document.createDocumentFragment();
    for (const [value, label] of [
      [total, total === 1 ? "task" : "tasks"], [open, "open"],
      [planners, planners === 1 ? "planner running" : "planners running"],
      [running, running === 1 ? "worker intent running" : "worker intents running"],
      [findings, findings === 1 ? "confirmed finding" : "confirmed findings"],
    ] as const) {
      const item = document.createElement("span");
      const number = document.createElement("strong");
      number.textContent = String(value);
      item.append(number, ` ${label}`);
      summary.append(item);
    }
    if (dashboardSummary.textContent !== summary.textContent) dashboardSummary.replaceChildren(summary);
  }
  dashboardTasks.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "dashboard-empty";
    empty.textContent = query ? "No tasks match your search." : "No tasks yet. Open Model settings to create a paused task.";
    if (query) {
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "secondary";
      clear.textContent = "Clear search";
      clear.addEventListener("click", () => {
        dashboardSearch.value = "";
        renderDashboard();
        dashboardSearch.focus();
      });
      empty.append(clear);
    }
    dashboardTasks.append(empty);
    if (clearing) empty.querySelector("button")?.focus({ preventScroll: true });
    if (focusedCard) dashboardSearch.focus({ preventScroll: true });
    return;
  }
  for (const task of items) {
    const card = document.createElement("article");
    card.className = "dashboard-card";
    const visualState = dashboardVisualState(task);
    card.dataset.status = visualState.tone;
    card.dataset.taskId = task.id;
    const head = document.createElement("div");
    head.className = "dashboard-card-head";
    const title = document.createElement("h3");
    title.textContent = task.name;
    const status = document.createElement("span");
    status.className = "dashboard-card-status";
    status.textContent = visualState.label;
    head.append(title, status);
    const goal = document.createElement("p");
    goal.className = "dashboard-card-goal";
    goal.textContent = task.goal;
    goal.title = task.goal;
    const meta = document.createElement("div");
    meta.className = "dashboard-card-meta";
    for (const label of [`#${task.id}`, task.mode, `Campaign ${task.campaignStatus.replaceAll("_", " ")}`,
      `Planner ${task.plannerModel}`, `Workers ${task.workerModel}`]) {
      if (!label.trim()) continue;
      const chip = document.createElement("span");
      chip.textContent = label;
      meta.append(chip);
    }
    const stats = document.createElement("div");
    stats.className = "dashboard-card-stats";
    for (const [value, label] of [[task.running, "running"], [task.queued, "queued"],
      [task.findings, "findings"], [task.workerLimit, "worker limit"]] as const) {
      const span = document.createElement("span");
      const strong = document.createElement("strong");
      strong.textContent = String(value);
      span.append(strong, ` ${label}`);
      stats.append(span);
    }
    const current = document.createElement("section");
    current.className = "dashboard-card-current";
    const currentHeading = document.createElement("h4");
    currentHeading.textContent = "Current work";
    current.append(currentHeading);
    if (task.campaignStatus !== "not_started") {
      const campaign = document.createElement("p");
      campaign.textContent = `Planner queue: ${task.campaignStatus.replaceAll("_", " ")}${task.campaignMessage ? ` · ${task.campaignMessage}` : ""}`;
      current.append(campaign);
      if (task.usage.measuredJobs + task.usage.unmeasuredJobs > 0) {
        const usage = document.createElement("p");
        usage.textContent = task.usage.measuredJobs > 0
          ? `Recorded usage: ${task.usage.input.toLocaleString()} input tokens ` +
            `(${task.usage.cached.toLocaleString()} cached), ${task.usage.output.toLocaleString()} output. ` +
            `Coverage: ${task.usage.measuredJobs}/${task.usage.measuredJobs + task.usage.unmeasuredJobs} runs.`
          : `Token totals unavailable for ${task.usage.unmeasuredJobs} runs.`;
        current.append(usage);
        if (task.usage.promptJobs > 0) {
          const prompt = document.createElement("p");
          prompt.textContent = `Prompt text sent: ${task.usage.promptChars.toLocaleString()} characters across ${task.usage.promptJobs} runs.`;
          current.append(prompt);
        }
      }
    }
    if (task.plannerRunning) {
      const planner = document.createElement("p");
      planner.textContent = "Planner is choosing the next assignments.";
      current.append(planner);
    } else if (task.plannerAttention && task.campaignStatus === "not_started") {
      const planner = document.createElement("p");
      planner.textContent = task.plannerAttention === "failed"
        ? "Planner stopped with an error. Main chat needs to review it."
        : "Planner finished. Main chat needs to review its decision.";
      current.append(planner);
    }
    if (task.activeIntents.length) {
      const list = document.createElement("ul");
      for (const intent of task.activeIntents) {
        const item = document.createElement("li");
        const label = document.createElement("span");
        label.textContent = intent.summary;
        const state = document.createElement("small");
        state.textContent = intent.state === "running" ? "Running" : "Queued";
        item.append(label, state);
        list.append(item);
      }
      current.append(list);
      const hidden = Math.max(0, task.running + task.queued - task.activeIntents.length);
      if (hidden) {
        const more = document.createElement("p");
        more.textContent = `${hidden} more assignment${hidden === 1 ? "" : "s"}; open Exploration graph for the full list.`;
        current.append(more);
      }
    } else if (!task.plannerRunning && !task.plannerAttention && task.campaignStatus === "not_started") {
      const idle = document.createElement("p");
      idle.textContent = task.status === "paused" ? "Paused. No active work." : "No active job. See Activity for the latest result.";
      current.append(idle);
    }
    const actions = document.createElement("div");
    actions.className = "dashboard-card-actions";
    actions.append(dashboardButton("Exploration graph", task, "exploration"),
      dashboardButton("Asset coverage", task, "coverage"),
      dashboardButton("Findings", task, "findings"),
      dashboardButton("Activity", task, "activity"),
      dashboardButton("Models & queue", task, "settings"));
    const checkpoint = document.createElement("section");
    checkpoint.className = "dashboard-card-checkpoint";
    if (task.checkpointSummary) {
      const label = document.createElement("h4");
      label.textContent = "Latest decision";
      const summary = document.createElement("p");
      summary.textContent = task.checkpointSummary;
      checkpoint.append(label, summary);
      if (task.checkpointAt) checkpoint.title = `Recorded ${task.checkpointAt}`;
    }
    const hasCurrentWork = task.campaignStatus !== "not_started" || task.plannerRunning
      || Boolean(task.plannerAttention) || task.activeIntents.length > 0;
    const body = document.createElement("div");
    body.className = "dashboard-card-body";
    body.append(head);
    if (task.goal) body.append(goal);
    if (hasCurrentWork || !task.checkpointSummary) body.append(current);
    if (task.checkpointSummary) body.append(checkpoint);
    body.append(meta);
    const footer = document.createElement("div");
    footer.className = "dashboard-card-footer";
    footer.append(stats, actions);
    card.append(body, footer);
    dashboardTasks.append(card);
    if (focusedCard?.dataset.taskId === task.id) {
      const sameAction = Array.from(actions.children).find(action => action.getAttribute("data-view") === focusedView);
      if (sameAction instanceof HTMLButtonElement) sameAction.focus({ preventScroll: true });
    }
  }
  if ((focusedCard || clearing) && document.activeElement === document.body) dashboardSearch.focus({ preventScroll: true });
}

async function refreshDashboard(force = false): Promise<void> {
  if (dashboardLoading) return;
  dashboardLoading = true;
  try {
    const items = await readDashboard();
    if (activeTab !== "dashboard") return;
    const signature = JSON.stringify(items);
    if (force || signature !== dashboardSignature) {
      dashboardSignature = signature;
      dashboardItems = items;
      renderDashboard();
    }
    const label = readOnlyLabel || "Local tasks · live";
    if (stateElement.textContent !== label) stateElement.textContent = label;
    stateElement.classList.remove("error", "paused");
    dashboardError.hidden = true;
    dashboardSummary.hidden = false;
    summaryElement.textContent = `Dashboard · ${items.length} task${items.length === 1 ? "" : "s"}`;
  } catch (error) {
    if (activeTab !== "dashboard") return;
    const message = error instanceof Error ? error.message : "Unable to load tasks.";
    if (!stateElement.classList.contains("error")) stateElement.textContent = "Dashboard unavailable";
    stateElement.classList.add("error");
    showDashboardError(message);
  } finally { dashboardLoading = false; }
}

function showDashboardError(message: string): void {
  dashboardSummary.hidden = !dashboardSignature;
  const detail = dashboardSignature ? `Showing the last available tasks. ${message}` : message;
  if (dashboardError.textContent !== detail) dashboardError.textContent = detail;
  dashboardError.hidden = false;
}

async function showDashboard(): Promise<void> {
  showArea("dashboard");
  stateElement.textContent = readOnlyLabel || "Loading tasks…";
  await refreshDashboard(true);
}

async function showSettings(): Promise<void> {
  showArea("settings");
  stateElement.textContent = readOnlyLabel || "Model settings";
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
  if (explorationInput?.snapshot !== data) {
    explorationInput = {
      snapshot: data,
      nodes: toTaskNodes(data.nodes),
      edges: data.edges.map((edge) => ({ src: edge.source, dst: edge.target, rel: edge.label })),
    };
  }
  flowRoot.render(React.createElement(ExplorationGraph, {
    key: data.taskId,
    nodes: explorationInput.nodes, edges: explorationInput.edges,
    className: "h-full", searchQuery: searchElement.value,
    onReady: (fitView: () => void) => { fitExploration = fitView; },
  }));
}

function toTaskNodes(nodes: DisplayNode[]): TaskNode[] {
  return nodes.map((node) => ({
    id: node.id, type: node.kind as ExploreKind, payload: node.payload,
    priority: node.priority ?? 0, state: node.state, origin: node.origin ?? "",
    ts: node.ts ?? "", source_task_id: node.sourceTaskId || undefined,
    inherited: node.inherited,
  }));
}

function findingPayload(node: DisplayNode): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(node.payload ?? "");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown> : {};
  } catch { return {}; }
}

function findingField(payload: Record<string, unknown>, ...names: string[]): string {
  for (const name of names) {
    const value = payload[name];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 600);
  }
  return "";
}

function findingEvidenceRefs(payload: Record<string, unknown>): string[] {
  const refs: string[] = [];
  for (const name of ["evidence_ref", "evidence_refs", "proof_ref", "proof_refs", "report_ref"]) {
    const value = payload[name];
    if (typeof value === "string") refs.push(value);
    else if (Array.isArray(value)) refs.push(...value.filter((item): item is string => typeof item === "string"));
  }
  return [...new Set(refs.map((ref) => ref.trim()).filter(Boolean))].slice(0, 4).map((ref) => ref.slice(0, 180));
}

function findingElement<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, label = ""):
  HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = label;
  return element;
}

function clearFindingLineage(): void {
  lineageRoot?.unmount();
  lineageRoot = null;
  findingLineageGraph.replaceChildren();
  findingLineageArea.hidden = true;
}

function selectFinding(data: GraphSnapshot, finding: DisplayNode, card: HTMLElement): void {
  selectedFindingId = finding.id;
  for (const item of findingsList.querySelectorAll(".finding-card")) item.classList.remove("selected");
  card.classList.add("selected");
  const lineage = findingLineage(data, finding.id);
  findingLineageTitle.textContent = `Path to finding #${finding.id}`;
  findingLineageDescription.textContent = `${lineage.nodes.length} connected nodes · ${lineage.edges.length} links`
    + (lineage.truncated ? " · path limited to 120 nodes" : "")
    + (data.truncated ? " · source snapshot capped" : "");
  findingLineageArea.hidden = false;
  if (!lineageRoot) lineageRoot = createRoot(findingLineageGraph);
  lineageRoot.render(React.createElement(ExplorationGraph, {
    key: `${data.taskId}:${finding.id}`,
    nodes: toTaskNodes(lineage.nodes),
    edges: lineage.edges.map((edge) => ({ src: edge.source, dst: edge.target, rel: edge.label })),
    className: "h-full", emptyHint: "No linked path is recorded for this finding.", searchQuery: "",
  }));
}

function renderFindings(data: GraphSnapshot): void {
  if (data.kind !== "exploration") throw new Error("Findings require an exploration snapshot.");
  clearRenderedGraph();
  if (findingsTaskId !== data.taskId) {
    clearFindingLineage();
    selectedFindingId = "";
    findingsTaskId = data.taskId;
  }
  findingsList.replaceChildren();
  stateElement.textContent = statusText(data);
  stateElement.classList.toggle("paused", data.paused === true || data.taskStatus.toLowerCase() === "paused" || data.campaignStatus === "paused");
  stateElement.classList.remove("error");
  const findings = data.nodes.filter((node) => node.kind === "finding");
  findingsCount.textContent = `Showing ${findings.length} finding ${findings.length === 1 ? "node" : "nodes"}`
    + ` from ${data.returnedNodes} returned exploration nodes${data.truncated ? " · snapshot capped" : ""}.`;
  summaryElement.textContent = `Findings · ${findings.length} returned · task #${data.taskId || taskId}`;
  truncationElement.hidden = !data.truncated;
  if (data.truncated) {
    truncationElement.textContent = `Capped exploration snapshot: ${data.returnedNodes} of ${data.totalNodes} nodes returned. Findings outside this snapshot may not appear here.`;
  }
  if (!findings.length) {
    findingsList.append(findingElement("p", "finding-empty", data.truncated
      ? "No finding nodes appear in the returned snapshot. Other findings may exist beyond the cap."
      : "No findings recorded for this task yet. This view updates when a verified finding is added."));
    return;
  }
  for (const finding of findings) {
    const payload = findingPayload(finding);
    const card = findingElement("article", "finding-card");
    const head = findingElement("div", "finding-card-head");
    head.append(findingElement("span", "", `#${finding.id}${finding.inherited ? " · inherited" : ""}`),
      findingElement("span", "finding-card-state", finding.state || "state unknown"));
    card.append(head, findingElement("h3", "", finding.label));
    const detail = [finding.origin ? `Origin: ${finding.origin}` : "", finding.ts ? `Created: ${finding.ts}` : "",
      typeof finding.priority === "number" ? `Priority: ${finding.priority}` : ""].filter(Boolean).join(" · ");
    if (detail) card.append(findingElement("p", "", detail));
    const impact = findingField(payload, "impact", "attacker_impact", "effect");
    if (impact) card.append(findingElement("p", "finding-impact", `Impact: ${impact}`));
    const refs = findingEvidenceRefs(payload);
    if (refs.length) card.append(findingElement("p", "finding-evidence", `Evidence references (text only): ${refs.join(" · ")}`));
    const actions = findingElement("div", "finding-card-actions");
    const lineageButton = findingElement("button", "", "View lineage");
    lineageButton.type = "button";
    lineageButton.addEventListener("click", () => selectFinding(data, finding, card));
    const graphButton = findingElement("button", "", "Find in graph");
    graphButton.type = "button";
    graphButton.addEventListener("click", () => {
      searchElement.value = finding.id;
      void load("exploration");
    });
    actions.append(lineageButton, graphButton);
    card.append(actions);
    findingsList.append(card);
  }
  const selectedIndex = Math.max(0, findings.findIndex(finding => finding.id === selectedFindingId));
  const selectedCard = findingsList.querySelectorAll<HTMLElement>(".finding-card")[selectedIndex];
  if (selectedCard) selectFinding(data, findings[selectedIndex], selectedCard);
}

function showFindingsError(error: unknown, title: string, fallback: string): void {
  clearRenderedGraph();
  clearFindingLineage();
  findingsList.replaceChildren(findingElement("p", "finding-empty", error instanceof Error ? error.message : fallback));
  findingsCount.textContent = "Findings could not be loaded.";
  stateElement.textContent = title;
  stateElement.classList.add("error");
  summaryElement.textContent = "Findings unavailable";
}

function drawActivityList(): void {
  const query = activitySearch.value.trim().toLocaleLowerCase();
  const visible = query ? activityEntries.filter((entry) =>
    [entry.kind, entry.summary, entry.actor, entry.provenance, entry.createdAt]
      .join(" ").toLocaleLowerCase().includes(query)) : activityEntries;
  activityList.replaceChildren();
  activityCount.textContent = `Showing ${visible.length} of ${activityEntries.length} recent events · newest first.`;
  summaryElement.textContent = `Activity · ${visible.length} shown / ${activityEntries.length} recent entries · task #${taskId}`;
  if (!visible.length) {
    activityList.append(findingElement("p", "activity-empty", query
      ? "No activity matches this filter."
      : "No activity has been recorded for this task yet."));
    return;
  }
  for (const entry of visible) {
    const card = findingElement("article", "activity-item");
    const head = findingElement("div", "activity-item-head");
    head.append(findingElement("span", "activity-kind", entry.kind.replaceAll("_", " ")),
      findingElement("span", "", `#${entry.id}${entry.createdAt ? ` · ${entry.createdAt}` : ""}`));
    card.append(head, findingElement("p", "", entry.summary || "Activity recorded"));
    const meta = [entry.actor ? `Actor: ${entry.actor}` : "", entry.provenance ? `Provenance: ${entry.provenance}` : ""]
      .filter(Boolean).join(" · ");
    if (meta) card.append(findingElement("div", "activity-meta", meta));
    activityList.append(card);
  }
}

function renderActivity(entries: ActivityEntry[]): void {
  clearRenderedGraph();
  activityEntries = entries;
  activitySearch.disabled = false;
  stateElement.textContent = readOnlyLabel || "Local task activity · read only";
  stateElement.classList.remove("error", "paused");
  truncationElement.hidden = true;
  drawActivityList();
}

function showActivityError(error: unknown, title: string, fallback: string): void {
  clearRenderedGraph();
  activityEntries = [];
  activitySearch.disabled = false;
  activityList.replaceChildren(findingElement("p", "activity-empty", error instanceof Error ? error.message : fallback));
  activityCount.textContent = "Activity could not be loaded.";
  stateElement.textContent = title;
  stateElement.classList.remove("paused");
  stateElement.classList.add("error");
  summaryElement.textContent = "Activity unavailable";
}

function showOfflineActivity(): void {
  clearRenderedGraph();
  activityEntries = [];
  activitySearch.disabled = true;
  activityList.replaceChildren(findingElement("p", "activity-empty",
    "Activity requires a live local task connection. Open this task in BreakMyDay to see its timeline."));
  activityCount.textContent = "Activity is not included in saved graph snapshots.";
  stateElement.textContent = "Saved snapshot · activity unavailable";
  stateElement.classList.remove("error", "paused");
  summaryElement.textContent = "Activity · live view required";
}

function updateSummary(data: GraphSnapshot): void {
  const kind = data.kind === "coverage" ? "asset coverage" : "exploration";
  const skipped = data.skippedEdges ? ` · ${data.skippedEdges} edges with unavailable endpoints not drawn` : "";
  summaryElement.textContent = `${kind} · ${data.returnedNodes} returned / ${data.totalNodes} total nodes · ${data.returnedEdges} returned / ${data.totalEdges} total edges${skipped}`;
}

function clearRenderedGraph(): void {
  graph?.destroy();
  graph = null;
  flowRoot?.unmount();
  flowRoot = null;
  fitExploration = null;
  graphElement.replaceChildren();
  snapshot = null;
  detailsElement.hidden = true;
  coverageLegend.hidden = true;
  coverageStats.textContent = "";
  truncationElement.hidden = true;
  summaryElement.textContent = "Graph unavailable";
}

function showGraphError(error: unknown, title: string, fallback: string): void {
  clearRenderedGraph();
  stateElement.textContent = title;
  stateElement.classList.add("error");
  emptyElement.textContent = error instanceof Error ? error.message : fallback;
  emptyElement.hidden = false;
}

function draw(data: GraphSnapshot): void {
  const previousCoverage = graph && snapshot?.kind === "coverage" && snapshot.taskId === data.taskId
    ? { positions: new Map(graph.nodes().map(node => [node.id(), { ...node.position() }] as const)),
      pan: { ...graph.pan() }, zoom: graph.zoom() } : null;
  snapshot = data;
  mode = data.kind;
  graphArea.classList.toggle("coverage-mode", data.kind === "coverage");
  stateElement.textContent = statusText(data);
  stateElement.classList.toggle("paused", data.paused === true || data.taskStatus.toLowerCase() === "paused" || data.campaignStatus === "paused");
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
    if (data.nodes.length === 0) {
      flowRoot?.unmount();
      flowRoot = null;
      fitExploration = null;
      graphElement.replaceChildren();
      emptyElement.textContent = `No exploration nodes yet for task ${data.taskId || "this task"}. Open Model settings to start or resume it; progress appears here automatically.`;
      emptyElement.hidden = false;
      updateSummary(data);
      return;
    }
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
  if (previousCoverage) {
    graph.nodes().forEach(node => {
      const position = previousCoverage.positions.get(node.id());
      if (position) node.position(position);
    });
    graph.zoom(previousCoverage.zoom);
    graph.pan(previousCoverage.pan);
  } else {
    graph.fit(undefined, 34);
    if (graph.zoom() > 1) {
      graph.zoom(1);
      graph.center();
    }
  }
  updateSummary(data);
  applySearch();
}

function present(data: GraphSnapshot, selectedView: GraphKind | "findings"): void {
  if (selectedView === "findings") {
    findingsSignature = JSON.stringify(data);
    renderFindings(data);
  }
  else draw(data);
}

function showLoadError(error: unknown, selectedView: GraphKind | "findings", title: string, fallback: string): void {
  if (selectedView === "findings") showFindingsError(error, title, fallback);
  else showGraphError(error, title, fallback);
}

function finishPendingLoad(): void {
  pending = false;
  const next = queuedMode;
  queuedMode = null;
  if (next && activeTab === next) void load(next);
}

async function load(selectedView: ViewMode): Promise<void> {
  const selectedMode: GraphKind = selectedView === "coverage" ? "coverage" : "exploration";
  mode = selectedMode;
  showArea(selectedView);
  if (selectedView === "activity") {
    activityEntries = [];
    activitySearch.disabled = true;
    activityList.replaceChildren(findingElement("p", "activity-empty", "Loading activity…"));
    activityCount.textContent = "Reading the latest task events…";
  } else if (selectedView === "findings") {
    findingsList.replaceChildren(findingElement("p", "finding-empty", "Loading findings…"));
    findingsCount.textContent = "Reading the selected exploration graph…";
  }
  if (snapshot && snapshot.kind !== selectedMode) clearRenderedGraph();
  if (pending) {
    queuedMode = selectedView;
    stateElement.textContent = selectedView === "activity" ? "Loading activity…"
      : selectedView === "findings" ? "Loading findings…" : "Loading selected graph…";
    stateElement.classList.remove("error");
    return;
  }
  if (selectedView === "activity") {
    if (offlineMode && !previewMode) { showOfflineActivity(); return; }
    if (demoMode) { renderActivity(parseActivityResult(activityDemo, taskId)); return; }
    if (!taskId) {
      showActivityError(new Error("Choose a task in Model settings first."), "No task selected", "Choose a task first.");
      return;
    }
    pending = true;
    const requestedTaskId = taskId;
    stateElement.textContent = "Loading local activity…";
    stateElement.classList.remove("error");
    try {
      let result: unknown;
      if (previewMode) {
        const response = await fetch(`${window.location.pathname}/api/activity?task_id=${encodeURIComponent(requestedTaskId)}`,
          { credentials: "same-origin", cache: "no-store" });
        result = await response.json();
        if (!response.ok) throw new Error(`Local activity request failed (${response.status}).`);
      } else {
        result = await app.callServerTool({ name: "artex_list_activity", arguments: { task_id: requestedTaskId, limit: 100 } });
      }
      const entries = parseActivityResult(result, requestedTaskId);
      if (activeTab === "activity" && taskId === requestedTaskId) renderActivity(entries);
    } catch (error) {
      if (activeTab === "activity" && taskId === requestedTaskId) {
        showActivityError(error, "Activity unavailable · read only", "Unable to load activity.");
      }
    } finally { finishPendingLoad(); }
    return;
  }
  if (previewMode) {
    if (!taskId) {
      showLoadError(new Error("Choose a task in Model settings first."), selectedView, "No task selected", "Choose a task first.");
      return;
    }
    pending = true;
    const requestedTaskId = taskId;
    try {
      const response = await fetch(`${window.location.pathname}/api/${selectedMode}?task_id=${encodeURIComponent(requestedTaskId)}`,
        { credentials: "same-origin", cache: "no-store" });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(`Local graph request failed (${response.status}).`);
      const parsed = parseGraphResult(result, selectedMode, requestedTaskId);
      if (activeTab === selectedView && taskId === requestedTaskId) present(parsed, selectedView);
    } catch (error) {
      if (activeTab === selectedView && taskId === requestedTaskId) {
        showLoadError(error, selectedView, "Local graph unavailable", "Could not load the selected task graph.");
      }
    } finally { finishPendingLoad(); }
    return;
  }
  if (offlineMode) {
    if (!offlineGraphs) {
      showLoadError(new Error(offlineError || "The offline snapshot is invalid."), selectedView,
        "Offline graph unavailable", "The offline snapshot is invalid.");
      return;
    }
    const value = offlineGraphs[selectedMode];
    try { present(parseGraphResult(value, selectedMode), selectedView); }
    catch (error) { showLoadError(error, selectedView, "Offline graph unavailable", "The offline snapshot is invalid."); }
    return;
  }
  if (demoMode) {
    present(parseGraphResult(selectedMode === "coverage" ? demoFold ? coverageFoldDemo : coverageDemo : explorationFixture(), selectedMode), selectedView);
    return;
  }
  if (!taskId) {
    showLoadError(new Error("Choose a task in Model settings first."), selectedView, "No task selected", "Choose a task first.");
    return;
  }
  pending = true;
  const requestedTaskId = taskId;
  stateElement.textContent = "Loading local graph state…";
  stateElement.classList.remove("error");
  try {
    const tool = selectedMode === "coverage" ? "artex_coverage_graph" : "artex_exploration_graph";
    const result = await app.callServerTool({ name: tool, arguments: { task_id: requestedTaskId } });
    const parsed = parseGraphResult(result, selectedMode, requestedTaskId);
    if (activeTab === selectedView && taskId === requestedTaskId) present(parsed, selectedView);
  } catch (error) {
    if (activeTab === selectedView && taskId === requestedTaskId) {
      showLoadError(error, selectedView, "Graph unavailable · read only", "Unable to load graph.");
    }
  } finally { finishPendingLoad(); }
}

async function refreshLive(): Promise<void> {
  if (liveRunning || pending || document.hidden || (!taskId && activeTab !== "dashboard") || activeTab === "settings" ||
      activeTab === "knowledge" ||
      demoMode || (offlineMode && !previewMode)) return;
  liveRunning = true;
  const requestedTaskId = taskId;
  const requestedView = activeTab;
  try {
    if (requestedView === "dashboard") {
      await refreshDashboard();
      return;
    }
    if (requestedView === "activity") {
      let result: unknown;
      if (previewMode) {
        const response = await fetch(`${window.location.pathname}/api/activity?task_id=${encodeURIComponent(requestedTaskId)}`,
          { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) throw new Error(`Local activity request failed (${response.status}).`);
        result = await response.json();
      } else {
        result = await app.callServerTool({ name: "artex_list_activity",
          arguments: { task_id: requestedTaskId, limit: 100 } });
      }
      const entries = parseActivityResult(result, requestedTaskId);
      if (!document.hidden && !pending && activeTab === requestedView && taskId === requestedTaskId) {
        if (JSON.stringify(entries) !== JSON.stringify(activityEntries)) renderActivity(entries);
        if (liveFailures) {
          stateElement.textContent = "Local task activity · live";
          stateElement.classList.remove("error");
        }
        liveFailures = 0;
      }
      return;
    }
    const selectedMode: GraphKind = requestedView === "coverage" ? "coverage" : "exploration";
    let result: unknown;
    if (previewMode) {
      const response = await fetch(`${window.location.pathname}/api/${selectedMode}?task_id=${encodeURIComponent(requestedTaskId)}`,
        { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error(`Local graph request failed (${response.status}).`);
      result = await response.json();
    } else {
      result = await app.callServerTool({ name: selectedMode === "coverage"
        ? "artex_coverage_graph" : "artex_exploration_graph", arguments: { task_id: requestedTaskId } });
    }
    const payload = graphPayload(result);
    if (document.hidden || pending || activeTab !== requestedView || taskId !== requestedTaskId) return;
    if (liveGraphRead?.taskId === requestedTaskId && liveGraphRead.view === requestedView &&
        liveGraphRead.signature === payload.signature) {
      if (liveFailures && snapshot?.taskId === requestedTaskId) {
        stateElement.textContent = statusText(snapshot);
        stateElement.classList.remove("error");
      }
      liveFailures = 0;
      return;
    }
    const parsed = parseGraphResult(payload.raw, selectedMode, requestedTaskId);
    liveGraphRead = { taskId: requestedTaskId, view: requestedView, signature: payload.signature };
    if (liveFailures) {
      stateElement.textContent = statusText(parsed);
      stateElement.classList.remove("error");
    }
    liveFailures = 0;
    const signature = JSON.stringify(parsed);
    if (requestedView === "findings") {
      if (signature !== findingsSignature) present(parsed, "findings");
    } else if (signature !== JSON.stringify(snapshot)) draw(parsed);
  } catch {
    // Keep the last good graph visible; the next tick retries the read.
    if (activeTab === requestedView && taskId === requestedTaskId && ++liveFailures >= 2) {
      stateElement.textContent = previewMode
        ? "Live updates disconnected · reopen this graph"
        : "Live updates paused · retrying";
      stateElement.classList.add("error");
    }
  } finally { liveRunning = false; }
}

function scheduleLive(delay?: number): void {
  if (liveTimer !== undefined) window.clearTimeout(liveTimer);
  liveTimer = undefined;
  if (liveClosed || demoMode || (offlineMode && !previewMode) || document.hidden) return;
  const nextDelay = delay ?? liveRefreshDelay({
    viewingDashboard: activeTab === "dashboard",
    dashboardHasActiveWork: dashboardItems.length === 0 || dashboardItems.some(item =>
      item.plannerRunning || item.campaignStatus === "running" || item.running > 0 || item.queued > 0),
    taskStatus: snapshot?.taskStatus,
    campaignStatus: snapshot?.campaignStatus,
    graphHasActiveWork: Boolean(snapshot && (snapshot.runningIntents > 0 ||
      snapshot.nodes.some(node => node.kind === "intent" && node.state === "running"))),
    consecutiveFailures: liveFailures,
  });
  liveTimer = window.setTimeout(() => {
    liveTimer = undefined;
    void refreshLive().finally(() => { scheduleLive(); });
  }, nextDelay);
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (liveTimer !== undefined) window.clearTimeout(liveTimer);
    liveTimer = undefined;
  } else scheduleLive(0);
});

dashboardTab.addEventListener("click", () => { void showDashboard(); });
explorationTab.addEventListener("click", () => { void load("exploration"); });
coverageTab.addEventListener("click", () => { void load("coverage"); });
findingsTab.addEventListener("click", () => { void load("findings"); });
activityTab.addEventListener("click", () => { void load("activity"); });
knowledgeTab.addEventListener("click", showKnowledgeArea);
settingsTab.addEventListener("click", () => { void showSettings(); });
refreshButton.addEventListener("click", () => {
  if (activeTab === "dashboard") void refreshDashboard(true);
  else if (activeTab === "knowledge") void refreshKnowledge();
  else void load(activeTab === "findings" || activeTab === "activity" ? activeTab : mode);
});
document.querySelector<HTMLButtonElement>("#knowledge-search-button")!.addEventListener("click", () => { void refreshKnowledge(); });
knowledgeSearch.addEventListener("keydown", event => {
  if (event.key === "Enter") { event.preventDefault(); void refreshKnowledge(); }
});
knowledgeForm.addEventListener("submit", event => { void (async () => {
  event.preventDefault();
  if (!knowledgeForm.reportValidity()) return;
  const data = new FormData(knowledgeForm);
  const tags = String(data.get("tags") ?? "").split(/[\s,]+/).map(tag => tag.trim().toLowerCase()).filter(Boolean);
  if (tags.length < 1 || tags.length > 8) {
    knowledgeStatus.textContent = "Enter 1–8 tags.";
    return;
  }
  const args: Record<string, unknown> = {
    kind: String(data.get("kind") ?? ""), title: String(data.get("title") ?? ""),
    summary: String(data.get("summary") ?? ""), applicability: String(data.get("applicability") ?? ""),
    falsifier: String(data.get("falsifier") ?? ""), tags,
    evidence_level: String(data.get("evidence_level") ?? ""),
    source_ref: String(data.get("source_ref") ?? ""), shareable: data.get("shareable") === "on",
  };
  const sha = String(data.get("source_sha256") ?? "").trim();
  if (sha) args.source_sha256 = sha;
  if (/^[1-9]\d*$/.test(taskId)) args.source_task_id = taskId;
  const submit = knowledgeForm.querySelector<HTMLButtonElement>("button[type=submit]")!;
  submit.disabled = true;
  knowledgeStatus.textContent = "Saving shareable lesson…";
  try {
    await writeKnowledge("knowledge", "artex_knowledge_add", args);
    knowledgeForm.reset();
    knowledgeSearch.value = "";
    await refreshKnowledge();
  } catch (error) {
    knowledgeStatus.textContent = error instanceof Error ? error.message : "Could not save lesson.";
  } finally { submit.disabled = false; }
})(); });
if (offlineMode && !previewMode) {
  refreshButton.title = "Redraw";
  refreshButton.querySelector("span")!.textContent = refreshButton.title;
}
document.querySelector<HTMLButtonElement>("#fit")!.addEventListener("click", () => {
  if (mode === "exploration") fitExploration?.();
  else graph?.fit(undefined, 34);
});
if (demoMode || offlineMode || previewMode) {
  fullscreenButton.hidden = !document.fullscreenEnabled;
  document.addEventListener("fullscreenchange", () => setDisplayMode(Boolean(document.fullscreenElement)));
}
fullscreenButton.addEventListener("click", async () => {
  try {
    if (demoMode || offlineMode || previewMode) {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      return;
    }
    const mode = appShell.classList.contains("fullscreen") ? "inline" : "fullscreen";
    const result = await app.requestDisplayMode({ mode });
    setDisplayMode(result.mode === "fullscreen");
  } catch {
    stateElement.textContent = "Fullscreen unavailable in this view";
  }
});
document.querySelector<HTMLButtonElement>("#close-details")!.addEventListener("click", () => { detailsElement.hidden = true; });
searchElement.addEventListener("input", applySearch);
dashboardSearch.addEventListener("input", () => { if (dashboardSignature) renderDashboard(); });
activitySearch.addEventListener("input", drawActivityList);

app.ontoolinput = (input) => {
  const args = input.arguments as { task_id?: unknown } | undefined;
  if (typeof args?.task_id === "string" || typeof args?.task_id === "number") taskId = String(args.task_id);
};
app.ontoolresult = (result) => {
  if (pending || liveRunning || activeTab === "settings" || activeTab === "activity" ||
      activeTab === "knowledge" || activeTab === "dashboard") return;
  const envelope = toolObject(result);
  const graphResult = envelope?.data && typeof envelope.data === "object"
    ? envelope.data as Record<string, unknown> : envelope;
  if (!Array.isArray(graphResult?.nodes) || !Array.isArray(graphResult.edges)) return;
  try {
    const parsed = parseGraphResult(result, mode, taskId);
    if (parsed.taskId) taskId = parsed.taskId;
    if (activeTab === "findings" && parsed.kind === "exploration") present(parsed, "findings");
    else if (activeTab === parsed.kind) draw(parsed);
  } catch (error) {
    if (activeTab === "findings") showFindingsError(error, "Findings unavailable · read only", "Unable to load findings.");
    else showGraphError(error, "Graph unavailable · read only", "Unable to load graph.");
  }
};
function syncAppearance(): void {
  const context = app.getHostContext() ?? {};
  applyHostAppearance(context);
  if (context.displayMode) setDisplayMode(context.displayMode === "fullscreen");
  const target = context.displayMode === "fullscreen" ? "inline" : "fullscreen";
  fullscreenButton.hidden = !context.availableDisplayModes?.includes(target);
}
app.onhostcontextchanged = syncAppearance;
app.onteardown = async () => {
  liveClosed = true;
  if (liveTimer !== undefined) window.clearTimeout(liveTimer);
  graph?.destroy();
  graph = null;
  flowRoot?.unmount();
  flowRoot = null;
  clearFindingLineage();
  return {};
};

if (previewMode) {
  if (offlineGraphs) {
    try { taskId = parseGraphResult(offlineGraphs.exploration, "exploration").taskId; }
    catch { /* The dashboard and task picker remain available without an embedded graph. */ }
  }
  void showDashboard();
  scheduleLive();
} else if (offlineMode) {
  if (offlineGraphs) {
    try {
      const initial = parseGraphResult(offlineGraphs.exploration, "exploration");
      taskId = initial.taskId;
      void showDashboard();
    } catch (error) {
      offlineError = error instanceof Error ? error.message : "The offline snapshot is invalid.";
    }
  }
  if (offlineError) {
    stateElement.textContent = "Offline graph unavailable · read only";
    stateElement.classList.add("error");
    showDashboardError(offlineError);
  }
} else if (demoMode) {
  taskId = "demo-1";
  const initialView = new URLSearchParams(window.location.search).get("view");
  if (initialView === "knowledge") showKnowledgeArea();
  else if (initialView === "findings" || initialView === "activity") void load(initialView);
  else if (initialView === "exploration" || initialView === "coverage") void load(initialView);
  else void showDashboard();
} else {
  fullscreenButton.hidden = true;
  void app.connect().then(() => {
    syncAppearance();
    void showDashboard();
    scheduleLive();
  }).catch((error) => {
    stateElement.textContent = "View disconnected";
    stateElement.classList.add("error");
    showDashboardError(error instanceof Error ? error.message : "Could not connect to host.");
  });
}
