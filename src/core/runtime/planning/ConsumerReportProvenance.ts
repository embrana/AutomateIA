import path from 'node:path';
import { realpathSync } from 'node:fs';
import { z } from 'zod';
import type { AgentContext } from '../../../agents/base/Agent.js';
import type { ExecutionPlanV2 } from '../../../agents/planning/PlanningAiContract.js';
import { RuntimeIdentifierSchema as id } from './identifiers.js';
import { progressPlanHash } from './progress-contracts.js';

export const ConsumerAgentSchema = z.enum(['implementation_agent', 'critic_agent', 'validation_agent', 'delivery_agent']);
export type ConsumerAgent = z.infer<typeof ConsumerAgentSchema>;
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const ConsumerReportScopeSchema = z.strictObject({
  schema_version: z.literal('1'), workspace_root: z.string().refine(path.isAbsolute, 'absolute_workspace_required'),
  ticket_key: id, change_name: id, session_id: id, planning_run_id: id,
});
export type ConsumerReportScope = z.infer<typeof ConsumerReportScopeSchema>;
export const ConsumerReportProvenanceSchema = ConsumerReportScopeSchema.extend({
  producer_agent: ConsumerAgentSchema, producer_run_id: id, cycle_id: id,
  plan_id: id, revision: hash, plan_sha256: hash,
});
export type ConsumerReportProvenance = z.infer<typeof ConsumerReportProvenanceSchema>;
export interface ScopedConsumerReport {
  plan_verification?: { plan_id: string; revision: string; plan_sha256: string };
  report_provenance?: ConsumerReportProvenance;
}
const scopeKeys = ['workspace_root', 'ticket_key', 'change_name', 'session_id', 'planning_run_id'] as const;
const planKeys = ['plan_id', 'revision', 'plan_sha256'] as const;

/** Consistency metadata captured from host context; not a signature, live receipt or persisted-run attestation. */
export function createConsumerReportProvenance(
  input: { consumer_scope?: ConsumerReportScope; execution_plan_v2?: ExecutionPlanV2 }, context: AgentContext, agent: ConsumerAgent,
): ConsumerReportProvenance | undefined {
  if (!input.consumer_scope) return undefined;
  const scope = ConsumerReportScopeSchema.parse(input.consumer_scope);
  const plan = input.execution_plan_v2;
  const envelope = context.envelope;
  if (!plan || scope.workspace_root !== realpathSync(context.projectRoot) ||
      scope.workspace_root !== realpathSync(envelope.workspace_root) || envelope.agent_name !== agent ||
      scope.ticket_key !== envelope.ticket_key || scope.ticket_key !== context.ticket.key ||
      scope.change_name !== envelope.change_name || scope.change_name !== context.runtimeSnapshot.session.change_name ||
      scope.session_id !== envelope.session_id || scope.session_id !== context.runtimeSnapshot.session.session_id) {
    throw new Error('consumer_execution_scope_mismatch');
  }
  return ConsumerReportProvenanceSchema.parse({ ...scope, producer_agent: agent, producer_run_id: envelope.run_id,
    cycle_id: envelope.cycle_id, plan_id: plan.plan_id, revision: plan.revision, plan_sha256: progressPlanHash(plan) });
}

function checkedProvenance(report: ScopedConsumerReport, producer?: ConsumerAgent): ConsumerReportProvenance {
  const parsed = ConsumerReportProvenanceSchema.safeParse(report.report_provenance);
  if (!parsed.success || !producer || parsed.data.producer_agent !== producer ||
      !report.plan_verification || planKeys.some(key => parsed.data[key] !== report.plan_verification![key])) {
    throw new Error('consumer_report_scope_mismatch');
  }
  return parsed.data;
}

export function assertConsumerReportScope(
  scope: ConsumerReportScope | undefined, report: ScopedConsumerReport, producer?: ConsumerAgent, cycleId?: string,
): void {
  if (!scope) {
    if (report.report_provenance !== undefined) throw new Error('consumer_report_scope_mismatch');
    return;
  }
  const expected = ConsumerReportScopeSchema.parse(scope);
  const provenance = checkedProvenance(report, producer);
  if (scopeKeys.some(key => provenance[key] !== expected[key]) || (cycleId !== undefined && provenance.cycle_id !== cycleId)) {
    throw new Error('consumer_report_scope_mismatch');
  }
}

/** Only optional feedback can be excluded. Cross-workspace/ticket/change reports are errors, never fallback. */
export function classifyConsumerFeedback(
  scope: ConsumerReportScope, report: ScopedConsumerReport, producer: ConsumerAgent,
): 'current' | 'different_planning_run' | 'different_session' {
  const expected = ConsumerReportScopeSchema.parse(scope);
  const provenance = checkedProvenance(report, producer);
  if (['workspace_root', 'ticket_key', 'change_name'].some(key =>
    provenance[key as keyof ConsumerReportScope] !== expected[key as keyof ConsumerReportScope])) {
    throw new Error('consumer_report_scope_mismatch');
  }
  if (provenance.planning_run_id !== expected.planning_run_id) return 'different_planning_run';
  if (provenance.session_id !== expected.session_id) return 'different_session';
  return 'current';
}
