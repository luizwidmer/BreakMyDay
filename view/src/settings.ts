export interface TaskSettings {
  id: string;
  name: string;
  description?: string;
  goal?: string;
  mode?: string;
  status?: string;
  version: number;
  planner_model: string;
  worker_model: string;
  max_parallel_workers: number;
  context_mode: "lean" | "balanced" | "detailed";
  planner_access_program: "standard" | "daybreakBlue";
  worker_access_program: "standard" | "daybreakBlue";
}

export interface IntentSettings {
  id: string;
  version: number;
  state: string;
  summary: string;
  worker_model_override: string | null;
  requested_worker_model: string | null;
  worker_access_program_override: "standard" | "daybreakBlue" | null;
  requested_worker_access_program: "standard" | "daybreakBlue";
}

export interface ProviderSettings {
  id: string;
  name: string;
  base_url: string;
  model: string;
  has_api_key: boolean;
  version: number;
}

export interface ExternalApproval {
  approval_id: string;
  kind: "command" | "file";
  command?: string;
  cwd?: string;
  reason?: string;
  paths?: string[];
  diff?: string;
  files?: Array<{ path: string; kind: string; diff: string }>;
}

export interface ExternalJob {
  job_id: string;
  intent_id?: string;
  status: string;
  role: string;
  requested_model: string;
  actual_model?: string;
  model_provider?: string;
  provider_kind?: string;
  requested_access_program?: string;
  access_program_request_accepted?: boolean;
  last_event?: string;
  final_summary?: string;
  error?: string;
  tool_roundtrip: boolean;
  pending_approval?: ExternalApproval | null;
}

export interface DaybreakModel {
  id: string;
  display_name: string;
  daybreak_blue_available: boolean;
  standard_available: boolean;
  supported_reasoning_efforts?: string[];
}

export interface DaybreakAvailability {
  available: boolean;
  models: DaybreakModel[];
}

export interface SettingsState {
  tasks: Array<Pick<TaskSettings, "id" | "name" | "status">>;
  task: TaskSettings | null;
  intents: IntentSettings[];
  providers: ProviderSettings[];
  jobs: ExternalJob[];
  daybreak: DaybreakAvailability;
  external_workers_available: boolean;
  default_workspace_dir?: string;
  campaign: CampaignSettings | null;
}

export interface CampaignSettings {
  status: string;
  waiting_for_evidence?: boolean;
  next_planner_at?: string | null;
  scope_summary: string;
  planner_prompt: string;
  workspace_dir: string;
  planner_effort: string;
  worker_effort: string;
  last_message: string;
  usage?: { measured_jobs: number; unmeasured_jobs: number;
    total: { inputTokens: number; cachedInputTokens: number; outputTokens: number } | null;
    prompt_chars: { total: number; measured_jobs: number } };
}

export interface CampaignInput {
  task_id: string;
  scope_summary: string;
  planner_prompt: string;
  workspace_dir: string;
  planner_effort?: "low" | "medium" | "high" | "xhigh" | "max" | "ultra";
  worker_effort?: "low" | "medium" | "high" | "xhigh" | "max" | "ultra";
}

export interface LaunchInput {
  task_id: string;
  intent_id?: string;
  role: "planner" | "worker";
  prompt: string;
  scope_summary: string;
  workspace_dir: string;
  expected_version: number;
  access_mode: "approve_for_me" | "full_access";
  reasoning_effort?: "low" | "medium" | "high" | "xhigh" | "max" | "ultra";
}

export interface NewTaskInput {
  name: string;
  description: string;
  goal: string;
  mode: "offline" | "owned_lab" | "production";
  planner_model: string;
  worker_model: string;
  planner_access_program: "standard" | "daybreakBlue";
  worker_access_program: "standard" | "daybreakBlue";
}

export interface ProviderInput {
  id: string;
  name: string;
  base_url: string;
  model: string;
  api_key?: string;
  expected_version?: number;
}

export interface SettingsTransport {
  kind: "mcp" | "preview" | "readonly";
  read(taskId: string): Promise<SettingsState>;
  setTaskModels(task: TaskSettings, planner: string, worker: string,
    plannerAccess: "standard" | "daybreakBlue", workerAccess: "standard" | "daybreakBlue"): Promise<unknown>;
  setTaskParallelism(task: TaskSettings, maxWorkers: number): Promise<unknown>;
  setTaskContextMode(task: TaskSettings, mode: TaskSettings["context_mode"]): Promise<unknown>;
  setIntentModel(taskId: string, intent: IntentSettings, model: string,
    accessOverride: "standard" | "daybreakBlue" | null): Promise<unknown>;
  createTask(input: NewTaskInput): Promise<{ task: TaskSettings; preview_url?: string }>;
  saveProvider?(input: ProviderInput): Promise<unknown>;
  deleteProvider?(provider: ProviderSettings): Promise<unknown>;
  testProvider?(provider: ProviderSettings): Promise<Record<string, unknown>>;
  getProviderTestJob?(jobId: string): Promise<Record<string, unknown>>;
  decideApproval?(jobId: string, approvalId: string, decision: "accept" | "decline", taskId: string): Promise<unknown>;
  cancelJob?(jobId: string, taskId: string): Promise<unknown>;
  setTaskStatus?(task: TaskSettings, status: "open" | "paused", reason: string): Promise<unknown>;
  launchWorker?(input: LaunchInput): Promise<unknown>;
  launchOpenAIWorker?(input: LaunchInput): Promise<unknown>;
  listJobs?(taskId: string): Promise<ExternalJob[]>;
  openLocalSettings?(taskId: string): Promise<string>;
  getCampaign?(taskId: string): Promise<CampaignSettings | null>;
  startCampaign?(input: CampaignInput): Promise<unknown>;
  pauseCampaign?(taskId: string, reason: string, stopRunning?: boolean): Promise<unknown>;
}

function element<T extends HTMLElement>(id: string): T {
  const value = document.getElementById(id);
  if (!value) throw new Error(`Missing settings element #${id}`);
  return value as T;
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const value = document.createElement(tag);
  if (className) value.className = className;
  if (text !== undefined) value.textContent = text;
  return value;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The settings request failed.";
}

function externalRef(value: string): { providerId: string; model: string } | null {
  const match = /^api:([a-z][a-z0-9_-]{0,31})\/(.+)$/.exec(value);
  return match ? { providerId: match[1]!, model: match[2]! } : null;
}

function canonicalNativeModel(value: string): string {
  const text = value.trim().toLowerCase().replace(/\s+/g, " ");
  const versionFirst = /^(?:gpt[- ]?)?(\d+(?:\.\d+)?)\s*[- ]\s*(sol|luna|astra|terra)$/.exec(text);
  if (versionFirst) return `gpt-${versionFirst[1]}-${versionFirst[2]}`;
  const familyFirst = /^(sol|luna|astra|terra)\s*[- ]\s*(\d+(?:\.\d+)?)$/.exec(text);
  if (familyFirst) return `gpt-${familyFirst[2]}-${familyFirst[1]}`;
  return text;
}

function externalAccessEligibility(program: "standard" | "daybreakBlue"): { text: string; eligible: boolean } {
  return program === "daybreakBlue"
    ? { text: "Daybreak Blue is not available for external API providers. Choose Standard before saving or launching.", eligible: false }
    : { text: "External API provider manages its own access. Daybreak is not applied.", eligible: true };
}

export function modelAccessEligibility(value: string, program: "standard" | "daybreakBlue",
  availability: DaybreakAvailability): { text: string; eligible: boolean } {
  if (externalRef(value)) return externalAccessEligibility(program);
  const modelId = canonicalNativeModel(value);
  if (!modelId || modelId === "inherit") return {
    text: "Choose a specific OpenAI model for this access program.", eligible: false };
  if (!availability.available) return {
    text: "OpenAI model access could not be verified for this signed-in Codex account.", eligible: false };
  const model = availability.models.find(item => item.id.toLowerCase() === modelId);
  const available = program === "daybreakBlue" ? model?.daybreak_blue_available : model?.standard_available;
  const label = program === "daybreakBlue" ? "Daybreak Blue" : "Standard";
  if (!available) return {
    text: `${label} is unavailable for ${model?.display_name ?? modelId} on this account. Choose an eligible OpenAI model or access program.`,
    eligible: false };
  return { text: `${label} available for ${model?.display_name ?? modelId} on this account.`, eligible: true };
}

export class SettingsPanel {
  private state: SettingsState | null = null;
  private currentTaskId = "";
  private busy = false;
  private providerId = "";
  private providerTest = "";
  private providerTestError = false;
  private testJob: ExternalJob | null = null;
  private jobsTimer: number | undefined;
  private visible = false;
  private nativeDraft: Record<"planner" | "worker", string> = { planner: "", worker: "" };
  private readonly feedback = element<HTMLDivElement>("settings-feedback");
  private readonly taskSelect = element<HTMLSelectElement>("settings-task-select");
  private readonly taskBadge = element<HTMLSpanElement>("settings-task-badge");
  private readonly plannerSource = element<HTMLSelectElement>("planner-source");
  private readonly workerSource = element<HTMLSelectElement>("worker-source");
  private readonly plannerModel = element<HTMLInputElement>("planner-model");
  private readonly workerModel = element<HTMLInputElement>("worker-model");
  private readonly plannerProvider = element<HTMLSelectElement>("planner-provider");
  private readonly workerProvider = element<HTMLSelectElement>("worker-provider");
  private readonly plannerAccess = element<HTMLSelectElement>("planner-access-program");
  private readonly workerAccess = element<HTMLSelectElement>("worker-access-program");

