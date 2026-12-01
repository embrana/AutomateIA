import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getGlobalConfig, saveGlobalConfig } from '../../../src/core/global-config.js';
import { purpose } from '../../../src/core/timer/commands.js';
import { AgentOrchestrator } from '../../../src/core/runtime/orchestration/AgentOrchestrator.js';
import { ContextResolver } from '../../../src/core/runtime/context/ContextResolver.js';
import { SessionManager } from '../../../src/core/runtime/session/SessionManager.js';
import { AgentBackendRegistry } from '../../../src/core/runtime/agent-backends/BackendRegistry.js';
import { ValidationRunner } from '../../../src/core/runtime/validation/ValidationRunner.js';
import { ImplementationAgent } from '../../../src/agents/implementation/ImplementationAgent.js';
import { CriticAgent } from '../../../src/agents/critic/CriticAgent.js';
import { ValidationAgent } from '../../../src/agents/validation/ValidationAgent.js';
import { DeliveryAgent } from '../../../src/agents/delivery/DeliveryAgent.js';
import type { AgentContext, AgentName } from '../../../src/agents/base/Agent.js';
import type { ExecutionPlanV2 } from '../../../src/agents/planning/PlanningAiContract.js';
import { prepareConsumerPlan, consumerPlanVerification, assertConsumerReportPlan } from '../../../src/core/runtime/planning/ConsumerPlan.js';

function plans(count = 3) {
  const plan: ExecutionPlanV2 = {
    schema_version: '2', plan_id: 'consumer-plan', revision: 'a'.repeat(64), objective: 'Export records',
    criterion_refs: ['AC-1'], evidence_refs: [], proposed_targets: [],
    steps: Array.from({ length: count }, (_, i) => ({ id: `step-${i}`, title: `Implement ${i}`, owner: 'implementation_agent',
      depends_on: i ? [`step-${i - 1}`] : [], criterion_refs: ['AC-1'], task_refs: ['1.1'],
      completion_checks: [{ id: `check-${i}`, description: 'Observe result', kind: 'test', criterion_refs: ['AC-1'] }] })),
    uncovered_criterion_refs: [], open_questions: [], risks: [], estimated_risk: 'low', rollback_strategy: 'Revert changes',
  };
  return { execution_plan_v2: plan, execution_plan: { objective: plan.objective,
    steps: plan.steps.map(({ id, title, owner }) => ({ id, title, owner })), files_likely_affected: ['feature.ts'],
    test_strategy: ['Run existing tests'], estimated_risk: plan.estimated_risk, rollback_strategy: plan.rollback_strategy } };
}

describe('Consumer plan contract', () => {
  it.each(['objective', 'rollback_strategy', 'estimated_risk'] as const)('rejects conflicting %s', key => {
    const input = plans(); Object.assign(input.execution_plan, { [key]: 'different' });
    expect(() => prepareConsumerPlan(input)).toThrow('consumer_plan_baseline_mismatch');
  });
  it('rejects conflicting step identity', () => {
    const input = plans(); input.execution_plan.steps[0].id = 'other';
    expect(() => prepareConsumerPlan(input)).toThrow('consumer_plan_baseline_mismatch');
  });
  it.each(['missing', 'cycle', 'version'])('rejects malformed %s before consumption', kind => {
    const input = plans();
    if (kind === 'missing') input.execution_plan_v2.steps[0].depends_on = ['unknown'];
    if (kind === 'cycle') input.execution_plan_v2.steps[0].depends_on = ['step-2'];
    if (kind === 'version') Object.assign(input.execution_plan_v2, { schema_version: '3' });
    expect(() => prepareConsumerPlan(input)).toThrow();
  });
  it('captures both plans without retaining caller-owned arrays', () => {
    const input = plans(); const prepared = prepareConsumerPlan(input);
    input.execution_plan.steps[0].title = 'changed'; input.execution_plan_v2.steps[0].completion_checks[0].description = 'changed';
    expect(prepared.execution_plan.steps[0].title).toBe('Implement 0');
    expect(prepared.execution_plan_v2!.steps[0].completion_checks[0].description).toBe('Observe result');
  });
  it.each(['missing', 'revision', 'content', 'verified', 'legacy'])('rejects report mismatch: %s', kind => {
    const plan = plans().execution_plan_v2; const marker = consumerPlanVerification(plan)!;
    if (kind === 'revision') marker.revision = 'b'.repeat(64);
    if (kind === 'content') plan.steps[0].completion_checks[0].description = 'Changed without revision';
    if (kind === 'verified') Object.assign(marker, { status: 'verified' });
    expect(() => assertConsumerReportPlan(kind === 'legacy' ? undefined : plan,
      kind === 'missing' ? {} : { plan_verification: marker })).toThrow('consumer_report_plan_mismatch');
  });
});

