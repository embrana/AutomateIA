import { createHash } from 'node:crypto';
import { AgentAiExecutionSchema, type AgentAiExecutionConfig } from './ai-contracts.js';
import { AiPromotionIdentitySchema, type AiPromotionIdentity } from './ai-promotion-contracts.js';
import type { ResolvedAgentBackend } from './types.js';
import { joinUrl, resolveApiKey } from './backends/shared.js';
import { buildOpenAIHeaders } from './backends/openai-headers.js';

/** Canonical JSON for validated JSON data; do not pass secrets or arbitrary objects. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ':' + canonicalJson((value as Record<string, unknown>)[key])).join(',') + '}';
  if (value === undefined) throw new Error('Undefined canonical JSON value');
  return JSON.stringify(value);
}
export function promotionHash(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}
export function promotionPolicy(config: AgentAiExecutionConfig) {
  const { mode: _mode, promotion_id: _reference, ...policy } = AgentAiExecutionSchema.parse(config);
  return JSON.parse(JSON.stringify(policy)) as typeof policy;
}
export function createAiPromotionIdentity(input: {
  agent_name: string; backend: ResolvedAgentBackend; execution: AgentAiExecutionConfig;
  prompt_version: string; input_schema_version: string; output_schema_version: string;
}): AiPromotionIdentity {
  const config = input.backend.config;
  if (config.mode !== 'openai_compatible' || !config.base_url) throw new Error('Unsupported promotion transport');
  const endpoint = new URL(joinUrl(config.base_url, config.request_path ?? 'v1/chat/completions'));
  // Credential-bearing URLs must never be put into identities or evidence.
  if (!['https:', 'http:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error('Invalid promotion endpoint');
  const model = config.model ?? 'gpt-4.1-mini';
  const apiKey = resolveApiKey(config);
  const headers = buildOpenAIHeaders(config, apiKey);
  // Preserve auth presence/precedence, but rotating an API credential must not fingerprint its value.
  if (apiKey) headers.set('authorization', 'configured-api-key');
  return AiPromotionIdentitySchema.parse({
    fingerprint_version: '2', target_mode: 'assisted', agent_name: input.agent_name,
    backend_name: input.backend.name, backend_fingerprint: promotionHash({
      mode: config.mode, endpoint: endpoint.href, model, timeout_ms: config.timeout_ms ?? 60_000,
      headers_fingerprint: promotionHash({ api_key_auth: Boolean(apiKey), headers: Object.fromEntries(headers) }), temperature: 0.1,
    }), model, prompt_version: input.prompt_version, input_schema_version: input.input_schema_version,
    output_schema_version: input.output_schema_version, policy_fingerprint: promotionHash(promotionPolicy(input.execution)),
  });
}
