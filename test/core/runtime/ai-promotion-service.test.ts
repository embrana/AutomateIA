import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { z } from 'zod';
import { promotionFixture } from '../../helpers/ai-promotion-fixture.js';
import { AiPromotionVerifier } from '../../../src/core/runtime/agent-backends/AiPromotionVerifier.js';
import { AgentAiService } from '../../../src/core/runtime/agent-backends/AgentAiService.js';
import { AgentBackendRegistry } from '../../../src/core/runtime/agent-backends/BackendRegistry.js';

describe('Persistent promotion gate in the shared service', () => {
  let root: string;
  let fixture: Awaited<ReturnType<typeof promotionFixture>>;
  let service: AgentAiService;
  let invoke: ReturnType<typeof vi.fn>;
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'promotion service ')));
    fixture = await promotionFixture(root, { execution: { mode: 'assisted', promotion_id: 'decision-test', cost_policy: { kind: 'allow_unmeasured', reason: 'Test only' } } });
    await new AiPromotionVerifier(fixture.store).register(fixture.decision);
    invoke = vi.fn(async () => ({ backend_name: 'pilot', mode: 'openai_compatible' as const, status: 'executed' as const, task_prompt: '', structured_output: { text: 'candidate' }, notes: [] }));
    service = new AgentAiService(new AgentBackendRegistry(() => ({ agents: {
      execution: { planning: fixture.execution }, routing: { planning: 'pilot' }, backends: { pilot: fixture.backend.config },
    } }), { openai_compatible: { mode: 'openai_compatible', invoke } }));
  });
  afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); });
  function request() { return { agent_name: 'planning_agent' as const, run_id: 'run-1', workspace_root: root,
    input_refs: [], task_prompt: 'A test request', prompt_version: 'prompt-v1', input_schema_version: 'input-v1',
    contract: { version: 'output-v1', schema: z.strictObject({ text: z.string() }), evidence: () => [], targets: () => [] },
    baseline: () => ({ text: 'baseline' }),
  }; }
  it('uses a stored decision by default and records the authorization evidence', async () => {
    expect(await service.execute(request())).toMatchObject({ outcome: 'executed_valid', selected_source: 'ai',
      promotion: { verified: true, decision_id: 'decision-test', evidence_fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) } });
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it('blocks before invocation if a decision has been revoked', async () => {
    await fixture.store.revoke('decision-test', 'Operator', 'Regression');
    expect(await service.execute(request())).toMatchObject({ outcome: 'rejected', effective_output: null, attempts: 0, promotion: { verified: false } });
    expect(invoke).not.toHaveBeenCalled();
  });
  it('denies a persisted decision with contradictory check evidence before invoking', async () => {
    fixture.execution.promotion_id = 'contradictory-checks';
    fixture.decision.id = 'contradictory-checks';
    fixture.checksReports[0].status = 'failed';
    await fixture.save();
    await fixture.store.saveDecision(fixture.decision);
    expect(await service.execute(request())).toMatchObject({ outcome: 'rejected', effective_output: null,
      selected_source: null, attempts: 0, promotion: { verified: false } });
    expect(invoke).not.toHaveBeenCalled();
  });
  it('preserves an explicitly authorized fallback after a provider failure', async () => {
    fixture = await promotionFixture(root, { execution: { mode: 'assisted', promotion_id: 'fallback-valid',
      on_error: 'deterministic_fallback', cost_policy: { kind: 'allow_unmeasured', reason: 'Test only' } } });
    fixture.decision.id = 'fallback-valid';
    await new AiPromotionVerifier(fixture.store).register(fixture.decision);
    invoke.mockRejectedValue(new Error('Provider failed'));
    expect(await service.execute(request())).toMatchObject({ outcome: 'failed', selected_source: 'deterministic_fallback',
      effective_output: { text: 'baseline' }, promotion: { verified: true, decision_id: 'fallback-valid' } });
  });
  it('rechecks after domain preflight and does not call the model after revocation', async () => {
    expect(await service.execute({ ...request(), preflight: () => fixture.store.revoke('decision-test', 'Operator', 'Changed during preflight') }))
      .toMatchObject({ outcome: 'rejected', effective_output: null, attempts: 0 });
    expect(invoke).not.toHaveBeenCalled();
  });
  it.each(['revoke', 'change_evidence', 'change_decision', 'error_after_revoke'] as const)('refuses output and fallback after %s during invocation', async event => {
    // Re-register with fallback policy so the test verifies that revocation overrides recovery.
    fixture = await promotionFixture(root, { execution: { mode: 'assisted', promotion_id: 'fallback-decision', on_error: 'deterministic_fallback', cost_policy: { kind: 'allow_unmeasured', reason: 'Test only' } } });
    fixture.decision.id = 'fallback-decision';
    await new AiPromotionVerifier(fixture.store).register(fixture.decision);
    invoke.mockImplementation(async () => {
      if (event === 'change_evidence') await fs.appendFile(path.join(root, 'candidate.json'), ' ');
      else if (event === 'change_decision') {
        await fs.writeFile(path.join(root, '.openspec/runtime/ai-governance/decisions/fallback-decision.json'), JSON.stringify({ ...fixture.decision, reason: 'Replaced review' }));
      } else await fixture.store.revoke('fallback-decision', 'Operator', 'Revoked during request');
      if (event === 'error_after_revoke') throw new Error('Provider failed');
      return { backend_name: 'pilot', mode: 'openai_compatible', status: 'executed', task_prompt: '', structured_output: { text: 'candidate' }, notes: [] };
    });
    expect(await service.execute(request())).toMatchObject({ outcome: 'rejected', effective_output: null, candidate_output: null, selected_source: null, attempts: 1, promotion: { verified: false } });
  });
  it('bounds a stalled persistent verifier by the same deadline', async () => {
    fixture.execution.timeout_ms = 40;
    vi.spyOn(AiPromotionVerifier.prototype, 'verify').mockImplementation(() => new Promise(() => {}));
    expect(await service.execute(request())).toMatchObject({ outcome: 'timed_out', effective_output: null, attempts: 0 });
    expect(invoke).not.toHaveBeenCalled();
  });
  it('cancels persistent verification without invoking or selecting fallback', async () => {
    const controller = new AbortController();
    vi.spyOn(AiPromotionVerifier.prototype, 'verify').mockImplementation(() => { controller.abort(); return new Promise(() => {}); });
    expect(await service.execute({ ...request(), signal: controller.signal })).toMatchObject({ outcome: 'cancelled', effective_output: null, attempts: 0 });
    expect(invoke).not.toHaveBeenCalled();
  });
  it('never overrides host consumer readiness', async () => {
    expect(await service.execute({ ...request(), allowed_modes: ['deterministic', 'shadow'] })).toMatchObject({ outcome: 'rejected', diagnostics: ['mode_not_ready'] });
    expect(invoke).not.toHaveBeenCalled();
  });
  it.each(['missing', 'unknown', 'revoked', 'valid'] as const)('rejects assisted without a backend even with %s promotion and fallback', async state => {
    if (state === 'revoked') await fixture.store.revoke('decision-test', 'Operator', 'Regression');
    const verify = vi.fn(() => true);
    const baseline = vi.fn(() => ({ text: 'baseline' }));
    const noBackend = new AgentAiService(new AgentBackendRegistry(() => ({ agents: { execution: { planning: {
      mode: 'assisted', on_error: 'deterministic_fallback',
      promotion_id: state === 'missing' ? undefined : state === 'unknown' ? 'unknown' : 'decision-test',
    } } } })), { verifyPromotion: verify });
    expect(await noBackend.execute({ ...request(), baseline })).toMatchObject({ outcome: 'rejected',
      effective_output: null, selected_source: null, attempts: 0, promotion: { verified: false } });
    expect(baseline).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });
  it.each(['failure', 'unexpected_execution'] as const)('manual %s cannot select assisted output without authorization', async event => {
    const manual = new AgentAiService(new AgentBackendRegistry(() => ({ agents: {
      execution: { planning: { mode: 'assisted', on_error: 'deterministic_fallback' } },
      routing: { planning: 'manual' }, backends: { manual: { mode: 'manual' } },
    } }), { manual: { mode: 'manual', invoke: async () => {
      if (event === 'failure') throw new Error('Preparation failed');
      return { backend_name: 'manual', mode: 'manual', status: 'executed', task_prompt: '', structured_output: { text: 'candidate' }, notes: [] };
    } } }));
    expect(await manual.execute(request())).toMatchObject({ outcome: 'rejected', selected_source: null,
      candidate_output: null, effective_output: null, promotion: { verified: false } });
  });
});
