import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** Keep the daemon's bundled skills readable after its plugin cache is replaced. */
export function snapshotBundledSkills(pluginRoot: string, database: string, version: string): string {
  if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version)) throw new Error('invalid plugin version');
  const source = join(resolve(pluginRoot), 'skills');
  if (!existsSync(join(source, 'README.md'))) throw new Error('bundled skill catalog is missing');
  const destination = join(dirname(resolve(database)), 'runtime-skills', version);
  mkdirSync(destination, { recursive: true });
  cpSync(source, destination, { recursive: true, force: true });
  const catalog = join(destination, 'README.md');
  if (!existsSync(catalog)) throw new Error('could not preserve bundled skill catalog');
  return catalog;
}
