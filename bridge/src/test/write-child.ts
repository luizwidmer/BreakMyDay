import { GraphStore } from '../store.js';

const [path, prefix, countText] = process.argv.slice(2);
if (!path || !prefix || !countText) throw new Error('db path, prefix, and count required');
const count = Number(countText);
const store = new GraphStore(path);
try {
  for (let i = 0; i < count; i++) {
    store.createTask({ name: `${prefix}-${i}`, description: 'Synthetic test task', goal: 'Record a synthetic graph',
      mode: 'offline', actor: prefix, provenance: 'local-test' });
  }
} finally { store.close(); }
