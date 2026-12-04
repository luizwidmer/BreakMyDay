import { normalizeModelPreference, normalizeOpenAIAccessProgram, parseExternalModelRef,
  type OpenAIAccessProgram } from './models.js';
import type { GraphStore } from './store.js';

type Request = { task_id: string; intent_id?: string; role: 'planner' | 'worker'; expected_version: number };
export type LaunchSelection = { task_name: string; task_id: string; task_version: number;
  intent_id?: string; intent_version?: number; model: string; profile_id: string;
  profile_version: number; endpoint: string; access_program: 'standard' };

/** Capture the exact model and endpoint shown in a Full access confirmation. */
export function captureLaunchSelection(store: GraphStore, input: Request): LaunchSelection {
  const task = store.getTask(input.task_id);
  if (task.version !== input.expected_version) throw new Error('task version conflict');
  let ref = String(input.role === 'planner' ? task.planner_model : task.worker_model);
  let program = normalizeOpenAIAccessProgram(String(input.role === 'planner'
    ? task.planner_access_program : task.worker_access_program));
  let intentVersion: number | undefined;
  if (input.role === 'worker') {
    if (!input.intent_id) throw new Error('worker dispatch requires an intent');
    const intent = store.getNode(input.task_id, input.intent_id);
    if (intent.kind !== 'intent') throw new Error('worker dispatch requires an intent node');
    intentVersion = Number(intent.version);
    if (intent.worker_model != null) ref = String(intent.worker_model);
    if (intent.worker_access_program_override != null) {
      program = normalizeOpenAIAccessProgram(String(intent.worker_access_program_override));
    }
  }
  if (program !== 'standard') throw new Error('Daybreak Blue cannot be used with a generic external provider profile');
  const external = parseExternalModelRef(ref);
  if (!external) throw new Error('selected model is not an external provider reference');
  const profile = store.getProviderProfile(external.profile_id);
  return { task_name: String(task.name), task_id: input.task_id, task_version: Number(task.version),
    intent_id: input.intent_id, intent_version: intentVersion, model: external.model,
    profile_id: external.profile_id, profile_version: Number(profile.version),
    endpoint: String(profile.base_url), access_program: 'standard' };
}

export function assertLaunchSelectionUnchanged(store: GraphStore, input: Request,
  before: LaunchSelection): void {
  const after = captureLaunchSelection(store, input);
  if (JSON.stringify(after) !== JSON.stringify(before)) {
    throw new Error('model or provider settings changed during confirmation');
  }
}

export type OpenAILaunchSelection = { task_name: string; task_id: string; task_version: number;
  intent_id?: string; intent_version?: number; model: string; access_program: OpenAIAccessProgram };

/** Bind the exact native OpenAI model shown during a Full access confirmation. */
export function captureOpenAILaunchSelection(store: GraphStore, input: Request): OpenAILaunchSelection {
  const task = store.getTask(input.task_id);
  if (task.version !== input.expected_version) throw new Error('task version conflict');
  let ref = String(input.role === 'planner' ? task.planner_model : task.worker_model);
  let program = normalizeOpenAIAccessProgram(String(input.role === 'planner'
    ? task.planner_access_program : task.worker_access_program));
  let intentVersion: number | undefined;
  if (input.role === 'worker') {
    if (!input.intent_id) throw new Error('worker dispatch requires an intent');
    const intent = store.getNode(input.task_id, input.intent_id);
    if (intent.kind !== 'intent') throw new Error('worker dispatch requires an intent node');
    intentVersion = Number(intent.version);
    if (intent.worker_model != null) ref = String(intent.worker_model);
    if (intent.worker_access_program_override != null) {
      program = normalizeOpenAIAccessProgram(String(intent.worker_access_program_override));
    }
  }
  const model = normalizeModelPreference(ref);
  if (model === 'inherit' || parseExternalModelRef(model)) {
    throw new Error('OpenAI worker requires an explicit native OpenAI model');
  }
  return { task_name: String(task.name), task_id: input.task_id, task_version: Number(task.version),
    intent_id: input.intent_id, intent_version: intentVersion, model, access_program: program };
}

export function assertOpenAILaunchSelectionUnchanged(store: GraphStore, input: Request,
  before: OpenAILaunchSelection): void {
  const after = captureOpenAILaunchSelection(store, input);
  if (JSON.stringify(after) !== JSON.stringify(before)) {
    throw new Error('OpenAI model or access settings changed during confirmation');
  }
}
