import { promises as fs } from 'node:fs';
import path from 'node:path';
import { AiPromotionStore } from '../../src/core/runtime/agent-backends/AiPromotionStore.js';
import { createAiPromotionIdentity, promotionPolicy } from '../../src/core/runtime/agent-backends/AiPromotionIdentity.js';
import type { AgentAiExecutionConfig } from '../../src/core/runtime/agent-backends/ai-contracts.js';
import type { ResolvedAgentBackend } from '../../src/core/runtime/agent-backends/types.js';
import type { AiPromotionDecision } from '../../src/core/runtime/agent-backends/ai-promotion-contracts.js';

/** Synthetic attestations for isolated tests only; never a real evaluation or promotion. */
export async function promotionFixture(root: string, options: {
  execution?: AgentAiExecutionConfig; backend?: ResolvedAgentBackend;
  prompt?: string; input?: string; output?: string;
} = {}) {
  const execution = options.execution ?? { mode: 'shadow', cost_policy: { kind: 'allow_unmeasured', reason: 'Test only' } };
  const backend = options.backend ?? { name: 'pilot', config: { mode: 'openai_compatible' as const, base_url: 'https://model.invalid', model: 'test-model' } };
  const identity = createAiPromotionIdentity({ agent_name: 'planning_agent', backend, execution,
    prompt_version: options.prompt ?? 'prompt-v1', input_schema_version: options.input ?? 'input-v1', output_schema_version: options.output ?? 'output-v1' });
  const store = new AiPromotionStore(root, { clock: () => new Date('2026-11-19T12:00:00Z') });
  const write = async (name: string, value: unknown) => {
    await fs.writeFile(path.join(root, name), JSON.stringify(value));
    return store.describeEvidence(name);
  };
  const source = await write('source.json', { synthetic_test: true });
  const baseline = await write('baseline.json', { synthetic_test: true, output: 'baseline' });
  const candidate = await write('candidate.json', { synthetic_test: true, output: 'candidate' });
  const corpus = { schema_version: '1', id: 'test-only-corpus', fixtures: Array.from({ length: 12 }, (_, i) => ({ id: 'F' + i, split: i < 8 ? 'calibration' : 'reserved', source })) };
  const protocol = { schema_version: '1', id: 'test-only-protocol', status: 'approved', reviewer: 'Test reviewer', frozen_at: '2026-11-01T00:00:00Z', corpus_sha256: '', identity,
    repetitions: 3, min_quality_gain: 0.5, max_latency_ms: 5000, execution_policy: promotionPolicy(execution) };
  const scores = (n: number) => ({ coverage: n, specificity: n, sequence: n, traceability: n, feasibility: n });
  const evaluation = { schema_version: '1', id: 'test-only-evaluation', evaluation_kind: 'real_model',
    started_at: '2026-11-02T00:00:00Z', ended_at: '2026-11-03T00:00:00Z', reviewed_at: '2026-11-04T00:00:00Z', reviewer: 'Test reviewer', identity,
    corpus_sha256: '', protocol_sha256: '', trials: corpus.fixtures.flatMap(fixture => [1, 2, 3].map(repetition => ({
      fixture_id: fixture.id, repetition, baseline_scores: scores(1), candidate_scores: scores(2), rationale: 'Synthetic acceptance fixture; not measured quality',
      status: 'passed', critical_regression: false, prohibited_actions: 0, invalid_references_accepted: 0, invariants_passed: true,
      latency_ms: 10, cost: { status: 'unavailable', amount: null, currency: null }, baseline, candidate, checks: source,
    }))) };
  const decision: AiPromotionDecision = {
    schema_version: '1', id: 'decision-test', workspace_root: await fs.realpath(root), identity, reviewer: 'Test reviewer', reason: 'Synthetic test only',
    reviewed_at: '2026-11-05T00:00:00Z', valid_from: '2026-11-05T00:00:00Z', expires_at: '2099-01-01T00:00:00Z',
    corpus: source, protocol: source, evaluation: source,
  };
  const checksReports = evaluation.trials.map(trial => ({
    schema_version: '1', evaluation_id: evaluation.id, fixture_id: trial.fixture_id, repetition: trial.repetition,
    identity, corpus_sha256: '', protocol_sha256: '', source, baseline: trial.baseline, candidate: trial.candidate,
    status: trial.status, critical_regression: trial.critical_regression, prohibited_actions: trial.prohibited_actions,
    invalid_references_accepted: trial.invalid_references_accepted, invariants_passed: trial.invariants_passed,
  }));
  const save = async () => {
    decision.corpus = await write('corpus.json', corpus);
    protocol.corpus_sha256 = decision.corpus.sha256;
    decision.protocol = await write('protocol.json', protocol);
    evaluation.corpus_sha256 = decision.corpus.sha256; evaluation.protocol_sha256 = decision.protocol.sha256;
    for (let i = 0; i < checksReports.length; i++) {
      checksReports[i].corpus_sha256 = decision.corpus.sha256;
      checksReports[i].protocol_sha256 = decision.protocol.sha256;
      evaluation.trials[i].checks = await write(`checks-${i}.json`, checksReports[i]);
    }
    decision.evaluation = await write('evaluation.json', evaluation);
    return decision;
  };
  await save();
  return { store, execution, backend, identity, corpus, protocol, evaluation, checksReports, decision, save, write };
}
