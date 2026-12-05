import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDashboardHtml, buildSnapshotHtml, validateGraph } from './export-snapshot.mjs';

const template = '<html><head></head><body><div id="graph"></div></body></html>';
const graph = (kind, taskId = '7') => ({
  graph_kind: kind, task_id: taskId, task_status: 'paused', paused: true,
  nodes: [{ id: '1', type: 'fact', payload: '<script>bad</script>\u2028' }], edges: [],
});

test('offline export embeds same-task graphs without executable label markup', () => {
  const html = buildSnapshotHtml(template, graph('exploration'), { ...graph('coverage'), nodes: [] });
  assert.match(html, /id="artex-snapshot-data"/);
  assert.match(html, /connect-src 'none'/);
  assert.ok(!html.includes('<script>bad</script>'));
  assert.ok(!html.includes('\u2028'));
  const embedded = html.match(/<script id="artex-snapshot-data" type="application\/json">(.*?)<\/script>/s);
  assert.ok(embedded);
  const parsed = JSON.parse(embedded[1]);
  assert.equal(parsed.exploration.nodes[0].payload, '<script>bad</script>\u2028');
});

test('offline export rejects mixed tasks and unbounded graph arrays', () => {
  assert.throws(() => buildSnapshotHtml(template, graph('exploration'), graph('coverage', '8')), /different tasks/);
  assert.throws(() => validateGraph({ ...graph('exploration'), nodes: Array(2001).fill({}) }, 'exploration'), /bounded/);
});

test('dashboard page needs no graph data', () => {
  const html = buildDashboardHtml(template);
  assert.match(html, /connect-src 'self'/);
  assert.doesNotMatch(html, /artex-snapshot-data/);
});
