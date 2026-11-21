import { z } from 'zod';
import { ExecutionPlanV2Schema, validateExecutionPlanV2, type ExecutionPlanV2 } from '../../../agents/planning/PlanningAiContract.js';
import { sha256 } from '../agent-backends/AiContext.js';
import { RuntimeIdentifierSchema as id } from './identifiers.js';

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const ref = z.strictObject({ path: z.string().min(1), sha256: hash });
export const VerificationPolicySchema = z.strictObject({
  schema_version: z.literal('1'), policy_id: id, revision: hash,
  plan_id: id, plan_revision: hash, plan_sha256: hash,
  required_checks: z.array(z.strictObject({
    step_id: id, check_id: id, kind: z.enum(['artifact', 'test', 'manual']),
    producer: id, command_or_check_id: id,
  })).min(1),
}).superRefine((policy, ctx) => {
  if (new Set(policy.required_checks.map(check => check.check_id)).size !== policy.required_checks.length) {
    ctx.addIssue({ code: 'custom', message: 'duplicate_required_check' });
  }
});
export type VerificationPolicy = z.infer<typeof VerificationPolicySchema>;
export const VerificationScopeSchema = z.strictObject({
  plan_id: id, revision: hash, plan_sha256: hash, step_id: id, completion_check_id: id,
});
export const VerificationReportSchema = z.strictObject({
  schema_version: z.literal('1'), run_id: z.string().uuid(), workspace_snapshot_id: hash,
  // Older audit records remain readable but cannot establish bound policy provenance.
  policy_sha256: hash.nullable().default(null),
  scope: VerificationScopeSchema, producer: id, producer_type: z.enum(['command', 'structured_check']),
  command_or_check_id: id, started_at: z.iso.datetime(), finished_at: z.iso.datetime(),
  status: z.enum(['passed', 'failed', 'skipped']), exit_code: z.number().int().nullable(),
  log_refs: z.array(ref).min(1),
}).superRefine((report, ctx) => {
  if (Date.parse(report.finished_at) < Date.parse(report.started_at)) {
    ctx.addIssue({ code: 'custom', message: 'verification_chronology' });
  }
  if ((report.producer_type === 'command' && report.status === 'passed' && report.exit_code !== 0) ||
      (report.producer_type === 'structured_check' && report.exit_code !== null) ||
      (report.status === 'passed' && report.exit_code !== null && report.exit_code !== 0)) {
    ctx.addIssue({ code: 'custom', message: 'verification_exit_code' });
  }
});
export type VerificationReport = z.infer<typeof VerificationReportSchema>;
export type VerificationVerdict = 'passed' | 'failed' | 'skipped' | 'unverified';

export const PlanProgressSchema = z.strictObject({
  schema_version: z.literal('2'), plan_id: id, revision: hash, plan_sha256: hash,
  policy_sha256: hash.nullable().default(null),
  workspace_snapshot_id: hash, updated_at: z.iso.datetime(),
  supersedes: z.strictObject({ plan_id: id, revision: hash, plan_sha256: hash, workspace_snapshot_id: hash,
    policy_sha256: hash.nullable().default(null) }).nullable(),
  invalidated_step_ids: z.array(id),
  steps: z.array(z.strictObject({
    step_id: id, status: z.enum(['pending', 'in_progress', 'verified', 'blocked']),
    verification_run_ids: z.array(z.string().uuid()), evidence_refs: z.array(ref),
    reasons: z.array(id),
  })).min(1),
}).superRefine((progress, ctx) => {
  if (new Set(progress.steps.map(step => step.step_id)).size !== progress.steps.length) {
    ctx.addIssue({ code: 'custom', message: 'duplicate_progress_step' });
  }
  for (const step of progress.steps) {
    if (step.status === 'verified' && (!step.verification_run_ids.length || !step.evidence_refs.length || step.reasons.length)) {
      ctx.addIssue({ code: 'custom', message: 'verified_progress_requires_evidence' });
    }
  }
});
export type PlanProgress = z.infer<typeof PlanProgressSchema>;

/** Structural validation only; accepted criteria/task identity remains the upstream host's responsibility. */
export function parseProgressPlan(value: unknown): ExecutionPlanV2 {
  const plan = ExecutionPlanV2Schema.parse(value);
  validateExecutionPlanV2(plan, { plan_id: plan.plan_id, revision: plan.revision,
    criterion_refs: plan.criterion_refs, task_ids: [...new Set(plan.steps.flatMap(step => step.task_refs))] });
  return plan;
}
export function progressPlanHash(plan: ExecutionPlanV2): string {
  return sha256(JSON.stringify(ExecutionPlanV2Schema.parse(plan)));
}

/** Historical heuristic progress is readable but never promoted to verified. */
export function readLegacyPlanProgress(plan: { steps: Array<{ id: string }> }, historicalProgress: unknown) {
  return { schema_version: '1' as const, classification: 'legacy_unverified' as const,
    steps: plan.steps.map(step => ({ step_id: step.id, status: 'legacy_unverified' as const })),
    historical_progress: structuredClone(historicalProgress) };
}
