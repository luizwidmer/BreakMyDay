import { validateText } from './store.js';

type Snapshot = Record<string, unknown>;

const terminal = new Set(['completed', 'failed', 'cancelled']);

function safeReportText(value: unknown): { text: string | null; withheld: boolean } {
  if (typeof value !== 'string' || !value.trim()) return { text: null, withheld: false };
  try {
    // This is model-written data. Keep it out of the lead chat when it looks
    // like a credential, a signed URL, or raw authentication headers.
    if (/\b(?:Authorization|Proxy-Authorization|Cookie|Set-Cookie)\s*:/i.test(value)
      || /\b(?:sk-|gh[pousr]_|Bearer\s+)/i.test(value)) {
      return { text: null, withheld: true };
    }
    return { text: validateText(value, 'worker report', 4000), withheld: false };
  } catch {
    return { text: null, withheld: true };
  }
}

function safeLabel(value: unknown, max: number): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const checked = safeReportText(value);
  return !checked.withheld && checked.text && checked.text.length <= max ? checked.text : '[withheld]';
}

/** A deliberately narrow handoff from an isolated Codex job to the lead chat. */
export function workerResult(snapshot: Snapshot, taskId: string): Snapshot {
  if (snapshot.task_id !== taskId) throw new Error('worker is not in the selected task');
  const status = String(snapshot.status ?? 'unknown');
  const finished = terminal.has(status);
  const report = finished ? safeReportText(snapshot.final_summary) : { text: null, withheld: false };
  const error = finished ? safeReportText(snapshot.error) : { text: null, withheld: false };
  return {
    job_id: snapshot.job_id,
    task_id: taskId,
    intent_id: snapshot.intent_id ?? null,
    role: snapshot.role,
    status,
    ready: finished,
    requested_model: safeLabel(snapshot.requested_model, 160),
    actual_model: safeLabel(snapshot.actual_model, 160),
    model_provider: safeLabel(snapshot.model_provider, 100),
    requested_access_program: snapshot.requested_access_program,
    access_program_request_accepted: snapshot.access_program_request_accepted,
    requested_reasoning_effort: snapshot.requested_reasoning_effort,
    reasoning_effort_request_accepted: snapshot.reasoning_effort_request_accepted,
    access_mode: snapshot.access_mode,
    tool_failure: snapshot.tool_failure,
    created_at: snapshot.created_at,
    updated_at: snapshot.updated_at,
    report_source: 'untrusted Codex worker summary; not verified evidence',
    report: report.text,
    report_withheld: report.withheld,
    error: error.text,
    error_withheld: error.withheld,
  };
}