describe('Direct consumer chain with v2 and legacy inputs', () => {
  let root: string, cwd: string, env: NodeJS.ProcessEnv, context: AgentContext;
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'consumer-plan-')));
    cwd = process.cwd(); env = { ...process.env }; process.chdir(root);
    await promisify(execFile)('git', ['init', '--quiet'], { cwd: root });
    process.env.XDG_CONFIG_HOME = path.join(root, 'config');
    saveGlobalConfig({ jira: { base_url: 'https://jira.invalid', email: 'fixture@example.invalid', api_token: 'fixture' } });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ key: 'AI-123', fields: {
      summary: 'Export records', status: { name: 'In Progress' },
      description: '## Context\nExport records.\n\n## Acceptance Criteria\n\n### CA-1 - Filter records\nRespect active filters.\n\n## Business Rules\n\n- Keep data unchanged.\n',
    } }), { status: 200 }));
    await purpose('AI-123', { importTicket: true });
    await new AgentOrchestrator(root).orchestrateUntil('spec');
    fetchSpy.mockReset(); fetchSpy.mockRejectedValue(new Error('No network expected'));
    const resolved = await new ContextResolver().resolveActive();
    context = { ...resolved, projectRoot: root, sessionManager: new SessionManager(), envelope: {
      run_id: 'consumer-run', agent_name: 'implementation_agent', ticket_key: 'AI-123',
      session_id: resolved.runtimeSnapshot.session.session_id, cycle_id: 'cycle-001',
      autonomy_level: 'L3_SUPERVISED_AUTONOMY', workspace_root: root, change_name: resolved.runtimeSnapshot.session.change_name,
      input_refs: [], constraints: { canReadJira: false, canEditSpecs: false, canEditCode: true,
        canRunValidation: true, canCommentJira: false, canArchive: false },
    } };
    const tasks = path.join(root, 'openspec', 'changes', context.envelope.change_name!, 'tasks.md');
    await fs.writeFile(tasks, (await fs.readFile(tasks, 'utf8')).replaceAll('[ ]', '[x]'));
    saveGlobalConfig({ ...getGlobalConfig(), agents: { default_backend: 'fixture', backends: { fixture: { mode: 'manual' } } } });
    vi.spyOn(AgentBackendRegistry.prototype, 'invoke').mockImplementation(async (_backend, request) => {
      if (request.agent_name === 'implementation_agent') {
        await fs.writeFile(path.join(root, 'feature.ts'), 'export const feature = true;\n');
        await fs.writeFile(path.join(root, 'feature.test.ts'), '// a test file is not evidence\n');
      }
      return { backend_name: 'fixture', mode: 'manual', status: 'executed', task_prompt: request.task_prompt,
        system_prompt: request.system_prompt, notes: [], structured_output: {
          tasks_completed: ['step-0', 'step-1', 'step-2'], review_result: 'APPROVED', findings: [],
        } };
    });
  });
  afterEach(async () => {
    vi.restoreAllMocks(); process.chdir(cwd); process.env = env; await fs.rm(root, { recursive: true, force: true });
  });
  const ctx = (name: AgentName) => ({ ...context, envelope: { ...context.envelope, agent_name: name } });
  async function implement(v2 = true, count = 3) {
    const pair = plans(count);
    const input = { ...(v2 ? pair : { execution_plan: pair.execution_plan }), normalized_context: context.existingNormalizedContext! };
    const implementation_report = (await new ImplementationAgent().run(input, ctx('implementation_agent'))).output;
    return { ...input, implementation_report };
  }
  it.each([1, 3, 8])('preserves %i arbitrary step identities and blocks closure despite checkboxes, diffs and claimed success', async count => {
    const input = await implement(true, count);
    expect(input.implementation_report.tasks_completed).toEqual([]);
    expect(input.implementation_report.tasks_remaining).toEqual(plans(count).execution_plan.steps.map(step => step.id));
    expect(input.implementation_report.tests_added).toContain('feature.test.ts');
    expect(input.implementation_report.backend_invocation.task_prompt).toContain('completion_checks');
    const critic_report = (await new CriticAgent().run(input, ctx('critic_agent'))).output;
    expect(critic_report.backend_invocation.task_prompt).toContain('depends_on');
    expect(critic_report.review_result).toBe('APPROVED');
    const validated = await new ValidationAgent().run({ ...input, critic_report }, ctx('validation_agent'));
    expect(validated.output.checks).toContainEqual(expect.objectContaining({ name: 'openspec_validate', status: 'passed' }));
    expect(validated.output).toMatchObject({ validation_result: 'FAILED', archive_eligible: false, failure_classification: 'REQUIRES_HUMAN_DECISION' });
    expect(validated.recommended_next_action).toBe('REQUEST_HUMAN_APPROVAL');
    input.implementation_report.tasks_completed = plans(count).execution_plan.steps.map(step => step.id);
    const delivery = (await new DeliveryAgent().run({ ...input, critic_report,
      validation_report: { ...validated.output, validation_result: 'PASSED', archive_eligible: true, reasons: [] } }, ctx('delivery_agent'))).output;
    expect(delivery).toMatchObject({ archive_ready: false, archive_allowed: false });
    expect(delivery.closure_summary.completed_scope.some(item => item.includes('completed'))).toBe(false);
    expect(delivery.jira_comment).toContain('V2 completion remains unverified');
    for (const report of [critic_report, validated.output, delivery]) expect(report.plan_verification).toEqual(input.implementation_report.plan_verification);
  });
  it('does not infer missing test coverage from the absence of new test files in v2', async () => {
    const input = await implement(); input.implementation_report.tests_added = [];
    const result = await new CriticAgent().run(input, ctx('critic_agent'));
    expect(result.output.findings.some(f => f.type === 'missing_test_coverage')).toBe(false);
  });
  it('keeps legacy completion, prompts and archive behavior', async () => {
    const input = await implement(false);
    expect(input.implementation_report.tasks_completed).toHaveLength(3);
    expect(input.implementation_report).not.toHaveProperty('plan_verification');
    expect(input.implementation_report.backend_invocation.task_prompt).not.toContain('completion_checks');
    const critic_report = (await new CriticAgent().run(input, ctx('critic_agent'))).output;
    const validation_report = (await new ValidationAgent().run({ ...input, critic_report }, ctx('validation_agent'))).output;
    const delivery = (await new DeliveryAgent().run({ ...input, critic_report, validation_report }, ctx('delivery_agent'))).output;
    expect(validation_report.validation_result).toBe('PASSED'); expect(delivery.archive_allowed).toBe(true);
    for (const report of [critic_report, validation_report, delivery]) expect(report).not.toHaveProperty('plan_verification');
  });
  it('rejects mixed or stale reports before backend and validator invocation', async () => {
    const input = await implement();
    const critic_report = (await new CriticAgent().run(input, ctx('critic_agent'))).output;
    const validation_report = (await new ValidationAgent().run({ ...input, critic_report }, ctx('validation_agent'))).output;
    const invoke = vi.mocked(AgentBackendRegistry.prototype.invoke); invoke.mockClear();
    const validate = vi.spyOn(ValidationRunner.prototype, 'runChangeValidation');
    critic_report.plan_verification!.revision = 'b'.repeat(64);
    await expect(new ImplementationAgent().run({ ...input, previous_critic_report: critic_report }, ctx('implementation_agent'))).rejects.toThrow('consumer_report_plan_mismatch');
    await expect(new ValidationAgent().run({ ...input, critic_report }, ctx('validation_agent'))).rejects.toThrow('consumer_report_plan_mismatch');
    await expect(new DeliveryAgent().run({ ...input, critic_report, validation_report }, ctx('delivery_agent'))).rejects.toThrow('consumer_report_plan_mismatch');
    delete input.implementation_report.plan_verification;
    await expect(new CriticAgent().run(input, ctx('critic_agent'))).rejects.toThrow('consumer_report_plan_mismatch');
    expect(invoke).not.toHaveBeenCalled(); expect(validate).not.toHaveBeenCalled();
  });
  it.each([false, true])('captures feedback before asynchronous implementation work (v2=%s)', async v2 => {
    const input = await implement(v2);
    const previous_critic_report = (await new CriticAgent().run(input, ctx('critic_agent'))).output;
    const previous_validation_report = (await new ValidationAgent().run({ ...input, critic_report: previous_critic_report }, ctx('validation_agent'))).output;
    previous_critic_report.findings = [{ severity: 'high', type: 'fixture', message: 'KEEP_CRITIC_FEEDBACK' }];
    previous_validation_report.reasons = ['KEEP_VALIDATION_FEEDBACK'];
    const pending = new ImplementationAgent().run({ ...input, previous_critic_report, previous_validation_report }, ctx('implementation_agent'));
    if (previous_critic_report.plan_verification) previous_critic_report.plan_verification.revision = 'b'.repeat(64);
    if (previous_validation_report.plan_verification) previous_validation_report.plan_verification.revision = 'b'.repeat(64);
    previous_critic_report.findings[0].message = 'STALE_CRITIC_FEEDBACK';
    previous_validation_report.reasons[0] = 'STALE_VALIDATION_FEEDBACK';
    input.normalized_context.problem_statement = 'STALE_CONTEXT';
    const result = await pending;
    const prompt = result.output.backend_invocation.task_prompt!;
    expect(prompt).toContain('KEEP_CRITIC_FEEDBACK'); expect(prompt).toContain('KEEP_VALIDATION_FEEDBACK');
    expect(prompt).not.toContain('STALE_');
    expect(result.output.plan_verification).toEqual(input.implementation_report.plan_verification);
  });
  it.each([false, true])('captures findings, scope and context while validation is waiting (v2=%s)', async v2 => {
    const input = await implement(v2);
    const critic_report = (await new CriticAgent().run(input, ctx('critic_agent'))).output;
    critic_report.findings = [{ severity: 'high', type: 'fixture', message: 'Keep this blocking finding' }];
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    vi.spyOn(ValidationRunner.prototype, 'runChangeValidation').mockImplementationOnce(async () => {
      await gate; return { checks: [{ name: 'openspec_validate', status: 'passed' }] } as Awaited<ReturnType<ValidationRunner['runChangeValidation']>>;
    });
    const pending = new ValidationAgent().run({ ...input, critic_report }, ctx('validation_agent'));
    if (critic_report.plan_verification) critic_report.plan_verification.revision = 'b'.repeat(64);
    critic_report.findings = [];
    input.implementation_report.scope_assessment.requires_human_approval = true;
    input.normalized_context.ambiguities.push('STALE_AMBIGUITY');
    release();
    const result = await pending;
    expect(result.output.checks).toContainEqual(expect.objectContaining({ name: 'critic_review', status: 'failed' }));
    expect(result.output.failure_classification).toBe(v2 ? 'REQUIRES_HUMAN_DECISION' : 'RETRYABLE_IMPLEMENTATION_ERROR');
    expect(result.output.reasons.join(' ')).not.toMatch(/policy budget|ambiguities/);
    expect(result.output.archive_eligible).toBe(false);
    expect(result.output.plan_verification).toEqual(input.implementation_report.plan_verification);
  });
  it.each([false, true])('keeps the captured scope when Critic returns from its backend (v2=%s)', async v2 => {
    const input = await implement(v2);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    vi.mocked(AgentBackendRegistry.prototype.invoke).mockImplementationOnce(async (_backend, request) => {
      await gate;
      return { backend_name: 'fixture', mode: 'manual', status: 'executed', task_prompt: request.task_prompt, notes: [],
        structured_output: { review_result: 'CHANGES_REQUESTED', findings: [{ severity: 'high', type: 'fixture', message: 'Fix this bug' }] } };
    });
    const pending = new CriticAgent().run(input, ctx('critic_agent'));
    if (input.implementation_report.plan_verification) input.implementation_report.plan_verification.revision = 'b'.repeat(64);
    input.implementation_report.scope_assessment.requires_human_approval = true;
    release();
    const result = await pending;
    expect(result.output.review_result).toBe('CHANGES_REQUESTED');
    expect(result.recommended_next_action).toBe('RUN_IMPLEMENTATION_AGENT');
    if (v2) expect(result.output.plan_verification!.revision).toBe('a'.repeat(64));
  });
  it.each([false, true])('sends test strategy and affected files to both backends (v2=%s)', async v2 => {
    const pair = plans();
    pair.execution_plan.test_strategy = ['RUN_REQUIRED_SUITE_SENTINEL'];
    pair.execution_plan.files_likely_affected = ['planned-hints-only.ts'];
    const input = { ...(v2 ? pair : { execution_plan: pair.execution_plan }), normalized_context: context.existingNormalizedContext! };
    const implementation_report = (await new ImplementationAgent().run(input, ctx('implementation_agent'))).output;
    const critic_report = (await new CriticAgent().run({ ...input, implementation_report }, ctx('critic_agent'))).output;
    for (const report of [implementation_report, critic_report]) {
      const prompt = report.backend_invocation.task_prompt!;
      expect(prompt).toContain('RUN_REQUIRED_SUITE_SENTINEL');
      expect(prompt).toContain('planned-hints-only.ts');
      expect(prompt.includes('# Operational Hints (legacy)')).toBe(v2);
      expect(prompt.includes('completion_checks')).toBe(v2);
    }
    if (v2) {
      expect(implementation_report.tasks_completed).toEqual([]);
      expect(critic_report.plan_verification?.status).toBe('unverified');
    }
  });

});
