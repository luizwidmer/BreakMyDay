import type { GraphStore } from './store.js';
import type { ObservedWorkers } from './observed-workers.js';

/** Combine persistent task progress with process-local planner activity. */
export function dashboardState(store: GraphStore, workers?: ObservedWorkers): ReturnType<GraphStore['dashboard']> {
  const dashboard = store.dashboard();
  return { tasks: dashboard.tasks.map(task => {
    const campaign = store.getCampaign(String(task.id));
    let plannerRunning = false;
    let plannerAttention: 'review' | 'failed' | null = null;
    try { if (workers) {
      const jobs = workers.listJobs(String(task.id)).jobs;
      plannerRunning = jobs.some(job =>
        job.role === 'planner' && ['running', 'queued', 'starting'].includes(String(job.status)));
      const latestPlanner = jobs.find(job => job.role === 'planner');
      if (!campaign && !plannerRunning && latestPlanner &&
          String(latestPlanner.updated_at ?? '') > String(task.checkpoint_at ?? '')) {
        if (latestPlanner.status === 'completed') plannerAttention = 'review';
        else if (latestPlanner.status === 'failed') plannerAttention = 'failed';
      }
    } } catch { /* A disconnected worker harness must not hide persistent tasks. */ }
    return { ...task, planner_running: plannerRunning, planner_attention: plannerAttention,
      campaign_status: campaign?.status ?? 'not_started',
      campaign_message: campaign?.last_message ?? null,
      campaign_updated_at: campaign?.updated_at ?? null,
      campaign_usage: campaign ? store.campaignUsage(String(task.id)) : null };
  }) };
}
