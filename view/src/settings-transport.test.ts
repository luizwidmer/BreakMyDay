import assert from "node:assert/strict";
import { test } from "node:test";
import { mcpSettingsTransport, previewSettingsTransport } from "./settings-transport.ts";

function tool(value: Record<string, unknown>) {
  return { structuredContent: value, content: [{ type: "text", text: JSON.stringify(value) }] };
}

test("MCP settings read saved models and write with the task version", async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const transport = mcpSettingsTransport(async (name, args) => {
    calls.push({ name, args });
    if (name === "artex_list_tasks") return tool({ tasks: [{ id: "7", name: "Synthetic", status: "paused" }] });
    if (name === "artex_provider_profiles") return tool({ providers: [], external_workers_available: false });
    if (name === "artex_app_openai_models") return tool({ available: true, models: [
      { id: "gpt-6-luna", display_name: "GPT-6 Luna", standard_available: true, daybreak_blue_available: true },
      { id: "gpt-6.1-sol", display_name: "GPT-6.1 Sol", standard_available: true, daybreak_blue_available: false },
    ] });
    if (name === "artex_get_task") return tool({ id: "7", name: "Synthetic", status: "paused",
      version: 4, planner_model: "gpt-6.1-sol", worker_model: "gpt-6-luna", max_parallel_workers: 5,
      context_mode: "lean",
      planner_access_program: "standard", worker_access_program: "daybreakBlue" });
    if (name === "artex_exploration_graph") return tool({ nodes: [{ id: "9", type: "intent", state: "open",
      version: 2, payload: JSON.stringify({ summary: "Synthetic check" }), worker_model_override: null,
      worker_access_program_override: null, requested_worker_access_program: "daybreakBlue" }] });
    if (name === "artex_app_external_worker_jobs") return tool({ jobs: [{ job_id: "synthetic-job",
      status: "running", role: "worker", requested_model: "gpt-6-luna", provider_kind: "openai",
      requested_access_program: "daybreakBlue", access_program_request_accepted: true }] });
    return tool({ id: "7", version: 5 });
  });
  const state = await transport.read("7");
  assert.equal(state.task?.planner_model, "gpt-6.1-sol");
  assert.equal(state.task?.worker_model, "gpt-6-luna");
  assert.equal(state.task?.max_parallel_workers, 5);
  assert.equal(state.task?.context_mode, "lean");
  assert.equal(state.task?.planner_access_program, "standard");
  assert.equal(state.task?.worker_access_program, "daybreakBlue");
  assert.equal(state.intents[0]?.summary, "Synthetic check");
  assert.equal(state.intents[0]?.requested_worker_access_program, "daybreakBlue");
  assert.equal(state.daybreak.available, true);
  assert.equal(state.daybreak.models.find(model => model.id === "gpt-6.1-sol")?.daybreak_blue_available, false);
  assert.equal(state.jobs[0]?.requested_access_program, "daybreakBlue");
  assert.equal(state.jobs[0]?.access_program_request_accepted, true);
  await transport.setTaskModels(state.task!, "gpt-6.2-sol", "gpt-6-luna", "standard", "daybreakBlue");
  const write = calls.find(call => call.name === "artex_set_task_models");
  assert.equal(write?.args.expected_version, 4);
  assert.equal(write?.args.planner_model, "gpt-6.2-sol");
  assert.equal(write?.args.planner_access_program, "standard");
  assert.equal(write?.args.worker_access_program, "daybreakBlue");
  await transport.setTaskParallelism(state.task!, 2);
  const parallelWrite = calls.find(call => call.name === "artex_set_task_parallelism");
  assert.equal(parallelWrite?.args.max_parallel_workers, 2);
  assert.equal(parallelWrite?.args.expected_version, 4);
  await transport.setTaskContextMode(state.task!, "detailed");
  const contextWrite = calls.find(call => call.name === "artex_set_task_context_mode");
  assert.equal(contextWrite?.args.context_mode, "detailed");
  assert.equal(contextWrite?.args.expected_version, 4);
  await transport.setIntentModel("7", state.intents[0]!, "inherit", "standard");
  const intentWrite = calls.find(call => call.name === "artex_set_intent_worker_model");
  assert.equal(intentWrite?.args.access_program_override, "standard");
  assert.equal(intentWrite?.args.expected_version, 2);
});