  constructor(private readonly transport: SettingsTransport,
    private readonly onTaskSelected: (taskId: string, previewUrl?: string) => void,
    private readonly onStateLoaded: (state: SettingsState) => void) {
    element<HTMLButtonElement>("reload-models").addEventListener("click", () => { void this.load(true); });
    element<HTMLButtonElement>("save-task-models").addEventListener("click", () => { void this.saveTaskModels(); });
    element<HTMLButtonElement>("save-parallel-workers").addEventListener("click", () => { void this.saveTaskParallelism(); });
    element<HTMLButtonElement>("save-context-mode").addEventListener("click", () => { void this.saveContextMode(); });
    element<HTMLButtonElement>("start-campaign").addEventListener("click", () => { void this.startCampaign(); });
    element<HTMLButtonElement>("pause-campaign").addEventListener("click", () => { void this.pauseCampaign(false); });
    element<HTMLButtonElement>("pause-all-work").addEventListener("click", () => { void this.pauseCampaign(true); });
    for (const id of ["campaign-workspace", "campaign-scope", "campaign-prompt"]) {
      element<HTMLInputElement | HTMLTextAreaElement>(id).addEventListener("input", () => this.updateEnabled());
    }
    element<HTMLButtonElement>("new-task-toggle").addEventListener("click", () => {
      const panel = element<HTMLElement>("new-task-panel");
      panel.hidden = !panel.hidden;
      element<HTMLButtonElement>("new-task-toggle").textContent = panel.hidden ? "New task" : "Close form";
    });
    element<HTMLButtonElement>("create-task").addEventListener("click", () => { void this.createTask(); });
    for (const id of ["new-task-name", "new-task-description", "new-task-goal"]) {
      element<HTMLInputElement | HTMLTextAreaElement>(id).addEventListener("input", () => { this.renderNewTaskReadiness(); });
    }
    element<HTMLButtonElement>("refresh-worker-jobs").addEventListener("click", () => { void this.refreshJobs(true); });
    element<HTMLButtonElement>("open-task").addEventListener("click", () => { void this.openTask(); });
    element<HTMLButtonElement>("launch-worker").addEventListener("click", () => { void this.launchWorker(); });
    element<HTMLSelectElement>("launch-role").addEventListener("change", () => { this.renderLaunch(); });
    element<HTMLSelectElement>("launch-intent").addEventListener("change", () => { this.renderLaunch(); });
    for (const id of ["launch-workspace", "launch-scope", "launch-prompt"]) {
      element<HTMLInputElement | HTMLTextAreaElement>(id).addEventListener("input", () => { this.renderLaunch(); });
    }
    this.taskSelect.addEventListener("change", () => {
      this.currentTaskId = this.taskSelect.value;
      this.onTaskSelected(this.currentTaskId);
      void this.load();
    });
    for (const role of ["planner", "worker"] as const) {
      const source = role === "planner" ? this.plannerSource : this.workerSource;
      const model = role === "planner" ? this.plannerModel : this.workerModel;
      const profile = role === "planner" ? this.plannerProvider : this.workerProvider;
      source.addEventListener("change", () => {
        if (source.value === "external") {
          if (model.value && !externalRef(model.value)) this.nativeDraft[role] = model.value;
          const selected = this.state?.providers.find(item => item.id === profile.value) ?? this.state?.providers[0];
          if (selected) { profile.value = selected.id; model.value = selected.model; }
        } else model.value = this.nativeDraft[role] || this.preferredNativeModel(role);
        this.updateModelSource(role);
        this.renderNewTaskReadiness();
      });
      model.addEventListener("input", () => {
        if (source.value === "native") this.nativeDraft[role] = model.value;
        this.renderModelDaybreakStatus(role);
        this.renderNewTaskReadiness();
      });
      (role === "planner" ? this.plannerAccess : this.workerAccess)
        .addEventListener("change", () => { this.renderModelDaybreakStatus(role); this.renderNewTaskReadiness(); });
      profile.addEventListener("change", () => {
        const selected = this.state?.providers.find(item => item.id === profile.value);
        if (selected) model.value = selected.model;
        this.renderModelDaybreakStatus(role);
        this.renderNewTaskReadiness();
      });
    }
  }

  async show(taskId: string): Promise<void> {
    this.visible = true;
    this.currentTaskId = taskId;
    await this.load();
  }

  hide(): void {
    this.visible = false;
    if (this.jobsTimer !== undefined) window.clearTimeout(this.jobsTimer);
    this.jobsTimer = undefined;
  }

  private scheduleJobs(): void {
    if (this.jobsTimer !== undefined) window.clearTimeout(this.jobsTimer);
    this.jobsTimer = undefined;
    if (!this.visible || !this.currentTaskId || !this.transport.listJobs) return;
    this.jobsTimer = window.setTimeout(() => {
      void this.refreshJobs(false).finally(() => { this.scheduleJobs(); });
    }, 3000);
  }

  private async refreshJobs(reportError: boolean): Promise<void> {
    if (!this.state?.task || !this.transport.listJobs || this.busy) return;
    const taskId = this.state.task.id;
    try {
      const jobs = await this.transport.listJobs(taskId);
      if (this.state?.task?.id !== taskId) return;
      this.state.jobs = jobs;
      if (this.transport.getCampaign) {
        this.state.campaign = await this.transport.getCampaign(taskId);
        this.renderCampaignStatus();
      }
      this.renderJobs();
      this.renderLaunch();
      if (reportError) this.setFeedback("Codex run status refreshed.", "success");
    } catch (error) { if (reportError) this.setFeedback(errorMessage(error), "error"); }
  }

  private setFeedback(message: string, tone: "info" | "success" | "error" = "info"): void {
    this.feedback.textContent = message;
    this.feedback.className = `settings-feedback${tone === "info" ? "" : ` ${tone}`}`;
    this.feedback.hidden = !message;
  }

  private setBusy(value: boolean): void {
    this.busy = value;
    this.updateEnabled();
  }

  private updateEnabled(): void {
    const writable = this.transport.kind !== "readonly" && !this.busy;
    const hasTask = Boolean(this.state?.task);
    element<HTMLButtonElement>("save-task-models").disabled = !writable || !hasTask
      || !this.modelSelectionStatus("planner").eligible || !this.modelSelectionStatus("worker").eligible;
    element<HTMLButtonElement>("save-parallel-workers").disabled = !writable || !hasTask;
    element<HTMLButtonElement>("save-context-mode").disabled = !writable || !hasTask
      || this.state?.campaign?.status === "running";
    element<HTMLSelectElement>("context-mode").disabled = !writable || !hasTask
      || this.state?.campaign?.status === "running";
    const campaignReady = Boolean(element<HTMLInputElement>("campaign-workspace").value.trim()
      && element<HTMLTextAreaElement>("campaign-scope").value.trim().length >= 20
      && element<HTMLTextAreaElement>("campaign-prompt").value.trim());
    element<HTMLButtonElement>("start-campaign").disabled = !writable || this.state?.task?.status !== "open"
      || this.state?.campaign?.status === "running" || !campaignReady || !this.transport.startCampaign;
    element<HTMLButtonElement>("pause-campaign").disabled = !writable || this.state?.campaign?.status !== "running"
      || !this.transport.pauseCampaign;
    const activeJobs = this.state?.jobs.some(job =>
      ["queued", "starting", "running", "waiting_approval"].includes(job.status)) ?? false;
    element<HTMLButtonElement>("pause-all-work").disabled = !writable || !this.transport.pauseCampaign
      || !this.state?.campaign || (this.state.campaign.status !== "running" && !activeJobs);
    element<HTMLInputElement>("max-parallel-workers").disabled = !writable || !hasTask;
    element<HTMLButtonElement>("create-task").disabled = !writable;
    element<HTMLButtonElement>("new-task-toggle").disabled = !writable;
    element<HTMLButtonElement>("refresh-worker-jobs").disabled = this.busy || !hasTask;
    for (const button of element<HTMLElement>("worker-jobs").querySelectorAll<HTMLButtonElement>(".cancel-worker-run")) {
      button.disabled = !writable;
    }
    element<HTMLButtonElement>("open-task").disabled = !writable || this.state?.task?.status !== "paused";
    element<HTMLButtonElement>("launch-worker").disabled = !writable || Boolean(this.launchRoutePrerequisite());
    this.taskSelect.disabled = this.busy || !this.state?.tasks.length;
    for (const role of ["planner", "worker"] as const) {
      const source = role === "planner" ? this.plannerSource : this.workerSource;
      const model = role === "planner" ? this.plannerModel : this.workerModel;
      const profile = role === "planner" ? this.plannerProvider : this.workerProvider;
      const access = role === "planner" ? this.plannerAccess : this.workerAccess;
      source.disabled = !writable;
      model.disabled = !writable;
      profile.disabled = !writable;
      access.disabled = !writable;
    }
    this.renderNewTaskReadiness();
  }

  private populateModel(role: "planner" | "worker", value: string): void {
    const source = role === "planner" ? this.plannerSource : this.workerSource;
    const model = role === "planner" ? this.plannerModel : this.workerModel;
    const profile = role === "planner" ? this.plannerProvider : this.workerProvider;
    const ref = externalRef(value);
    source.value = ref ? "external" : "native";
    model.value = ref?.model ?? value;
    if (!ref) this.nativeDraft[role] = value;
    if (ref) profile.value = ref.providerId;
    this.updateModelSource(role);
  }

