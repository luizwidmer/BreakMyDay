import { mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const localTemp = join(root, ".tmp");
const require = createRequire(import.meta.url);
mkdirSync(localTemp, { recursive: true });
process.env.TEMP = localTemp;
process.env.TMP = localTemp;
process.env.TMPDIR = localTemp;

const result = spawnSync(process.execPath, [require.resolve("typescript/bin/tsc"), "--noEmit"], {
  cwd: root,
  env: process.env,
  stdio: "inherit",
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

const { build } = await import("vite");
for (const [index, entry] of ["mcp-app.html", "knowledge-app.html"].entries()) {
  await build({ root, build: { emptyOutDir: index === 0,
    rollupOptions: { input: entry } } });
}