test("MCP provider key and Full access launch use app-only tools", async () => {
  const calls: string[] = [];
  let cancelledTask = "";
  const transport = mcpSettingsTransport(async (name, args) => {
    calls.push(name);
    if (name === "artex_app_cancel_external_worker") cancelledTask = String(args.task_id);
    return tool({ ok: true });
  });
  await transport.saveProvider!({ id: "fake", name: "Fake", base_url: "http://127.0.0.1:9/v1",
    model: "test-model", api_key: "synthetic-only" });
  await transport.launchWorker!({ task_id: "1", role: "planner", prompt: "Synthetic test",
    scope_summary: "No target", workspace_dir: "C:/synthetic", expected_version: 1,
    access_mode: "full_access" });
  await transport.launchOpenAIWorker!({ task_id: "1", role: "planner", prompt: "Synthetic test",
    scope_summary: "No target", workspace_dir: "C:/synthetic", expected_version: 1,
    access_mode: "approve_for_me" });
  await transport.cancelJob!("synthetic-job", "1");
  assert.deepEqual(calls, ["artex_save_provider_profile", "artex_app_launch_external_worker",
    "artex_app_launch_openai_worker", "artex_app_cancel_external_worker"]);
  assert.equal(cancelledTask, "1");
});

test("campaign controls route through MCP with separate planner and worker effort", async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const transport = mcpSettingsTransport(async (name, args) => {
    calls.push({ name, args });
    if (name === "artex_campaign_status") return tool({ task_id: "7", status: "running",
      scope_summary: "Only a synthetic local fixture", planner_prompt: "Find one finite handoff",
      workspace_dir: "C:/fixture", planner_effort: "high", worker_effort: "max",
      last_message: "Waiting for new evidence.", waiting_for_evidence: true,
      next_planner_at: "2026-12-27T17:00:00.000Z",
      usage: { measured_jobs: 1, unmeasured_jobs: 2,
        total: { inputTokens: 80, cachedInputTokens: 20, outputTokens: 30 },
        prompt_chars: { total: 2800, measured_jobs: 2 } } });
    return tool({ ok: true });
  });
  await transport.startCampaign!({ task_id: "7", scope_summary: "Only a synthetic local fixture",
    planner_prompt: "Find one finite handoff", workspace_dir: "C:/fixture",
    planner_effort: "high", worker_effort: "max" });
  const status = await transport.getCampaign!("7");
  await transport.pauseCampaign!("7", "Synthetic pause", true);
  assert.equal(status?.status, "running");
    assert.equal(status?.waiting_for_evidence, true);
    assert.equal(status?.next_planner_at, "2026-12-27T17:00:00.000Z");
  assert.equal(status?.usage?.measured_jobs, 1);
  assert.equal(status?.usage?.prompt_chars.total, 2800);
  assert.deepEqual(calls.map(call => call.name), ["artex_start_campaign", "artex_campaign_status",
    "artex_pause_campaign"]);
  assert.equal(calls[0]?.args.worker_effort, "max");
  assert.equal(calls[0]?.args.planner_effort, "high");
  assert.equal(calls[2]?.args.reason, "Synthetic pause");
  assert.equal(calls[2]?.args.stop_running, true);
});

