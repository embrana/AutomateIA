import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AiExecutionRequestSchema, AiInvocationMetadataSchema, createAiResultSchema, createAiResultReaderSchema, type AiResult, type AiOutcome } from '../../../src/core/runtime/agent-backends/ai-contracts.js';
import { adaptAiAgentResult, validateAiAgentEnvelope } from '../../../src/core/runtime/agent-backends/AiAgentResult.js';

const outputSchema = z.strictObject({ verdict: z.enum(['PASSED', 'FAILED']) });
const schema = createAiResultSchema(outputSchema);
type Source = AiResult<unknown>['selected_source'];
function fixture(mode: 'deterministic' | 'shadow' | 'assisted', outcome: AiOutcome, source: Source) {
  const baseline = { verdict: 'FAILED' as const };
  const candidate = outcome === 'executed_valid' ? { verdict: 'PASSED' as const } : null;
  const phase = ['not_invoked', 'rejected', 'unavailable'].includes(outcome) ? 'preflight' as const : 'postflight' as const;
  return {
    schema_version: '2' as const, run_id: 'run-contract', agent_name: 'planning_agent',
    backend_name: 'pilot', model: 'mock-model', outcome, selected_source: source,
    prompt_version: 'prompt-1', output_schema_version: 'output-1', context_snapshot_id: 'snapshot-1',
    duration_ms: 1, attempts: mode === 'deterministic' || phase === 'preflight' || outcome === 'prepared' ? 0 : 1,
    diagnostics: [], usage: { input_tokens: null, output_tokens: null }, cost: { status: 'unavailable' as const, amount: null, currency: null },
    phase, validated_evidence_refs: [],
    request: {
      schema_version: '1' as const, run_id: 'run-contract', agent_name: 'planning_agent',
      ticket_key: 'AI-1', session_id: 'session-1', cycle_id: 'cycle-1', change_name: 'change-a',
      workspace_root: '/tmp/workspace', input_refs: [], backend_name: 'pilot', model: 'mock-model',
      prompt_version: 'prompt-1', input_schema_version: 'input-1', output_schema_version: 'output-1', context_snapshot_id: 'snapshot-1',
      execution_mode: mode, on_error: 'deterministic_fallback' as const,
      constraints: { canReadJira: false, canEditSpecs: false, canEditCode: false, canRunValidation: false, canCommentJira: false, canArchive: false },
      budget: { timeout_ms: 1000, max_attempts: 1 as const, max_context_bytes: 65536, remaining_ms: null },
    },
    candidate_output: candidate, effective_output: source === null ? null : source === 'ai' ? candidate : baseline,
    ...(outcome === 'prepared' ? { manual_handoff: {
      schema_version: '1' as const, run_id: 'run-contract', context_snapshot_id: 'snapshot-1',
      prompt_version: 'prompt-1', output_schema_version: 'output-1', sanitized: true as const, automatic_import: false as const,
      system_prompt: 'Return JSON', task_prompt: 'Propose a plan',
    } } : {}),
  };
}

