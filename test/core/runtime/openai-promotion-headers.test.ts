import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAiPromotionIdentity } from '../../../src/core/runtime/agent-backends/AiPromotionIdentity.js';
import { OpenAICompatibleAgentBackend } from '../../../src/core/runtime/agent-backends/backends/OpenAICompatibleAgentBackend.js';
import { buildOpenAIHeaders } from '../../../src/core/runtime/agent-backends/backends/openai-headers.js';
import type { AgentBackendConfig } from '../../../src/core/runtime/agent-backends/config.js';

const base: AgentBackendConfig = { mode: 'openai_compatible', base_url: 'https://model.invalid', model: 'test-model' };
function identity(config: AgentBackendConfig) {
  return createAiPromotionIdentity({ agent_name: 'planning_agent', backend: { name: 'pilot', config },
    execution: { mode: 'shadow', cost_policy: { kind: 'allow_unmeasured', reason: 'Test only' } },
    prompt_version: '1', input_schema_version: '1', output_schema_version: '1' });
}
describe('Effective OpenAI headers and promotion identity', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it.each(['Content-Type', 'Authorization'] as const)('sends the same effective %s for equivalent identities', async name => {
    const first = { ...base, headers: { [name]: 'custom-value' } };
    const second = { ...base, headers: { [name.toLowerCase()]: ' custom-value ' } };
    expect(identity(first)).toEqual(identity(second));
    const sent: Headers[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
      sent.push(new Headers(options.headers));
      return new Response(JSON.stringify({ choices: [{ message: { content: '{}' } }] }));
    }));
    const backend = new OpenAICompatibleAgentBackend();
    const request = { agent_name: 'planning_agent' as const, backend_name: 'pilot', mode: 'openai_compatible' as const,
      run_id: 'test', workspace_root: process.cwd(), input_refs: [], task_prompt: 'Test',
      constraints: { canReadJira: false, canEditSpecs: false, canEditCode: false, canRunValidation: false, canCommentJira: false, canArchive: false } };
    await backend.invoke(first, request); await backend.invoke(second, request);
    expect(Object.fromEntries(sent[0])).toEqual(Object.fromEntries(sent[1]));
    expect(sent[0].get(name)).toBe('custom-value');
  });
  it('applies API-key precedence consistently without fingerprinting rotating credentials', () => {
    const first = { ...base, api_key: 'first-test-key', headers: { Authorization: 'discarded' } };
    const second = { ...base, api_key: 'rotated-test-key', headers: { authorization: 'also-discarded' } };
    expect(buildOpenAIHeaders(first).get('authorization')).toBe('Bearer first-test-key');
    expect(buildOpenAIHeaders(second).get('authorization')).toBe('Bearer rotated-test-key');
    expect(identity(first)).toEqual(identity(second));
    expect(identity(first)).not.toEqual(identity({ ...base, headers: { authorization: 'configured-api-key' } }));
    vi.stubEnv('OPENAI_PROMOTION_TEST_KEY', 'environment-test-key');
    expect(identity({ ...base, api_key_env: 'OPENAI_PROMOTION_TEST_KEY' })).toEqual(identity(first));
  });
  it('normalizes defaults and detects changes to effective headers or authentication presence', () => {
    expect(identity(base)).toEqual(identity({ ...base, headers: { 'Content-Type': 'application/json' } }));
    expect(identity(base)).not.toEqual(identity({ ...base, headers: { 'content-type': 'application/custom' } }));
    expect(identity(base)).not.toEqual(identity({ ...base, headers: { 'X-Tenant': 'tenant-2' } }));
    expect(identity(base)).not.toEqual(identity({ ...base, api_key: 'test-key' }));
    expect(identity({ ...base, headers: { Authorization: 'token-a' } })).not.toEqual(identity({ ...base, headers: { authorization: 'token-b' } }));
  });
  it('rejects ambiguous configured headers in both fingerprint and transport before HTTP', async () => {
    const config = { ...base, headers: { 'Content-Type': 'one', 'content-type': 'two' } };
    expect(() => identity(config)).toThrow('Ambiguous OpenAI headers');
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    await expect(new OpenAICompatibleAgentBackend().invoke(config, {
      agent_name: 'planning_agent', backend_name: 'pilot', mode: 'openai_compatible', run_id: 'test', workspace_root: process.cwd(), input_refs: [], task_prompt: 'Test',
      constraints: { canReadJira: false, canEditSpecs: false, canEditCode: false, canRunValidation: false, canCommentJira: false, canArchive: false },
    })).rejects.toThrow('Ambiguous OpenAI headers');
    expect(fetch).not.toHaveBeenCalled();
  });
});
