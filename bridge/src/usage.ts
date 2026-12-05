export type TokenUsage = {
  totalTokens: number; inputTokens: number; cachedInputTokens: number;
  cacheWriteInputTokens: number; outputTokens: number; reasoningOutputTokens: number;
};

const keys = ['totalTokens','inputTokens','cachedInputTokens','cacheWriteInputTokens',
  'outputTokens','reasoningOutputTokens'] as const;

export function parseTokenUsage(value: unknown): TokenUsage | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (keys.some(key => !Number.isSafeInteger(raw[key]) || Number(raw[key]) < 0)) return null;
  return Object.fromEntries(keys.map(key => [key, Number(raw[key])])) as TokenUsage;
}

export function addTokenUsage(one: TokenUsage | null, two: TokenUsage): TokenUsage {
  const base = one ?? { totalTokens: 0, inputTokens: 0, cachedInputTokens: 0,
    cacheWriteInputTokens: 0, outputTokens: 0, reasoningOutputTokens: 0 };
  return Object.fromEntries(keys.map(key => [key, base[key] + two[key]])) as TokenUsage;
}
