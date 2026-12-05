import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addTokenUsage, parseTokenUsage } from '../usage.js';

test('Codex token accounting accepts the current app-server shape and rejects partial data', () => {
  const value = { totalTokens: 100, inputTokens: 70, cachedInputTokens: 30,
    cacheWriteInputTokens: 4, outputTokens: 30, reasoningOutputTokens: 12 };
  assert.deepEqual(parseTokenUsage(value), value);
  assert.equal(parseTokenUsage({ ...value, cachedInputTokens: -1 }), null);
  assert.equal(parseTokenUsage({ inputTokens: 10 }), null);
  assert.equal(addTokenUsage(value, value).totalTokens, 200);
});
