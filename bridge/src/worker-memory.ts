/** Reuses worker-written conclusions without trying to cache hidden model reasoning. */
export function workerMemory(report: string): { outcome: string; limit: string; reopen: string } {
  const clean = (value: string, max: number) => value.replace(/\s+/g, ' ').trim().slice(0, max);
  const lines = report.split(/\r?\n/).map(line => line.trim()
    .replace(/^[-*]\s+/, '').replace(/\*\*/g, ''));
  const field = (name: string) => {
    const label = `Memory ${name}:`;
    const line = lines.find(value => value.toLowerCase().startsWith(label.toLowerCase()));
    return line ? clean(line.slice(label.length), 240) : '';
  };
  const fallback = lines.find(line => line && !/^#|^Memory (?:outcome|limit|reopen):/i.test(line)) ?? report;
  return { outcome: field('outcome') || clean(fallback, 240),
    limit: field('limit'), reopen: field('reopen') };
}
