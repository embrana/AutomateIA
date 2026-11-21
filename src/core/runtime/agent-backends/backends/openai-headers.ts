import type { AgentBackendConfig } from '../config.js';
import { resolveApiKey } from './shared.js';

/** One normalization/precedence rule for the HTTP request and promotion identity. */
export function buildOpenAIHeaders(config: AgentBackendConfig, apiKey = resolveApiKey(config)): Headers {
  const headers = new Headers({ 'content-type': 'application/json' });
  const seen = new Set<string>();
  for (const [name, value] of Object.entries(config.headers ?? {})) {
    const normalized = name.toLowerCase();
    if (seen.has(normalized)) throw new Error('Ambiguous OpenAI headers');
    seen.add(normalized);
    headers.set(name, value);
  }
  // An explicit API credential takes precedence over any configured Authorization casing.
  if (apiKey) headers.set('authorization', `Bearer ${apiKey}`);
  return headers;
}
