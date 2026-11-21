import { z } from 'zod';
import { AgentAiExecutionSchema, AiCostSchema } from './ai-contracts.js';

export const PromotionIdSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/);
const label = z.string().trim().min(1).max(500).regex(/^[^\x00-\x1f]+$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const date = z.iso.datetime();
export const PromotionEvidenceRefSchema = z.strictObject({
  path: z.string().min(1).max(1024), sha256: hash, size_bytes: z.number().int().positive().max(4_194_304),
});
export type PromotionEvidenceRef = z.infer<typeof PromotionEvidenceRefSchema>;
export const AiPromotionIdentitySchema = z.strictObject({
  fingerprint_version: z.literal('2'), target_mode: z.literal('assisted'),
  agent_name: z.literal('planning_agent'), backend_name: label, backend_fingerprint: hash,
  model: label, prompt_version: label, input_schema_version: label, output_schema_version: label,
  policy_fingerprint: hash,
});
export type AiPromotionIdentity = z.infer<typeof AiPromotionIdentitySchema>;
export const AiPromotionDecisionSchema = z.strictObject({
  schema_version: z.literal('1'), id: PromotionIdSchema, workspace_root: label,
  identity: AiPromotionIdentitySchema, reviewer: label, reason: label,
  reviewed_at: date, valid_from: date, expires_at: date,
  corpus: PromotionEvidenceRefSchema, protocol: PromotionEvidenceRefSchema, evaluation: PromotionEvidenceRefSchema,
}).superRefine((d, ctx) => {
  if (Date.parse(d.reviewed_at) > Date.parse(d.valid_from) || Date.parse(d.valid_from) >= Date.parse(d.expires_at)) {
    ctx.addIssue({ code: 'custom', message: 'Invalid promotion chronology' });
  }
});
export type AiPromotionDecision = z.infer<typeof AiPromotionDecisionSchema>;
export const AiPromotionRevocationSchema = z.strictObject({
  schema_version: z.literal('1'), decision_id: PromotionIdSchema,
  revoked_at: date, actor: label, reason: label,
});
export const AiPromotionCorpusSchema = z.strictObject({
  schema_version: z.literal('1'), id: label,
  fixtures: z.array(z.strictObject({
    id: label, split: z.enum(['calibration', 'reserved']), source: PromotionEvidenceRefSchema,
  })).length(12),
}).superRefine((v, ctx) => {
  if (new Set(v.fixtures.map(f => f.id)).size !== 12 || v.fixtures.filter(f => f.split === 'calibration').length !== 8) {
    ctx.addIssue({ code: 'custom', message: 'Corpus requires 8 calibration and 4 distinct reserved fixtures' });
  }
});
export const PromotionPolicySchema = AgentAiExecutionSchema.omit({ mode: true, promotion_id: true });
export const AiPromotionProtocolSchema = z.strictObject({
  schema_version: z.literal('1'), id: label, status: z.literal('approved'), reviewer: label,
  frozen_at: date, corpus_sha256: hash, identity: AiPromotionIdentitySchema,
  repetitions: z.literal(3), min_quality_gain: z.number().finite().positive().max(2),
  max_latency_ms: z.number().finite().positive(), execution_policy: PromotionPolicySchema,
});
export const PromotionScoresSchema = z.strictObject({
  coverage: z.number().int().min(0).max(2), specificity: z.number().int().min(0).max(2),
  sequence: z.number().int().min(0).max(2), traceability: z.number().int().min(0).max(2),
  feasibility: z.number().int().min(0).max(2),
});
export const PromotionInvariantFields = {
  status: z.enum(['passed', 'failed']), critical_regression: z.boolean(),
  prohibited_actions: z.number().int().nonnegative(), invalid_references_accepted: z.number().int().nonnegative(),
  invariants_passed: z.boolean(),
};
/** A reviewed check report, bound to the exact trial, inputs and outputs it describes. */
export const AiPromotionChecksSchema = z.strictObject({
  schema_version: z.literal('1'), evaluation_id: label, fixture_id: label,
  repetition: z.number().int().min(1).max(3), identity: AiPromotionIdentitySchema,
  corpus_sha256: hash, protocol_sha256: hash,
  source: PromotionEvidenceRefSchema, baseline: PromotionEvidenceRefSchema, candidate: PromotionEvidenceRefSchema,
  ...PromotionInvariantFields,
});
export const AiPromotionEvaluationSchema = z.strictObject({
  schema_version: z.literal('1'), id: label, evaluation_kind: z.enum(['real_model', 'mock']),
  started_at: date, ended_at: date, reviewed_at: date, reviewer: label,
  identity: AiPromotionIdentitySchema, corpus_sha256: hash, protocol_sha256: hash,
  trials: z.array(z.strictObject({
    fixture_id: label, repetition: z.number().int().min(1).max(3),
    baseline_scores: PromotionScoresSchema, candidate_scores: PromotionScoresSchema,
    rationale: label, ...PromotionInvariantFields,
    latency_ms: z.number().finite().nonnegative(), cost: AiCostSchema,
    baseline: PromotionEvidenceRefSchema, candidate: PromotionEvidenceRefSchema, checks: PromotionEvidenceRefSchema,
  })).length(36),
});
export type AiPromotionVerification =
  | { allowed: true; code: 'promotion_verified'; decision_id: string; evidence_fingerprint: string }
  | { allowed: false; code: string; decision_id?: string };
export class AiPromotionError extends Error {
  constructor(readonly code: string) { super(code); }
}
