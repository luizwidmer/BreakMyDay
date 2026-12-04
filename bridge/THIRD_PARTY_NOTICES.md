# ARTEX Codex MCP bridge: bundled third parties

The release build at `dist/index.js` bundles the following packages. The names
were verified from esbuild's input metafile for the 2026-12-04 build. Full
license texts from the installed package versions are in `licenses/`.

| Package | Version | Declared license | License file |
| --- | --- | --- | --- |
| `@modelcontextprotocol/core` | 2.4.0 | Apache-2.0, with transition notice for some MIT contributions | `licenses/mcp-core-LICENSE.txt` |
| `@modelcontextprotocol/server` | 2.4.0 | Apache-2.0, with transition notice for some MIT contributions | `licenses/mcp-server-LICENSE.txt` |
| `@modelcontextprotocol/ext-apps` | 2.0.4 | MIT (package metadata; bundled license text includes transition notice) | `licenses/mcp-ext-apps-LICENSE.txt` |
| `zod` | 4.6.7 | MIT | `licenses/zod-LICENSE.txt` |

Build tooling (`esbuild`, `tsx`, TypeScript, and Node types) is excluded from the
runtime bundle. The bridge uses ARTEX's graph concepts and vocabulary but does
not bundle ARTEX's AGPL-licensed backend or web application source.