  private preferredNativeModel(role: "planner" | "worker"): string {
    const preferred = role === "planner"
      ? ["gpt-6.1-sol", "gpt-6-sol", "gpt-6.2-sol"]
      : ["gpt-6-luna", "gpt-6.1-luna", "gpt-6.2-luna"];
    const models = this.state?.daybreak.models.filter(model => model.standard_available) ?? [];
    return preferred.map(id => models.find(model => model.id === id)?.id).find(Boolean)
      ?? models[0]?.id ?? "";
  }

  private modelSelectionStatus(role: "planner" | "worker"): { text: string; eligible: boolean } {
    const source = role === "planner" ? this.plannerSource : this.workerSource;
    const model = role === "planner" ? this.plannerModel : this.workerModel;
    const profile = role === "planner" ? this.plannerProvider : this.workerProvider;
    const access = role === "planner" ? this.plannerAccess : this.workerAccess;
    const program = access.value === "daybreakBlue" ? "daybreakBlue" : "standard";
    if (source.value !== "external") {
      if (externalRef(model.value)) return {
        text: "Choose External API as the model source for a provider model.", eligible: false };
      return this.nativeAccessMessage(model.value, program);
    }
    const accessStatus = externalAccessEligibility(program);
    if (!accessStatus.eligible) return accessStatus;
    if (!this.state?.external_workers_available) return {
      text: "The Codex external worker harness is unavailable.", eligible: false };
    const selected = this.state.providers.find(item => item.id === profile.value);
    if (!selected) return { text: "Choose an external provider profile.", eligible: false };
    if (!selected.has_api_key) return { text: `${selected.name} needs a stored API key.`, eligible: false };
    if (!model.value.trim()) return { text: "Enter the provider model ID.", eligible: false };
    return { text: `${selected.name} will run ${model.value.trim()} through the Codex harness.`, eligible: true };
  }

  private renderDaybreakOptions(): void {
    const list = element<HTMLDataListElement>("native-model-options");
    list.replaceChildren();
    for (const model of this.state?.daybreak.models ?? []) {
      if (!model.daybreak_blue_available && !model.standard_available) continue;
      const option = node("option");
      option.value = model.id;
      option.label = `${model.display_name} · ${model.daybreak_blue_available ? "Daybreak Blue" : "Standard"}`;
      list.append(option);
    }
  }

  private nativeAccessMessage(value: string, program: "standard" | "daybreakBlue"): { text: string; eligible: boolean } {
    return modelAccessEligibility(value, program, this.state?.daybreak ?? { available: false, models: [] });
  }

  private renderModelDaybreakStatus(role: "planner" | "worker"): void {
    const source = role === "planner" ? this.plannerSource : this.workerSource;
    const model = role === "planner" ? this.plannerModel : this.workerModel;
    const access = role === "planner" ? this.plannerAccess : this.workerAccess;
    const target = element<HTMLElement>(`${role}-daybreak-status`);
    const program = access.value === "daybreakBlue" ? "daybreakBlue" : "standard";
    const external = source.value === "external" || Boolean(externalRef(model.value));
    const daybreakOption = access.querySelector<HTMLOptionElement>('option[value="daybreakBlue"]');
    if (daybreakOption) daybreakOption.disabled = external && program !== "daybreakBlue";
    const status = this.modelSelectionStatus(role);
    target.textContent = status.text;
    target.className = status.eligible ? "field-help" : "field-help approval-warning";
    element<HTMLButtonElement>("save-task-models").disabled = this.transport.kind === "readonly" || this.busy
      || !this.state?.task || !this.modelSelectionStatus("planner").eligible
      || !this.modelSelectionStatus("worker").eligible;
  }

  private updateModelSource(role: "planner" | "worker"): void {
    const source = role === "planner" ? this.plannerSource : this.workerSource;
    const model = role === "planner" ? this.plannerModel : this.workerModel;
    const row = element<HTMLElement>(`${role}-provider-row`);
    const external = source.value === "external";
    row.hidden = !external;
    if (external) model.removeAttribute("list");
    else model.setAttribute("list", "native-model-options");
    model.placeholder = external ? "Provider model ID" : role === "planner" ? "gpt-6-sol" : "gpt-6-luna";
    const option = source.querySelector<HTMLOptionElement>('option[value="external"]')!;
    option.textContent = this.state?.external_workers_available
      ? "External API via Codex harness" : "External API — harness unavailable";
    option.disabled = !this.state?.external_workers_available && !external;
    (role === "planner" ? this.plannerAccess : this.workerAccess).disabled = this.transport.kind === "readonly" || this.busy;
    this.renderModelDaybreakStatus(role);
  }

  private modelValue(role: "planner" | "worker"): string {
    const source = role === "planner" ? this.plannerSource : this.workerSource;
    const model = role === "planner" ? this.plannerModel : this.workerModel;
    const profile = role === "planner" ? this.plannerProvider : this.workerProvider;
    const modelId = model.value.trim();
    if (!modelId) throw new Error(`${role === "planner" ? "Planner" : "Worker"} model is required.`);
    if (source.value !== "external") {
      if (externalRef(modelId)) throw new Error(`Choose External API as the model source for the ${role}.`);
      return modelId;
    }
    const stored = role === "planner" ? this.state?.task?.planner_model : this.state?.task?.worker_model;
    const unchanged = stored === `api:${profile.value}/${modelId}`;
    if (!this.state?.external_workers_available && !unchanged)
      throw new Error("External workers are unavailable until the Codex harness is validated.");
    const selected = this.state?.providers.find(item => item.id === profile.value);
    if ((!selected || !selected.has_api_key) && !unchanged)
      throw new Error(`Choose an external profile with a stored API key for the ${role}.`);
    return `api:${selected?.id ?? profile.value}/${modelId}`;
  }

  private renderTask(): void {
    const state = this.state!;
    const task = state.task;
    this.nativeDraft = { planner: this.preferredNativeModel("planner"), worker: this.preferredNativeModel("worker") };
    this.renderDaybreakOptions();
    this.taskSelect.replaceChildren();
    if (!state.tasks.length) this.taskSelect.append(node("option", "", "No tasks yet"));
    for (const item of state.tasks) {
      const option = node("option");
      option.value = item.id;
      option.textContent = `${item.name} · #${item.id}${item.status ? ` · ${item.status}` : ""}`;
      this.taskSelect.append(option);
    }
    if (task) {
      if (this.currentTaskId !== task.id) this.onTaskSelected(task.id);
      this.currentTaskId = task.id;
      this.taskSelect.value = task.id;
      this.taskBadge.textContent = `${task.name} · #${task.id} · ${task.status ?? "state unknown"}`;
      element<HTMLInputElement>("max-parallel-workers").value = String(task.max_parallel_workers);
      element<HTMLSelectElement>("context-mode").value = task.context_mode;
      element<HTMLElement>("context-mode-status").textContent = this.state?.campaign?.status === "running"
        ? `Current: ${task.context_mode}. Pause dispatch to change context for future turns.`
        : `Current: ${task.context_mode}. Changes apply to future planner and worker turns.`;
      element<HTMLSpanElement>("settings-version").textContent = `Task version ${task.version} · saved preferences`;
      this.plannerAccess.value = task.planner_access_program;
      this.workerAccess.value = task.worker_access_program;
      this.populateModel("planner", task.planner_model || "inherit");
      this.populateModel("worker", task.worker_model || "inherit");
    } else {
      this.taskBadge.textContent = "No task selected";
      element<HTMLInputElement>("max-parallel-workers").value = "3";
      element<HTMLSelectElement>("context-mode").value = "balanced";
      element<HTMLElement>("context-mode-status").textContent = "Balanced is the default.";
      element<HTMLSpanElement>("settings-version").textContent = "Create a paused task to save model preferences";
      this.plannerAccess.value = "standard";
      this.workerAccess.value = "standard";
      this.populateModel("planner", this.nativeDraft.planner);
      this.populateModel("worker", this.nativeDraft.worker);
    }
    this.updateEnabled();
    this.renderNewTaskReadiness();
  }

  private newTaskPrerequisite(): string {
    if (!element<HTMLInputElement>("new-task-name").value.trim()) return "Enter a task name.";
    if (!element<HTMLTextAreaElement>("new-task-description").value.trim()) return "Describe what this task covers.";
    if (!element<HTMLTextAreaElement>("new-task-goal").value.trim()) return "Describe the investigation goal.";
    for (const role of ["planner", "worker"] as const) {
      const status = this.modelSelectionStatus(role);
      if (!status.eligible) return `${role === "planner" ? "Planner" : "Worker"}: ${status.text}`;
    }
    return "";
  }

  private renderNewTaskReadiness(): void {
    const target = element<HTMLElement>("new-task-readiness");
    const reason = this.newTaskPrerequisite();
    target.textContent = reason || "Ready to create a paused task with the selected planner and worker models.";
    target.className = reason ? "field-help approval-warning" : "field-help";
    element<HTMLButtonElement>("create-task").disabled = this.transport.kind === "readonly" || this.busy || Boolean(reason);
  }

  private renderProfilesIntoSelects(): void {
    for (const select of [this.plannerProvider, this.workerProvider]) {
      const previous = select.value;
      select.replaceChildren();
      if (!this.state?.providers.length) select.append(node("option", "", "No provider profiles"));
      for (const provider of this.state?.providers ?? []) {
        const option = node("option");
        option.value = provider.id;
        option.textContent = `${provider.name} · ${provider.model}${provider.has_api_key ? "" : " · key missing"}`;
        select.append(option);
      }
      if (previous && this.state?.providers.some(item => item.id === previous)) select.value = previous;
    }
  }

