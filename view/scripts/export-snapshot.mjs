/** Create a self-contained, read-only graph page from two local MCP graph results. */

const MAX_NODES = 2000;
const MAX_EDGES = 5000;

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function unwrap(value) {
  if (object(value) && object(value.structuredContent)) return value.structuredContent;
  if (object(value) && Array.isArray(value.content)) {
    for (const block of value.content) {
      if (!object(block) || block.type !== 'text' || typeof block.text !== 'string') continue;
      try {
        const parsed = JSON.parse(block.text);
        if (object(parsed) && Array.isArray(parsed.nodes) && Array.isArray(parsed.edges)) return parsed;
      } catch { /* Try the next content block. */ }
    }
  }
  return value;
}

export function validateGraph(value, expectedKind) {
  const graph = unwrap(value);
  if (!object(graph) || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    throw new Error(`${expectedKind} input must contain nodes and edges arrays`);
  }
  if (graph.graph_kind !== undefined && graph.graph_kind !== expectedKind) {
    throw new Error(`${expectedKind} input has the wrong graph_kind`);
  }
  if (typeof graph.task_id !== 'string' || !/^[1-9]\d*$/.test(graph.task_id)) {
    throw new Error(`${expectedKind} input needs a valid task_id`);
  }
  if (graph.nodes.length > MAX_NODES || graph.edges.length > MAX_EDGES) {
    throw new Error(`${expectedKind} input exceeds the bounded graph snapshot size`);
  }
  return graph;
}

function escapedJson(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (char) => {
    const map = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' };
    return map[char];
  });
}

function previewTemplate(template, options = {}) {
  if (!template.includes('</head>') || !template.includes('</body>') || !template.includes('id="graph"')) {
    throw new Error('The graph HTML template is missing its expected page structure');
  }
  const connection = options.editablePreview === true ? "'self'" : "'none'";
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src ${connection}; frame-src 'none'; object-src 'none'">`;
  return template.replace('</head>', `${csp}\n</head>`);
}

export function buildDashboardHtml(template) {
  return previewTemplate(template, { editablePreview: true });
}

export function buildSnapshotHtml(template, explorationInput, coverageInput, options = {}) {
  const exploration = validateGraph(explorationInput, 'exploration');
  const coverage = validateGraph(coverageInput, 'coverage');
  if (exploration.task_id !== coverage.task_id) {
    throw new Error('Graph inputs belong to different tasks');
  }
  const data = escapedJson({ exploration, coverage });
  if (Buffer.byteLength(data, 'utf8') > 8 * 1024 * 1024) {
    throw new Error('Embedded graph data exceeds 8 MiB');
  }
  const payload = `<script id="artex-snapshot-data" type="application/json">${data}</script>`;
  return previewTemplate(template, options).replace('</body>', `${payload}\n</body>`);
}
