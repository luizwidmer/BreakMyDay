import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSnapshotHtml } from './export-snapshot.mjs';

const MAX_INPUT_BYTES = 4 * 1024 * 1024;

async function readBounded(path) {
  const contents = await readFile(path);
  if (contents.byteLength > MAX_INPUT_BYTES) throw new Error(`Input exceeds ${MAX_INPUT_BYTES} bytes: ${path}`);
  return contents.toString('utf8');
}

function usage() {
  return 'Usage: node scripts/export-snapshot-cli.mjs --exploration exploration.json --coverage coverage.json --out graph.html';
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) { process.stdout.write(`${usage()}\n`); return; }
  const options = {};
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index];
    if (!['--exploration', '--coverage', '--out'].includes(key) || !args[index + 1] || options[key]) {
      throw new Error(usage());
    }
    options[key] = resolve(args[index + 1]);
  }
  if (!options['--exploration'] || !options['--coverage'] || !options['--out']) throw new Error(usage());
  if ([options['--exploration'], options['--coverage']].includes(options['--out'])) {
    throw new Error('Output path must differ from the input paths');
  }
  const templatePath = fileURLToPath(new URL('../dist/mcp-app.html', import.meta.url));
  const [template, exploration, coverage] = await Promise.all([
    readBounded(templatePath), readBounded(options['--exploration']), readBounded(options['--coverage']),
  ]);
  const html = buildSnapshotHtml(template, JSON.parse(exploration), JSON.parse(coverage));
  await writeFile(options['--out'], html, { flag: 'wx', mode: 0o600 });
  process.stdout.write(`Wrote offline graph snapshot: ${options['--out']}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'Snapshot export failed'}\n`);
  process.exitCode = 1;
});