test("localhost settings send CSRF and version with same-origin JSON writes", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), init });
    if (String(input).endsWith("/api/state?task_id=7")) return Response.json({
      csrf_token: "synthetic-csrf", task: { id: "7", name: "Synthetic", status: "paused", version: 3 },
      tasks: [{ id: "7", name: "Synthetic", status: "paused" }], providers: [], intents: [],
      external_workers_available: false,
    });
    if (String(input).includes("/api/external-workers")) return Response.json({ jobs: [] });
    if (String(input).endsWith("/api/openai-models")) return Response.json({ available: true, models: [
      { id: "gpt-6-luna", display_name: "GPT-6 Luna", standard_available: true, daybreak_blue_available: true },
    ] });
    return Response.json({ task: { id: "7", version: 4 } });
  };
  try {
    const transport = previewSettingsTransport("/graph/abcdefghijklmnopqrstuvwxyzABCDEF");
    const state = await transport.read("7");
    assert.equal(state.daybreak.models[0]?.id, "gpt-6-luna");
    await transport.setTaskModels(state.task!, "gpt-6.1-sol", "gpt-6-luna", "standard", "daybreakBlue");
    await transport.setTaskParallelism(state.task!, 4);
    await transport.setTaskContextMode(state.task!, "lean");
    await transport.setIntentModel("7", { id: "9", version: 2, state: "open", summary: "Synthetic",
      worker_model_override: null, requested_worker_model: null, worker_access_program_override: null,
      requested_worker_access_program: "standard" }, "inherit", "daybreakBlue");
    await transport.launchWorker!({ task_id: "7", role: "planner", prompt: "Synthetic test",
      scope_summary: "No target", workspace_dir: "C:/synthetic", expected_version: 3,
      access_mode: "full_access" });
    await transport.launchOpenAIWorker!({ task_id: "7", role: "planner", prompt: "Synthetic test",
      scope_summary: "No target", workspace_dir: "C:/synthetic", expected_version: 3,
      access_mode: "approve_for_me" });
    await transport.cancelJob!("synthetic-job", "7");
    await transport.startCampaign!({ task_id: "7", scope_summary: "Only a synthetic local fixture",
      planner_prompt: "Find one finite handoff", workspace_dir: "C:/fixture",
      planner_effort: "high", worker_effort: "max" });
    await transport.pauseCampaign!("7", "Synthetic pause", true);
    const write = requests.find(request => request.url.endsWith("/api/task-models"));
    assert.equal(write?.init?.credentials, "same-origin");
    assert.equal((write?.init?.headers as Record<string, string>)["X-Artex-CSRF"], "synthetic-csrf");
    assert.equal(JSON.parse(String(write?.init?.body)).expected_version, 3);
    assert.equal(JSON.parse(String(write?.init?.body)).worker_access_program, "daybreakBlue");
    const parallelWrite = requests.find(request => request.url.endsWith("/api/task-parallelism"));
    assert.equal(JSON.parse(String(parallelWrite?.init?.body)).max_parallel_workers, 4);
    const contextWrite = requests.find(request => request.url.endsWith("/api/task-context-mode"));
    assert.equal(JSON.parse(String(contextWrite?.init?.body)).context_mode, "lean");
    const intentWrite = requests.find(request => request.url.endsWith("/api/intent-model") && request.init?.method === "POST");
    assert.equal(JSON.parse(String(intentWrite?.init?.body)).access_program_override, "daybreakBlue");
    const launch = requests.find(request => request.url.endsWith("/api/external-workers") && request.init?.method === "POST");
    assert.equal(JSON.parse(String(launch?.init?.body)).access_mode, "full_access");
    const daybreakLaunch = requests.find(request => request.url.endsWith("/api/openai-workers") && request.init?.method === "POST");
    assert.equal(JSON.parse(String(daybreakLaunch?.init?.body)).access_mode, "approve_for_me");
    assert.equal((daybreakLaunch?.init?.headers as Record<string, string>)["X-Artex-CSRF"], "synthetic-csrf");
    const cancel = requests.find(request => request.url.endsWith("/api/external-workers/synthetic-job/cancel?task_id=7"));
    assert.equal(cancel?.init?.method, "POST");
    assert.equal((cancel?.init?.headers as Record<string, string>)["X-Artex-CSRF"], "synthetic-csrf");
    const campaignStart = requests.find(request => request.url.endsWith("/api/campaign?task_id=7")
      && request.init?.method === "POST");
    assert.equal((campaignStart?.init?.headers as Record<string, string>)["X-Artex-CSRF"], "synthetic-csrf");
    assert.equal(JSON.parse(String(campaignStart?.init?.body)).worker_effort, "max");
    const campaignPause = requests.find(request => request.url.endsWith("/api/campaign/pause?task_id=7"));
    assert.equal(campaignPause?.init?.method, "POST");
    assert.equal(JSON.parse(String(campaignPause?.init?.body)).stop_running, true);
  } finally { globalThis.fetch = original; }
});
