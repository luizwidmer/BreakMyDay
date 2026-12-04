import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import type { GraphStore } from './store.js';

const ENCRYPT_SCRIPT = 'Add-Type -AssemblyName System.Security;$s=[Console]::In.ReadToEnd();$b=[Text.Encoding]::UTF8.GetBytes($s);$c=[Security.Cryptography.ProtectedData]::Protect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);[Console]::Out.Write([Convert]::ToBase64String($c))';
const DECRYPT_SCRIPT = 'Add-Type -AssemblyName System.Security;$s=[Console]::In.ReadToEnd();$b=[Convert]::FromBase64String($s);$c=[Security.Cryptography.ProtectedData]::Unprotect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);[Console]::Out.Write([Text.Encoding]::UTF8.GetString($c))';

function dpapi(script: string, input: string): string {
  if (process.platform !== 'win32') throw new Error('secure provider key storage is unavailable on this platform');
  const child = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    input, encoding: 'utf8', windowsHide: true, timeout: 5000, maxBuffer: 8192,
    env: { ...process.env, POWERSHELL_TELEMETRY_OPTOUT: '1' },
  });
  if (child.status !== 0 || child.error || !child.stdout) throw new Error('Windows key protection failed');
  return child.stdout;
}

/** The URL is configuration for Codex's Responses provider, never a target URL. */
export function validateProviderBaseUrl(input: string): string {
  const raw = input.trim();
  if (!raw || raw.length > 2048 || /[\u0000-\u0020]/.test(raw) || /[?#]/.test(raw)) {
    throw new Error('provider URL must be a short URL without query or fragment');
  }
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('invalid provider URL'); }
  if (url.username || url.password) throw new Error('provider URL must not contain credentials');
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('provider URL must use HTTPS');
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase())) {
    throw new Error('HTTP provider URL is allowed only for loopback');
  }
  if (!url.hostname || url.pathname.includes('//')) throw new Error('invalid provider URL path');
  return url.toString().replace(/\/$/, '');
}

export function makeProviderId(): string { return `p_${randomBytes(8).toString('hex')}`; }

export function encryptApiKey(key: string): string {
  if (!/^[\x21-\x7e]{1,1024}$/.test(key)) throw new Error('API key must be 1–1024 printable ASCII characters without spaces');
  const cipher = dpapi(ENCRYPT_SCRIPT, key).trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cipher)) throw new Error('Windows key protection failed');
  return `dpapi:${cipher}`;
}

export function decryptApiKey(blob: string): string {
  if (!/^dpapi:[A-Za-z0-9+/]+={0,2}$/.test(blob)) throw new Error('invalid encrypted provider key');
  const key = dpapi(DECRYPT_SCRIPT, blob.slice(6));
  if (!/^[\x21-\x7e]{1,1024}$/.test(key)) throw new Error('Windows key protection failed');
  return key;
}

export function upsertProvider(store: GraphStore, input: { id?: string; name: string; base_url: string;
  model: string; api_key?: string; expected_version?: number }): Record<string, unknown> {
  const base_url = validateProviderBaseUrl(input.base_url);
  const id = input.id ?? makeProviderId();
  const secret_blob = input.api_key ? encryptApiKey(input.api_key) : undefined;
  return store.upsertProviderProfile({ id, name: input.name, base_url, model: input.model,
    secret_blob, expected_version: input.expected_version });
}

export function getProviderForExecution(store: GraphStore, profileId: string): {
  id: string; base_url: string; model: string; api_key: string;
} {
  const profile = store.getProviderProfile(profileId);
  const blob = store.getProviderSecretBlob(profileId);
  if (!blob) throw new Error('provider profile has no API key');
  return { id: String(profile.id), base_url: validateProviderBaseUrl(String(profile.base_url)),
    model: String(profile.model), api_key: decryptApiKey(blob) };
}
