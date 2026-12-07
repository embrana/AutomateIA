import { ConsumerReportStore } from './ConsumerReportStore.js';
import { promises as fs } from 'node:fs';
import type { ImplementationAgentInput, ImplementationAgentOutput } from '../../../agents/implementation/ImplementationAgent.js';
import type { CriticAgentInput, CriticAgentOutput } from '../../../agents/critic/CriticAgent.js';
import type { ValidationAgentInput, ValidationAgentOutput } from '../../../agents/validation/ValidationAgent.js';
import type { DeliveryAgentInput } from '../../../agents/delivery/DeliveryAgent.js';
import { ArtifactManager } from '../artifacts/ArtifactManager.js';
import { RuntimeStore } from '../../../storage/fs/RuntimeStore.js';
import { captureAiContext, assertAiContextCurrent, resolveAiPath } from '../agent-backends/AiContext.js';
import { prepareConsumerPlan, assertConsumerReportPlan, ConsumerPlanVerificationSchema } from './ConsumerPlan.js';
import { ConsumerAgentSchema, ConsumerReportScopeSchema, classifyConsumerFeedback, type ConsumerReportProvenance, type ConsumerAgent } from './ConsumerReportProvenance.js';
import { assertPlanningInputsCurrent } from './PlanningInputGuard.js';
import { PlanningProgressCoordinator, PlanningProgressSelectionSchema, type PlanningProgressRequest } from './PlanningProgressCoordinator.js';

export interface PlanningConsumerInputs {
  implementation_agent: ImplementationAgentInput;
  critic_agent: CriticAgentInput;
  validation_agent: ValidationAgentInput;
  delivery_agent: DeliveryAgentInput;
}
export type PlanningConsumerAgent = keyof PlanningConsumerInputs;
export interface PlanningConsumerRequest<A extends PlanningConsumerAgent = PlanningConsumerAgent> {
  agent: A;
  selection: PlanningProgressRequest['selection'];
  signal?: AbortSignal;
}

export interface ExcludedConsumerFeedback {
  ref: string;
  producer_run_id: string;
  reason: 'different_planning_run' | 'different_session';
}

/** Prepare only. The returned input is a captured value, not a durable authorization or execution receipt. */
export async function capturePlanningConsumerInput<A extends PlanningConsumerAgent>(
  coordinator: PlanningProgressCoordinator, request: PlanningConsumerRequest<A>,
) {
  const agent = ConsumerAgentSchema.parse(request.agent);
  const selection = PlanningProgressSelectionSchema.parse(request.selection);
  const signal = request.signal;
  const checkCancelled = () => { if (signal?.aborted) throw new Error('planning_progress_cancelled'); };
  const selected = await coordinator.select(selection, signal);
  const { workspaceRoot, legacy, plan, normalized } = selected;
  const artifacts = new ArtifactManager(new RuntimeStore(), workspaceRoot);
  const { ticket_key: ticket, change_name: change } = selection;
  const refs = {
    implementation: artifacts.getImplementationRef(ticket, change),
    critic: artifacts.getCriticRef(ticket, change),
    validation: artifacts.getValidationRef(ticket, change),
  };
  const required = agent === 'implementation_agent' ? [] : agent === 'critic_agent' ? [refs.implementation]
    : agent === 'validation_agent' ? [refs.implementation, refs.critic] : Object.values(refs);
  const missing: string[] = [];
  const included = [...required];
  const exists = async (ref: string) => {
    const filename = await resolveAiPath(workspaceRoot, ref);
    try { await fs.lstat(filename); return true; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; }
  };
  if (agent === 'implementation_agent') {
    for (const ref of [refs.critic, refs.validation]) (await exists(ref) ? included : missing).push(ref);
  }
  // Include the local active session in the final non-yielding consistency check.
  const snapshot = await captureAiContext(workspaceRoot, ['.openspec/session.json', ...included], 4 * 1024 * 1024, checkCancelled);
  const activeSession = JSON.parse(snapshot.entries.find(entry => entry.path === '.openspec/session.json')!.content);
  const scope = ConsumerReportScopeSchema.parse({ schema_version: '1', workspace_root: workspaceRoot,
    ticket_key: ticket, change_name: change, planning_run_id: selection.planning_run_id, session_id: activeSession.session_id });
  const excluded: ExcludedConsumerFeedback[] = [];
  const used: Array<{ ref: string; sha256: string; provenance: ConsumerReportProvenance }> = [];
  const report = <T extends { plan_verification?: ImplementationAgentOutput['plan_verification']; report_provenance?: ConsumerReportProvenance }>(
    ref: string, producer: ConsumerAgent, optional = false,
  ): T | undefined => {
    const entry = snapshot.entries.find(item => item.path === ref);
    if (!entry) return undefined;
    const value = JSON.parse(entry.content) as T;
    // Never silently upgrade an unbound report or hide invalid metadata as obsolete feedback.
    if (optional && value?.report_provenance !== undefined) {
      ConsumerPlanVerificationSchema.parse(value.plan_verification);
      const disposition = classifyConsumerFeedback(scope, value, producer);
      if (disposition !== 'current') {
        excluded.push({ ref, producer_run_id: value.report_provenance.producer_run_id, reason: disposition });
        return undefined;
      }
    }
    assertConsumerReportPlan(plan, value, scope, producer);
    used.push({ ref, sha256: entry.sha256, provenance: value.report_provenance! });
    return value;
  };
  const implementation = report<ImplementationAgentOutput>(refs.implementation, 'implementation_agent');
  const critic = report<CriticAgentOutput>(refs.critic, 'critic_agent', agent === 'implementation_agent');
  const validation = report<ValidationAgentOutput>(refs.validation, 'validation_agent', agent === 'implementation_agent');
  const bound = await new ConsumerReportStore(workspaceRoot).captureBindings(used, signal);
  const base = { normalized_context: normalized, execution_plan: legacy, execution_plan_v2: plan, consumer_scope: scope };
  const input = agent === 'implementation_agent'
    ? { ...base, previous_critic_report: critic, previous_validation_report: validation }
    : agent === 'critic_agent' ? { ...base, implementation_report: implementation! }
      : agent === 'validation_agent' ? { ...base, implementation_report: implementation!, critic_report: critic! }
        : { ...base, implementation_report: implementation!, critic_report: critic!, validation_report: validation! };
  await selected.assertCurrent();
  await assertAiContextCurrent(snapshot, checkCancelled);
  for (const ref of missing) if (await exists(ref)) throw new Error('planning_consumer_reports_changed');
  const result = { agent: agent as A, selection, input: prepareConsumerPlan(input) as PlanningConsumerInputs[A], excluded_feedback: excluded, report_bindings: bound.bindings };
  await selected.assertCurrent();
  assertPlanningInputsCurrent([selected.snapshot, snapshot, bound.snapshot], missing, signal);
  return { prepared: result, snapshots: [selected.snapshot, snapshot, bound.snapshot], missing };
}

/** Public preparation exposes captured values, not the internal guards. */
export async function preparePlanningConsumerInput<A extends PlanningConsumerAgent>(
  coordinator: PlanningProgressCoordinator, request: PlanningConsumerRequest<A>,
) {
  return (await capturePlanningConsumerInput(coordinator, request)).prepared;
}
