import type { GraphStore } from './store.js';
import type { ObservedWorkers } from './observed-workers.js';

/** Combine persistent task progress with process-local planner activity. */
export function dashboardState(store: GraphStore, workers?: ObservedWorkers): ReturnType<GraphStore['dashboard']> {
  const dashboard = store.dashboard();
  if (!workers) return dashboard;
  return { tasks: dashboard.tasks.map(task => {
    let plannerRunning = false;
    try {
      plannerRunning = workers.listJobs(String(task.id)).jobs.some(job =>
        job.role === 'planner' && ['running', 'queued', 'starting'].includes(String(job.status)));
    } catch { /* A disconnected worker harness must not hide persistent tasks. */ }
    return { ...task, planner_running: plannerRunning };
  }) };
}
