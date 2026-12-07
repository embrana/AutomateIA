import { CONSUMER_VERIFICATION_PHASE, prepareConsumerPhaseVerification } from '../../../src/core/runtime/planning/ConsumerVerification.js';
import { describe, expect, it, vi } from 'vitest';
import { preparePhaseVerification, type PlanningPhaseRequest } from '../../../src/core/runtime/planning/PhaseVerification.js';
import { parseProgressPlan, progressPlanHash } from '../../../src/core/runtime/planning/progress-contracts.js';
import { commandResultAdapter, openSpecValidationAdapter } from '../../../src/core/runtime/validation/VerificationSession.js';

function fixture(count = 3): PlanningPhaseRequest {
  const plan = parseProgressPlan({ schema_version: '2', plan_id: 'reviewed-plan', revision: 'a'.repeat(64),
    objective: 'Verify behavior', criterion_refs: ['AC-1'], evidence_refs: [], proposed_targets: [],
    steps: Array.from({ length: count }, (_, i) => ({ id: `arbitrary-${i}`, title: 'Verify', owner: 'implementation_agent',
      depends_on: i ? [`arbitrary-${i - 1}`] : [], criterion_refs: ['AC-1'], task_refs: [],
      completion_checks: [{ id: `check-${i}`, kind: 'test', description: 'Verify behavior', criterion_refs: ['AC-1'] }] })),
    uncovered_criterion_refs: [], open_questions: [], estimated_risk: 'low', risks: [], rollback_strategy: 'Revert',
  });
  const tool = commandResultAdapter('test_runner', 'unit', async () => ({ exit_code: 0, log: 'Passed' }));
  tool.run = vi.fn(tool.run);
  return { plan, phase: 'validation', selection: { ticket_key: 'AI-1', change_name: 'change', planning_run_id: 'run',
    plan_id: plan.plan_id, revision: plan.revision, plan_sha256: progressPlanHash(plan) },
  profile: { schema_version: '1', profile_id: 'reviewed-profile', plan_id: plan.plan_id,
    plan_revision: plan.revision, plan_sha256: progressPlanHash(plan), bindings: plan.steps.map((step, i) => ({
      phase: i === 0 ? 'validation' : 'critic', step_id: step.id, check_id: step.completion_checks[0].id,
      kind: 'test', tool_id: 'unit-tests', producer: 'test_runner', command_or_check_id: 'unit', input_refs: [`src/file-${i}.ts`],
    })) }, tools: { 'unit-tests': tool } };
}

