import { ConsumerReportStore, ConsumerReportIdentitySchema, type ConsumerReportIdentity } from './ConsumerReportStore.js';
import { capturePlanningConsumerInput } from './PlanningConsumerInput.js';
import { assertPlanningInputsCurrent } from './PlanningInputGuard.js';
import { assertConsumerReportPlan } from './ConsumerPlan.js';
import { PlanningProgressCoordinator, PlanningProgressSelectionSchema, type PlanningProgressRequest } from './PlanningProgressCoordinator.js';
import type { ScopedConsumerReport } from './ConsumerReportProvenance.js';

export interface ConsumerReportPublicationRequest {
  selection: PlanningProgressRequest['selection'];
  identity: ConsumerReportIdentity;
  output: unknown;
  signal?: AbortSignal;
}

/** Publish only an already executed, successful producer under the current Planning selection. */
export async function publishConsumerReport(coordinator: PlanningProgressCoordinator, request: ConsumerReportPublicationRequest) {
  const selection = PlanningProgressSelectionSchema.parse(request.selection);
  const identity = ConsumerReportIdentitySchema.parse(request.identity);
  const output = structuredClone(request.output) as Parameters<typeof assertConsumerReportPlan>[1];
  const signal = request.signal;
  if (identity.ticket_key !== selection.ticket_key || identity.change_name !== selection.change_name) {
    throw new Error('consumer_report_scope_mismatch');
  }
  const captured = await capturePlanningConsumerInput(coordinator, { agent: identity.producer_agent, selection, signal });
  const { input } = captured.prepared;
  assertConsumerReportPlan(input.execution_plan_v2, output, input.consumer_scope, identity.producer_agent);
  const cycle = output.report_provenance!.cycle_id;
  // Required reports must belong to the producer's cycle, just as when invoking the consumer.
  for (const [key, agent] of [['implementation_report', 'implementation_agent'], ['critic_report', 'critic_agent'],
    ['validation_report', 'validation_agent']] as const) {
    if (key in input) assertConsumerReportPlan(input.execution_plan_v2,
      (input as unknown as Record<string, ScopedConsumerReport>)[key] as Parameters<typeof assertConsumerReportPlan>[1],
      input.consumer_scope, agent, cycle);
  }
  const guard = () => assertPlanningInputsCurrent(captured.snapshots, captured.missing, signal);
  guard();
  return new ConsumerReportStore(captured.snapshots[0].root).publish(identity, output, { signal, beforePublish: guard });
}
