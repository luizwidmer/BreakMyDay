/** Bounded research memory; authorization and evidence are never truncated by this setting. */
export const CONTEXT_PROFILES = {
  lean: { graph_chars: 10_000, edge_chars: 900, worker_graph_chars: 1_500, knowledge_chars: 900 },
  balanced: { graph_chars: 14_000, edge_chars: 1_600, worker_graph_chars: 2_600, knowledge_chars: 1_800 },
  detailed: { graph_chars: 24_000, edge_chars: 3_000, worker_graph_chars: 4_000, knowledge_chars: 3_000 },
} as const;

export type ContextMode = keyof typeof CONTEXT_PROFILES;

export function contextMode(value: unknown): ContextMode {
  if (value === 'lean' || value === 'balanced' || value === 'detailed') return value;
  throw new Error('context mode must be lean, balanced, or detailed');
}
