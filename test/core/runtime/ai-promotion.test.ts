import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { promotionFixture } from '../../helpers/ai-promotion-fixture.js';
import { AiPromotionStore } from '../../../src/core/runtime/agent-backends/AiPromotionStore.js';
import { AiPromotionVerifier } from '../../../src/core/runtime/agent-backends/AiPromotionVerifier.js';
import { createAiPromotionIdentity } from '../../../src/core/runtime/agent-backends/AiPromotionIdentity.js';
import { AiPromotionDecisionSchema } from '../../../src/core/runtime/agent-backends/ai-promotion-contracts.js';

describe('Persistent AI promotions', () => {
  let root: string;
  let fixture: Awaited<ReturnType<typeof promotionFixture>>;
  let verifier: AiPromotionVerifier;
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'promotion space ')));
    fixture = await promotionFixture(root); verifier = new AiPromotionVerifier(fixture.store);
  });
  afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });
  it('registers and verifies immutable evidence without activating a mode', async () => {
    await verifier.register(fixture.decision);
    expect(await verifier.verify(fixture.decision.id, fixture.identity)).toMatchObject({ allowed: true, decision_id: 'decision-test', evidence_fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(fixture.execution.mode).toBe('shadow');
    await verifier.register(fixture.decision);
    expect(await fs.readdir(path.join(root, '.openspec/runtime/ai-governance/decisions'))).toEqual(['decision-test.json']);
  });
  it('fails closed for missing, malformed and non-promotion records', async () => {
    expect(await verifier.verify(undefined, fixture.identity)).toMatchObject({ allowed: false, code: 'promotion_missing' });
    expect(await verifier.verify('unknown', fixture.identity)).toMatchObject({ allowed: false });
    expect(AiPromotionDecisionSchema.safeParse({ approval_id: 'archive-approval', status: 'APPROVED' }).success).toBe(false);
    await fixture.store.saveDecision(fixture.decision);
    await fs.writeFile(path.join(root, '.openspec/runtime/ai-governance/decisions/decision-test.json'), '{');
    expect(await verifier.verify('decision-test', fixture.identity)).toMatchObject({ allowed: false, code: 'promotion_invalid_record' });
  });
  it.each(['model', 'backend_name', 'backend_fingerprint', 'prompt_version', 'input_schema_version', 'output_schema_version', 'policy_fingerprint'] as const)('rejects changed %s', async key => {
    await verifier.register(fixture.decision);
    expect(await verifier.verify('decision-test', { ...fixture.identity, [key]: 'different' })).toMatchObject({ allowed: false, code: 'promotion_identity_mismatch' });
  });
  it.each(['expired', 'future', 'revoked', 'workspace'] as const)('rejects %s decisions', async mode => {
    if (mode === 'expired') fixture.decision.expires_at = '2026-11-06T00:00:00Z';
    if (mode === 'future') fixture.decision.valid_from = '2090-01-01T00:00:00Z';
    if (mode === 'workspace') fixture.decision.workspace_root = path.join(root, 'other');
    if (mode === 'revoked') { await verifier.register(fixture.decision); await fixture.store.revoke('decision-test', 'Operator', 'Regression'); }
    await expect(verifier.register(fixture.decision)).rejects.toThrow(/promotion_/);
  });
  it.each(['mock', 'late_protocol', 'critical', 'invariant', 'latency', 'quality', 'duplicate', 'failed', 'reference', 'action'] as const)('rejects evaluation problem: %s', async problem => {
    const trial = fixture.evaluation.trials[0];
    if (problem === 'mock') fixture.evaluation.evaluation_kind = 'mock';
    if (problem === 'late_protocol') fixture.protocol.frozen_at = '2026-11-04T00:00:00Z';
    if (problem === 'critical') trial.critical_regression = true;
    if (problem === 'invariant') trial.invariants_passed = false;
    if (problem === 'latency') trial.latency_ms = 6000;
    if (problem === 'quality') trial.candidate_scores.coverage = 0;
    if (problem === 'duplicate') fixture.evaluation.trials[1].repetition = 1;
    if (problem === 'failed') trial.status = 'failed';
    if (problem === 'reference') trial.invalid_references_accepted = 1;
    if (problem === 'action') trial.prohibited_actions = 1;
    await fixture.save();
    await expect(verifier.register(fixture.decision)).rejects.toThrow(/promotion_/);
  });
  it('requires all rubric gain and explicitly fixed thresholds', async () => {
    fixture.protocol.min_quality_gain = 0;
    await fixture.save(); await expect(verifier.register(fixture.decision)).rejects.toThrow();
    fixture.protocol.min_quality_gain = 1.5;
    await fixture.save(); await expect(verifier.register(fixture.decision)).rejects.toThrow('promotion_quality_insufficient');
  });
  it('requires measurable matching cost for a monetary cap', async () => {
    const capped = await promotionFixture(root, { execution: { mode: 'shadow', cost_policy: { kind: 'monetary_cap', amount: 1, currency: 'USD' } } });
    await expect(verifier.register(capped.decision)).rejects.toThrow('promotion_cost_unavailable');
    const measured = { status: 'measured', amount: 0.01, currency: 'USD', model: capped.identity.model,
      tariff_source: 'synthetic-test', tariff_date: '2026-11-01', method: 'test usage', input_tokens: 1,
      output_tokens: 1, margin_ratio: 0 };
    for (const trial of capped.evaluation.trials) Object.assign(trial, { cost: { ...measured } });
    Object.assign(capped.evaluation.trials[0].cost, { model: 'different' });
    await capped.save(); await expect(verifier.register(capped.decision)).rejects.toThrow('promotion_cost_model_mismatch');
    Object.assign(capped.evaluation.trials[0].cost, { model: capped.identity.model, amount: 2 });
    await capped.save(); await expect(verifier.register(capped.decision)).rejects.toThrow('promotion_cost_exceeded');
    Object.assign(capped.evaluation.trials[0].cost, { amount: 0.01 });
    await capped.save(); await verifier.register(capped.decision);
    expect(await verifier.verify(capped.decision.id, capped.identity)).toMatchObject({ allowed: true });
  });
  it.each(['corpus.json', 'protocol.json', 'evaluation.json', 'source.json', 'candidate.json', 'checks-0.json'])('detects modified %s after registration', async ref => {
    await verifier.register(fixture.decision);
    await fs.appendFile(path.join(root, ref), ' ');
    expect(await verifier.verify('decision-test', fixture.identity)).toMatchObject({ allowed: false, code: 'promotion_evidence_changed' });
  });
  it('retains revoked decision and rejects malformed revocation markers', async () => {
    await verifier.register(fixture.decision);
    await fixture.store.revoke('decision-test', 'Operator', 'Regression');
    expect(await fixture.store.readDecision('decision-test')).toEqual(fixture.decision);
    await fs.writeFile(path.join(root, '.openspec/runtime/ai-governance/revocations/decision-test.json'), '{');
    expect(await verifier.verify('decision-test', fixture.identity)).toMatchObject({ allowed: false, code: 'promotion_revoked' });
  });
  it('rejects conflicting concurrent writes without overwriting or leaving temporary files', async () => {
    const results = await Promise.allSettled([fixture.store.saveDecision(fixture.decision), fixture.store.saveDecision({ ...fixture.decision, reason: 'Other review' })]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(await fs.readdir(path.join(root, '.openspec/runtime/ai-governance/decisions'))).toEqual(['decision-test.json']);
  });
  it('rejects credentials instead of altering evidence hashes', async () => {
    const store = new AiPromotionStore(root, { secrets: ['private-token-123'] });
    await expect(store.saveDecision({ ...fixture.decision, reason: 'Contains private-token-123' })).rejects.toThrow('promotion_sensitive_data');
    await fs.writeFile(path.join(root, 'secret.json'), JSON.stringify({ api_key: 'private' }));
    await expect(store.describeEvidence('secret.json')).rejects.toThrow('promotion_sensitive_data');
  });
  it('rejects traversal, oversized evidence and external symlinks', async () => {
    await expect(fixture.store.readDecision('../outside')).rejects.toThrow();
    await expect(fixture.store.describeEvidence('../outside.json')).rejects.toThrow();
    await fs.writeFile(path.join(root, 'large.json'), ' '.repeat(4_194_305));
    await expect(fixture.store.describeEvidence('large.json')).rejects.toThrow('promotion_invalid_file');
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'promotion outside '));
    try {
      await fs.symlink(outside, path.join(root, '.openspec'), process.platform === 'win32' ? 'junction' : 'dir');
      await expect(fixture.store.saveDecision(fixture.decision)).rejects.toThrow('symlink_outside_workspace');
      expect(await fs.readdir(outside)).toEqual([]);
    } finally { await fs.rm(outside, { recursive: true, force: true }); }
  });
  it('canonicalizes effective defaults, mode and reference while detecting meaningful changes', () => {
    const make = (execution = fixture.execution, config = fixture.backend.config) => createAiPromotionIdentity({ agent_name: 'planning_agent', backend: { ...fixture.backend, config }, execution, prompt_version: 'prompt-v1', input_schema_version: 'input-v1', output_schema_version: 'output-v1' });
    expect(make({ ...fixture.execution, mode: 'assisted', promotion_id: 'new-reference', timeout_ms: 60000, max_attempts: 1, max_context_bytes: 65536, on_error: 'escalate' })).toEqual(fixture.identity);
    expect(make(fixture.execution, { ...fixture.backend.config, base_url: 'https://model.invalid/', request_path: '/v1/chat/completions' })).toEqual(fixture.identity);
    expect(make(fixture.execution, { ...fixture.backend.config, api_key: 'rotated-secret' })).toEqual(make(fixture.execution, { ...fixture.backend.config, api_key: 'original-secret' }));
    expect(make({ ...fixture.execution, timeout_ms: 500 })).not.toEqual(fixture.identity);
    expect(make(fixture.execution, { ...fixture.backend.config, headers: { 'X-Tenant': 'new' } })).not.toEqual(fixture.identity);
    expect(() => make(fixture.execution, { ...fixture.backend.config, base_url: 'https://user:secret@model.invalid' })).toThrow();
  });
  it.each(['status', 'invariants_passed', 'critical_regression', 'prohibited_actions', 'invalid_references_accepted'] as const)('rejects a checks report contradicting the approved summary: %s', async field => {
    const report = fixture.checksReports[0];
    if (field === 'status') report.status = 'failed';
    if (field === 'invariants_passed') report.invariants_passed = false;
    if (field === 'critical_regression') report.critical_regression = true;
    if (field === 'prohibited_actions') report.prohibited_actions = 1;
    if (field === 'invalid_references_accepted') report.invalid_references_accepted = 1;
    await fixture.save();
    const verifier = new AiPromotionVerifier(fixture.store);
    await expect(verifier.register(fixture.decision)).rejects.toThrow('promotion_checks_result_mismatch');
    await expect(fixture.store.readDecision(fixture.decision.id)).rejects.toThrow();
    await fixture.store.saveDecision(fixture.decision);
    expect(await verifier.verify(fixture.decision.id, fixture.identity)).toMatchObject({ allowed: false, code: 'promotion_checks_result_mismatch' });
  });
  it.each(['evaluation_id', 'fixture_id', 'repetition', 'identity', 'source', 'baseline', 'candidate'] as const)('rejects checks bound to another %s', async field => {
    const report = fixture.checksReports[0];
    if (field === 'evaluation_id' || field === 'fixture_id') report[field] = 'another';
    else if (field === 'repetition') report.repetition = 2;
    else if (field === 'identity') report.identity = { ...report.identity, model: 'another' };
    else report[field] = await fixture.write('other.json', { different: true });
    await fixture.save();
    await expect(verifier.register(fixture.decision)).rejects.toThrow('promotion_checks_identity_mismatch');
  });
  it.each(['schema', 'version', 'protocol', 'corpus', 'reused_trial'] as const)('rejects invalid or stale check evidence: %s', async fault => {
    const report = { ...fixture.checksReports[0] };
    let value: unknown = report;
    if (fault === 'schema') value = { passed: false, invariants_passed: false, prohibited_actions: 1 };
    if (fault === 'version') report.schema_version = 'unknown';
    if (fault === 'protocol') report.protocol_sha256 = '0'.repeat(64);
    if (fault === 'corpus') report.corpus_sha256 = '0'.repeat(64);
    if (fault === 'reused_trial') value = fixture.checksReports[1];
    fixture.evaluation.trials[0].checks = await fixture.write('invalid-checks.json', value);
    fixture.decision.evaluation = await fixture.write('evaluation.json', fixture.evaluation);
    await expect(verifier.register(fixture.decision)).rejects.toThrow(fault === 'schema' || fault === 'version' ? 'promotion_invalid_checks' : 'promotion_checks_identity_mismatch');
  });
  it('does not silently authorize decisions using the previous header fingerprint algorithm', async () => {
    expect(AiPromotionDecisionSchema.safeParse({ ...fixture.decision, identity: { ...fixture.identity, fingerprint_version: '1' } }).success).toBe(false);
  });
});
