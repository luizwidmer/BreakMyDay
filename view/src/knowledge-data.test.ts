import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseKnowledgeResult } from './knowledge-data.ts';

test('shared knowledge parses MCP and preview responses without trusting markup', () => {
  const entry = { id: 7, version: 2, status: 'active', kind: 'negative',
    title: '<script>not markup</script>', summary: 'No protected effect',
    applicability: 'Synthetic fixture', falsifier: 'New caller route',
    tags: ['tenant'], evidence_level: 'source_supported',
    source_ref: 'research/synthetic/RESULT.md', source_task_id: 4 };
  const rows = parseKnowledgeResult({ structuredContent: { entries: [entry] } });
  assert.equal(rows[0]?.title, entry.title);
  assert.equal(rows[0]?.sourceTaskId, '4');
  assert.deepEqual(parseKnowledgeResult({ entries: [entry] }), rows);
  assert.throws(() => parseKnowledgeResult({ entries: null }), /unavailable/);
});