describe('Shared AI wire contracts', () => {
  it.each([
    ['deterministic', 'not_invoked', 'deterministic'],
    ['shadow', 'executed_valid', 'deterministic'], ['assisted', 'executed_valid', 'ai'],
    ['shadow', 'prepared', 'deterministic'], ['assisted', 'prepared', null],
    ['shadow', 'unavailable', 'deterministic'], ['assisted', 'unavailable', null],
    ['shadow', 'timed_out', 'deterministic'], ['assisted', 'timed_out', 'deterministic_fallback'],
    ['shadow', 'invalid_output', 'deterministic'], ['assisted', 'invalid_output', null],
    ['deterministic', 'failed', null], ['shadow', 'failed', null], ['assisted', 'failed', 'deterministic_fallback'],
    ['shadow', 'budget_exceeded', null], ['assisted', 'budget_exceeded', null],
    ['shadow', 'rejected', null], ['assisted', 'cancelled', null],
  ] as const)('round-trips %s / %s / %s', (mode, outcome, source) => {
    const value = fixture(mode, outcome, source);
    expect(schema.parse(JSON.parse(JSON.stringify(value)))).toEqual(value);
  });

  it.each([
    ['shadow', 'executed_valid', 'ai'], ['assisted', 'executed_valid', 'deterministic'],
    ['shadow', 'executed_valid', null], ['deterministic', 'executed_valid', 'deterministic'],
    ['assisted', 'not_invoked', 'deterministic'], ['shadow', 'failed', 'deterministic_fallback'],
    ['assisted', 'prepared', 'deterministic_fallback'], ['shadow', 'cancelled', 'deterministic'],
    ['assisted', 'rejected', 'deterministic_fallback'],
    ['shadow', 'prepared', null], ['deterministic', 'failed', 'deterministic'],
  ] as const)('rejects contradictory %s / %s / %s', (mode, outcome, source) => {
    expect(schema.safeParse(fixture(mode, outcome, source)).success).toBe(false);
  });

  it.each(['implementation_agent', 'critic_agent', 'root_spec_critic_agent'])('forbids %s fallback', agent => {
    const value = fixture('assisted', 'failed', 'deterministic_fallback');
    value.agent_name = agent; value.request.agent_name = agent;
    expect(schema.safeParse(value).success).toBe(false);
  });

  it('requires explicit fallback policy and denies preflight budget recovery', () => {
    const value = fixture('assisted', 'failed', 'deterministic_fallback');
    expect(schema.safeParse({ ...value, request: { ...value.request, on_error: 'escalate' } }).success).toBe(false);
    expect(schema.safeParse({ ...value, outcome: 'budget_exceeded', phase: 'preflight', attempts: 0 }).success).toBe(false);
  });

  it('rejects phantom outputs, absent outputs, fake candidates and mismatched AI selection', () => {
    const failed = fixture('assisted', 'failed', null);
    expect(schema.safeParse({ ...failed, effective_output: { verdict: 'PASSED' } }).success).toBe(false);
    expect(schema.safeParse({ ...failed, candidate_output: { verdict: 'PASSED' } }).success).toBe(false);
    const { effective_output: _, ...missing } = failed;
    expect(schema.safeParse(missing).success).toBe(false);
    const valid = fixture('assisted', 'executed_valid', 'ai');
    expect(schema.safeParse({ ...valid, effective_output: { verdict: 'FAILED' } }).success).toBe(false);
  });

  it('checks request identities, contract versions and unknown fields', () => {
    const value = fixture('shadow', 'executed_valid', 'deterministic');
    for (const key of ['run_id', 'agent_name', 'model', 'output_schema_version', 'context_snapshot_id'] as const) {
      expect(schema.safeParse({ ...value, request: { ...value.request, [key]: 'other' } }).success).toBe(false);
    }
    expect(schema.safeParse({ ...value, schema_version: '3' }).success).toBe(false);
    expect(AiExecutionRequestSchema.safeParse({ ...value.request, approval: true }).success).toBe(false);
    expect(AiExecutionRequestSchema.safeParse({ ...value.request, signal: new AbortController().signal }).success).toBe(false);
    expect(schema.safeParse({ ...value, response_payload: { token: 'private' } }).success).toBe(false);
  });

  it('keeps v1 readable without inventing mode or request context', () => {
    const { request: _, phase: __, validated_evidence_refs: ___, ...current } = fixture('shadow', 'executed_valid', 'deterministic');
    const legacy = { ...current, schema_version: '1' };
    expect(schema.safeParse(legacy).success).toBe(false);
    const read = createAiResultReaderSchema(outputSchema).parse(legacy);
    expect(read).not.toHaveProperty('request');
    const { candidate_output: _candidate, effective_output: _effective, ...metadata } = read;
    expect(AiInvocationMetadataSchema.parse(metadata).schema_version).toBe('1');
  });

  it('accepts missing requests only for rejected invalid configuration', () => {
    const value = fixture('shadow', 'rejected', null);
    expect(schema.parse({ ...value, request: null }).outcome).toBe('rejected');
    expect(schema.safeParse({ ...fixture('shadow', 'failed', null), request: null }).success).toBe(false);
  });
});

describe('AI envelope compatibility adapter', () => {
  it('rejects preflight failures with a baseline and budget recovery in any phase', () => {
    expect(schema.safeParse({ ...fixture('shadow', 'failed', 'deterministic'), phase: 'preflight', attempts: 0 }).success).toBe(false);
    expect(schema.safeParse(fixture('shadow', 'budget_exceeded', 'deterministic')).success).toBe(false);
  });

  it('preserves an escalated domain report only with human intervention', () => {
    const execution = schema.parse(fixture('shadow', 'executed_valid', 'deterministic')) as AiResult<unknown>;
    const options = { agent_name: 'planning_agent' as const, diagnostics: { execution }, domain_output: () => ({ verdict: 'FAILED' }), domain_status: 'ESCALATED' as const };
    const result = adaptAiAgentResult({ ...options, next_action: 'REQUEST_HUMAN_APPROVAL' });
    expect(result).toMatchObject({ status: 'ESCALATED', output: { verdict: 'FAILED' }, recommended_next_action: 'REQUEST_HUMAN_APPROVAL' });
    expect(() => validateAiAgentEnvelope({ ...result, recommended_next_action: 'RUN_IMPLEMENTATION_AGENT' })).toThrow('human approval');
    expect(() => adaptAiAgentResult({ ...options, next_action: 'RUN_IMPLEMENTATION_AGENT' })).toThrow('human approval');
  });
  it.each([
    ['cancelled', 'SKIPPED', 'STOP'], ['rejected', 'REJECTED', 'STOP'],
    ['failed', 'ESCALATED', 'REQUEST_HUMAN_APPROVAL'], ['prepared', 'ESCALATED', 'REQUEST_HUMAN_APPROVAL'],
  ] as const)('maps %s without creating a domain output', (outcome, status, action) => {
    const domain = vi.fn(() => ({ validation_result: 'PASSED' }));
    const execution = schema.parse(fixture('assisted', outcome, null)) as AiResult<unknown>;
    expect(adaptAiAgentResult({ agent_name: 'planning_agent', diagnostics: { execution }, domain_output: domain, next_action: 'RUN_IMPLEMENTATION_AGENT' }))
      .toMatchObject({ status, output: null, recommended_next_action: action });
    expect(domain).not.toHaveBeenCalled();
  });

  it('preserves a failed domain verdict even when invocation succeeded', () => {
    const execution = schema.parse(fixture('shadow', 'executed_valid', 'deterministic')) as AiResult<unknown>;
    const result = adaptAiAgentResult({ agent_name: 'planning_agent', diagnostics: { execution }, domain_output: () => ({ validation_result: 'FAILED' }), next_action: 'STOP' });
    expect(result).toMatchObject({ status: 'SUCCEEDED', output: { validation_result: 'FAILED' } });
    expect(() => validateAiAgentEnvelope({ ...result, output: null })).toThrow();
    expect(() => validateAiAgentEnvelope({ ...result, agent_name: 'validation_agent' })).toThrow();
  });
});
