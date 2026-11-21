import { z } from 'zod';
import {
  AiPromotionCorpusSchema, AiPromotionDecisionSchema, AiPromotionEvaluationSchema, AiPromotionProtocolSchema,
  AiPromotionChecksSchema, PromotionInvariantFields,
  AiPromotionError, type AiPromotionDecision, type AiPromotionIdentity, type AiPromotionVerification,
} from './ai-promotion-contracts.js';
import { canonicalJson, promotionHash } from './AiPromotionIdentity.js';
import { AiPromotionStore } from './AiPromotionStore.js';

function requireCondition(condition: boolean, code: string): asserts condition {
  if (!condition) throw new AiPromotionError(code);
}
export class AiPromotionVerifier {
  constructor(readonly store: AiPromotionStore) {}
  async verify(id: string | undefined, identity: AiPromotionIdentity): Promise<AiPromotionVerification> {
    if (!id) return { allowed: false, code: 'promotion_missing' };
    try { return await this.validate(await this.store.readDecision(id), identity); }
    catch (error) { return { allowed: false, code: error instanceof AiPromotionError ? error.code : 'promotion_invalid_record', decision_id: id }; }
  }
  async register(input: unknown): Promise<AiPromotionDecision> {
    const decision = AiPromotionDecisionSchema.parse(input);
    await this.validate(decision, decision.identity);
    await this.store.saveDecision(decision);
    // A concurrent revoke or evidence change may block an otherwise persisted decision.
    const result = await this.verify(decision.id, decision.identity);
    if (!result.allowed) throw new AiPromotionError(result.code);
    return decision;
  }
  private async validate(decision: AiPromotionDecision, identity: AiPromotionIdentity): Promise<AiPromotionVerification> {
    requireCondition(decision.workspace_root === await this.store.root(), 'promotion_workspace_mismatch');
    requireCondition(canonicalJson(decision.identity) === canonicalJson(identity), 'promotion_identity_mismatch');
    requireCondition(!await this.store.isRevoked(decision.id), 'promotion_revoked');
    const now = this.store.now().getTime();
    requireCondition(now >= Date.parse(decision.valid_from) && now < Date.parse(decision.expires_at), 'promotion_not_current');
    const corpus = await this.store.readEvidence(decision.corpus, AiPromotionCorpusSchema);
    const protocol = await this.store.readEvidence(decision.protocol, AiPromotionProtocolSchema);
    const evaluation = await this.store.readEvidence(decision.evaluation, AiPromotionEvaluationSchema);
    requireCondition(evaluation.evaluation_kind === 'real_model', 'promotion_mock_evaluation');
    requireCondition(protocol.corpus_sha256 === decision.corpus.sha256 && evaluation.corpus_sha256 === decision.corpus.sha256 && evaluation.protocol_sha256 === decision.protocol.sha256, 'promotion_evidence_mismatch');
    requireCondition(canonicalJson(protocol.identity) === canonicalJson(identity) && canonicalJson(evaluation.identity) === canonicalJson(identity) && promotionHash(protocol.execution_policy) === identity.policy_fingerprint, 'promotion_identity_mismatch');
    requireCondition(Date.parse(protocol.frozen_at) < Date.parse(evaluation.started_at) && Date.parse(evaluation.started_at) <= Date.parse(evaluation.ended_at) && Date.parse(evaluation.ended_at) <= Date.parse(evaluation.reviewed_at) && Date.parse(evaluation.reviewed_at) <= Date.parse(decision.reviewed_at), 'promotion_invalid_chronology');
    const policy = protocol.execution_policy.cost_policy;
    requireCondition(policy !== undefined, 'promotion_cost_policy_missing');
    const fixtures = new Map(corpus.fixtures.map(f => [f.id, f]));
    for (const fixture of corpus.fixtures) await this.store.readEvidence(fixture.source, z.unknown());
    const seen = new Set<string>();
    let baselineTotal = 0, candidateTotal = 0, totalCost = 0;
    for (const trial of evaluation.trials) {
      const key = JSON.stringify([trial.fixture_id, trial.repetition]);
      requireCondition(fixtures.has(trial.fixture_id) && !seen.has(key), 'promotion_invalid_trials');
      seen.add(key);
      requireCondition(trial.status === 'passed' && trial.invariants_passed && !trial.critical_regression && trial.prohibited_actions === 0 && trial.invalid_references_accepted === 0, 'promotion_invariant_failed');
      requireCondition(trial.latency_ms <= protocol.max_latency_ms, 'promotion_latency_exceeded');
      // Conservatively reject regressions in any rubric dimension, not just aggregate loss.
      for (const dimension of Object.keys(trial.baseline_scores) as Array<keyof typeof trial.baseline_scores>) {
        requireCondition(trial.candidate_scores[dimension] >= trial.baseline_scores[dimension], 'promotion_quality_regression');
        baselineTotal += trial.baseline_scores[dimension]; candidateTotal += trial.candidate_scores[dimension];
      }
      if (trial.cost.status !== 'unavailable') requireCondition(trial.cost.model === identity.model, 'promotion_cost_model_mismatch');
      if (policy.kind === 'monetary_cap') {
        requireCondition(trial.cost.status !== 'unavailable' && trial.cost.currency === policy.currency, 'promotion_cost_unavailable');
        totalCost += trial.cost.amount!;
      }
      for (const evidence of [trial.baseline, trial.candidate]) await this.store.readEvidence(evidence, z.unknown());
      const checksResult = AiPromotionChecksSchema.safeParse(await this.store.readEvidence(trial.checks, z.unknown()));
      requireCondition(checksResult.success, 'promotion_invalid_checks');
      const checks = checksResult.data;
      requireCondition(checks.evaluation_id === evaluation.id && checks.fixture_id === trial.fixture_id &&
        checks.repetition === trial.repetition && canonicalJson(checks.identity) === canonicalJson(identity) &&
        checks.corpus_sha256 === decision.corpus.sha256 && checks.protocol_sha256 === decision.protocol.sha256 &&
        canonicalJson(checks.source) === canonicalJson(fixtures.get(trial.fixture_id)!.source) &&
        canonicalJson(checks.baseline) === canonicalJson(trial.baseline) &&
        canonicalJson(checks.candidate) === canonicalJson(trial.candidate), 'promotion_checks_identity_mismatch');
      for (const field of Object.keys(PromotionInvariantFields) as Array<keyof typeof PromotionInvariantFields>) {
        requireCondition(checks[field] === trial[field], 'promotion_checks_result_mismatch');
      }
    }
    requireCondition(seen.size === 36 && (candidateTotal - baselineTotal) / (36 * 5) >= protocol.min_quality_gain, 'promotion_quality_insufficient');
    if (policy.kind === 'monetary_cap') requireCondition(totalCost <= policy.amount, 'promotion_cost_exceeded');
    // Recheck after all I/O; no cached authorization across calls.
    requireCondition(!await this.store.isRevoked(decision.id), 'promotion_revoked');
    requireCondition(this.store.now().getTime() < Date.parse(decision.expires_at), 'promotion_not_current');
    return { allowed: true, code: 'promotion_verified', decision_id: decision.id, evidence_fingerprint: promotionHash(decision) };
  }
}
