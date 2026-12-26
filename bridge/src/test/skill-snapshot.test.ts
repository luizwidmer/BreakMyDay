import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { snapshotBundledSkills } from '../skill-snapshot.js';
import { PLUGIN_VERSION } from '../version.js';

test('daemon skill snapshot remains readable after the plugin cache is removed', () => {
  const dir = mkdtempSync(join(process.cwd(), '.test-tmp-skill-snapshot-'));
  try {
    const source = join(dir, 'plugin', 'skills');
    mkdirSync(join(source, 'research'), { recursive: true });
    writeFileSync(join(source, 'README.md'), 'Bundled research catalog');
    writeFileSync(join(source, 'research', 'SKILL.md'), 'Bounded local test skill');
    const catalog = snapshotBundledSkills(join(dir, 'plugin'), join(dir, 'state', 'state.sqlite'), PLUGIN_VERSION);
    if (!resolve(source).startsWith(resolve(dir) + sep)) throw new Error('unsafe fixture cleanup');
    rmSync(source, { recursive: true });
    assert.equal(readFileSync(catalog, 'utf8'), 'Bundled research catalog');
    assert.equal(readFileSync(join(resolve(catalog, '..'), 'research', 'SKILL.md'), 'utf8'),
      'Bounded local test skill');
  } finally {
    const target = resolve(dir);
    if (!target.startsWith(resolve(process.cwd()) + sep)) throw new Error('unsafe fixture cleanup');
    rmSync(target, { recursive: true, force: true });
  }
});
