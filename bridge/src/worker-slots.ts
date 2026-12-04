export interface SlotJob {
  task_id?: string;
  intent_id?: string;
  role: 'planner' | 'worker' | 'test';
  status: string;
}

type Reservation = { taskId: string; intentId?: string; role: 'planner' | 'worker' };
const ACTIVE = new Set(['starting', 'running', 'waiting_approval']);

/** Reserves capacity synchronously, before an asynchronous Codex startup begins. */
export class WorkerSlots {
  private readonly reservations = new Set<Reservation>();

  capacity(taskId: string, limit: number, jobs: Iterable<SlotJob>): {
    max_parallel_workers: number; active_workers: number; available_slots: number; global_active_workers: number;
  } {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('invalid task worker limit');
    const active = [...jobs].filter(job => job.role === 'worker' && ACTIVE.has(job.status));
    const keys = new Set(active.map(job => `${job.task_id}:${job.intent_id}`));
    const pending = [...this.reservations].filter(item => item.role === 'worker' &&
      !keys.has(`${item.taskId}:${item.intentId}`));
    const activeWorkers = active.filter(job => job.task_id === taskId).length +
      pending.filter(item => item.taskId === taskId).length;
    const globalActive = active.length + pending.length;
    return { max_parallel_workers: limit, active_workers: activeWorkers,
      available_slots: Math.max(0, limit - activeWorkers),
      global_active_workers: globalActive };
  }

  reserve(taskId: string, intentId: string | undefined, role: 'planner' | 'worker',
    limit: number, jobs: Iterable<SlotJob>): () => void {
    const current = [...jobs];
    const alreadyReserved = [...this.reservations].some(item => item.taskId === taskId &&
      item.role === role && item.intentId === intentId);
    const alreadyActive = current.some(job => job.task_id === taskId && job.role === role &&
      job.intent_id === intentId && ACTIVE.has(job.status));
    if (alreadyReserved || alreadyActive) {
      throw new Error(role === 'planner' ? 'a planner is already running for this task'
        : `intent ${intentId} already has an active worker`);
    }
    if (role === 'worker') {
      const capacity = this.capacity(taskId, limit, current);
      if (capacity.available_slots < 1) {
        throw new Error(`worker capacity reached (${capacity.active_workers}/${limit} for this task)`);
      }
    }
    const reservation = { taskId, intentId, role };
    this.reservations.add(reservation);
    return () => { this.reservations.delete(reservation); };
  }
}
