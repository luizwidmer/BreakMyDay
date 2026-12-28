export type DashboardStateInput = {
  status: string;
  campaignStatus: string;
  plannerRunning: boolean;
  plannerAttention: 'review' | 'failed' | null;
  running: number;
  queued: number;
};

export type DashboardVisualState = {
  label: string;
  tone: 'active' | 'idle' | 'paused' | 'attention' | 'failed' | 'complete';
};

export function dashboardVisualState(task: DashboardStateInput): DashboardVisualState {
  if (task.status === 'done') return { label: 'Complete', tone: 'complete' };
  if (task.status === 'failed') return { label: 'Task failed', tone: 'failed' };
  if (task.campaignStatus === 'needs_input') return { label: 'Needs input', tone: 'attention' };
  if (task.campaignStatus === 'review' || task.plannerAttention === 'review') {
    return { label: 'Review needed', tone: 'attention' };
  }
  if (task.campaignStatus === 'error' || task.campaignStatus === 'interrupted') {
    return { label: 'Campaign stopped', tone: 'failed' };
  }
  if (task.plannerAttention === 'failed') return { label: 'Planner stopped', tone: 'failed' };
  const paused = task.status === 'paused' || task.campaignStatus === 'paused';
  if (task.running > 0) {
    return { label: paused ? 'Workers finishing' : `${task.running} worker${task.running === 1 ? '' : 's'} running`,
      tone: 'active' };
  }
  if (task.plannerRunning) {
    return { label: paused ? 'Planner finishing' : 'Planner running', tone: 'active' };
  }
  if (paused) return { label: 'Paused', tone: 'paused' };
  if (task.campaignStatus === 'waiting_for_evidence') {
    return { label: 'Waiting for evidence', tone: 'idle' };
  }
  if (task.queued > 0) return { label: `${task.queued} queued`, tone: 'active' };
  if (task.campaignStatus === 'running') return { label: 'Awaiting dispatch', tone: 'idle' };
  if (task.status === 'open') return { label: 'Ready', tone: 'idle' };
  return { label: task.status || 'Unknown', tone: 'idle' };
}
