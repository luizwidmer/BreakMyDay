# Graph view third-party notices

The exploration graph component in `src/upstream-exploration-graph.tsx` is adapted from the ARTEX v0.7.1 web frontend, Copyright (c) 2024 Mohammed Arham Khan, under the MIT license. Keep `licenses/artex-web-LICENSE` with any redistributed copy. This view does not copy ARTEX's AGPL backend.

The self-contained `dist/mcp-app.html` also bundles code from these MIT-licensed packages. Keep this notice and the corresponding license texts in `licenses/` with the plugin package containing the HTML bundle.

| Package | Version at build | License file |
| --- | --- | --- |
| `@modelcontextprotocol/ext-apps` | 2.0.4 | `licenses/ext-apps-LICENSE` |
| `@modelcontextprotocol/client` | 2.4.0 | `licenses/mcp-client-LICENSE` |
| `@modelcontextprotocol/core` | 2.4.0 | `licenses/mcp-core-LICENSE` |
| `@standard-schema/spec` | 1.1.0 | `licenses/standard-schema-LICENSE` |
| `@xyflow/react` | 12.12.1 | `licenses/xyflow-react-LICENSE` |
| `@xyflow/system` | 0.0.84 | `licenses/xyflow-system-LICENSE` |
| `cytoscape` | 3.35.0 | `licenses/cytoscape-LICENSE` |
| `lucide-react` | 1.87.0 | `licenses/lucide-react-LICENSE` |
| `react` | 19.3.1 | `licenses/react-LICENSE` |
| `react-dom` | 19.3.1 | `licenses/react-dom-LICENSE` |
| `zod` | 4.6.7 | `licenses/zod-LICENSE` |

Tailwind CSS is used at build time to generate view styles; its MIT text is at `licenses/tailwindcss-LICENSE`. Other transitive packages remain subject to their own package licenses in `node_modules` and the package lock; this notice does not replace an exhaustive third-party license audit for public distribution.
