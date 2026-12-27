import type { CampaignInput, CampaignSettings, DaybreakAvailability, ExternalJob, IntentSettings, LaunchInput, NewTaskInput, ProviderInput, ProviderSettings, SettingsState, SettingsTransport, TaskSettings } from "./settings.ts";

type Json = Record<string, unknown>;

function object(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Json : {};
}

function string(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function positiveVersion(value: unknown): number {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : 1;
}

function accessProgram(value: unknown): "standard" | "daybreakBlue" {
  return value === "daybreakBlue" ? "daybreakBlue" : "standard";
}

function contextMode(value: unknown): TaskSettings["context_mode"] {
  return value === "lean" || value === "detailed" ? value : "balanced";
}

function nonnegative(value: unknown): number {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : 0;
}

function task(value: unknown): TaskSettings | null {
  const raw = object(value);
  if (!raw.id) return null;
  return {
    id: string(raw.id), name: string(raw.name) || `Task #${raw.id}`,
    description: string(raw.description), goal: string(raw.goal), mode: string(raw.mode),
    status: string(raw.status), version: positiveVersion(raw.version ?? raw.task_version),
    planner_model: string(raw.planner_model) || "inherit", worker_model: string(raw.worker_model) || "inherit",
    max_parallel_workers: Number.isSafeInteger(Number(raw.max_parallel_workers)) && Number(raw.max_parallel_workers) > 0
      ? Number(raw.max_parallel_workers) : 3,
    context_mode: contextMode(raw.context_mode),
    planner_access_program: accessProgram(raw.planner_access_program),
    worker_access_program: accessProgram(raw.worker_access_program),
  };
}

function summary(value: unknown): string {
  if (typeof value === "string") {
    try { return summary(JSON.parse(value)); } catch { return value.slice(0, 240); }
  }
  const raw = object(value);
  for (const key of ["summary", "text", "title", "description", "goal", "hypothesis"]) {
    const text = string(raw[key]);
    if (text) return text.slice(0, 240);
  }
  return "No summary recorded";
}

function intent(value: unknown): IntentSettings | null {
  const raw = object(value);
  if (!raw.id || (raw.type !== undefined && raw.type !== "intent")) return null;
  return {
    id: string(raw.id), version: positiveVersion(raw.version), state: string(raw.state) || "open",
    summary: summary(raw.summary ?? raw.payload),
    worker_model_override: raw.worker_model_override == null ? null : string(raw.worker_model_override),
    requested_worker_model: raw.requested_worker_model == null ? null : string(raw.requested_worker_model),
    worker_access_program_override: raw.worker_access_program_override == null
      ? null : accessProgram(raw.worker_access_program_override),
    requested_worker_access_program: accessProgram(raw.requested_worker_access_program),
  };
}

function provider(value: unknown): ProviderSettings | null {
  const raw = object(value);
  if (!raw.id) return null;
  return { id: string(raw.id), name: string(raw.name), base_url: string(raw.base_url), model: string(raw.model),
    has_api_key: raw.has_api_key === true, version: positiveVersion(raw.version) };
}

function daybreak(value: unknown): DaybreakAvailability {
  const raw = object(value);
  const models = (Array.isArray(raw.models) ? raw.models : []).map(item => {
    const model = object(item);
    const id = string(model.id).slice(0, 160);
    return id ? { id, display_name: string(model.display_name).slice(0, 160) || id,
      daybreak_blue_available: model.daybreak_blue_available === true,
      standard_available: model.standard_available === true,
      supported_reasoning_efforts: Array.isArray(model.supported_reasoning_efforts)
        ? model.supported_reasoning_efforts.map(string).filter(Boolean).slice(0, 10) : [] } : null;
  }).filter((item): item is NonNullable<typeof item> => item !== null);
  return { available: raw.available === true, models };
}

function job(value: unknown): ExternalJob | null {
  const raw = object(value);
  if (!raw.job_id) return null;
  const pending = object(raw.pending_approval);
  const kind = pending.kind === "file" ? "file" : "command";
  const paths = Array.isArray(pending.paths) ? pending.paths.map(string).filter(Boolean).slice(0, 30) : undefined;
  const files = Array.isArray(pending.files) ? pending.files.slice(0, 30).map(item => {
    const file = object(item);
    return { path: string(file.path).slice(0, 500), kind: string(file.kind).slice(0, 60),
      diff: string(file.diff).slice(0, 12000) };
  }) : undefined;
  return {
    job_id: string(raw.job_id), intent_id: string(raw.intent_id) || undefined,
    status: string(raw.status), role: string(raw.role),
    requested_model: string(raw.requested_model), actual_model: string(raw.actual_model),
    model_provider: string(raw.model_provider), provider_kind: string(raw.provider_kind),
    requested_access_program: string(raw.requested_access_program),
    access_program_request_accepted: raw.access_program_request_accepted === true,
    last_event: string(raw.last_event),
    final_summary: string(raw.final_summary), error: string(raw.error), tool_roundtrip: raw.tool_roundtrip === true,
    pending_approval: pending.approval_id ? { approval_id: string(pending.approval_id), kind,
      command: string(pending.command), cwd: string(pending.cwd), reason: string(pending.reason),
      paths, diff: string(pending.diff), files } : null,
  };
}

function normalized(value: unknown, selectedTaskId = ""): SettingsState {
  const raw = object(value);
  const tasks = (Array.isArray(raw.tasks) ? raw.tasks : []).map(task).filter((item): item is TaskSettings => item !== null);
  const selected = task(raw.task) ?? tasks.find(item => item.id === selectedTaskId) ?? tasks[0] ?? null;
  const intents = (Array.isArray(raw.intents) ? raw.intents : []).map(intent).filter((item): item is IntentSettings => item !== null);
  const providers = (Array.isArray(raw.providers) ? raw.providers : []).map(provider).filter((item): item is ProviderSettings => item !== null);
  const jobs = (Array.isArray(raw.jobs) ? raw.jobs : []).map(job).filter((item): item is ExternalJob => item !== null);
  return { tasks, task: selected, intents, providers, jobs, campaign: campaign(raw.campaign), daybreak: daybreak(raw.daybreak),
    external_workers_available: raw.external_workers_available === true,
    default_workspace_dir: string(raw.default_workspace_dir) || undefined };
}

function campaign(value: unknown): CampaignSettings | null {
  const raw = object(value);
  if (!raw.status || raw.status === "not_started") return null;
  const usage = object(raw.usage);
  const total = object(usage.total);
  const prompt = object(usage.prompt_chars);
  return { status: string(raw.status), waiting_for_evidence: raw.waiting_for_evidence === true,
    next_planner_at: raw.next_planner_at ? string(raw.next_planner_at) : null,
    scope_summary: string(raw.scope_summary),
    planner_prompt: string(raw.planner_prompt), workspace_dir: string(raw.workspace_dir),
    planner_effort: string(raw.planner_effort), worker_effort: string(raw.worker_effort),
    last_message: string(raw.last_message),
    usage: raw.usage ? { measured_jobs: nonnegative(usage.measured_jobs),
      unmeasured_jobs: nonnegative(usage.unmeasured_jobs),
      total: usage.total ? { inputTokens: nonnegative(total.inputTokens),
        cachedInputTokens: nonnegative(total.cachedInputTokens),
        outputTokens: nonnegative(total.outputTokens) } : null,
      prompt_chars: { total: nonnegative(prompt.total), measured_jobs: nonnegative(prompt.measured_jobs) } } : undefined };
}

function unwrapTool(value: unknown): Json {
  const result = object(value);
  if (result.isError === true) {
    const block = Array.isArray(result.content) ? result.content.map(object).find(item => item.type === "text") : null;
    throw new Error(string(block?.text) || "BreakMyDay rejected this settings request.");
  }
  if (result.structuredContent && typeof result.structuredContent === "object") return object(result.structuredContent);
  const block = Array.isArray(result.content) ? result.content.map(object).find(item => item.type === "text") : null;
  if (block) {
    try { return object(JSON.parse(string(block.text))); } catch { /* Return a useful error below. */ }
  }
  throw new Error("BreakMyDay returned an invalid settings response.");
}

export function mcpSettingsTransport(call: (name: string, args: Json) => Promise<unknown>): SettingsTransport {
  const actor = "BreakMyDay settings UI";
  const provenance = "User configuration in BreakMyDay graph app";
  const write = (name: string, args: Json) => call(name, { ...args, actor, provenance }).then(unwrapTool);
  return {
    kind: "mcp",
    async read(taskId) {
      const [taskList, profileList, daybreakList] = await Promise.all([
        call("artex_list_tasks", { limit: 200 }),
        call("artex_provider_profiles", {}).catch(() => null),
        call("artex_app_openai_models", {}).catch(() => null),
      ]);
      const list = unwrapTool(taskList);
      const profiles = profileList ? unwrapTool(profileList) : {};
      let daybreakModels: Json = {};
      if (daybreakList) {
        try { daybreakModels = unwrapTool(daybreakList); } catch { /* Keep settings readable if access lookup fails. */ }
      }
      const tasks = Array.isArray(list.tasks) ? list.tasks : [];
      const id = taskId || string(object(tasks[0]).id);
      if (!id) return normalized({ tasks, task: null, providers: profiles.providers,
        daybreak: daybreakModels,
        external_workers_available: profiles.external_workers_available,
        default_workspace_dir: profiles.default_workspace_dir }, "");
      const [record, graph, recentJobs, campaignState] = await Promise.all([
        call("artex_get_task", { task_id: id }), call("artex_exploration_graph", { task_id: id }),
        call("artex_app_external_worker_jobs", { task_id: id }).catch(() => null),
        call("artex_campaign_status", { task_id: id }).catch(() => null),
      ]);
      const data = unwrapTool(graph);
      const jobs = recentJobs ? unwrapTool(recentJobs) : {};
      return normalized({ tasks, task: unwrapTool(record),
        intents: (Array.isArray(data.nodes) ? data.nodes : []).filter(item => object(item).type === "intent"),
        providers: profiles.providers, jobs: jobs.jobs,
        campaign: campaignState ? unwrapTool(campaignState) : null,
        daybreak: daybreakModels,
        external_workers_available: profiles.external_workers_available,
        default_workspace_dir: profiles.default_workspace_dir }, id);
    },
    async setTaskModels(record, planner, worker, plannerAccess, workerAccess) {
      return write("artex_set_task_models", { task_id: record.id, planner_model: planner, worker_model: worker,
        planner_access_program: plannerAccess, worker_access_program: workerAccess,
        expected_version: record.version });
    },
    setTaskParallelism(record, maxWorkers) {
      return write("artex_set_task_parallelism", { task_id: record.id,
        max_parallel_workers: maxWorkers, expected_version: record.version });
    },
    setTaskContextMode(record, mode) {
      return write("artex_set_task_context_mode", { task_id: record.id,
        context_mode: mode, expected_version: record.version });
    },
    async setIntentModel(taskId, record, model, accessOverride) {
      return write("artex_set_intent_worker_model", { task_id: taskId, intent_id: record.id, model,
        access_program_override: accessOverride,
        expected_version: record.version });
    },
    async createTask(input) {
      const created = task(await write("artex_create_task", { ...input }));
      if (!created) throw new Error("BreakMyDay did not return the created task.");
      return { task: created };
    },
    async openLocalSettings(taskId) {
      const result = unwrapTool(await call("artex_graph_preview", { task_id: taskId }));
      const url = string(result.url);
      if (!/^http:\/\/127\.0\.0\.1:\d+\/graph\/[A-Za-z0-9_-]{32}$/.test(url))
        throw new Error("BreakMyDay did not return a local preview URL.");
      return url;
    },
    saveProvider(input) {
      return call("artex_save_provider_profile", { ...input }).then(unwrapTool);
    },
    deleteProvider(profile) {
      return call("artex_delete_provider_profile", { profile_id: profile.id,
        expected_version: profile.version }).then(unwrapTool);
    },
    testProvider(profile) {
      return call("artex_test_provider_profile", { profile_id: profile.id }).then(unwrapTool);
    },
    getProviderTestJob(jobId) {
      return call("artex_app_external_worker_status", { job_id: jobId }).then(unwrapTool);
    },
    async listJobs(taskId) {
      const value = unwrapTool(await call("artex_app_external_worker_jobs", { task_id: taskId }));
      return (Array.isArray(value.jobs) ? value.jobs : []).map(job).filter((item): item is ExternalJob => item !== null);
    },
    decideApproval(jobId, approvalId, decision, _taskId) {
      return call("artex_decide_external_worker_approval", { job_id: jobId,
        approval_id: approvalId, decision }).then(unwrapTool);
    },
    cancelJob(jobId, taskId) {
      return call("artex_app_cancel_external_worker", { job_id: jobId, task_id: taskId }).then(unwrapTool);
    },
    setTaskStatus(record, status, reason) {
      return write("artex_set_task_status", { task_id: record.id, status, reason,
        expected_version: record.version });
    },
    launchWorker(input: LaunchInput) {
      return call("artex_app_launch_external_worker", { ...input }).then(unwrapTool);
    },
    launchOpenAIWorker(input: LaunchInput) {
      return call("artex_app_launch_openai_worker", { ...input }).then(unwrapTool);
    },
    getCampaign(taskId) { return call("artex_campaign_status", { task_id: taskId })
      .then(unwrapTool).then(campaign); },
    startCampaign(input: CampaignInput) { return call("artex_start_campaign", { ...input }).then(unwrapTool); },
    pauseCampaign(taskId, reason, stopRunning = false) { return call("artex_pause_campaign",
      { task_id: taskId, reason, stop_running: stopRunning }).then(unwrapTool); },
  };
}

export function previewSettingsTransport(basePath: string): SettingsTransport {
  let csrf = "";
  const base = `${basePath.replace(/\/$/, "")}/api`;
  async function readJson(path: string): Promise<Json> {
    const response = await fetch(`${base}/${path}`, { credentials: "same-origin", cache: "no-store" });
    const value = object(await response.json().catch(() => ({})));
    if (!response.ok) throw new Error(string(value.error ?? value.message) || `Local settings request failed (${response.status}).`);
    return value;
  }
  async function writeJson(method: "POST" | "DELETE", path: string, body: Json): Promise<Json> {
    if (!csrf) throw new Error("Local settings session expired. Reload this page to get a fresh token.");
    const response = await fetch(`${base}/${path}`, {
      method, credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json", "X-Artex-CSRF": csrf },
      body: JSON.stringify(body),
    });
    const value = object(await response.json().catch(() => ({})));
    if (!response.ok || value.ok === false) throw new Error(string(value.error ?? value.message) || `Local settings request failed (${response.status}).`);
    return value;
  }
  return {
    kind: "preview",
    async read(taskId) {
      const query = taskId ? `?task_id=${encodeURIComponent(taskId)}` : "";
      const value = await readJson(`state${query}`);
      csrf = string(value.csrf ?? value.csrf_token);
      if (!csrf) throw new Error("Local settings response did not include a CSRF token. Editing is unavailable.");
      const jobs: Json = await readJson(`external-workers${query}`).catch(() => ({}));
      const daybreakModels: Json = await readJson("openai-models").catch(() => ({}));
      return normalized({ ...value, jobs: jobs.jobs, daybreak: daybreakModels }, taskId);
    },
    setTaskModels(record, planner, worker, plannerAccess, workerAccess) {
      return writeJson("POST", "task-models", { task_id: record.id, planner_model: planner,
        worker_model: worker, planner_access_program: plannerAccess,
        worker_access_program: workerAccess, expected_version: record.version });
    },
    setTaskParallelism(record, maxWorkers) {
      return writeJson("POST", "task-parallelism", { task_id: record.id,
        max_parallel_workers: maxWorkers, expected_version: record.version });
    },
    setTaskContextMode(record, mode) {
      return writeJson("POST", "task-context-mode", { task_id: record.id,
        context_mode: mode, expected_version: record.version });
    },
    setIntentModel(taskId, record, model, accessOverride) {
      return writeJson("POST", "intent-model", { task_id: taskId, intent_id: record.id,
        worker_model: model, access_program_override: accessOverride, expected_version: record.version });
    },
    async createTask(input: NewTaskInput) {
      const value = await writeJson("POST", "tasks", { ...input });
      const created = task(value.task);
      if (!created) throw new Error("Local settings did not return the created task.");
      return { task: created, preview_url: string(value.preview_url) || undefined };
    },
    saveProvider(input: ProviderInput) { return writeJson("POST", "providers", { ...input }); },
    deleteProvider(profile: ProviderSettings) {
      return writeJson("DELETE", `providers/${encodeURIComponent(profile.id)}`, { expected_version: profile.version });
    },
    testProvider(profile: ProviderSettings) {
      return writeJson("POST", `providers/${encodeURIComponent(profile.id)}/test`, {});
    },
    getProviderTestJob(jobId) { return readJson(`external-workers/${encodeURIComponent(jobId)}`); },
    async listJobs(taskId) {
      const value = await readJson(`external-workers?task_id=${encodeURIComponent(taskId)}`);
      return (Array.isArray(value.jobs) ? value.jobs : []).map(job).filter((item): item is ExternalJob => item !== null);
    },
    decideApproval(jobId, approvalId, decision, taskId) {
      return writeJson("POST", `external-workers/${encodeURIComponent(jobId)}/approval?task_id=${encodeURIComponent(taskId)}`, {
        approval_id: approvalId, decision });
    },
    cancelJob(jobId, taskId) {
      return writeJson("POST", `external-workers/${encodeURIComponent(jobId)}/cancel?task_id=${encodeURIComponent(taskId)}`, {});
    },
    setTaskStatus(record, status, reason) {
      return writeJson("POST", "task-status", { task_id: record.id, status, reason,
        expected_version: record.version });
    },
    launchWorker(input: LaunchInput) { return writeJson("POST", "external-workers", { ...input }); },
    launchOpenAIWorker(input: LaunchInput) { return writeJson("POST", "openai-workers", { ...input }); },
    getCampaign(taskId) { return readJson(`campaign?task_id=${encodeURIComponent(taskId)}`).then(campaign); },
    startCampaign(input: CampaignInput) { return writeJson("POST", `campaign?task_id=${encodeURIComponent(input.task_id)}`, { ...input }); },
    pauseCampaign(taskId, reason, stopRunning = false) { return writeJson("POST",
      `campaign/pause?task_id=${encodeURIComponent(taskId)}`,
      { task_id: taskId, reason, stop_running: stopRunning }); },
  };
}

export function readonlySettingsTransport(exploration: unknown): SettingsTransport {
  const graph = object(exploration);
  const id = string(graph.task_id);
  const record: TaskSettings = { id, name: `Saved task #${id}`, status: string(graph.task_status),
    version: positiveVersion(graph.task_version), planner_model: string(graph.planner_model) || "inherit",
    worker_model: string(graph.worker_model) || "inherit",
    max_parallel_workers: Number.isSafeInteger(Number(graph.max_parallel_workers)) && Number(graph.max_parallel_workers) > 0
      ? Number(graph.max_parallel_workers) : 3,
    context_mode: contextMode(graph.context_mode),
    planner_access_program: accessProgram(graph.planner_access_program),
    worker_access_program: accessProgram(graph.worker_access_program) };
  const intents = (Array.isArray(graph.nodes) ? graph.nodes : []).filter(item => object(item).type === "intent");
  const unavailable = () => { throw new Error("This saved graph is read only. Open a live BreakMyDay graph preview to edit settings."); };
  return {
    kind: "readonly",
    async read() { return normalized({ tasks: [record], task: record, intents }, id); },
    async setTaskModels() { unavailable(); }, async setTaskParallelism() { unavailable(); },
    async setTaskContextMode() { unavailable(); },
    async setIntentModel() { unavailable(); },
    async createTask() { unavailable(); return { task: record }; },
  };
}
