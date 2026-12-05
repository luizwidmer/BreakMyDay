/** Reuses worker-written conclusions without trying to cache hidden model reasoning. */
export function workerMemory(report: string): { outcome: string; limit: string; reopen: string } {
  const clean = (value: string, max: number) => value.replace(/\s+/g, ' ').trim().slice(0, max);
  const field = (name: string) => {
    const match = report.match(new RegExp(`^Memory ${name}:\\s*(.+)$`, 'im'));
    return match ? clean(match[1], 240) : '';
  };
  const fallback = report.split(/\r?\n/).map(line => line.trim())
    .find(line => line && !/^#|^Memory (?:outcome|limit|reopen):/i.test(line)) ?? report;
  return { outcome: field('outcome') || clean(fallback, 240),
    limit: field('limit'), reopen: field('reopen') };
}
