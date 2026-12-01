import { z } from 'zod';
import type { ExecutionPlan } from '../../../agents/planning/PlanningAgent.js';
import type { ExecutionPlanV2 } from '../../../agents/planning/PlanningAiContract.js';
import { parseProgressPlan, progressPlanHash } from './progress-contracts.js';
import { RuntimeIdentifierSchema } from './identifiers.js';

/** Transitional dual input: v1 carries existing operational hints; v2 carries explicit checks/identity. */
export interface ConsumerPlanInput {
  execution_plan: ExecutionPlan;
  execution_plan_v2?: ExecutionPlanV2;
}
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const ConsumerPlanVerificationSchema = z.strictObject({
  schema_version: z.literal('2'), plan_id: RuntimeIdentifierSchema, revision: hash, plan_sha256: hash,
  status: z.literal('unverified'),
});
export type ConsumerPlanVerification = z.infer<typeof ConsumerPlanVerificationSchema>;

/** Capture all caller-owned decision data before validation or asynchronous work. */
export function prepareConsumerPlan<T extends ConsumerPlanInput>(input: T): T {
  const captured = structuredClone(input);
  const legacy = captured.execution_plan;
  if (captured.execution_plan_v2 === undefined) return captured;
  const plan = parseProgressPlan(captured.execution_plan_v2);
  if (legacy.objective !== plan.objective || legacy.estimated_risk !== plan.estimated_risk ||
      legacy.rollback_strategy !== plan.rollback_strategy ||
      JSON.stringify(legacy.steps.map(({ id, title, owner }) => ({ id, title, owner }))) !==
      JSON.stringify(plan.steps.map(({ id, title, owner }) => ({ id, title, owner })))) {
    throw new Error('consumer_plan_baseline_mismatch');
  }
  return { ...captured, execution_plan_v2: plan };
}

export function consumerPlanVerification(plan?: ExecutionPlanV2): ConsumerPlanVerification | undefined {
  return plan ? { schema_version: '2', plan_id: plan.plan_id, revision: plan.revision,
    plan_sha256: progressPlanHash(plan), status: 'unverified' } : undefined;
}

/** Report metadata never establishes live evidence. Reject version mixing and stale plan identities. */
export function assertConsumerReportPlan(plan: ExecutionPlanV2 | undefined, report: { plan_verification?: ConsumerPlanVerification }): void {
  const expected = consumerPlanVerification(plan);
  if (!expected && report.plan_verification === undefined) return;
  const parsed = ConsumerPlanVerificationSchema.safeParse(report.plan_verification);
  if (!expected || !parsed.success || parsed.data.plan_id !== expected.plan_id ||
      parsed.data.revision !== expected.revision || parsed.data.plan_sha256 !== expected.plan_sha256) {
    throw new Error('consumer_report_plan_mismatch');
  }
}