  private renderIntents(): void {
    const target = element<HTMLDivElement>("intent-models");
    target.replaceChildren();
    const intents = this.state?.intents ?? [];
    if (!intents.length) {
      target.append(node("p", "field-help", "No intent nodes in this task yet. New intents use the worker default above."));
      return;
    }
    for (const intent of intents.slice(0, 200)) {
      const row = node("div", "intent-row");
      const details = node("div");
      details.append(node("h4", "", `Intent #${intent.id} · ${intent.state}`));
      details.append(node("p", "", intent.summary));
      const storedModel = intent.worker_model_override ?? "inherit";
      const storedRef = externalRef(storedModel);
      const sourceField = node("label");
      sourceField.textContent = "Model source";
      const source = node("select");
      source.setAttribute("aria-label", `Model source for intent ${intent.id}`);
      for (const [value, label] of [["inherit", "Use worker default"], ["native", "OpenAI via Codex"],
        ["external", "External API via Codex"]] as const) {
        const option = node("option", "", label);
        option.value = value;
        if (value === "external") option.disabled = !this.state?.external_workers_available && !storedRef;
        source.append(option);
      }
      source.value = storedModel === "inherit" ? "inherit" : storedRef ? "external" : "native";
      source.disabled = this.transport.kind === "readonly";
      sourceField.append(source);
      const profileField = node("label");
      profileField.textContent = "Provider profile";
      const profile = node("select");
      profile.setAttribute("aria-label", `Provider profile for intent ${intent.id}`);
      if (!this.state?.providers.length) {
        const empty = node("option", "", "No provider profiles");
        empty.value = "";
        profile.append(empty);
      }
      for (const provider of this.state?.providers ?? []) {
        const option = node("option", "", `${provider.name}${provider.has_api_key ? "" : " · key missing"}`);
        option.value = provider.id;
        profile.append(option);
      }
      if (storedRef) profile.value = storedRef.providerId;
      profile.disabled = this.transport.kind === "readonly";
      profileField.append(profile);
      const modelField = node("label", "intent-model-field");
      modelField.textContent = "Worker model";
      const input = node("input");
      input.value = storedRef?.model ?? (storedModel === "inherit" ? "" : storedModel);
      input.setAttribute("aria-label", `Worker model for intent ${intent.id}`);
      input.spellcheck = false;
      input.autocomplete = "off";
      input.disabled = this.transport.kind === "readonly";
      modelField.append(input);
      const accessField = node("label");
      accessField.textContent = "Access program override";
      const access = node("select");
      access.setAttribute("aria-label", `Access program for intent ${intent.id}`);
      for (const [value, label] of [["inherit", "Use worker default"], ["standard", "Standard"],
        ["daybreakBlue", "Daybreak Blue"]] as const) {
        const option = node("option", "", label);
        option.value = value;
        access.append(option);
      }
      access.value = intent.worker_access_program_override ?? "inherit";
      access.disabled = this.transport.kind === "readonly";
      accessField.append(access);
      const eligibility = node("small", "field-help");
      let nativeDraft = source.value === "native" ? input.value : this.preferredNativeModel("worker");
      let lastSource = source.value;
      const updateSource = () => {
        if (lastSource === "native") nativeDraft = input.value;
        if (source.value === "external" && lastSource !== "external") {
          const selected = this.state?.providers.find(item => item.id === profile.value) ?? this.state?.providers[0];
          if (selected) { profile.value = selected.id; input.value = selected.model; }
        } else if (source.value === "native" && lastSource !== "native") input.value = nativeDraft;
        lastSource = source.value;
        profileField.hidden = source.value !== "external";
        modelField.hidden = source.value === "inherit";
        input.disabled = this.transport.kind === "readonly" || source.value === "inherit";
        if (source.value === "native") input.setAttribute("list", "native-model-options");
        else input.removeAttribute("list");
        input.placeholder = source.value === "external" ? "Provider model ID" : "OpenAI model ID";
        updateEligibility();
      };
      const updateEligibility = () => {
        const requested = source.value === "inherit" ? "inherit" : source.value === "external"
          ? `api:${profile.value}/${input.value.trim()}` : input.value.trim();
        const effective = requested === "inherit" ? this.state?.task?.worker_model ?? "inherit" : requested;
        const selectedProgram = access.value === "inherit" ? this.state?.task?.worker_access_program ?? "standard"
          : access.value === "daybreakBlue" ? "daybreakBlue" : "standard";
        const ref = externalRef(effective);
        const daybreakOption = access.querySelector<HTMLOptionElement>('option[value="daybreakBlue"]');
        if (daybreakOption) daybreakOption.disabled = (source.value === "external" || Boolean(ref)) && access.value !== "daybreakBlue";
        let status = source.value === "native" && externalRef(input.value.trim())
          ? { text: "Choose External API as the model source for a provider model.", eligible: false }
          : this.nativeAccessMessage(effective, selectedProgram);
        if (source.value === "external" && !input.value.trim()) status = {
          text: "Enter the provider model ID.", eligible: false };
        else if (source.value === "external" && !profile.value) status = {
          text: "Choose an external provider profile.", eligible: false };
        else if (ref && status.eligible) {
          const provider = this.state?.providers.find(item => item.id === ref.providerId);
          if (!this.state?.external_workers_available) status = { text: "The Codex external worker harness is unavailable.", eligible: false };
          else if (!provider) status = { text: "Choose an external provider profile.", eligible: false };
          else if (!provider.has_api_key) status = { text: `${provider.name} needs a stored API key.`, eligible: false };
          else if (!ref.model.trim()) status = { text: "Enter the provider model ID.", eligible: false };
        }
        eligibility.textContent = requested === "inherit" || access.value === "inherit"
          ? `Effective choice: ${status.text}` : status.text;
        eligibility.className = status.eligible ? "field-help" : "field-help approval-warning";
      };
      source.addEventListener("change", updateSource);
      profile.addEventListener("change", () => {
        const selected = this.state?.providers.find(item => item.id === profile.value);
        if (selected) input.value = selected.model;
        updateEligibility();
      });
      input.addEventListener("input", updateEligibility);
      access.addEventListener("change", updateEligibility);
      profileField.hidden = source.value !== "external";
      modelField.hidden = source.value === "inherit";
      if (source.value === "native") input.setAttribute("list", "native-model-options");
      updateEligibility();
      const controls = node("div", "intent-controls");
      controls.append(sourceField, profileField, modelField, accessField, eligibility);
      const action = node("button", "", "Save override");
      action.type = "button";
      action.disabled = this.transport.kind === "readonly";
      action.addEventListener("click", () => { void this.saveIntent(intent, source, profile, input, access, action); });
      row.append(details, controls, action);
      target.append(row);
    }
    if (intents.length > 200) target.append(node("p", "field-help", "Showing the first 200 intents. Open a narrower task graph to edit later intents."));
    target.append(node("p", "field-help", "Use worker default to clear a model override. Each intent can choose its own OpenAI model or external provider; external provider access is managed by that provider."));
  }

  private approvalPanel(job: ExternalJob): HTMLElement | null {
    const approval = job.pending_approval;
    if (!approval) return null;
    const panel = node("div", "approval-panel");
    panel.append(node("strong", "", approval.kind === "command" ? "Command approval requested" : "File change approval requested"));
    if (approval.reason) panel.append(node("p", "", `Reason: ${approval.reason}`));
    if (approval.cwd) panel.append(node("p", "", `Working directory: ${approval.cwd}`));
    if (approval.command) panel.append(node("pre", "approval-code", approval.command));
    if (approval.files?.length) {
      for (const file of approval.files.slice(0, 30)) {
        panel.append(node("p", "", `${file.kind || "Change"}: ${file.path}`));
        panel.append(node("pre", "approval-code", file.diff));
      }
    } else {
      if (approval.paths?.length) panel.append(node("p", "", `Paths: ${approval.paths.join(", ")}`));
      if (approval.diff) panel.append(node("pre", "approval-code", approval.diff));
    }
    const canAccept = approval.kind === "command" ? Boolean(approval.command && approval.cwd)
      : Boolean(approval.files?.length
        ? approval.files.every(file => file.path && file.diff)
        : approval.paths?.length && approval.diff);
    if (!canAccept) panel.append(node("p", "approval-warning", approval.kind === "file"
      ? "File paths and diff are unavailable. This file change cannot be approved here. Decline it or inspect it in Codex."
      : "Command details are incomplete. This action cannot be approved here."));
    if (!this.transport.decideApproval) return panel;
    const actions = node("div", "approval-actions");
    const accept = node("button", "primary-action", "Accept action");
    accept.type = "button";
    accept.disabled = !canAccept;
    accept.addEventListener("click", () => { void this.decideApproval(job, "accept"); });
    const decline = node("button", "secondary danger-action", "Decline action");
    decline.type = "button";
    decline.addEventListener("click", () => { void this.decideApproval(job, "decline"); });
    actions.append(accept, decline);
    panel.append(actions);
    if (this.transport.kind === "preview") panel.append(node("p", "field-help", "Accepting opens a Windows confirmation."));
    return panel;
  }

