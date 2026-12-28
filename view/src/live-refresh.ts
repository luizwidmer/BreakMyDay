export const ACTIVE_REFRESH_MS = 2_500;
export const IDLE_REFRESH_MS = 10_000;
const MAX_RETRY_MS = 30_000;

/** Keep active work live while limiting full graph reads for idle tasks. */
export function liveRefreshDelay(input: {
  viewingDashboard: boolean;
  dashboardHasActiveWork: boolean;
  taskStatus?: string;
  campaignStatus?: string;
  graphHasActiveWork?: boolean;
  consecutiveFailures: number;
}): number {
  if (input.consecutiveFailures > 0) {
    return Math.min(MAX_RETRY_MS, ACTIVE_REFRESH_MS * 2 ** Math.min(input.consecutiveFailures, 4));
  }
  if (input.viewingDashboard) return input.dashboardHasActiveWork ? ACTIVE_REFRESH_MS : IDLE_REFRESH_MS;
  if (input.campaignStatus === 'running' || input.graphHasActiveWork) return ACTIVE_REFRESH_MS;
  if (/^(paused|done|failed)$/i.test(input.taskStatus ?? '') ||
      /^(paused|needs_input|review|error|interrupted|not_started)$/i.test(input.campaignStatus ?? '')) {
    return IDLE_REFRESH_MS;
  }
  return ACTIVE_REFRESH_MS;
}
