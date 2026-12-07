import { captureVerificationProfileFile, VerificationProfileSourceSchema, type VerificationProfileSource } from './VerificationProfileFile.js';
import { ConsumerAgentSchema, type ConsumerAgent } from './ConsumerReportProvenance.js';
import { capturePlanningConsumerInput } from './PlanningConsumerInput.js';
import { assertPlanningInputsCurrent } from './PlanningInputGuard.js';
import { preparePhaseVerification, type PlanningPhaseRequest } from './PhaseVerification.js';
import { PlanningProgressCoordinator, PlanningProgressSelectionSchema } from './PlanningProgressCoordinator.js';
import { parseProgressPlan } from './progress-contracts.js';
import { captureAiContext, sha256 } from '../agent-backends/AiContext.js';
import type { VerificationProducer } from '../validation/VerificationSession.js';

export const CONSUMER_VERIFICATION_PHASE = Object.freeze({
  implementation_agent: 'implementation', critic_agent: 'critic', validation_agent: 'validation', delivery_agent: 'delivery',
} as const);
const STRATEGY = 'dependency_closure_v1' as const;
export interface ConsumerVerificationRequest {
  agent: ConsumerAgent;
  selection: PlanningPhaseRequest['selection'];
  profile: VerificationProfileSource;
  tools: Readonly<Record<string, VerificationProducer>>;
  previousRecordId?: string;
  signal?: AbortSignal;
}

/** Replay complete target steps and their dependency closure in one fresh session. */
export function prepareConsumerPhaseVerification(request: PlanningPhaseRequest) {
  const compiled = preparePhaseVerification(request);
  const plan = parseProgressPlan(request.plan);
  const selected = new Set(compiled.checkIds);
  const ordered: string[] = []; const visited = new Set<string>();
  const steps = new Map(plan.steps.map(step => [step.id, step]));
  const visit = (id: string) => {
    if (visited.has(id)) return;
    const step = steps.get(id)!;
    for (const dependency of step.depends_on) visit(dependency);
    visited.add(id);
    ordered.push(...step.completion_checks.map(check => check.id));
  };
  for (const step of plan.steps) if (step.completion_checks.some(check => selected.has(check.id))) visit(step.id);
  return { ...compiled, checkIds: ordered, policy: { ...compiled.policy,
    revision: sha256(JSON.stringify({ profile_revision: compiled.policy.revision, strategy: STRATEGY, check_ids: ordered })) } };
}

/** Explicit host verification; no agent/backend execution or automatic gate changes. */
export async function captureConsumerVerification(coordinator: PlanningProgressCoordinator, request: ConsumerVerificationRequest) {
  // Capture caller data and original methods before preparing inputs asynchronously.
  const agent = ConsumerAgentSchema.parse(request.agent);
  const selection = PlanningProgressSelectionSchema.parse(request.selection);
  const source = VerificationProfileSourceSchema.parse(request.profile);
  const previousRecordId = request.previousRecordId; const signal = request.signal;
  const tools = Object.fromEntries(Object.getOwnPropertyNames(request.tools).map(key => {
    const tool = request.tools[key];
    const { producer, command_or_check_id, kind, type, run } = tool;
    if (typeof run !== 'function') throw new Error('phase_verification_tool_mismatch');
    return [key, { producer, command_or_check_id, kind, type, run: run.bind(tool) }];
  }));
  const captured = await capturePlanningConsumerInput(coordinator, { agent, selection, signal });
  const { prepared, snapshots, missing } = captured;
  const file = 'ref' in source ? await captureVerificationProfileFile(snapshots[0].root, source, signal) : undefined;
  if (file) snapshots.push(file.snapshot);
  const profile = 'ref' in source ? file!.profile : source;
  const phase = CONSUMER_VERIFICATION_PHASE[agent];
  const compiled = prepareConsumerPhaseVerification({ selection, plan: prepared.input.execution_plan_v2,
    profile, phase, tools, previousRecordId, signal });
  compiled.inputRefs = [...new Set([...compiled.inputRefs, ...snapshots.flatMap(snapshot => snapshot.entries.map(entry => entry.path))])];
  const guard = () => assertPlanningInputsCurrent(snapshots, missing, signal);
  guard();
  // Include profile-only sources in the immediate callback and final-return guards,
  // not only in VerificationSession's asynchronous revalidation.
  snapshots.push(await captureAiContext(snapshots[0].root, compiled.inputRefs, 4 * 1024 * 1024, () => {
    if (signal?.aborted) throw new Error('planning_progress_cancelled');
  }));
  guard();
  return { prepared, snapshots, missing, compiled, guard, metadata: {
    agent, phase, strategy: STRATEGY, executed_check_ids: compiled.checkIds,
    profile_binding: file?.binding ?? null, report_bindings: prepared.report_bindings, excluded_feedback: prepared.excluded_feedback } };
}

/** Explicit verification remains independent of consumer execution. */
export async function verifyPlanningConsumer(coordinator: PlanningProgressCoordinator, request: ConsumerVerificationRequest) {
  const captured = await captureConsumerVerification(coordinator, request);
  const result = await coordinator.verify(captured.compiled, captured.guard);
  captured.guard();
  return { ...result, ...captured.metadata };
}
