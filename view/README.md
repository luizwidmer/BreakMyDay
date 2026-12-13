# BreakMyDay graph view

This MCP App opens a central task dashboard, exploration and asset coverage graphs, Findings, Activity, and Model settings. The dashboard shows live planner and worker assignments so a running task can be located from one screen. The graph canvases are read-only. The exploration canvas adapts ARTEX v0.7.1's MIT-licensed ReactFlow component, preserving its card nodes, relation edges, left-to-right layout, legend, controls, minimap, detail sheet, and active digest folding. See `THIRD_PARTY_NOTICES.md` and `licenses/artex-web-LICENSE`. The coverage canvas is a new Cytoscape implementation based on ARTEX's graph DTOs and interaction design.

## Build

```powershell
npm install
npm test
npm run build
```

The build produces two self-contained views, `dist/mcp-app.html` and `dist/knowledge-app.html`. The build script uses a project-local temporary directory on Windows. Package both HTML files with `THIRD_PARTY_NOTICES.md` and `licenses/`. Exclude `node_modules/`.

On wide screens, use the Left and Right arrow keys to move between tabs. Home and End move to the first and last tab. Press Enter or Space to open the focused view. At 800 pixels or narrower, the view picker lists the same destinations. Task search shows the number of matches. **Clear search** returns focus to the search field when there are no matches.

For visual review without an MCP host, run `npm run preview` and open `http://127.0.0.1:5173/mcp-app.html?demo=1` or `http://127.0.0.1:5173/knowledge-app.html?demo=1`. Both views label the sample data **Synthetic demo · read only**. The dashboard uses `src/demo-fixtures.ts`. Add `&digest=1` to inspect active digest folding, `&fold=1` to inspect an asset group over 20 children, or `&capped=1` to inspect the snapshot limit banner. Do not use demo mode as evidence of a live task.

## Saved graph for Codex

Codex project chats may expose MCP graph data without mounting the MCP App panel. The same viewer can display a saved task graph without the host bridge. Save the raw JSON results of `artex_exploration_graph({task_id})` and `artex_coverage_graph({task_id})` to local files, then run:

```powershell
node scripts/export-snapshot-cli.mjs --exploration exploration.json --coverage coverage.json --out graph.html
```

The input files can contain either the raw graph objects or MCP tool-result wrappers. The two snapshots must share a task ID. Each graph is limited to 2,000 nodes and 5,000 edges, each input file to 4 MiB, and the embedded data to 8 MiB. The command refuses to overwrite an existing output file. The generated page is a self-contained, **saved** snapshot: tabs, search, zoom, fold controls, and node details work, while **Redraw** only redraws embedded data. It can be served from `http://127.0.0.1` for an in-app Codex browser panel. The page’s Content Security Policy blocks network connections. Keep exported graph files in a private, gitignored location because node notes may contain sensitive research context. Generating or opening a snapshot does not start a worker or make a target request.

## MCP contract

The server must register the same UI resource for `artex_exploration_graph({task_id})` and `artex_coverage_graph({task_id})` using URI `ui://artex/graphs.html` and MIME `text/html;profile=mcp-app`. Each tool should return a JSON text content fallback plus the same object as `structuredContent`. The view calls either tool to switch tabs or refresh. Register the resource from the packaged HTML path using `registerAppResource` from `@modelcontextprotocol/ext-apps/server`:

```ts
const resourceUri = "ui://artex/graphs.html";
registerAppResource(server, "ARTEX graphs", resourceUri,
  { mimeType: RESOURCE_MIME_TYPE },
  async () => ({ contents: [{
    uri: resourceUri, mimeType: RESOURCE_MIME_TYPE,
    text: await fs.readFile(htmlPath, "utf8"),
  }] }));
```

Both graph tools need `_meta: { ui: { resourceUri } }` (or `registerAppTool` with that metadata). The initial tool input supplies `task_id`; the initial result supplies graph data. The view calls the read-only `artex_asset_refs({task_id,asset_id})` tool when an asset node is selected. It requests fullscreen through `App.requestDisplayMode` when the user clicks **Expand**, and stays inline if the host declines. It does not make direct HTTP requests or write graph state.

Exploration data uses ARTEX v0.7.1 DTO fields: `nodes: [{id,type,payload,state,origin,ts,...}]` and `edges: [{src,dst,rel}]`. Coverage uses `nodes: [{key,kind,label,tested,in_scope,...}]` and `edges: [{src,dst,rel}]`. The local graph tools add `graph_kind`, `task_id`, `task_status`, `paused`, `source`, `total_nodes`, `total_edges`, and `truncated`. The view preserves coverage relation labels, distinguishes unclassified scope from explicit out-of-scope, and warns when a capped snapshot omits graph structure. Tool output is treated as data and inserted via DOM text nodes.

## Current coverage

- Exploration: ARTEX-style cards, type colors, priority and status badges, relation colors and labels, left-to-right layout, minimap, zoom controls, drag-position preservation during refresh, selected-node drawer, and active digest folding.
- Asset coverage: force layout, type icon circles, tested/untested/unclassified/out-of-scope states, legend and counts, 20-per-kind folding with **Show more**, asset metadata and linked research notes in the drawer.
- Both: tabs, search, fit, host fullscreen request, paused status, capped snapshot warning, and graph totals. Coverage edges are reversed only for display layout; relation labels remain unchanged. Dangling edges are omitted and counted.

The view does not implement ARTEX's traffic recorder, report editor, graph mutation controls, or node positions across app reopenings. Task execution belongs to the plugin tools and Codex worker workflow. The coverage view uses Cytoscape rather than ARTEX's G6 renderer, so force positions and animation are similar but not pixel-identical. Graph output redaction and access control are server responsibilities.

SDK pattern: [MCP Apps quickstart](https://github.com/modelcontextprotocol/ext-apps/blob/main/docs/quickstart.md). Keep the bundled dependency notices with the HTML.