  private renderJobs(): void {
    const target = element<HTMLDivElement>("worker-jobs");
    target.replaceChildren();
    const jobs = this.state?.jobs ?? [];
    const active = jobs.filter(job => job.role === "worker" &&
      ["starting", "running", "waiting_approval"].includes(job.status)).length;
    const limit = this.state?.task?.max_parallel_workers ?? 3;
    element<HTMLElement>("parallel-worker-status").textContent = this.state?.task
      ? `${active} of ${limit} worker slots active · ${Math.max(0, limit - active)} available`
      : "Choose a task to see its worker slots.";
    if (!jobs.length) {
      target.append(node("p", "field-help", "No Codex worker runs for this task. A saved model preference alone does not start a run."));
      return;
    }
    for (const job of jobs.slice(0, 12)) {
      const card = node("div", "worker-job");
      const head = node("div", "worker-job-head");
      head.append(node("strong", "", `${job.role || "Worker"}${job.intent_id ? ` #${job.intent_id}` : ""} · ${job.status}`));
      head.append(node("span", "", job.job_id.slice(0, 16)));
      card.append(head);
      card.append(node("p", "", `Requested ${job.requested_model || "unknown"} · actual ${job.actual_model || "not reported"} · provider ${job.model_provider || "not reported"}`));
      if (job.provider_kind === "openai" || job.requested_access_program) {
        const selected = job.requested_access_program === "daybreakBlue" ? "Daybreak Blue"
          : job.requested_access_program === "standard" ? "Standard" : "access program";
        const accepted = job.access_program_request_accepted === true && Boolean(job.requested_access_program);
        card.append(node("p", accepted ? "field-help" : "approval-warning", accepted
          ? `OpenAI · ${selected} request accepted by Codex for this turn`
          : `OpenAI · ${selected} request not yet accepted by Codex`));
      }
      if (job.last_event) card.append(node("p", "", job.last_event));
      if (job.final_summary) card.append(node("p", "", job.final_summary.slice(0, 2000)));
      if (job.error) card.append(node("p", "worker-job-error", job.error.slice(0, 1000)));
      const approval = this.approvalPanel(job);
      if (approval) card.append(approval);
      else if (job.status === "waiting_approval") card.append(node("p", "approval-warning", "Approval details are unavailable in this view. Open the local settings page or refresh."));
      if (this.transport.cancelJob && ["starting", "running", "waiting_approval"].includes(job.status)) {
        const cancel = node("button", "secondary danger-action cancel-worker-run", "Cancel run");
        cancel.type = "button";
        cancel.disabled = this.busy;
        const taskId = this.state?.task?.id ?? "";
        cancel.addEventListener("click", () => { void this.cancelJob(job, taskId); });
        card.append(cancel);
      }
      target.append(card);
    }
  }

  private launchRoutePrerequisite(): string {
    const task = this.state?.task;
    if (!task) return "Choose or create a task first.";
    if (task.status !== "open") return task.status === "paused"
      ? "This task is paused. Open it before dispatching a run." : "The task must be open before dispatch.";
    if (!this.state?.external_workers_available) return "The Codex worker harness is unavailable.";
    const role = element<HTMLSelectElement>("launch-role").value;
    if (role === "worker") {
      const active = this.state.jobs.filter(job => job.role === "worker" &&
        ["starting", "running", "waiting_approval"].includes(job.status)).length;
      if (active >= task.max_parallel_workers) return `All ${task.max_parallel_workers} worker slots are active. Wait for a run to finish or raise the limit.`;
    } else if (this.state.jobs.some(job => job.role === "planner" &&
      ["starting", "running", "waiting_approval"].includes(job.status))) {
      return "A planner is already running for this task.";
    }
    const openIntents = this.state.intents.filter(intent => intent.state === "open");
    if (role === "worker" && !openIntents.length) return "Add an open intent to this task before starting a worker.";
    const selectedIntent = openIntents.find(intent => intent.id === element<HTMLSelectElement>("launch-intent").value);
    const model = role === "planner" ? task.planner_model
      : selectedIntent?.worker_model_override ?? task.worker_model;
    const program = role === "planner" ? task.planner_access_program
      : selectedIntent?.worker_access_program_override ?? task.worker_access_program;
    const ref = externalRef(model);
    if (ref) {
      if (program === "daybreakBlue") return externalAccessEligibility(program).text;
      if (!this.transport.launchWorker) return "External API dispatch is unavailable in this view.";
      if (!this.state.providers.some(provider => provider.id === ref.providerId && provider.has_api_key))
        return "The selected external provider profile has no stored API key.";
    } else {
      if (!this.transport.launchOpenAIWorker) return "OpenAI Codex dispatch is unavailable in this view.";
      const status = this.nativeAccessMessage(model, program);
      if (!status.eligible) return status.text;
    }
    return "";
  }

  private missingLaunchField(): { element: HTMLInputElement | HTMLTextAreaElement; message: string } | null {
    for (const [id, message] of [
      ["launch-workspace", "Enter the Codex workspace directory."],
      ["launch-scope", "Describe the scope and constraints for this run."],
      ["launch-prompt", "Enter the planner or worker instructions."],
    ] as const) {
      const field = element<HTMLInputElement | HTMLTextAreaElement>(id);
      if (!field.value.trim()) return { element: field, message };
    }
    return null;
  }

  private launchPrerequisite(): string {
    return this.launchRoutePrerequisite() || this.missingLaunchField()?.message || "";
  }

  private renderLaunch(): void {
    const task = this.state?.task;
    const role = element<HTMLSelectElement>("launch-role").value;
    const intentWrap = element<HTMLElement>("launch-intent-wrap");
    const intentSelect = element<HTMLSelectElement>("launch-intent");
    const previous = intentSelect.value;
    const openIntents = this.state?.intents.filter(intent => intent.state === "open") ?? [];
    intentSelect.replaceChildren();
    if (!openIntents.length) intentSelect.append(node("option", "", "No open intents"));
    for (const intent of openIntents) {
      const option = node("option", "", `#${intent.id} · ${intent.summary.slice(0, 100)}`);
      option.value = intent.id;
      intentSelect.append(option);
    }
    if (openIntents.some(intent => intent.id === previous)) intentSelect.value = previous;
    intentWrap.hidden = role !== "worker";
    const workspace = element<HTMLInputElement>("launch-workspace");
    if (!workspace.value && this.state?.default_workspace_dir) workspace.value = this.state.default_workspace_dir;
    const fullAccess = element<HTMLInputElement>("access-full");
    fullAccess.disabled = this.transport.kind === "readonly";
    if (fullAccess.disabled && fullAccess.checked) element<HTMLInputElement>("access-approve").checked = true;
    const fullAccessHelp = fullAccess.closest("label")?.querySelector("small");
    if (fullAccessHelp) fullAccessHelp.textContent = this.transport.kind === "preview"
      ? "No Codex sandbox or approval prompts; can access files and network beyond this workspace. A Windows confirmation will appear."
      : "No Codex sandbox or approval prompts for this run; can access files and network beyond this workspace.";
    const open = element<HTMLButtonElement>("open-task");
    open.hidden = task?.status !== "paused" || !this.transport.setTaskStatus;
    const reason = this.launchPrerequisite();
    const selectedIntent = openIntents.find(intent => intent.id === intentSelect.value);
    const selectedModel = role === "planner" ? task?.planner_model ?? "inherit"
      : selectedIntent?.worker_model_override ?? task?.worker_model ?? "inherit";
    const selectedProgram = role === "planner" ? task?.planner_access_program ?? "standard"
      : selectedIntent?.worker_access_program_override ?? task?.worker_access_program ?? "standard";
    const openaiRun = !externalRef(selectedModel);
    const effortWrap = element<HTMLElement>("launch-effort-wrap");
    const effortSelect = element<HTMLSelectElement>("launch-effort");
    const previousEffort = effortSelect.value;
    const availableEfforts = this.state?.daybreak.models.find(model =>
      model.id.toLowerCase() === canonicalNativeModel(selectedModel))?.supported_reasoning_efforts ?? [];
    effortSelect.replaceChildren(node("option", "", "Model default"));
    effortSelect.options[0]!.value = "";
    for (const effort of availableEfforts) {
      const option = node("option", "", effort);
      option.value = effort;
      effortSelect.append(option);
    }
    if (availableEfforts.includes(previousEffort)) effortSelect.value = previousEffort;
    effortWrap.hidden = !openaiRun;
    const routeName = openaiRun ? `OpenAI ${selectedProgram === "daybreakBlue" ? "Daybreak Blue" : "Standard"}` : "external API";
    const readiness = element<HTMLDivElement>("launch-readiness");
    readiness.replaceChildren();
    readiness.append(node("strong", "", reason
      ? this.launchRoutePrerequisite() ? "Run unavailable" : "Complete run details"
      : `Ready for ${routeName} dispatch`));
    readiness.append(node("p", "", reason || `This run uses ${selectedModel} through ${routeName}. Review access before starting.`));
    element<HTMLButtonElement>("launch-worker").textContent = this.launchRoutePrerequisite()
      ? "Run unavailable" : this.missingLaunchField() ? "Complete run details"
        : openaiRun ? selectedProgram === "daybreakBlue" ? "Start Daybreak run" : "Start Standard run" : "Start external run";
    this.updateEnabled();
  }

  private async openTask(): Promise<void> {
    const task = this.state?.task;
    if (!task || task.status !== "paused" || !this.transport.setTaskStatus) return;
    this.setBusy(true);
    try {
      await this.transport.setTaskStatus(task, "open", "Operator opened task before a Codex run");
      await this.loadAfterWrite();
      this.setFeedback(`Task #${task.id} is open. Review the run fields before dispatch.`, "success");
    } catch (error) { this.setFeedback(errorMessage(error), "error"); }
    finally { this.setBusy(false); }
  }

  private async launchWorker(): Promise<void> {
    const task = this.state?.task;
    if (!task) return;
    const unavailable = this.launchRoutePrerequisite();
    if (unavailable) { this.setFeedback(unavailable, "error"); return; }
    const missingField = this.missingLaunchField();
    if (missingField) {
      this.setFeedback(missingField.message, "error");
      missingField.element.focus();
      return;
    }
    const role = element<HTMLSelectElement>("launch-role").value as LaunchInput["role"];
    const workspace_dir = element<HTMLInputElement>("launch-workspace").value.trim();
    const scope_summary = element<HTMLTextAreaElement>("launch-scope").value.trim();
    const prompt = element<HTMLTextAreaElement>("launch-prompt").value.trim();
    const access_mode = this.transport.kind !== "readonly" && element<HTMLInputElement>("access-full").checked
      ? "full_access" : "approve_for_me";
    const intent_id = role === "worker" ? element<HTMLSelectElement>("launch-intent").value : undefined;
    const selectedIntent = role === "worker" ? this.state?.intents.find(intent => intent.id === intent_id) : undefined;
    const selectedModel = role === "planner" ? task.planner_model
      : selectedIntent?.worker_model_override ?? task.worker_model;
    const selectedProgram = role === "planner" ? task.planner_access_program
      : selectedIntent?.worker_access_program_override ?? task.worker_access_program;
    const openaiRun = !externalRef(selectedModel);
    const selectedEffort = openaiRun ? element<HTMLSelectElement>("launch-effort").value : "";
    const launch = openaiRun ? this.transport.launchOpenAIWorker : this.transport.launchWorker;
    if (!launch) { this.setFeedback("The selected Codex route is unavailable in this view.", "error"); return; }
    this.setBusy(true);
    this.setFeedback("Starting Codex harness run…");
    try {
      const result = await launch({ task_id: task.id, ...(intent_id ? { intent_id } : {}), role,
        prompt, scope_summary, workspace_dir, expected_version: task.version, access_mode,
        ...(selectedEffort ? { reasoning_effort: selectedEffort as LaunchInput["reasoning_effort"] } : {}) });
      const job = result && typeof result === "object" ? result as Record<string, unknown> : {};
      if (job.status === "failed") throw new Error(typeof job.error === "string" ? job.error : "Codex could not start this run.");
      if (job.status !== "starting" && job.status !== "running" && job.status !== "waiting_approval")
        throw new Error("BreakMyDay did not confirm that the Codex run started.");
      await this.loadAfterWrite();
      this.setFeedback(`${openaiRun ? selectedProgram === "daybreakBlue" ? "Daybreak Blue" : "Standard" : "External API"} ${role} run started with ${access_mode === "full_access" ? "Full access" : "Approve for me"}. Watch the run status above.`, "success");
    } catch (error) { this.setFeedback(errorMessage(error), "error"); }
    finally { this.setBusy(false); }
  }

  private async decideApproval(job: ExternalJob, decision: "accept" | "decline"): Promise<void> {
    const approval = job.pending_approval;
    if (!approval || !this.transport.decideApproval) return;
    this.setBusy(true);
    try {
      const taskId = this.state?.task?.id;
      if (!taskId) throw new Error("Select a task to decide this approval.");
      await this.transport.decideApproval(job.job_id, approval.approval_id, decision, taskId);
      if (this.testJob?.job_id === job.job_id) {
        this.testJob = { ...job, status: "running", pending_approval: null };
        this.showProviderTestStatus();
      } else await this.loadAfterWrite();
      this.setFeedback(`${decision === "accept" ? "Accepted" : "Declined"} this Codex action. The worker status will update after dispatch.`, "success");
    } catch (error) { this.setFeedback(errorMessage(error), "error"); }
    finally { this.setBusy(false); }
  }

  private async cancelJob(job: ExternalJob, taskId: string): Promise<void> {
    if (!this.transport.cancelJob || this.busy) return;
    if (!taskId || this.state?.task?.id !== taskId) {
      this.setFeedback("Select the run's task before cancelling it.", "error"); return;
    }
    this.setBusy(true);
    try {
      await this.transport.cancelJob(job.job_id, taskId);
      await this.loadAfterWrite();
      this.setFeedback(`Cancelled Codex ${job.role || "worker"} run.`, "success");
    } catch (error) { this.setFeedback(errorMessage(error), "error"); }
    finally { this.setBusy(false); }
  }

  private async saveIntent(intent: IntentSettings, source: HTMLSelectElement, profile: HTMLSelectElement,
    input: HTMLInputElement, access: HTMLSelectElement,
    action: HTMLButtonElement): Promise<void> {
    const task = this.state?.task;
    if (!task || this.busy) return;
    const model = source.value === "inherit" ? "inherit" : source.value === "external"
      ? `api:${profile.value}/${input.value.trim()}` : input.value.trim();
    if (source.value === "external" && !this.state?.providers.some(p => p.id === profile.value)) {
      this.setFeedback("Choose an external provider profile for this intent.", "error"); profile.focus(); return;
    }
    if (source.value === "native" && (model === "inherit" || externalRef(model))) {
      this.setFeedback("Choose the matching model source for this intent.", "error"); source.focus(); return;
    }
    if (source.value === "external" && !input.value.trim()) {
      this.setFeedback("Enter the provider model ID for this intent.", "error"); input.focus(); return;
    }
    if (!model) { this.setFeedback("Enter a worker model or inherit.", "error"); return; }
    const ref = externalRef(model);
    if (ref && (!this.state?.external_workers_available || !this.state.providers.some(p => p.id === ref.providerId && p.has_api_key))) {
      this.setFeedback("That external profile is unavailable or has no stored API key.", "error"); return;
    }
    const accessOverride = access.value === "inherit" ? null
      : access.value === "daybreakBlue" ? "daybreakBlue" : "standard";
    const effectiveModel = model === "inherit" ? task.worker_model : model;
    const effectiveProgram = accessOverride ?? task.worker_access_program;
    if (externalRef(effectiveModel) && effectiveProgram === "daybreakBlue") {
      this.setFeedback(externalAccessEligibility(effectiveProgram).text, "error"); return;
    }
    action.disabled = true;
    try {
      await this.transport.setIntentModel(task.id, intent, model, accessOverride);
      await this.load();
      this.setFeedback(`Saved model and access program for intent #${intent.id}. These affect future dispatch only.`, "success");
    } catch (error) { this.setFeedback(errorMessage(error), "error"); }
    finally { action.disabled = this.transport.kind === "readonly"; }
  }

  private async load(reload = false): Promise<void> {
    if (this.busy) return;
    this.setBusy(true);
    if (reload) this.setFeedback("Loading saved settings…");
    try {
      this.state = await this.transport.read(this.currentTaskId);
      this.renderProfilesIntoSelects();
      this.renderTask();
      this.onStateLoaded(this.state);
      this.renderIntents();
      this.renderJobs();
      this.renderCampaign();
      this.renderLaunch();
      this.renderProviderPanel();
      this.scheduleJobs();
      if (reload) this.setFeedback("Saved settings loaded.", "success");
    } catch (error) {
      this.setFeedback(errorMessage(error), "error");
      this.state = null;
      this.updateEnabled();
    } finally { this.setBusy(false); }
  }

  private renderCampaign(): void {
    const campaign = this.state?.campaign;
    element<HTMLInputElement>("campaign-workspace").value = campaign?.workspace_dir
      || this.state?.default_workspace_dir || "";
    element<HTMLTextAreaElement>("campaign-scope").value = campaign?.scope_summary || "";
    element<HTMLTextAreaElement>("campaign-prompt").value = campaign?.planner_prompt || "";
    element<HTMLSelectElement>("campaign-planner-effort").value = campaign?.planner_effort || "";
    element<HTMLSelectElement>("campaign-worker-effort").value = campaign?.worker_effort || "";
    this.renderCampaignStatus();
  }

  private renderCampaignStatus(): void {
    const campaign = this.state?.campaign;
    const activeJobs = this.state?.jobs.filter(job =>
      ["queued", "starting", "running", "waiting_approval"].includes(job.status)).length ?? 0;
    const label = campaign?.waiting_for_evidence ? "Waiting for new evidence; goal remains open"
      : campaign?.status === "running" ? "Planner is managing the queue"
      : campaign?.status === "review" ? "Candidate needs human proof review"
      : campaign?.status === "needs_input" ? "Planner needs a new authorized source or condition"
      : campaign?.status === "interrupted" ? "Daemon restarted; inspect old jobs before resuming"
      : campaign?.status === "error" ? "Planner queue stopped with an error"
      : campaign?.status === "paused" ? activeJobs
        ? `Dispatch paused; ${activeJobs} existing run${activeJobs === 1 ? "" : "s"} still active`
        : "Research paused" : "No campaign started";
    element<HTMLElement>("campaign-status").textContent = `${label}${campaign?.last_message ? ` · ${campaign.last_message}` : ""}`;
    if (this.state?.task) element<HTMLElement>("context-mode-status").textContent = campaign?.status === "running"
      ? `Current: ${this.state.task.context_mode}. Pause dispatch to change context for future turns.`
      : `Current: ${this.state.task.context_mode}. Changes apply to future planner and worker turns.`;
    const usage = campaign?.usage;
    const tracked = (usage?.measured_jobs ?? 0) + (usage?.unmeasured_jobs ?? 0);
    const tokens = usage?.total;
    element<HTMLElement>("campaign-usage").textContent = !usage ? "Start a campaign to see usage coverage."
      : `${tokens ? `Recorded: ${tokens.inputTokens.toLocaleString()} input tokens (${tokens.cachedInputTokens.toLocaleString()} cached), ${tokens.outputTokens.toLocaleString()} output. ` : "No token totals recorded yet. "}` +
        `Coverage: ${usage.measured_jobs}/${tracked} runs. Prompt text: ${usage.prompt_chars.total.toLocaleString()} characters across ${usage.prompt_chars.measured_jobs} runs.`;
    this.updateEnabled();
  }

  private async startCampaign(): Promise<void> {
    const task = this.state?.task;
    if (!task || !this.transport.startCampaign || this.busy) return;
    const effort = (id: string): CampaignInput["planner_effort"] => {
      const value = element<HTMLSelectElement>(id).value;
      return value ? value as CampaignInput["planner_effort"] : undefined;
    };
    this.setBusy(true);
    try {
      await this.transport.startCampaign({ task_id: task.id,
        workspace_dir: element<HTMLInputElement>("campaign-workspace").value.trim(),
        scope_summary: element<HTMLTextAreaElement>("campaign-scope").value.trim(),
        planner_prompt: element<HTMLTextAreaElement>("campaign-prompt").value.trim(),
        planner_effort: effort("campaign-planner-effort"), worker_effort: effort("campaign-worker-effort") });
      if (this.state?.task?.id === task.id) this.state.campaign = await this.transport.getCampaign?.(task.id) ?? null;
      this.renderCampaignStatus();
      this.setFeedback("Planner campaign started. Watch this dashboard for worker progress and review gates.", "success");
    } catch (error) { this.setFeedback(errorMessage(error), "error"); }
    finally { this.setBusy(false); }
  }

  private async pauseCampaign(stopRunning: boolean): Promise<void> {
    const task = this.state?.task;
    if (!task || !this.transport.pauseCampaign || this.busy) return;
    this.setBusy(true);
    try {
      const result = await this.transport.pauseCampaign(task.id,
        stopRunning ? "Paused all work from BreakMyDay dashboard" : "Paused dispatch from BreakMyDay dashboard",
        stopRunning) as Record<string, unknown>;
      if (this.state?.task?.id === task.id) {
        const [campaign, jobs] = await Promise.all([
          this.transport.getCampaign?.(task.id) ?? Promise.resolve(null),
          this.transport.listJobs?.(task.id) ?? Promise.resolve(this.state.jobs),
        ]);
        this.state.campaign = campaign;
        this.state.jobs = jobs;
      }
      this.renderCampaignStatus();
      this.renderJobs();
      const failures = Number(result.interruption_failures ?? 0);
      this.setFeedback(stopRunning
        ? failures ? `Dispatch paused, but ${failures} run(s) could not be interrupted. Inspect worker status.`
          : `Research paused. ${Number(result.interrupted_jobs ?? 0)} active run(s) interrupted.`
        : "New dispatch paused. Existing workers continue to their bounded end.",
      failures ? "error" : "success");
    } catch (error) { this.setFeedback(errorMessage(error), "error"); }
    finally { this.setBusy(false); }
  }

  private async saveTaskModels(): Promise<void> {
    const task = this.state?.task;
    if (!task || this.busy) return;
    try {
      const planner = this.modelValue("planner");
      const worker = this.modelValue("worker");
      const plannerAccess = this.plannerAccess.value === "daybreakBlue" ? "daybreakBlue" : "standard";
      const workerAccess = this.workerAccess.value === "daybreakBlue" ? "daybreakBlue" : "standard";
      if ((externalRef(planner) && plannerAccess === "daybreakBlue") ||
          (externalRef(worker) && workerAccess === "daybreakBlue")) {
        throw new Error("Daybreak Blue is not available for external API providers. Choose Standard for that role.");
      }
      this.setBusy(true);
      this.setFeedback("Saving task model preferences…");
      await this.transport.setTaskModels(task, planner, worker, plannerAccess, workerAccess);
      await this.loadAfterWrite();
      this.setFeedback(`Saved planner ${planner} (${plannerAccess === "daybreakBlue" ? "Daybreak Blue" : "Standard"}) and worker ${worker} (${workerAccess === "daybreakBlue" ? "Daybreak Blue" : "Standard"}) for task #${task.id}.`, "success");
    } catch (error) { this.setFeedback(errorMessage(error), "error"); }
    finally { this.setBusy(false); }
  }

  private async saveTaskParallelism(): Promise<void> {
    const task = this.state?.task;
    if (!task || this.busy) return;
    const value = Number(element<HTMLInputElement>("max-parallel-workers").value);
    if (!Number.isSafeInteger(value) || value < 1) {
      this.setFeedback("Choose a positive whole number of parallel workers.", "error"); return;
    }
    this.setBusy(true);
    try {
      await this.transport.setTaskParallelism(task, value);
      await this.loadAfterWrite();
      this.setFeedback(`Task #${task.id} now allows ${value} parallel worker${value === 1 ? "" : "s"}. Running jobs continue.`, "success");
    } catch (error) { this.setFeedback(errorMessage(error), "error"); }
    finally { this.setBusy(false); }
  }

  private async saveContextMode(): Promise<void> {
    const task = this.state?.task;
    if (!task || this.busy) return;
    const mode = element<HTMLSelectElement>("context-mode").value;
    if (mode !== "lean" && mode !== "balanced" && mode !== "detailed") return;
    this.setBusy(true);
    try {
      await this.transport.setTaskContextMode(task, mode);
      await this.loadAfterWrite();
      this.setFeedback(`Task #${task.id} now uses ${mode} context for future turns.`, "success");
    } catch (error) { this.setFeedback(errorMessage(error), "error"); }
    finally { this.setBusy(false); }
  }

  private async loadAfterWrite(): Promise<void> {
    this.state = await this.transport.read(this.currentTaskId);
    this.renderProfilesIntoSelects();
    this.renderTask();
    this.onStateLoaded(this.state);
    this.renderIntents();
    this.renderJobs();
    this.renderLaunch();
    this.renderProviderPanel();
    this.scheduleJobs();
  }

  private async createTask(): Promise<void> {
    if (this.busy) return;
    try {
      const prerequisite = this.newTaskPrerequisite();
      if (prerequisite) throw new Error(prerequisite);
      const name = element<HTMLInputElement>("new-task-name").value.trim();
      const description = element<HTMLTextAreaElement>("new-task-description").value.trim();
      const goal = element<HTMLTextAreaElement>("new-task-goal").value.trim();
      const mode = element<HTMLSelectElement>("new-task-mode").value as NewTaskInput["mode"];
      if (!name || !description || !goal) throw new Error("Name, description, and goal are required.");
      const planner_model = this.modelValue("planner");
      const worker_model = this.modelValue("worker");
      const planner_access_program = this.plannerAccess.value === "daybreakBlue" ? "daybreakBlue" : "standard";
      const worker_access_program = this.workerAccess.value === "daybreakBlue" ? "daybreakBlue" : "standard";
      if ((externalRef(planner_model) && planner_access_program === "daybreakBlue") ||
          (externalRef(worker_model) && worker_access_program === "daybreakBlue")) {
        throw new Error("Daybreak Blue is not available for external API providers. Choose Standard for that role.");
      }
      this.setBusy(true);
      this.setFeedback("Creating paused task…");
      const created = await this.transport.createTask({ name, description, goal, mode,
        planner_model, worker_model, planner_access_program, worker_access_program });
      this.currentTaskId = created.task.id;
      this.onTaskSelected(created.task.id, created.preview_url);
      await this.loadAfterWrite();
      element<HTMLElement>("new-task-panel").hidden = true;
      element<HTMLButtonElement>("new-task-toggle").textContent = "New task";
      this.setFeedback(`Created paused task #${created.task.id} with planner ${planner_model} and workers ${worker_model}.`, "success");
    } catch (error) { this.setFeedback(errorMessage(error), "error"); }
    finally { this.setBusy(false); }
  }

  private renderProviderPanel(): void {
    const target = element<HTMLDivElement>("provider-settings");
    target.replaceChildren();
    const available = this.state?.external_workers_available ?? false;
    const banner = node("div", "provider-pending");
    banner.append(node("strong", "", available ? "Codex external worker harness available" : "Codex external worker harness unavailable"));
    banner.append(node("p", "", available
      ? "The Codex harness is installed. Test each Responses-compatible profile to verify its tool loop before relying on a run. A saved preference does not launch a job."
      : "The Codex harness is unavailable. You can save profiles here; testing and routing need an installed Codex harness."));
    target.append(banner);
    if (!this.transport.saveProvider) {
      const copy = node("p", "field-help", this.transport.kind === "mcp"
        ? "Enter provider keys in the local settings page so the key stays out of this chat. Native Codex model preferences above work here."
        : "This saved graph file is read only. Open a live local graph preview to edit providers.");
      target.append(copy);
      if (this.transport.openLocalSettings && this.state?.task) {
        const button = node("button", "secondary", "Open local settings");
        button.type = "button";
        button.addEventListener("click", () => { void this.openLocalSettings(button); });
        target.append(button);
      }
      return;
    }
    this.renderLocalProviderForm(target);
  }

  private async openLocalSettings(button: HTMLButtonElement): Promise<void> {
    if (!this.transport.openLocalSettings || !this.state?.task) return;
    button.disabled = true;
    try {
      const url = await this.transport.openLocalSettings(this.state.task.id);
      const target = element<HTMLDivElement>("provider-settings");
      const existing = target.querySelector("a.local-settings-link");
      existing?.remove();
      const link = node("a", "local-settings-link", "Open the local BreakMyDay settings page");
      link.href = url;
      link.target = "_blank";
      link.rel = "noreferrer noopener";
      target.append(link);
      this.setFeedback("Local settings link is ready. Open it to enter the provider key in the loopback page.", "success");
    } catch (error) { this.setFeedback(errorMessage(error), "error"); }
    finally { button.disabled = false; }
  }

  private renderLocalProviderForm(target: HTMLElement): void {
    const providers = this.state?.providers ?? [];
    const selected = providers.find(item => item.id === this.providerId) ?? null;
    const form = node("div", "provider-form");
    const pickerRow = node("div", "provider-form-grid");
    const pickerWrap = node("div");
    const pickerLabel = node("label", "", "Profile");
    const picker = node("select");
    picker.id = "provider-profile-select";
    const newOption = node("option", "", "Create new profile");
    newOption.value = "";
    picker.append(newOption);
    for (const profile of providers) {
      const option = node("option", "", `${profile.name} · ${profile.id}`);
      option.value = profile.id;
      picker.append(option);
    }
    picker.value = selected?.id ?? "";
    picker.addEventListener("change", () => {
      this.providerId = picker.value; this.providerTest = ""; this.testJob = null; this.renderProviderPanel();
    });
    pickerWrap.append(pickerLabel, picker);
    const keyState = node("div", `provider-key-state${selected?.has_api_key ? " stored" : ""}`,
      selected ? selected.has_api_key ? "Key stored locally" : "No key stored" : "New profile");
    pickerRow.append(pickerWrap, keyState);
    form.append(pickerRow);
    const grid = node("div", "provider-form-grid");
    const fields: Array<{ label: string; id: string; value: string; placeholder: string; type?: string }> = [
      { label: "Profile ID", id: "provider-id", value: selected?.id ?? "", placeholder: "my-provider" },
      { label: "Display name", id: "provider-name", value: selected?.name ?? "", placeholder: "Research gateway" },
      { label: "OpenAI Responses-compatible base URL", id: "provider-url", value: selected?.base_url ?? "", placeholder: "https://gateway.example/v1" },
      { label: "Model ID", id: "provider-model", value: selected?.model ?? "", placeholder: "model-id" },
    ];
    for (const field of fields) {
      const wrap = node("div");
      const label = node("label", "", field.label);
      const input = node("input");
      input.id = field.id;
      input.value = field.value;
      input.placeholder = field.placeholder;
      input.autocomplete = "off";
      input.spellcheck = false;
      if (field.id === "provider-url") input.type = "url";
      if (field.id === "provider-id" && selected) input.readOnly = true;
      wrap.append(label, input);
      grid.append(wrap);
    }
    form.append(grid);
    if (selected) form.append(node("p", "field-help", this.providerTest === "Verified Codex Responses API tool loop for this profile."
      ? "Basic Codex tool loop verified in this session. Auto-review compatibility is unverified."
      : "Provider tool loop unverified. Run Test before relying on this profile; Test does not verify auto-review."));
    const keyWrap = node("div");
    keyWrap.append(node("label", "", selected?.has_api_key ? "Replace stored API key (optional)" : "API key"));
    const key = node("input");
    key.id = "provider-key";
    key.type = "password";
    key.placeholder = selected?.has_api_key ? "Leave blank to keep stored key" : "Enter key for this profile";
    key.autocomplete = "new-password";
    keyWrap.append(key);
    form.append(keyWrap);
    form.append(node("p", "field-help", "The key is stored locally with Windows DPAPI and is not shown again or included in graph data. Test and Run send it to your configured provider endpoint for authentication. That provider receives the run context and may charge for usage."));
    const actions = node("div", "provider-actions");
    const save = node("button", "primary-action", selected ? "Save profile" : "Create profile");
    save.type = "button";
    save.addEventListener("click", () => { void this.saveProvider(selected, key); });
    actions.append(save);
    if (selected) {
      const test = node("button", "secondary", "Test Codex tool loop");
      test.type = "button";
      test.disabled = !selected.has_api_key || !this.state?.external_workers_available;
      test.addEventListener("click", () => { void this.testProvider(selected, test); });
      const remove = node("button", "secondary danger-action", "Delete profile");
      remove.type = "button";
      remove.addEventListener("click", () => { void this.deleteProvider(selected); });
      actions.append(test, remove);
    }
    form.append(actions);
    if (this.transport.kind === "preview") form.append(node("p", "field-help", "Saving, testing, or deleting a profile opens a Windows confirmation."));
    if (this.providerTest) form.append(node("div", `provider-test-result${this.providerTestError ? " error" : ""}`, this.providerTest));
    if (this.testJob?.status === "waiting_approval") {
      const approval = this.approvalPanel(this.testJob);
      if (approval) form.append(approval);
    }
    target.append(form);
  }

  private showProviderTestStatus(): void {
    const form = element<HTMLDivElement>("provider-settings").querySelector<HTMLElement>(".provider-form");
    if (!form) return;
    let result = form.querySelector<HTMLElement>(".provider-test-result");
    if (!result) { result = node("div", "provider-test-result"); form.append(result); }
    result.className = `provider-test-result${this.providerTestError ? " error" : ""}`;
    result.textContent = this.providerTest;
    form.querySelector(".approval-panel")?.remove();
    if (this.testJob?.status === "waiting_approval") {
      const approval = this.approvalPanel(this.testJob);
      if (approval) form.append(approval);
    }
  }

  private async saveProvider(existing: ProviderSettings | null, key: HTMLInputElement): Promise<void> {
    if (!this.transport.saveProvider) return;
    const id = element<HTMLInputElement>("provider-id").value.trim();
    const name = element<HTMLInputElement>("provider-name").value.trim();
    const base_url = element<HTMLInputElement>("provider-url").value.trim();
    const model = element<HTMLInputElement>("provider-model").value.trim();
    if (!id || !name || !base_url || !model) { this.setFeedback("Profile ID, name, base URL, and model are required.", "error"); return; }
    if (!/^https?:\/\//i.test(base_url)) { this.setFeedback("Enter an HTTP or HTTPS Responses-compatible base URL.", "error"); return; }
    if (existing && existing.base_url !== base_url && !key.value) {
      this.setFeedback("Changing a profile endpoint requires entering its API key again.", "error"); return;
    }
    this.setBusy(true);
    try {
      await this.transport.saveProvider({ id, name, base_url, model,
        ...(key.value ? { api_key: key.value } : {}), ...(existing ? { expected_version: existing.version } : {}) });
      key.value = "";
      this.providerId = id;
      this.providerTest = "";
      this.testJob = null;
      await this.loadAfterWrite();
      this.setFeedback(`Profile ${name} saved locally. A saved profile is not a verified tool loop.`, "success");
    } catch (error) { key.value = ""; this.setFeedback(errorMessage(error), "error"); }
    finally { this.setBusy(false); }
  }

  private async deleteProvider(provider: ProviderSettings): Promise<void> {
    if (!this.transport.deleteProvider) return;
    this.setBusy(true);
    try {
      await this.transport.deleteProvider(provider);
      this.providerId = "";
      this.providerTest = "";
      await this.loadAfterWrite();
      this.setFeedback(`Deleted profile ${provider.name}.`, "success");
    } catch (error) { this.setFeedback(errorMessage(error), "error"); }
    finally { this.setBusy(false); }
  }

  private async testProvider(provider: ProviderSettings, button: HTMLButtonElement): Promise<void> {
    if (!this.transport.testProvider) return;
    button.disabled = true;
    this.providerTest = "Testing Codex Responses API tool loop…";
    this.providerTestError = false;
    this.showProviderTestStatus();
    try {
      let result = await this.transport.testProvider(provider);
      const jobId = typeof result.job_id === "string" ? result.job_id : "";
      if (jobId && this.transport.getProviderTestJob) {
        this.testJob = result as unknown as ExternalJob;
        for (let attempt = 0; attempt < 60 && ["starting", "running", "waiting_approval"].includes(String(result.status)); attempt += 1) {
          await new Promise(resolve => window.setTimeout(resolve, 1500));
          result = await this.transport.getProviderTestJob(jobId);
          this.testJob = result as unknown as ExternalJob;
          this.providerTest = `Codex tool-loop test: ${String(result.status ?? "running")}…`;
          this.showProviderTestStatus();
        }
      }
      this.providerTest = (result.status === "completed" && result.tool_roundtrip === true)
        || (result.ok === true && result.verified_tool_loop === true)
        ? "Verified Codex Responses API tool loop for this profile."
        : typeof result.error === "string" ? result.error
          : result.status === "failed" ? "Codex tool-loop test failed. Check the provider configuration and response details."
            : result.status === "completed" ? "Codex test completed. Tool-loop verification was not reported."
              : `Codex tool-loop test is ${String(result.status ?? "pending")}.`;
      this.providerTestError = result.status === "failed" || result.ok === false;
      this.showProviderTestStatus();
    } catch (error) {
      this.providerTest = errorMessage(error);
      this.providerTestError = true;
      this.showProviderTestStatus();
    } finally { button.disabled = false; }
  }
}
