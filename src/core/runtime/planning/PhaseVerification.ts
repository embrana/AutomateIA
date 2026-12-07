import path from 'node:path';
import { z } from 'zod';
import { sha256 } from '../agent-backends/AiContext.js';
import type { VerificationProducer } from '../validation/VerificationSession.js';
import { RuntimeIdentifierSchema as id } from './identifiers.js';
import { parseProgressPlan, progressPlanHash, VerificationPolicySchema } from './progress-contracts.js';
import { PlanningProgressSelectionSchema, type PlanningProgressRequest } from './PlanningProgressCoordinator.js';

export const VerificationPhaseSchema = z.enum(['implementation', 'critic', 'validation', 'delivery']);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const PhaseInputReferenceSchema = z.string().min(1).refine(value => value === value.trim() &&
  !value.includes('\\') && !value.includes(':') && !value.includes('\0') &&
  !path.posix.isAbsolute(value) && path.posix.normalize(value) === value &&
  value !== '.' && value !== '..' && !value.startsWith('../'), 'invalid_phase_input_ref');

/** Reviewed host configuration, independent of model output and the executable tool registry. */
export const PhaseVerificationProfileSchema = z.strictObject({
  schema_version: z.literal('1'), profile_id: id,
  plan_id: id, plan_revision: hash, plan_sha256: hash,
  bindings: z.array(z.strictObject({
    phase: VerificationPhaseSchema, step_id: id, check_id: id,
    kind: z.enum(['artifact', 'test']), tool_id: id, producer: id, command_or_check_id: id,
    input_refs: z.array(PhaseInputReferenceSchema).min(1),
  })).min(1),
}).superRefine((profile, ctx) => {
  if (new Set(profile.bindings.map(binding => binding.check_id)).size !== profile.bindings.length) {
    ctx.addIssue({ code: 'custom', message: 'duplicate_phase_check' });
  }
});
export type PhaseVerificationProfile = z.infer<typeof PhaseVerificationProfileSchema>;
export interface PlanningPhaseRequest {
  selection: PlanningProgressRequest['selection'];
  plan: unknown;
  profile: PhaseVerificationProfile;
  phase: z.infer<typeof VerificationPhaseSchema>;
  tools: Readonly<Record<string, VerificationProducer>>;
  previousRecordId?: string;
  signal?: AbortSignal;
}

/** Compile only; executing checks still requires the coordinator's current run/workspace checks. */
export function preparePhaseVerification(request: PlanningPhaseRequest): PlanningProgressRequest {
  const selection = PlanningProgressSelectionSchema.parse(request.selection);
  const plan = parseProgressPlan(request.plan);
  const profile = PhaseVerificationProfileSchema.parse(request.profile);
  const phase = VerificationPhaseSchema.parse(request.phase);
  const digest = progressPlanHash(plan);
  if (selection.plan_id !== plan.plan_id || selection.revision !== plan.revision || selection.plan_sha256 !== digest ||
      profile.plan_id !== plan.plan_id || profile.plan_revision !== plan.revision || profile.plan_sha256 !== digest) {
    throw new Error('phase_verification_plan_mismatch');
  }
  const expected = plan.steps.flatMap(step => step.completion_checks.map(check => ({ ...check, step_id: step.id })));
  if (expected.length !== profile.bindings.length || profile.bindings.some(binding => !expected.some(check =>
    check.id === binding.check_id && check.step_id === binding.step_id && check.kind === binding.kind))) {
    throw new Error('phase_verification_coverage_mismatch');
  }
  const selected = profile.bindings.filter(binding => binding.phase === phase);
  if (!selected.length) throw new Error('phase_verification_unconfigured');
  const checks: Record<string, VerificationProducer> = Object.create(null);
  for (const binding of profile.bindings) {
    const tool = Object.hasOwn(request.tools, binding.tool_id) ? request.tools[binding.tool_id] : undefined;
    if (!tool) throw new Error('phase_verification_tool_mismatch');
    const { producer, command_or_check_id, kind, type, run } = tool;
    if (producer !== binding.producer || command_or_check_id !== binding.command_or_check_id ||
        kind !== binding.kind || typeof run !== 'function' ||
        !['command', 'structured_check'].includes(type) || (binding.kind === 'test' && type !== 'command')) {
      throw new Error('phase_verification_tool_mismatch');
    }
    // Capture inherited/non-enumerable members too. Bind the captured method to its
    // original receiver so class private fields survive downstream copies/freezing.
    checks[binding.check_id] = { producer, command_or_check_id, kind, type, run: run.bind(tool) };
  }
  // Bind phase, assignments and complete input manifest into the policy identity.
  const policy = VerificationPolicySchema.parse({ schema_version: '1', policy_id: profile.profile_id,
    revision: sha256(JSON.stringify({ profile, phase })), plan_id: plan.plan_id, plan_revision: plan.revision,
    plan_sha256: digest, required_checks: profile.bindings.map(({ step_id, check_id, kind, producer, command_or_check_id }) =>
      ({ step_id, check_id, kind, producer, command_or_check_id })) });
  return { selection, policy, checks, checkIds: selected.map(binding => binding.check_id),
    inputRefs: [...new Set(profile.bindings.flatMap(binding => binding.input_refs))],
    previousRecordId: request.previousRecordId, signal: request.signal };
}