describe('Reviewed phase verification profiles', () => {
  it.each([1, 3, 8])('binds every check in a %i-step plan and selects only the requested phase', count => {
    const input = fixture(count);
    const output = preparePhaseVerification(input);
    expect(output.policy.required_checks).toHaveLength(count);
    expect(output.checkIds).toEqual(['check-0']);
    expect(output.inputRefs).toHaveLength(count);
    expect(input.tools['unit-tests'].run).not.toHaveBeenCalled();
  });
  it.each(['implementation', 'critic', 'validation', 'delivery'] as const)('supports an explicit %s assignment', phase => {
    const input = fixture(1); input.phase = phase; input.profile.bindings[0].phase = phase;
    expect(preparePhaseVerification(input).checkIds).toEqual(['check-0']);
  });
  it.each(['missing', 'extra', 'duplicate', 'step', 'kind'] as const)('rejects %s coverage without executing tools', fault => {
    const input = fixture();
    if (fault === 'missing') input.profile.bindings.pop();
    if (fault === 'extra') input.profile.bindings.push({ ...input.profile.bindings[0], check_id: 'invented' });
    if (fault === 'duplicate') input.profile.bindings[1] = { ...input.profile.bindings[0] };
    if (fault === 'step') input.profile.bindings[0].step_id = 'another-step';
    if (fault === 'kind') input.profile.bindings[0].kind = 'artifact';
    expect(() => preparePhaseVerification(input)).toThrow();
    expect(input.tools['unit-tests'].run).not.toHaveBeenCalled();
  });
  it.each(['profile-digest', 'profile-revision', 'selection', 'plan-content'] as const)('rejects stale %s', fault => {
    const input = fixture();
    if (fault === 'profile-digest') input.profile.plan_sha256 = 'b'.repeat(64);
    if (fault === 'profile-revision') input.profile.plan_revision = 'b'.repeat(64);
    if (fault === 'selection') input.selection.plan_id = 'other';
    if (fault === 'plan-content') (input.plan as { objective: string }).objective = 'Different objective';
    expect(() => preparePhaseVerification(input)).toThrow('phase_verification_plan_mismatch');
  });
  it.each(['missing', 'inherited', 'identity', 'document-as-test'] as const)('rejects %s tools', fault => {
    const input = fixture();
    if (fault === 'missing') input.tools = {};
    if (fault === 'inherited') input.tools = Object.create(input.tools);
    if (fault === 'identity') input.tools['unit-tests'].command_or_check_id = 'different';
    if (fault === 'document-as-test') input.tools['unit-tests'] = openSpecValidationAdapter(vi.fn());
    expect(() => preparePhaseVerification(input)).toThrow('phase_verification_tool_mismatch');
  });
  it.each(['../secret', '/absolute', 'C:\\file', 'a/../b', './file', ''])('rejects noncanonical input %s', ref => {
    const input = fixture(); input.profile.bindings[0].input_refs = [ref];
    expect(() => preparePhaseVerification(input)).toThrow();
  });
  it('requires inputs for every binding and rejects unconfigured phases', () => {
    const input = fixture(); input.phase = 'delivery';
    expect(() => preparePhaseVerification(input)).toThrow('phase_verification_unconfigured');
    input.phase = 'validation'; input.profile.bindings[0].input_refs = [];
    expect(() => preparePhaseVerification(input)).toThrow();
  });
  it('changes policy identity with phase, input manifest or tool assignment', () => {
    const input = fixture(); const original = preparePhaseVerification(input).policy.revision;
    input.phase = 'critic'; expect(preparePhaseVerification(input).policy.revision).not.toBe(original);
    input.phase = 'validation'; input.profile.bindings[0].input_refs.push('package.json');
    expect(preparePhaseVerification(input).policy.revision).not.toBe(original);
    input.profile.bindings[0].input_refs.pop();
    input.tools = { ...input.tools, alias: input.tools['unit-tests'] }; input.profile.bindings[0].tool_id = 'alias';
    expect(preparePhaseVerification(input).policy.revision).not.toBe(original);
  });
  it('captures configuration and tool callbacks without mutating caller data', async () => {
    const input = fixture(); const output = preparePhaseVerification(input);
    const original = input.tools['unit-tests'].run;
    input.tools['unit-tests'].run = vi.fn(); input.profile.bindings[0].input_refs[0] = 'changed';
    input.selection.change_name = 'changed';
    await output.checks['check-0'].run();
    expect(original).toHaveBeenCalledOnce();
    expect(input.tools['unit-tests'].run).not.toHaveBeenCalled();
    expect(output.inputRefs[0]).toBe('src/file-0.ts'); expect(output.selection.change_name).toBe('change');
  });
  it('preserves prototype methods, inherited metadata and private receiver state', async () => {
    class Tool {
      #calls = 0;
      get producer() { return 'test_runner'; }
      get command_or_check_id() { return 'unit'; }
      get kind() { return 'test' as const; }
      get type() { return 'command' as const; }
      async run() { return { status: 'passed' as const, exit_code: 0, log: String(++this.#calls) }; }
    }
    const input = fixture(1); const tool = new Tool(); input.tools = { 'unit-tests': tool };
    const compiled = preparePhaseVerification(input);
    const copied = Object.freeze({ ...compiled.checks['check-0'] });
    expect(await copied.run()).toEqual({ status: 'passed', exit_code: 0, log: '1' });
    expect(await copied.run()).toEqual({ status: 'passed', exit_code: 0, log: '2' });
  });
  it('preserves the original receiver for object methods with non-enumerable run', async () => {
    const input = fixture(1);
    const tool = { producer: 'test_runner', command_or_check_id: 'unit', kind: 'test' as const,
      type: 'command' as const, calls: 0,
      async run() { return { status: 'passed' as const, exit_code: 0, log: String(++this.calls) }; } };
    Object.defineProperty(tool, 'run', { enumerable: false }); input.tools = { 'unit-tests': tool };
    const compiled = preparePhaseVerification(input);
    await compiled.checks['check-0'].run(); expect(tool.calls).toBe(1);
  });
});


describe('Consumer phase dependency replay', () => {
  it('replays prerequisites in topological order with a distinct policy identity', () => {
    const input = fixture(); input.phase = 'critic';
    const result = prepareConsumerPhaseVerification(input);
    expect(result.checkIds).toEqual(['check-0', 'check-1', 'check-2']);
    expect(result.policy.revision).not.toBe(preparePhaseVerification(input).policy.revision);
    expect(input.tools['unit-tests'].run).not.toHaveBeenCalled();
  });
  it('does not execute unrelated later steps', () => {
    const input = fixture();
    expect(prepareConsumerPhaseVerification(input).checkIds).toEqual(['check-0']);
  });
  it('includes companion checks on a selected step even if assigned to another phase', () => {
    const input = fixture(1); const plan = parseProgressPlan(input.plan);
    plan.steps[0].completion_checks.push({ ...plan.steps[0].completion_checks[0], id: 'companion' });
    input.plan = plan; input.selection.plan_sha256 = progressPlanHash(plan); input.profile.plan_sha256 = progressPlanHash(plan);
    input.profile.bindings.push({ ...input.profile.bindings[0], check_id: 'companion', phase: 'delivery' });
    expect(prepareConsumerPhaseVerification(input).checkIds).toEqual(['check-0', 'companion']);
  });
  it('replays dependencies before a target even when the plan array is reversed', () => {
    const input = fixture(); const plan = parseProgressPlan(input.plan); plan.steps.reverse(); input.plan = plan;
    input.selection.plan_sha256 = progressPlanHash(plan); input.profile.plan_sha256 = progressPlanHash(plan);
    input.phase = 'critic';
    expect(prepareConsumerPhaseVerification(input).checkIds).toEqual(['check-0', 'check-1', 'check-2']);
  });
  it('deduplicates shared dependencies without selecting unrelated branches', () => {
    const input = fixture(4); const plan = parseProgressPlan(input.plan);
    plan.steps[2].depends_on = ['arbitrary-0']; plan.steps[3].depends_on = []; input.plan = plan;
    input.selection.plan_sha256 = progressPlanHash(plan); input.profile.plan_sha256 = progressPlanHash(plan);
    input.profile.bindings[3].phase = 'delivery'; input.phase = 'critic';
    expect(prepareConsumerPhaseVerification(input).checkIds).toEqual(['check-0', 'check-1', 'check-2']);
  });
});

it('keeps the consumer role-to-phase mapping immutable at runtime', () => {
  const original = CONSUMER_VERIFICATION_PHASE.implementation_agent;
  try {
    expect(Reflect.set(CONSUMER_VERIFICATION_PHASE, 'implementation_agent', 'delivery')).toBe(false);
    expect(CONSUMER_VERIFICATION_PHASE.implementation_agent).toBe('implementation');
  } finally { Reflect.set(CONSUMER_VERIFICATION_PHASE, 'implementation_agent', original); }
});
