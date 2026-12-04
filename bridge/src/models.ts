/** A stored model name is a preference; only the Codex host can confirm availability. */
export type OpenAIAccessProgram = 'standard' | 'daybreakBlue';

export function normalizeOpenAIAccessProgram(value: string): OpenAIAccessProgram {
  if (value === 'standard' || value === 'daybreakBlue') return value;
  throw new Error('OpenAI access program must be standard or daybreakBlue');
}

export function normalizeModelPreference(value: string): string {
  const raw = value.trim();
  const external = /^api:([a-z][a-z0-9_-]{0,31})\/([A-Za-z0-9][A-Za-z0-9._/-]{0,119})$/.exec(raw);
  if (external && raw.length <= 160) return `api:${external[1]}/${external[2]}`;
  const text = raw.toLowerCase().replace(/\s+/g, ' ');
  if (!text || text.length > 160 || /[^a-z0-9 ._-]/.test(text)) {
    throw new Error('model must be a short model ID, family/version alias, or inherit');
  }
  if (text === 'inherit' || text === 'default' || text === 'current') return 'inherit';
  const families = '(sol|luna|astra|terra)';
  const versionFirst = new RegExp(`^(?:gpt[- ]?)?(\\d+(?:\\.\\d+)?)\\s*[- ]\\s*${families}$`);
  const familyFirst = new RegExp(`^${families}\\s*[- ]\\s*(\\d+(?:\\.\\d+)?)$`);
  const first = versionFirst.exec(text);
  if (first) return `gpt-${first[1]}-${first[2]}`;
  const second = familyFirst.exec(text);
  if (second) return `gpt-${second[2]}-${second[1]}`;
  if (/^[a-z][a-z0-9]*(?:[-.][a-z0-9]+)+$/.test(text)) return text;
  throw new Error('model alias must name a family and version, such as Luna 6 or SOL 6.1');
}

export function parseExternalModelRef(value: string): { profile_id: string; model: string } | null {
  const normalized = normalizeModelPreference(value);
  const match = /^api:([a-z][a-z0-9_-]{0,31})\/(.+)$/.exec(normalized);
  return match ? { profile_id: match[1], model: match[2] } : null;
}
