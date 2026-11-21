import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { AgentAiService, type AgentAiRequest } from '../../../src/core/runtime/agent-backends/AgentAiService.js';
import { AgentBackendRegistry } from '../../../src/core/runtime/agent-backends/BackendRegistry.js';
import type { AgentBackendRoutingConfig } from '../../../src/core/runtime/agent-backends/config.js';
import type { AgentInvocationRequest, AgentInvocationResult } from '../../../src/core/runtime/agent-backends/types.js';
import { AiInvocationMetadataSchema } from '../../../src/core/runtime/agent-backends/ai-contracts.js';
import { captureAiContext } from '../../../src/core/runtime/agent-backends/AiContext.js';

const schema = z.strictObject({
  summary: z.string().min(1),
  evidence_refs: z.array(z.strictObject({ path: z.string(), sha256: z.string() })),
  proposed_targets: z.array(z.strictObject({ path: z.string(), operation: z.enum(['create', 'modify', 'delete']), justification: z.string().trim().min(1) })),
});
type Output = z.infer<typeof schema>;

describe('AgentAiService foundation', () => {
  let root: string;
  let routing: AgentBackendRoutingConfig;
  let candidate: Output;
  let request: AgentAiRequest<Output>;
  let invoke: ReturnType<typeof vi.fn>;
  let registry: AgentBackendRegistry;
  let service: AgentAiService;

  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ai pilot space ')));
    await fs.writeFile(path.join(root, 'source.txt'), 'An authorized source.\n');
    const snapshot = await captureAiContext(root, ['source.txt'], 1000);
    const evidence_refs = snapshot.entries.map(({ path, sha256 }) => ({ path, sha256 }));
    const baseline = { summary: 'baseline', evidence_refs, proposed_targets: [] };
    candidate = { ...structuredClone(baseline), summary: 'candidate', proposed_targets: [{ path: 'new folder/output.ts', operation: 'create', justification: 'Implement the requested behavior' }] };
    routing = {
      execution: { planning: { mode: 'shadow', cost_policy: { kind: 'allow_unmeasured', reason: 'Synthetic test backend' } } },
      routing: { planning: 'pilot' },
      backends: { pilot: { mode: 'openai_compatible', base_url: 'https://example.invalid', model: 'test-model' } },
    };
    invoke = vi.fn(async (_config, input: AgentInvocationRequest): Promise<AgentInvocationResult> => ({
      backend_name: 'pilot', mode: input.mode, status: input.mode === 'manual' ? 'prepared' : 'executed',
      task_prompt: input.task_prompt, structured_output: candidate, notes: [],
    }));
    registry = new AgentBackendRegistry(() => ({ agents: routing }), {
      openai_compatible: { mode: 'openai_compatible', invoke },
      manual: { mode: 'manual', invoke },
      command: { mode: 'command', invoke },
    });
    service = new AgentAiService(registry);
    request = {
      agent_name: 'planning_agent', run_id: 'test-run', workspace_root: root,
      input_refs: ['source.txt'], task_prompt: 'Create a plan.', prompt_version: 'test-v1',
      contract: { version: 'test-v1', schema, evidence: output => output.evidence_refs, targets: output => output.proposed_targets },
      baseline: vi.fn(() => baseline),
    };
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('preserves legacy by returning null without computing baseline or invoking', async () => {
    delete routing.execution;
    expect(await service.execute(request)).toBeNull();
    expect(request.baseline).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('validates the serialized request before computing baseline or invoking a backend', async () => {
    request.input_schema_version = '';
    expect(await service.execute(request)).toMatchObject({ schema_version: '2', outcome: 'rejected',
      request: null, diagnostics: ['invalid_request_contract'], effective_output: null });
    expect(invoke).not.toHaveBeenCalled();
    expect(request.baseline).not.toHaveBeenCalled();
  });

  it('redacts configured credentials across diagnostics even after backend configuration changes', async () => {
    routing.backends!.pilot.api_key = 'private-key-123';
    routing.backends!.pilot.headers = { Authorization: 'Bearer private-token-456' };
    const result = await service.execute(request);
    delete routing.backends!.pilot.api_key;
    delete routing.backends!.pilot.headers;
    const sanitized = service.sanitizeForPersistence({ execution: result,
      input_manifest: { criteria: [{ text: 'A private-key-123 or private-token-456 must not escape' }] },
    });
    expect(JSON.stringify(sanitized)).not.toContain('private-key-123');
    expect(JSON.stringify(sanitized)).not.toContain('private-token-456');
    expect(sanitized.input_manifest.criteria[0].text).toBe('A [REDACTED] or [REDACTED] must not escape');
  });

  it('explicit deterministic never invokes even a configured command backend', async () => {
    routing.execution!.planning!.mode = 'deterministic';
    routing.backends!.pilot.mode = 'command';
    const result = await service.execute(request);
    expect(result).toMatchObject({ outcome: 'not_invoked', selected_source: 'deterministic', attempts: 0, candidate_output: null });
    expect(result!.effective_output!.summary).toBe('baseline');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('keeps the candidate diagnostic in shadow, with no tool or write permissions', async () => {
    const result = await service.execute(request);
    expect(result).toMatchObject({
      outcome: 'executed_valid', selected_source: 'deterministic', attempts: 1,
      effective_output: { summary: 'baseline' }, candidate_output: { summary: 'candidate' },
      cost: { status: 'unavailable', amount: null }, usage: { input_tokens: null, output_tokens: null },
    });
    const input = invoke.mock.calls[0][1] as AgentInvocationRequest;
    expect(input.constraints).toEqual({
      canReadJira: false, canEditSpecs: false, canEditCode: false,
      canRunValidation: false, canCommentJira: false, canArchive: false,
    });
    expect(input.task_prompt).toContain('An authorized source.');
    expect(await fs.readdir(root)).toEqual(['source.txt']);
  });

  it('blocks assisted without a host-verified promotion', async () => {
    routing.execution!.planning!.mode = 'assisted';
    expect(await service.execute(request)).toMatchObject({ outcome: 'rejected', effective_output: null, diagnostics: ['promotion_not_verified'] });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('binds promotion to model, prompt, schema and policy before selecting assisted output', async () => {
    routing.execution!.planning!.mode = 'assisted';
    const verifyPromotion = vi.fn(() => true);
    service = new AgentAiService(registry, { verifyPromotion });
    expect(await service.execute(request)).toMatchObject({ outcome: 'executed_valid', selected_source: 'ai', effective_output: { summary: 'candidate' } });
    expect(verifyPromotion).toHaveBeenCalledWith(expect.objectContaining({
      agent_name: 'planning_agent', backend_name: 'pilot', model: 'test-model',
      prompt_version: 'test-v1', output_schema_version: 'test-v1', policy_fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
    }));
    const first = verifyPromotion.mock.calls[0][0];
    request.prompt_version = 'test-v2';
    routing.backends!.pilot.model = 'other-model';
    await service.execute(request);
    expect(verifyPromotion.mock.calls.at(-1)![0]).not.toEqual(first);
  });

  it('fails closed when promotion verification throws', async () => {
    routing.execution!.planning!.mode = 'assisted';
    service = new AgentAiService(registry, { verifyPromotion: () => { throw new Error('secret'); } });
    expect(await service.execute(request)).toMatchObject({ outcome: 'rejected', effective_output: null });
    expect(invoke).not.toHaveBeenCalled();
  });

  it.each(['command', 'anthropic_native', 'gemini_native'] as const)('rejects %s before baseline or effects in this pilot', async mode => {
    routing.backends!.pilot.mode = mode;
    expect(await service.execute(request)).toMatchObject({ outcome: 'rejected', attempts: 0 });
    expect(invoke).not.toHaveBeenCalled();
    expect(request.baseline).not.toHaveBeenCalled();
  });

  it('does not silently enable other agents', async () => {
    routing.execution!.implementation = routing.execution!.planning;
    request.agent_name = 'implementation_agent';
    expect(await service.execute(request)).toMatchObject({ outcome: 'rejected', diagnostics: ['role_not_enabled_in_pilot'] });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('rejects unknown settings and unsupported retries instead of ignoring them', async () => {
    routing.execution!.planning = { mode: 'shadow', max_attempts: 2 } as never;
    expect(await service.execute(request)).toMatchObject({ outcome: 'rejected', attempts: 0 });
    routing.execution!.planning = { mode: 'shadow', bypass_permissions: true } as never;
    expect(await service.execute(request)).toMatchObject({ outcome: 'rejected', attempts: 0 });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('distinguishes a broken route from an unconfigured backend', async () => {
    delete routing.backends!.pilot;
    expect(await service.execute(request)).toMatchObject({ outcome: 'rejected', effective_output: null });
    delete routing.routing;
    expect(await service.execute(request)).toMatchObject({ outcome: 'unavailable', selected_source: 'deterministic', attempts: 0 });
  });

  it('rejects malformed API configuration without fetch', async () => {
    routing.backends!.pilot.base_url = 'file:///private/data';
    expect(await service.execute(request)).toMatchObject({ outcome: 'rejected', effective_output: null });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('requires explicit acceptance of unmeasured cost', async () => {
    delete routing.execution!.planning!.cost_policy;
    expect(await service.execute(request)).toMatchObject({ outcome: 'rejected', diagnostics: ['explicit_cost_policy_required'] });
    routing.execution!.planning!.cost_policy = { kind: 'monetary_cap', amount: 1, currency: 'USD' };
    expect(await service.execute(request)).toMatchObject({ outcome: 'budget_exceeded', effective_output: null, attempts: 0 });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('records cost from reported usage and an explicitly configured matching tariff', async () => {
    routing.execution!.planning!.pricing = {
      model: 'test-model', currency: 'USD', source: 'synthetic test tariff', as_of: '2026-11-15',
      input_per_million: 2, output_per_million: 4,
    };
    invoke.mockResolvedValue({ backend_name: 'pilot', mode: 'openai_compatible', status: 'executed', task_prompt: '',
      structured_output: candidate, usage: { input_tokens: 1000, output_tokens: 500 }, notes: [] });
    expect((await service.execute(request))!.cost).toMatchObject({ status: 'measured', amount: 0.004, currency: 'USD',
      tariff_source: 'synthetic test tariff', margin_ratio: 0 });
  });

  it('rejects a tariff for another model before invoking', async () => {
    routing.execution!.planning!.pricing = {
      model: 'different-model', currency: 'USD', source: 'synthetic test tariff', as_of: '2026-11-15',
      input_per_million: 2, output_per_million: 4,
    };
    expect(await service.execute(request)).toMatchObject({ outcome: 'rejected', diagnostics: ['pricing_model_mismatch'] });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('rejects an exhausted cycle before computing baseline', async () => {
    request.remaining_ms = 0;
    expect(await service.execute(request)).toMatchObject({ outcome: 'budget_exceeded', effective_output: null });
    expect(request.baseline).not.toHaveBeenCalled();
  });

  it('stops before invoking if baseline preparation consumes remaining cycle time', async () => {
    request.remaining_ms = 1;
    const original = request.baseline;
    request.baseline = async () => { await new Promise(resolve => setTimeout(resolve, 5)); return original(); };
    expect(await service.execute(request)).toMatchObject({ outcome: 'budget_exceeded', effective_output: null });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('rejects invalid baseline without calling the backend', async () => {
    request.baseline = () => ({ summary: '', evidence_refs: [], proposed_targets: [] });
    expect(await service.execute(request)).toMatchObject({ outcome: 'failed', effective_output: null, diagnostics: ['invalid_baseline'] });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('rejects missing input sources and oversized context before invoking', async () => {
    request.input_refs = ['missing.txt'];
    expect(await service.execute(request)).toMatchObject({ outcome: 'rejected', attempts: 0 });
    request.input_refs = ['source.txt'];
    routing.execution!.planning!.max_context_bytes = 10;
    expect(await service.execute(request)).toMatchObject({ outcome: 'rejected', attempts: 0 });
    expect(invoke).not.toHaveBeenCalled();
  });

  it.each(['schema', 'invented_reference', 'wrong_hash', 'existing_create_target'] as const)(
    'rejects %s candidate while preserving a valid shadow baseline', async fault => {
      if (fault === 'schema') candidate = { ...candidate, approval: true } as Output;
      if (fault === 'invented_reference') candidate.evidence_refs = [{ path: 'invented.txt', sha256: 'invented' }];
      if (fault === 'wrong_hash') candidate.evidence_refs[0].sha256 = 'wrong-hash';
      if (fault === 'existing_create_target') candidate.proposed_targets = [{ path: 'source.txt', operation: 'create', justification: 'Implement the requested behavior' }];
      expect(await service.execute(request)).toMatchObject({ outcome: 'invalid_output', selected_source: 'deterministic', candidate_output: null });
    }
  );

  it('never hides a backend failure or includes its raw secrets', async () => {
    invoke.mockRejectedValue(new Error('Authorization: Bearer very-secret-token'));
    routing.execution!.planning!.mode = 'assisted';
    service = new AgentAiService(registry, { verifyPromotion: () => true });
    const failed = await service.execute(request);
    expect(failed).toMatchObject({ outcome: 'failed', selected_source: null, effective_output: null, attempts: 1 });
    routing.execution!.planning!.on_error = 'deterministic_fallback';
    const recovered = await service.execute(request);
    expect(recovered).toMatchObject({ outcome: 'failed', selected_source: 'deterministic_fallback', effective_output: { summary: 'baseline' } });
    expect(JSON.stringify([failed, recovered])).not.toContain('very-secret-token');
  });

  it.each(['shadow', 'assisted'] as const)('manual %s is prepared, not executed or an automatic fallback', async mode => {
    routing.execution!.planning!.mode = mode;
    routing.execution!.planning!.on_error = 'deterministic_fallback';
    routing.backends!.pilot.mode = 'manual';
    const result = await service.execute(request);
    expect(result).toMatchObject({
      outcome: 'prepared', attempts: 0, candidate_output: null,
      selected_source: mode === 'shadow' ? 'deterministic' : null,
    });
    if (mode === 'assisted') expect(result!.effective_output).toBeNull();
  });

  it('cancellation before execution does not invoke or fall back', async () => {
    const controller = new AbortController();
    controller.abort();
    request.signal = controller.signal;
    expect(await service.execute(request)).toMatchObject({ outcome: 'cancelled', effective_output: null, attempts: 0 });
    expect(invoke).not.toHaveBeenCalled();
  });

  it.each(['cancel', 'timeout', 'budget'] as const)('propagates %s to a pending backend without retrying', async reason => {
    const controller = new AbortController();
    request.signal = controller.signal;
    routing.execution!.planning!.timeout_ms = reason === 'timeout' ? 150 : 1000;
    if (reason === 'budget') request.remaining_ms = 150;
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    let backendSignal: AbortSignal | undefined;
    invoke.mockImplementation((_config, input) => new Promise((_resolve, reject) => {
      backendSignal = input.signal;
      input.signal.addEventListener('abort', () => reject(new Error('aborted secret')), { once: true });
      started();
    }));
    const pending = service.execute(request);
    await ready;
    if (reason === 'cancel') controller.abort();
    const result = await pending;
    expect(backendSignal!.aborted).toBe(true);
    expect(result).toMatchObject({
      outcome: reason === 'cancel' ? 'cancelled' : reason === 'timeout' ? 'timed_out' : 'budget_exceeded',
      attempts: 1, candidate_output: null,
    });
    if (reason === 'cancel') expect(result!.effective_output).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('refuses stale baseline and candidate if a source changes during invocation', async () => {
    invoke.mockImplementation(async (_config, input) => {
      await fs.writeFile(path.join(root, 'source.txt'), 'changed');
      return { backend_name: 'pilot', mode: input.mode, status: 'executed', task_prompt: '', structured_output: candidate, notes: [] };
    });
    expect(await service.execute(request)).toMatchObject({ outcome: 'failed', effective_output: null, candidate_output: null, diagnostics: ['baseline_became_invalid'] });
  });

  it('times out postflight validation without hanging or selecting a late candidate', async () => {
    routing.execution!.planning!.timeout_ms = 150;
    request.contract.validate = output => output.summary === 'candidate'
      ? new Promise<void>(() => {})
      : undefined;
    expect(await service.execute(request)).toMatchObject({
      outcome: 'timed_out', selected_source: null, effective_output: null, candidate_output: null,
    });
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('honors cancellation during final baseline revalidation', async () => {
    const controller = new AbortController();
    request.signal = controller.signal;
    let baselines = 0;
    request.contract.validate = output => {
      if (output.summary === 'baseline' && ++baselines === 2) controller.abort();
    };
    expect(await service.execute(request)).toMatchObject({ outcome: 'cancelled', effective_output: null });
  });

  it.each(['timeout', 'budget', 'cancel'] as const)('bounds hanging recovery by %s without selecting a stale baseline', async reason => {
    routing.execution!.planning!.timeout_ms = reason === 'timeout' ? 150 : 1000;
    if (reason === 'budget') request.remaining_ms = 150;
    const controller = new AbortController();
    request.signal = controller.signal;
    invoke.mockRejectedValue(new Error('provider failure'));
    let validations = 0;
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    request.contract.validate = () => {
      if (++validations === 2) {
        if (reason === 'cancel') controller.abort();
        return blocked;
      }
    };
    try {
      expect(await service.execute(request)).toMatchObject({
        outcome: reason === 'timeout' ? 'timed_out' : reason === 'budget' ? 'budget_exceeded' : 'cancelled',
        effective_output: null, selected_source: null, candidate_output: null,
      });
      expect(validations).toBe(2);
      expect(invoke).toHaveBeenCalledTimes(1);
    } finally { release(); }
  });

  it.each(['preflight', 'baseline', 'promotion'] as const)('bounds a hanging %s callback before invocation', async stage => {
    routing.execution!.planning!.timeout_ms = 150;
    let release!: () => void;
    const blocked = new Promise<never>(resolve => { release = () => resolve(undefined as never); });
    if (stage === 'preflight') request.preflight = () => blocked;
    if (stage === 'baseline') request.baseline = () => blocked;
    if (stage === 'promotion') {
      routing.execution!.planning!.mode = 'assisted';
      service = new AgentAiService(registry, { verifyPromotion: () => blocked });
    }
    try {
      expect(await service.execute(request)).toMatchObject({ outcome: 'timed_out', phase: 'preflight', effective_output: null, attempts: 0 });
      expect(invoke).not.toHaveBeenCalled();
    } finally { release(); }
  });

  it('can recover an early transport timeout while the absolute deadline still permits validation', async () => {
    invoke.mockRejectedValue(Object.assign(new Error('transport timeout'), { name: 'TimeoutError' }));
    expect(await service.execute(request)).toMatchObject({ outcome: 'timed_out', selected_source: 'deterministic', effective_output: { summary: 'baseline' } });
  });

  it('changes context identity when the prompt changes with the same sources', async () => {
    const first = await service.execute(request);
    request.task_prompt = 'A different input for the same files.';
    const second = await service.execute(request);
    expect(first!.context_snapshot_id).not.toBe(second!.context_snapshot_id);
  });

  it('changes promotion identity when the endpoint changes under the same backend name', async () => {
    routing.execution!.planning!.mode = 'assisted';
    const identities: string[] = [];
    service = new AgentAiService(registry, { verifyPromotion: identity => {
      identities.push(identity.backend_fingerprint);
      return true;
    } });
    await service.execute(request);
    routing.backends!.pilot.base_url = 'https://different.example.invalid';
    await service.execute(request);
    expect(identities[0]).not.toBe(identities.at(-1));
  });

  it('does not copy raw upstream payloads into metadata and normalizes invalid usage', async () => {
    invoke.mockResolvedValue({
      backend_name: 'pilot', mode: 'openai_compatible', status: 'executed', task_prompt: 'secret prompt',
      response_payload: { api_key: 'secret-key' }, request_payload: { Authorization: 'secret-header' },
      structured_output: candidate, usage: { input_tokens: -2, output_tokens: 2.5 }, notes: ['secret-note'],
    });
    const result = await service.execute(request);
    expect(result!.usage).toEqual({ input_tokens: null, output_tokens: null });
    const { candidate_output: _candidate, effective_output: _effective, ...metadata } = result!;
    expect(AiInvocationMetadataSchema.safeParse(metadata).success).toBe(true);
    expect(JSON.stringify(metadata)).not.toContain('secret');
  });
});
