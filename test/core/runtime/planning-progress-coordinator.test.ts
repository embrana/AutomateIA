import { captureConsumerValidationInputs } from '../../../src/core/runtime/planning/ConsumerValidationInputs.js';
import { ConsumerExecutionError } from '../../../src/core/runtime/planning/ConsumerExecution.js';
import { ApprovalManager } from '../../../src/core/runtime/approvals/ApprovalManager.js';
import { ConsumerReportStore } from '../../../src/core/runtime/planning/ConsumerReportStore.js';
import nodeFs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { PlanningProgressCoordinator } from '../../../src/core/runtime/planning/PlanningProgressCoordinator.js';
import { preparePhaseVerification } from '../../../src/core/runtime/planning/PhaseVerification.js';
import { sha256 } from '../../../src/core/runtime/agent-backends/AiContext.js';
import * as ContextFile from '../../../src/core/runtime/agent-backends/AiContextFile.js';
import { ContextResolver } from '../../../src/core/runtime/context/ContextResolver.js';
import { SessionManager } from '../../../src/core/runtime/session/SessionManager.js';
import type { AgentContext, AgentName } from '../../../src/agents/base/Agent.js';
import { ImplementationAgent } from '../../../src/agents/implementation/ImplementationAgent.js';
import { CriticAgent } from '../../../src/agents/critic/CriticAgent.js';
import { ValidationAgent } from '../../../src/agents/validation/ValidationAgent.js';
import { DeliveryAgent } from '../../../src/agents/delivery/DeliveryAgent.js';
import { consumerPlanVerification } from '../../../src/core/runtime/planning/ConsumerPlan.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getGlobalConfig, saveGlobalConfig } from '../../../src/core/global-config.js';
import { purpose } from '../../../src/core/timer/commands.js';
import { getActiveSession, saveActiveSession, clearActiveSession } from '../../../src/core/timer/store.js';
import { AgentOrchestrator } from '../../../src/core/runtime/orchestration/AgentOrchestrator.js';
import { ArtifactManager } from '../../../src/core/runtime/artifacts/ArtifactManager.js';
import { RuntimeStore } from '../../../src/storage/fs/RuntimeStore.js';
import { PlanProgressStore } from '../../../src/core/runtime/planning/PlanProgressStore.js';
import type { PlanningProgressRequest } from '../../../src/core/runtime/planning/PlanningProgressCoordinator.js';
import type { PlanningPhaseRequest } from '../../../src/core/runtime/planning/PhaseVerification.js';
import { parseProgressPlan, progressPlanHash } from '../../../src/core/runtime/planning/progress-contracts.js';
import { commandResultAdapter, openSpecValidationAdapter, VerificationSession, type VerificationProducer } from '../../../src/core/runtime/validation/VerificationSession.js';
import { ValidationRunner } from '../../../src/core/runtime/validation/ValidationRunner.js';

describe('Host verification coordinated by AgentOrchestrator', () => {
  let root: string, cwd: string, change: string;
  let env: NodeJS.ProcessEnv;
  let orchestrator: AgentOrchestrator, manager: ArtifactManager, history: PlanProgressStore;
  let request: PlanningProgressRequest;
  let producers: ReturnType<typeof vi.fn>[];
  let fetchSpy: ReturnType<typeof vi.spyOn<typeof globalThis, 'fetch'>>;
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'progress orq ñ ')));
    cwd = process.cwd(); env = { ...process.env }; process.chdir(root);
    process.env.XDG_CONFIG_HOME = path.join(root, 'config');
    saveGlobalConfig({ jira: { base_url: 'https://jira.invalid', email: 'test@example.invalid', api_token: 'fixture' } });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ key: 'AI-123', fields: {
      summary: 'Export filtered records', status: { name: 'In Progress' },
      description: '## Context\nExport records.\n\n## Acceptance Criteria\n\n### CA-1 - Filter records\nRespect active filters.\n\n## Business Rules\n\n- Keep data unchanged.\n',
    } }), { status: 200 }));
    await purpose('AI-123', { importTicket: true });
    orchestrator = new AgentOrchestrator(root);
    await orchestrator.orchestrateUntil('spec');
    change = (await new RuntimeStore().getSessionRuntime('AI-123'))!.change_name!;
    manager = new ArtifactManager(new RuntimeStore(), root); history = new PlanProgressStore(root);
    await fs.writeFile(path.join(root, 'source.txt'), 'source');
    saveGlobalConfig({ ...getGlobalConfig(), agents: { execution: { planning: { mode: 'deterministic' } } } });
    fetchSpy.mockReset();
    fetchSpy.mockRejectedValue(new Error('No network expected'));
    request = await planRequest();
  });
  afterEach(async () => {
    vi.restoreAllMocks(); process.chdir(cwd); process.env = env;
    await fs.rm(root, { recursive: true, force: true });
  });
  async function read(ref: string) { return JSON.parse(await fs.readFile(path.join(root, ref), 'utf8')); }
  async function planRequest(): Promise<PlanningProgressRequest> {
    const result = await orchestrator.runAgent('planning_agent');
    expect(result.status).toBe('SUCCEEDED');
    const comparison = await read(result.artifact_refs.find(ref => ref.endsWith('/ai-comparison.json'))!);
    const plan = parseProgressPlan(comparison.baseline);
    const state = await manager.readPlanningAiState('AI-123', change);
    producers = [];
    const checks: Record<string, VerificationProducer> = {};
    const required_checks = plan.steps.flatMap(step => step.completion_checks.map(check => {
      const run = vi.fn(async () => ({ status: 'passed' as const, exit_code: check.kind === 'test' ? 0 : null, log: 'Observed fixture check' }));
      producers.push(run);
      checks[check.id] = { producer: 'host', command_or_check_id: check.id, kind: check.kind as 'artifact' | 'test',
        type: check.kind === 'test' ? 'command' : 'structured_check', run };
      return { step_id: step.id, check_id: check.id, kind: check.kind, producer: 'host', command_or_check_id: check.id };
    }));
    return { selection: { ticket_key: 'AI-123', change_name: change, planning_run_id: state!.run_id,
      plan_id: plan.plan_id, revision: plan.revision, plan_sha256: progressPlanHash(plan) },
    policy: { schema_version: '1', policy_id: 'reviewed-host-policy', revision: 'b'.repeat(64),
      plan_id: plan.plan_id, plan_revision: plan.revision, plan_sha256: progressPlanHash(plan), required_checks },
    inputRefs: ['source.txt'], checks };
  }
  function expectNoChecks() { for (const producer of producers) expect(producer).not.toHaveBeenCalled(); }
  async function phaseRequest(): Promise<PlanningPhaseRequest> {
    const dir = manager.toProjectRelative(new RuntimeStore().getAgentRunsDir('AI-123', change, root));
    const { baseline } = await read(`${dir}/${request.selection.planning_run_id}/ai-comparison.json`);
    return { selection: request.selection, plan: baseline, phase: 'implementation', tools: request.checks,
      profile: { schema_version: '1', profile_id: 'reviewed-phases', plan_id: request.selection.plan_id,
        plan_revision: request.selection.revision, plan_sha256: request.selection.plan_sha256,
        bindings: request.policy.required_checks.map((check, index) => ({ ...check, kind: check.kind as 'artifact' | 'test',
          phase: index === 0 ? 'implementation' : 'validation', tool_id: check.check_id, input_refs: ['source.txt'] })) } };
  }
  it('runs only phase-assigned tools and never merges previous phase approvals', async () => {
    const input = await phaseRequest();
    const first = await orchestrator.verifyPlanningPhase(input);
    expect(producers[0]).toHaveBeenCalledOnce(); expect(producers[1]).not.toHaveBeenCalled(); expect(producers[2]).not.toHaveBeenCalled();
    const second = await orchestrator.verifyPlanningPhase({ ...input, phase: 'validation', previousRecordId: first.record_id });
    const view = await history.show('AI-123', change, second.record_id);
    expect(view.steps[0].recorded_status).toBe('pending');
    expect(view.steps.slice(1).every(step => step.recorded_status === 'blocked')).toBe(true);
    expect(view.steps.every(step => step.current_status === 'unverified')).toBe(true);
    expect(second.verification_run_ids).toHaveLength(2);
  });
  it('executes a captured class method through coordinator copies and persists its observed log', async () => {
    const input = await phaseRequest(); const binding = input.profile.bindings[0];
    class Tool implements VerificationProducer {
      producer = binding.producer; command_or_check_id = binding.command_or_check_id;
      kind = 'artifact' as const; type = 'structured_check' as const;
      #calls = 0;
      async run() { return { status: 'passed' as const, exit_code: null, log: `class invocation ${++this.#calls}` }; }
    }
    const tool = new Tool(); input.tools = { ...input.tools, [binding.tool_id]: tool };
    const pending = orchestrator.verifyPlanningPhase(input);
    const replacement = vi.fn(async () => ({ status: 'failed' as const, exit_code: null, log: 'Replacement' }));
    tool.run = replacement;
    const saved = await pending;
    const view = await history.show('AI-123', change, saved.record_id);
    expect(view.steps[0].recorded_status).toBe('verified');
    expect(view.steps[0].current_status).toBe('unverified');
    const logRef = view.steps[0].evidence_refs[0].path;
    expect(await fs.readFile(path.join(root, logRef), 'utf8')).toBe('class invocation 1');
    expect(replacement).not.toHaveBeenCalled();
    expect(producers[1]).not.toHaveBeenCalled(); expect(producers[2]).not.toHaveBeenCalled();
  });
  it('revalidates the current Planning selection through the phase API', async () => {
    const input = await phaseRequest(); await planRequest();
    await expect(orchestrator.verifyPlanningPhase(input)).rejects.toThrow();
    for (const tool of Object.values(input.tools)) expect(tool.run).not.toHaveBeenCalled();
    expect(await history.list('AI-123', change)).toEqual([]);
  });
  it('stops phase checks when a declared source changes', async () => {
    const input = await phaseRequest();
    producers[0].mockImplementation(async () => {
      await fs.writeFile(path.join(root, 'source.txt'), 'changed');
      return { status: 'passed', exit_code: null, log: 'Check ran' };
    });
    await expect(orchestrator.verifyPlanningPhase(input)).rejects.toThrow();
    expect(await history.list('AI-123', change)).toEqual([]);
  });
  it('runs real document validation and a local command through phase tool bindings', async () => {
    const input = await phaseRequest(); input.phase = 'validation';
    for (const binding of input.profile.bindings) binding.phase = 'validation';
    const first = input.profile.bindings[0], last = input.profile.bindings.at(-1)!;
    const validate = vi.fn(() => new ValidationRunner().runChangeValidation(root, change));
    const docTool = openSpecValidationAdapter(validate);
    first.producer = docTool.producer; first.command_or_check_id = docTool.command_or_check_id;
    input.tools = { ...input.tools, [first.tool_id]: docTool,
      [last.tool_id]: commandResultAdapter(last.producer, last.command_or_check_id, async () => {
        const result = await promisify(execFile)(process.execPath, ['-e', 'process.stdout.write("phase command observed")'],
          { cwd: root, timeout: 3000, maxBuffer: 4096 });
        return { exit_code: 0, log: result.stdout };
      }) };
    const saved = await orchestrator.verifyPlanningPhase(input);
    const view = await history.show('AI-123', change, saved.record_id);
    expect(validate).toHaveBeenCalledOnce();
    expect(saved.verification_run_ids).toHaveLength(3);
    const refs = view.steps.flatMap(step => step.evidence_refs);
    const logs = await Promise.all(refs.map(ref => fs.readFile(path.join(root, ref.path), 'utf8')));
    expect(logs.some(log => log.includes('openspec_validate'))).toBe(true);
    expect(logs).toContain('phase command observed');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('executes authorized checks, persists a run-bound record and preserves operational artifacts', async () => {
    const before = await read(manager.getPlanningRef('AI-123', change));
    const state = await manager.readPlanningAiState('AI-123', change);
    const saved = await orchestrator.verifyPlanningProgress(request);
    expect(saved).toMatchObject({ cleanup_pending: false, planning_run_id: state!.run_id, classification: 'recorded_unverified' });
    expect(saved.verification_run_ids).toHaveLength(3);
    const view = await history.show('AI-123', change, saved.record_id);
    expect(view.planning_run_id).toBe(state!.run_id);
    expect(view.steps.every(step => step.recorded_status === 'verified' && step.current_status === 'unverified')).toBe(true);
    expect((await history.list('AI-123', change))[0].planning_run_id).toBe(state!.run_id);
    expect(await read(manager.getPlanningRef('AI-123', change))).toEqual(before);
    expect(await manager.readPlanningAiState('AI-123', change)).toEqual(state);
    expect(await manager.fileExists(manager.getArchiveDecisionRef('AI-123', change))).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('observes an actual local command through the host adapter', async () => {
    const id = request.policy.required_checks.find(check => check.kind === 'test')!.check_id;
    request.checks = { ...request.checks, [id]: commandResultAdapter('host', id, async () => {
      const result = await promisify(execFile)(process.execPath, ['-e', 'process.stdout.write("observed command")'],
        { cwd: root, timeout: 3000, maxBuffer: 4096 });
      return { exit_code: 0, log: result.stdout };
    }) };
    const saved = await orchestrator.verifyPlanningProgress(request);
    const view = await history.show('AI-123', change, saved.record_id);
    const log = view.steps.at(-1)!.evidence_refs[0].path;
    expect(await fs.readFile(path.join(root, log), 'utf8')).toBe('observed command');
  });
  it.each(['ticket_key', 'change_name', 'planning_run_id', 'plan_id', 'revision', 'plan_sha256'] as const)(
    'rejects a different selected %s before running checks', async key => {
      request.selection[key] = key === 'revision' || key === 'plan_sha256' ? '0'.repeat(64) : 'other';
      await expect(orchestrator.verifyPlanningProgress(request)).rejects.toThrow();
      expectNoChecks(); expect(await history.list('AI-123', change)).toEqual([]);
    });
  it('rejects an old Planning run even when its plan digest is unchanged', async () => {
    const old = request;
    request = await planRequest();
    expect(old.selection.plan_sha256).toBe(request.selection.plan_sha256);
    await expect(orchestrator.verifyPlanningProgress(old)).rejects.toThrow();
    for (const producer of Object.values(old.checks)) expect(producer.run).not.toHaveBeenCalled();
  });
  it('links a new Planning run to history and invalidates its previous snapshot', async () => {
    const first = await orchestrator.verifyPlanningProgress(request);
    const oldRun = request.selection.planning_run_id;
    request = await planRequest();
    const second = await orchestrator.verifyPlanningProgress({ ...request, previousRecordId: first.record_id, checkIds: [] });
    const view = await history.show('AI-123', change, second.record_id);
    expect(view.previous_record_id).toBe(first.record_id);
    expect(view.planning_run_id).not.toBe(oldRun);
    expect(view.invalidated_step_ids).toEqual(['P1', 'P2', 'P3']);
    expect(view.supersedes).not.toBeNull();
    expect(view.steps.some(step => step.recorded_status === 'verified')).toBe(false);
  });
  it('refuses to select the candidate from a genuine shadow Planning run', async () => {
    saveGlobalConfig({ ...getGlobalConfig(), agents: {
      execution: { planning: { mode: 'shadow', cost_policy: { kind: 'allow_unmeasured', reason: 'Mocked regression' } } },
      routing: { planning: 'mock' }, backends: { mock: { mode: 'openai_compatible', base_url: 'https://model.invalid', model: 'mock' } },
    } });
    let candidate: ReturnType<typeof parseProgressPlan> | undefined;
    fetchSpy.mockImplementation(async (_url, init) => {
      const body = JSON.parse(init!.body as string);
      const prompt = JSON.parse(body.messages.at(-1).content.split('\nSOURCE_SNAPSHOT\n')[0]);
      candidate = parseProgressPlan(prompt.baseline);
      candidate.steps[0].title = 'Candidate-only instruction';
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(candidate) } }] }), { status: 200 });
    });
    request = await planRequest();
    expect(candidate).toBeDefined();
    request.selection.plan_sha256 = progressPlanHash(candidate!);
    await expect(orchestrator.verifyPlanningProgress(request)).rejects.toThrow('planning_progress_selection_mismatch');
    await expect(orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection })).rejects.toThrow('planning_progress_selection_mismatch');
    expectNoChecks();
    expect(await history.list('AI-123', change)).toEqual([]);
  });
  it.each(['root', 'review', 'context', 'tasks', 'legacy', 'blocked'])('rejects changed %s before invoking producers', async fault => {
    if (fault === 'root') await fs.appendFile(path.join(root, manager.getRootSpecRef('AI-123')), '\nChanged');
    if (fault === 'review') {
      const ref = manager.getRootSpecReviewRef('AI-123'); const value = await read(ref);
      value.review_result = 'CHANGES_REQUESTED'; await fs.writeFile(path.join(root, ref), JSON.stringify(value));
    }
    if (fault === 'context') {
      const ref = manager.getChangeContextRef('AI-123', change); const value = await read(ref);
      value.acceptance_criteria.push('New criterion'); await fs.writeFile(path.join(root, ref), JSON.stringify(value));
    }
    if (fault === 'tasks') await fs.appendFile(path.join(root, 'openspec/changes', change, 'tasks.md'), '\n- [ ] 99.1 New task\n');
    if (fault === 'legacy') {
      const ref = manager.getPlanningRef('AI-123', change); const value = await read(ref);
      value.steps[0].title = 'Unrelated plan'; await fs.writeFile(path.join(root, ref), JSON.stringify(value));
    }
    if (fault === 'blocked') await manager.writePlanningAiState('AI-123', change, { run_id: request.selection.planning_run_id, has_effective_output: false });
    await expect(orchestrator.verifyPlanningProgress(request)).rejects.toThrow(); expectNoChecks();
    await expect(orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection })).rejects.toThrow();
  });
  it.each(['unknown', 'duplicate', 'wrong-kind', 'wrong-policy'])('rejects %s before running any check', async fault => {
    const first = request.policy.required_checks[0].check_id;
    if (fault === 'unknown') request.checkIds = ['invented'];
    if (fault === 'duplicate') request.checkIds = [first, first];
    if (fault === 'wrong-kind') request.checks[first].kind = 'test';
    if (fault === 'wrong-policy') request.policy.plan_sha256 = '0'.repeat(64);
    await expect(orchestrator.verifyPlanningProgress(request)).rejects.toThrow(); expectNoChecks();
  });
  it('keeps failed checks and their dependants blocked in the recorded result', async () => {
    producers[0].mockResolvedValue({ status: 'failed', exit_code: null, log: 'Failed review' });
    const saved = await orchestrator.verifyPlanningProgress(request);
    const view = await history.show('AI-123', change, saved.record_id);
    expect(view.steps.every(step => step.recorded_status === 'blocked')).toBe(true);
  });
  it('does not recover approvals from a previous record when checks are omitted', async () => {
    const first = await orchestrator.verifyPlanningProgress(request);
    const second = await new AgentOrchestrator(root).verifyPlanningProgress({ ...request, checkIds: [], previousRecordId: first.record_id });
    const view = await history.show('AI-123', change, second.record_id);
    expect(view.previous_record_id).toBe(first.record_id);
    expect(view.steps.some(step => step.recorded_status === 'verified')).toBe(false);
    expect(view.steps.flatMap(step => step.verification_run_ids)).toEqual([]);
  });
  it('rejects an absent previous record before executing producers', async () => {
    request.previousRecordId = '00000000-0000-4000-8000-000000000000';
    await expect(orchestrator.verifyPlanningProgress(request)).rejects.toThrow(); expectNoChecks();
  });
  it('captures selection, policy, inputs and producer functions before awaiting context', async () => {
    const original = structuredClone(request.selection);
    const pending = orchestrator.verifyPlanningProgress(request);
    request.selection.ticket_key = 'OTHER'; request.policy.plan_sha256 = '0'.repeat(64); request.inputRefs[0] = 'absent';
    const trap = vi.fn(async () => { throw new Error('Must not execute replacement'); });
    for (const producer of Object.values(request.checks)) producer.run = trap;
    const saved = await pending;
    expect((await history.show('AI-123', change, saved.record_id)).planning_run_id).toBe(original.planning_run_id);
    expect(trap).not.toHaveBeenCalled();
  });
  it.each(['before', 'during'])('honors cancellation %s verification without recording completion', async when => {
    const controller = new AbortController(); request.signal = controller.signal;
    if (when === 'before') controller.abort();
    else producers[0].mockImplementation(async () => { controller.abort(); return { status: 'passed', exit_code: null, log: 'done' }; });
    await expect(orchestrator.verifyPlanningProgress(request)).rejects.toThrow('planning_progress_cancelled');
    if (when === 'before') expectNoChecks();
    else expect(producers[1]).not.toHaveBeenCalled();
    expect(await history.list('AI-123', change)).toEqual([]);
  });
  it('stops if a new Planning run replaces the selection while a check is executing', async () => {
    producers[0].mockImplementation(async () => {
      await orchestrator.runAgent('planning_agent');
      return { status: 'passed', exit_code: null, log: 'done' };
    });
    await expect(orchestrator.verifyPlanningProgress(request)).rejects.toThrow();
    expect(producers[1]).not.toHaveBeenCalled(); expect(await history.list('AI-123', change)).toEqual([]);
  });

  async function withForeignSession(run: (foreign: string) => Promise<void>) {
    const foreign = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'other progress workspace ')));
    try {
      const active = (await getActiveSession(root))!;
      await saveActiveSession({ ...active, cwd: foreign, session_id: 'foreign-session' }, foreign);
      await run(foreign);
    } finally { process.chdir(root); await fs.rm(foreign, { recursive: true, force: true }); }
  }
  it('does not borrow a foreign session with the same ticket/change when its own session is absent', async () => {
    await withForeignSession(async foreign => {
      await clearActiveSession(root);
      process.chdir(foreign);
      await expect(orchestrator.verifyPlanningProgress(request)).rejects.toThrow('planning_progress_active_session_required');
      expectNoChecks(); expect(await history.list('AI-123', change)).toEqual([]);
      await expect(fs.stat(path.join(foreign, '.openspec/runtime'))).rejects.toMatchObject({ code: 'ENOENT' });
    });
  });
  it('reads its own session and leaves cwd and foreign runtime untouched when cwd is another project', async () => {
    await withForeignSession(async foreign => {
      const foreignSession = await fs.readFile(path.join(foreign, '.openspec/session.json'), 'utf8');
      process.chdir(foreign);
      const saved = await orchestrator.verifyPlanningProgress(request);
      expect(process.cwd()).toBe(foreign);
      expect((await history.show('AI-123', change, saved.record_id)).steps.every(step => step.recorded_status === 'verified')).toBe(true);
      expect(await fs.readFile(path.join(foreign, '.openspec/session.json'), 'utf8')).toBe(foreignSession);
      await expect(fs.stat(path.join(foreign, '.openspec/runtime'))).rejects.toMatchObject({ code: 'ENOENT' });
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });
  it('rejects a local session file whose cwd points at another workspace', async () => {
    await withForeignSession(async foreign => {
      await saveActiveSession({ ...(await getActiveSession(root))!, cwd: foreign }, root);
      await expect(orchestrator.verifyPlanningProgress(request)).rejects.toThrow('planning_progress_active_workspace_mismatch');
      expectNoChecks();
    });
  });
  it.each(['removed', 'changed-scope'])('stops if the local active session is %s during a check', async fault => {
    producers[0].mockImplementation(async () => {
      if (fault === 'removed') await clearActiveSession(root);
      else await saveActiveSession({ ...(await getActiveSession(root))!, jira_issue_key: 'OTHER-1' }, root);
      return { status: 'passed', exit_code: null, log: 'observed' };
    });
    await expect(orchestrator.verifyPlanningProgress(request)).rejects.toThrow(/planning_progress_active_/);
    expect(producers[1]).not.toHaveBeenCalled();
    expect(await history.list('AI-123', change)).toEqual([]);
  });
  it('does not hydrate Jira or synchronize runtime while checking an active session', async () => {
    const active = { ...(await getActiveSession(root))! };
    delete active.jira_ticket;
    await saveActiveSession(active, root);
    const runtime = new RuntimeStore();
    const sessionBefore = await runtime.getSessionRuntime('AI-123', root);
    const ticketBefore = await runtime.getTicketRuntime('AI-123', root);
    const saved = await orchestrator.verifyPlanningProgress(request);
    expect(saved.classification).toBe('recorded_unverified');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await runtime.getSessionRuntime('AI-123', root)).toEqual(sessionBefore);
    expect(await runtime.getTicketRuntime('AI-123', root)).toEqual(ticketBefore);
  });
  it.each([false, true])('accepts a Planning root alias with a session also using the alias: %s', async aliasSession => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'planning alias ñ '));
    const alias = path.join(parent, 'workspace');
    try {
      await fs.symlink(root, alias, process.platform === 'win32' ? 'junction' : 'dir');
      orchestrator = new AgentOrchestrator(alias);
      request = await planRequest();
      if (aliasSession) await saveActiveSession({ ...(await getActiveSession(root))!, cwd: alias }, root);
      const saved = await orchestrator.verifyPlanningProgress(request);
      const record = await read(saved.path);
      expect(record.workspace_root).toBe(root);
      expect(record.progress.steps.every((step: { status: string }) => step.status === 'verified')).toBe(true);
    } finally { await fs.rm(parent, { recursive: true, force: true }); }
  });
  it.each(['foreign', 'missing', 'relative'])('rejects %s invocation workspace roots', async fault => {
    await withForeignSession(async foreign => {
      const ref = `.openspec/runtime/tickets/AI-123/changes/${change}/agent-runs/${request.selection.planning_run_id}/ai-invocation.json`;
      const value = await read(ref);
      value.request.workspace_root = fault === 'foreign' ? foreign : fault === 'missing' ? path.join(root, 'absent') : '.';
      await fs.writeFile(path.join(root, ref), JSON.stringify(value));
      await expect(orchestrator.verifyPlanningProgress(request)).rejects.toThrow(); expectNoChecks();
    });
  });
  it.each(['agent_name', 'run_id', 'backend_name', 'model', 'prompt_version', 'output_schema_version', 'context_snapshot_id'])(
    'rejects mismatched request/%s identity before executing producers', async field => {
      const ref = `.openspec/runtime/tickets/AI-123/changes/${change}/agent-runs/${request.selection.planning_run_id}/ai-invocation.json`;
      const value = await read(ref);
      value.request[field] = 'different-identity';
      await fs.writeFile(path.join(root, ref), JSON.stringify(value));
      await expect(orchestrator.verifyPlanningProgress(request)).rejects.toThrow('Request/result identity mismatch: ' + field);
      expectNoChecks(); expect(await history.list('AI-123', change)).toEqual([]);
    });
  it('accepts a valid prepared manual shadow baseline without reconstructing missing candidate outputs', async () => {
    saveGlobalConfig({ ...getGlobalConfig(), agents: {
      execution: { planning: { mode: 'shadow' } }, routing: { planning: 'manual' }, backends: { manual: { mode: 'manual' } },
    } });
    request = await planRequest();
    const ref = `.openspec/runtime/tickets/AI-123/changes/${change}/agent-runs/${request.selection.planning_run_id}/ai-invocation.json`;
    expect((await read(ref)).outcome).toBe('prepared');
    const saved = await orchestrator.verifyPlanningProgress(request);
    expect((await history.show('AI-123', change, saved.record_id)).steps.every(step => step.recorded_status === 'verified')).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  async function write(ref: string, value: unknown) {
    const filename = path.join(root, ref); await fs.mkdir(path.dirname(filename), { recursive: true });
    await fs.writeFile(filename, JSON.stringify(value));
    const provenance = (value as { report_provenance?: { producer_agent: string; producer_run_id: string; session_id: string; cycle_id: string } })?.report_provenance;
    if (provenance && ref.endsWith('.json') && ['implementation_agent', 'critic_agent', 'validation_agent'].includes(provenance.producer_agent)) {
      const runRef = manager.toProjectRelative(new RuntimeStore().getAgentRunsDir('AI-123', change, root)) + '/' + provenance.producer_run_id + '.json';
      try { await fs.stat(path.join(root, runRef)); return; } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      const now = new Date().toISOString();
      await manager.writeAgentRun('AI-123', change, { runtime_version: 1, created_at: now, updated_at: now,
        agent_run_id: provenance.producer_run_id, agent_name: provenance.producer_agent, ticket_key: 'AI-123',
        session_id: provenance.session_id, cycle_id: provenance.cycle_id, status: 'SUCCEEDED',
        started_at: now, ended_at: now, output_ref: ref });
      await orchestrator.sealConsumerReport({ ticket_key: 'AI-123', change_name: change,
        producer_run_id: provenance.producer_run_id, producer_agent: provenance.producer_agent as 'implementation_agent' });
    }
  }
  async function consumerContext(agent: AgentName): Promise<AgentContext> {
    const resolved = await new ContextResolver().resolveActive();
    return { ...resolved, projectRoot: root, sessionManager: new SessionManager(), envelope: {
      run_id: `fixture-${agent}`, agent_name: agent, ticket_key: 'AI-123', session_id: resolved.runtimeSnapshot.session.session_id,
      cycle_id: 'cycle-001', autonomy_level: 'L3_SUPERVISED_AUTONOMY', workspace_root: root, change_name: change,
      input_refs: [], constraints: { canReadJira: false, canEditSpecs: false, canEditCode: true,
        canRunValidation: true, canCommentJira: false, canArchive: false },
    } };
  }
  it('prepares current dual inputs without writes, backends, verification or runtime hydration', async () => {
    const active = { ...(await getActiveSession(root))! }; delete active.jira_ticket; await saveActiveSession(active, root);
    const before = await fs.readdir(root, { recursive: true });
    const runtime = new RuntimeStore(); const session = await runtime.getSessionRuntime('AI-123', root);
    const prepared = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
    expect(prepared.selection).toEqual(request.selection);
    expect(prepared.input.execution_plan_v2!.steps.map(s => s.id)).toEqual(['P1', 'P2', 'P3']);
    expect(prepared.input.execution_plan).toEqual(await read(manager.getPlanningRef('AI-123', change)));
    expect(prepared.input.previous_critic_report).toBeUndefined();
    expect(prepared.input.previous_validation_report).toBeUndefined();
    expect(await fs.readdir(root, { recursive: true })).toEqual(before);
    expect(await runtime.getSessionRuntime('AI-123', root)).toEqual(session);
    expect(fetchSpy).not.toHaveBeenCalled(); expectNoChecks();
  });
  it('prepares usable inputs for all four consumers from persisted reports while keeping archive blocked', async () => {
    const implementationInput = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
    const implementation = (await new ImplementationAgent().run(implementationInput.input, await consumerContext('implementation_agent'))).output;
    await write(manager.getImplementationRef('AI-123', change), implementation);
    const criticInput = await orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection });
    const critic = (await new CriticAgent().run(criticInput.input, await consumerContext('critic_agent'))).output;
    await write(manager.getCriticRef('AI-123', change), critic);
    const validationInput = await orchestrator.preparePlanningConsumerInput({ agent: 'validation_agent', selection: request.selection });
    const validation = (await new ValidationAgent().run(validationInput.input, await consumerContext('validation_agent'))).output;
    await write(manager.getValidationRef('AI-123', change), validation);
    const deliveryInput = await orchestrator.preparePlanningConsumerInput({ agent: 'delivery_agent', selection: request.selection });
    const delivery = (await new DeliveryAgent().run(deliveryInput.input, await consumerContext('delivery_agent'))).output;
    expect(delivery.archive_allowed).toBe(false); expect(validation.archive_eligible).toBe(false);
    for (const [agent, output] of [['implementation_agent', implementation], ['critic_agent', critic],
      ['validation_agent', validation], ['delivery_agent', delivery]] as const) {
      expect(output.report_provenance).toEqual({ ...implementationInput.input.consumer_scope,
        producer_agent: agent, producer_run_id: `fixture-${agent}`, cycle_id: 'cycle-001',
        plan_id: request.selection.plan_id, revision: request.selection.revision, plan_sha256: request.selection.plan_sha256 });
    }
    expect(delivery.plan_verification).toEqual(consumerPlanVerification(implementationInput.input.execution_plan_v2));
    const retry = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
    expect(retry.input.previous_critic_report).toEqual(critic); expect(retry.input.previous_validation_report).toEqual(validation);
    expect(fetchSpy).not.toHaveBeenCalled(); expectNoChecks();
  });
  async function scopedReports() {
    const prepared = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
    const implementation = (await new ImplementationAgent().run(prepared.input, await consumerContext('implementation_agent'))).output;
    await write(manager.getImplementationRef('AI-123', change), implementation);
    const criticInput = await orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection });
    const critic = (await new CriticAgent().run(criticInput.input, await consumerContext('critic_agent'))).output;
    await write(manager.getCriticRef('AI-123', change), critic);
    return { prepared, implementation, critic, criticInput };
  }
  it('verifies a prepared Validation consumer by replaying prerequisite checks in a fresh session', async () => {
    await scopedReports(); const phase = await phaseRequest();
    const first = await orchestrator.verifyPlanningConsumer({ agent: 'validation_agent', selection: request.selection,
      profile: phase.profile, tools: phase.tools });
    expect(first.strategy).toBe('dependency_closure_v1'); expect(first.phase).toBe('validation');
    expect(first.executed_check_ids).toEqual(request.policy.required_checks.map(check => check.check_id));
    expect(first.report_bindings).toHaveLength(2);
    for (const producer of producers) expect(producer).toHaveBeenCalledOnce();
    const record = await history.show('AI-123', change, first.record_id);
    expect(record.steps.every(step => step.recorded_status === 'verified')).toBe(true);
    expect(record.steps.every(step => step.current_status === 'unverified')).toBe(true);
    const second = await orchestrator.verifyPlanningConsumer({ agent: 'validation_agent', selection: request.selection,
      profile: phase.profile, tools: phase.tools, previousRecordId: first.record_id });
    for (const producer of producers) expect(producer).toHaveBeenCalledTimes(2);
    expect(second.verification_run_ids.some(id => first.verification_run_ids.includes(id))).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('verifies Implementation without requiring output reports or adopting later phase checks', async () => {
    const phase = await phaseRequest();
    const result = await orchestrator.verifyPlanningConsumer({ agent: 'implementation_agent', selection: request.selection,
      profile: phase.profile, tools: phase.tools });
    expect(result.report_bindings).toEqual([]); expect(result.executed_check_ids).toHaveLength(1);
    expect(producers[0]).toHaveBeenCalledOnce(); expect(producers[1]).not.toHaveBeenCalled();
  });
  it.each(['critic_agent', 'delivery_agent'] as const)('verifies the reviewed profile for %s without granting archive', async agent => {
    const { criticInput, implementation, critic } = await scopedReports();
    const validation = (await new ValidationAgent().run({ ...criticInput.input, implementation_report: implementation,
      critic_report: critic }, await consumerContext('validation_agent'))).output;
    await write(manager.getValidationRef('AI-123', change), validation);
    const phase = await phaseRequest();
    for (const binding of phase.profile.bindings) binding.phase = agent === 'critic_agent' ? 'critic' : 'delivery';
    const result = await orchestrator.verifyPlanningConsumer({ agent, selection: request.selection,
      profile: phase.profile, tools: phase.tools });
    expect(result.phase).toBe(agent === 'critic_agent' ? 'critic' : 'delivery');
    expect(result.classification).toBe('recorded_unverified');
    expect((await read(manager.getValidationRef('AI-123', change))).archive_eligible).toBe(false);
    expect(result.report_bindings).toHaveLength(agent === 'critic_agent' ? 1 : 3);
  });
  it('rejects an unconfigured consumer phase before executing tools', async () => {
    await scopedReports(); const phase = await phaseRequest();
    await expect(orchestrator.verifyPlanningConsumer({ agent: 'critic_agent', selection: request.selection,
      profile: phase.profile, tools: phase.tools })).rejects.toThrow('phase_verification_unconfigured');
    expectNoChecks();
  });
  it('captures the consumer profile and tool methods before preparing inputs', async () => {
    const phase = await phaseRequest(); const original = producers[0];
    const pending = orchestrator.verifyPlanningConsumer({ agent: 'implementation_agent', selection: request.selection,
      profile: phase.profile, tools: phase.tools });
    phase.profile.bindings[0].input_refs = ['missing']; phase.profile.bindings[0].phase = 'delivery';
    const replacement = vi.fn(); phase.tools[phase.profile.bindings[0].tool_id].run = replacement;
    await pending; expect(original).toHaveBeenCalledOnce(); expect(replacement).not.toHaveBeenCalled();
  });
  it.each(['report', 'run', 'receipt', 'artifact', 'optional'])('invalidates consumer verification on changed %s during a check', async fault => {
    await scopedReports(); const phase = await phaseRequest();
    const before = await orchestrator.preparePlanningConsumerInput({ agent: 'validation_agent', selection: request.selection });
    const binding = before.report_bindings[0];
    producers[0].mockImplementation(async () => {
      const ref = fault === 'report' ? manager.getImplementationRef('AI-123', change) : fault === 'optional'
        ? manager.getValidationRef('AI-123', change) : binding[`${fault}_ref`];
      if (fault === 'optional') { await fs.mkdir(path.dirname(path.join(root, ref)), { recursive: true }); await fs.writeFile(path.join(root, ref), '{}'); }
      else await fs.appendFile(path.join(root, ref), ' ');
      return { status: 'passed', exit_code: null, log: 'Changed input' };
    });
    // For Implementation the new Validation feedback was absent at preparation and must remain absent.
    await expect(orchestrator.verifyPlanningConsumer({ agent: fault === 'optional' ? 'implementation_agent' : 'validation_agent',
      selection: request.selection, profile: phase.profile, tools: phase.tools })).rejects.toThrow();
    expect(producers[1]).not.toHaveBeenCalled(); expect(await history.list('AI-123', change)).toEqual([]);
  });
  it('checks absent feedback immediately before the tool callback, after session revalidation starts', async () => {
    const phase = await phaseRequest(); const original = VerificationSession.prototype.run;
    vi.spyOn(VerificationSession.prototype, 'run').mockImplementation(async function (stepId, checkId) {
      const ref = manager.getCriticRef('AI-123', change);
      await fs.mkdir(path.dirname(path.join(root, ref)), { recursive: true }); await fs.writeFile(path.join(root, ref), '{}');
      return original.call(this, stepId, checkId);
    });
    await expect(orchestrator.verifyPlanningConsumer({ agent: 'implementation_agent', selection: request.selection,
      profile: phase.profile, tools: phase.tools })).rejects.toThrow('planning_consumer_reports_changed');
    expectNoChecks(); expect(await history.list('AI-123', change)).toEqual([]);
  });
  async function profileFile(profile: PlanningPhaseRequest['profile']) {
    const ref = 'profiles/consumer.json', bytes = JSON.stringify(profile, null, 2) + '\n';
    await fs.mkdir(path.join(root, 'profiles'), { recursive: true }); await fs.writeFile(path.join(root, ref), bytes);
    return { ref, sha256: sha256(bytes) };
  }
  it.each(['implementation_agent', 'critic_agent', 'validation_agent', 'delivery_agent'] as const)(
    'verifies %s through a pinned project profile', async agent => {
      const { criticInput, implementation, critic } = await scopedReports();
      const validation = (await new ValidationAgent().run({ ...criticInput.input, implementation_report: implementation,
        critic_report: critic }, await consumerContext('validation_agent'))).output;
      await write(manager.getValidationRef('AI-123', change), validation);
      const phase = await phaseRequest();
      for (const binding of phase.profile.bindings) binding.phase = agent.replace('_agent', '') as typeof binding.phase;
      const pin = await profileFile(phase.profile);
      const result = await orchestrator.verifyPlanningConsumer({ agent, selection: request.selection, profile: pin, tools: phase.tools });
      expect(result.profile_binding).toEqual({ ...pin, profile_id: phase.profile.profile_id });
      expect(result.classification).toBe('recorded_unverified');
      expect((await history.show('AI-123', change, result.record_id)).steps.every(step => step.recorded_status === 'verified')).toBe(true);
    });
  it('captures the project profile pin and callbacks before awaiting preparation', async () => {
    const phase = await phaseRequest(); const pin = await profileFile(phase.profile);
    const pending = orchestrator.verifyPlanningConsumer({ agent: 'implementation_agent', selection: request.selection,
      profile: pin, tools: phase.tools });
    pin.ref = 'missing.json'; pin.sha256 = 'd'.repeat(64);
    const result = await pending; expect(result.profile_binding!.ref).toBe('profiles/consumer.json');
    expect(producers[0]).toHaveBeenCalledOnce();
  });
  it.each(['hash', 'plan', 'unconfigured'])('rejects a pinned profile with incompatible %s before tools', async fault => {
    const phase = await phaseRequest();
    if (fault === 'plan') phase.profile.plan_id = 'foreign-plan';
    if (fault === 'unconfigured') for (const binding of phase.profile.bindings) binding.phase = 'delivery';
    const pin = await profileFile(phase.profile); if (fault === 'hash') pin.sha256 = 'a'.repeat(64);
    await expect(orchestrator.verifyPlanningConsumer({ agent: 'implementation_agent', selection: request.selection,
      profile: pin, tools: phase.tools })).rejects.toThrow();
    expectNoChecks(); expect(await history.list('AI-123', change)).toEqual([]);
  });
  it.each(['tool', 'publication'])('rejects profile edits during %s without making history current', async point => {
    const phase = await phaseRequest(); const pin = await profileFile(phase.profile);
    if (point === 'tool') producers[0].mockImplementation(async () => {
      await fs.appendFile(path.join(root, pin.ref), ' ');
      return { status: 'passed', exit_code: null, log: 'edited profile' };
    });
    else {
      const original = PlanProgressStore.prototype.record;
      vi.spyOn(PlanProgressStore.prototype, 'record').mockImplementation(async function (...args) {
        const result = await original.apply(this, args); await fs.appendFile(path.join(root, pin.ref), ' '); return result;
      });
    }
    await expect(orchestrator.verifyPlanningConsumer({ agent: 'implementation_agent', selection: request.selection,
      profile: pin, tools: phase.tools })).rejects.toThrow('stale_context');
    const records = await history.list('AI-123', change); expect(records).toHaveLength(point === 'tool' ? 0 : 1);
    if (records.length) expect(records[0].classification).toBe('recorded_unverified');
  });
  it('runs OpenSpec validation and an actual local assertion through the persisted profile', async () => {
    await scopedReports(); const phase = await phaseRequest();
    for (const binding of phase.profile.bindings) binding.phase = 'validation';
    const first = phase.profile.bindings[0], last = phase.profile.bindings.at(-1)!;
    const validate = vi.fn(() => new ValidationRunner().runChangeValidation(root, change));
    const doc = openSpecValidationAdapter(validate);
    first.producer = doc.producer; first.command_or_check_id = doc.command_or_check_id;
    const command = commandResultAdapter(last.producer, last.command_or_check_id, async () => {
      const result = await promisify(execFile)(process.execPath, ['--input-type=module', '-e',
        'import {readFileSync} from "node:fs"; import assert from "node:assert/strict"; assert.equal(readFileSync("source.txt","utf8"),"source"); console.log("source assertion passed");'],
        { cwd: root, timeout: 3000, maxBuffer: 4096 });
      return { exit_code: 0, log: result.stdout };
    });
    const tools = { ...phase.tools, [first.tool_id]: doc, [last.tool_id]: command };
    const result = await orchestrator.verifyPlanningConsumer({ agent: 'validation_agent', selection: request.selection,
      profile: await profileFile(phase.profile), tools });
    const record = await history.show('AI-123', change, result.record_id);
    const logs = await Promise.all(record.steps.flatMap(step => step.evidence_refs).map(ref => fs.readFile(path.join(root, ref.path), 'utf8')));
    expect(validate).toHaveBeenCalledOnce(); expect(logs).toContain('source assertion passed\n');
    expect(logs.some(log => log.includes('openspec_validate'))).toBe(true); expect(fetchSpy).not.toHaveBeenCalled();
  });
  it.each(['inline', 'file'] as const)('preserves own non-enumerable tool entries for an %s profile', async source => {
    const phase = await phaseRequest(); const tools = {};
    for (const [key, value] of Object.entries(phase.tools)) Object.defineProperty(tools, key, { value, enumerable: false });
    expect(() => preparePhaseVerification({ ...phase, tools })).not.toThrow();
    const result = await orchestrator.verifyPlanningConsumer({ agent: 'implementation_agent', selection: request.selection,
      profile: source === 'inline' ? phase.profile : await profileFile(phase.profile), tools });
    expect(producers[0]).toHaveBeenCalledOnce(); expect(producers[1]).not.toHaveBeenCalled();
    expect(result.classification).toBe('recorded_unverified');
  });
  it('still rejects inherited tool registry entries for a file profile', async () => {
    const phase = await phaseRequest();
    await expect(orchestrator.verifyPlanningConsumer({ agent: 'implementation_agent', selection: request.selection,
      profile: await profileFile(phase.profile), tools: Object.create(phase.tools) })).rejects.toThrow('phase_verification_tool_mismatch');
    expectNoChecks();
  });
  it.each(['replace', 'retarget'] as const)('rejects profile %s within the final return guard', async mode => {
    const phase = await phaseRequest(); let pin = await profileFile(phase.profile);
    const filename = path.join(root, pin.ref), replacement = filename + '.new';
    const bytes = (await fs.readFile(filename, 'utf8')) + ' ';
    await fs.writeFile(replacement, bytes);
    if (mode === 'retarget') {
      await fs.mkdir(path.join(root, 'other-profiles')); await fs.writeFile(path.join(root, 'other-profiles', 'consumer.json'), bytes);
      await fs.symlink(path.join(root, 'profiles'), path.join(root, 'profile-link'), process.platform === 'win32' ? 'junction' : 'dir');
      pin = { ...pin, ref: 'profile-link/consumer.json' };
    }
    const identity = nodeFs.statSync(filename), readSync = nodeFs.readSync;
    const verify = PlanningProgressCoordinator.prototype.verify; let observed = 0; let replaced = false;
    let restore = () => {};
    vi.spyOn(PlanningProgressCoordinator.prototype, 'verify').mockImplementation(async function (...args) {
      const result = await verify.apply(this, args);
      const spy = vi.spyOn(nodeFs, 'readSync').mockImplementation((...args) => {
        const count = Reflect.apply(readSync, nodeFs, args) as number;
        const stat = nodeFs.fstatSync(args[0]);
        // The final guard checks the profile snapshot and then the complete manifest.
        if (count > 0 && stat.ino === identity.ino && stat.dev === identity.dev && ++observed === 2) {
          if (mode === 'replace') nodeFs.renameSync(replacement, filename);
          else {
            nodeFs.unlinkSync(path.join(root, 'profile-link'));
            nodeFs.symlinkSync(path.join(root, 'other-profiles'), path.join(root, 'profile-link'), process.platform === 'win32' ? 'junction' : 'dir');
          }
          replaced = true;
        }
        return count;
      });
      restore = () => { spy.mockRestore(); syncBuiltinESMExports(); };
      syncBuiltinESMExports(); return result;
    });
    try {
      await expect(orchestrator.verifyPlanningConsumer({ agent: 'implementation_agent', selection: request.selection,
        profile: pin, tools: phase.tools })).rejects.toThrow('stale_context');
      expect(replaced).toBe(true);
    } finally { restore(); }
    const records = await history.list('AI-123', change);
    expect(records).toHaveLength(1); expect(records[0].classification).toBe('recorded_unverified');
  });
  it('guards profile-only inputs immediately before invoking a consumer tool', async () => {
    const phase = await phaseRequest();
    const originalRun = VerificationSession.prototype.run;
    const originalAssert = VerificationSession.prototype.assertCurrent;
    let running = false, changed = false;
    vi.spyOn(VerificationSession.prototype, 'run').mockImplementation(async function (...args) {
      running = true;
      return originalRun.apply(this, args);
    });
    vi.spyOn(VerificationSession.prototype, 'assertCurrent').mockImplementation(async function () {
      await originalAssert.call(this);
      if (running && !changed) { changed = true; await fs.writeFile(path.join(root, 'source.txt'), 'changed after async check'); }
    });
    await expect(orchestrator.verifyPlanningConsumer({ agent: 'implementation_agent', selection: request.selection,
      profile: phase.profile, tools: phase.tools })).rejects.toThrow('stale_context');
    expect(changed).toBe(true); expectNoChecks();
    expect(await history.list('AI-123', change)).toEqual([]);
  });
  it('rejects a profile-only input changed after history publication', async () => {
    const phase = await phaseRequest(); const original = PlanProgressStore.prototype.record;
    vi.spyOn(PlanProgressStore.prototype, 'record').mockImplementation(async function (...args) {
      const result = await original.apply(this, args);
      await fs.writeFile(path.join(root, 'source.txt'), 'changed after record');
      return result;
    });
    await expect(orchestrator.verifyPlanningConsumer({ agent: 'implementation_agent', selection: request.selection,
      profile: phase.profile, tools: phase.tools })).rejects.toThrow('stale_context');
    const records = await history.list('AI-123', change);
    expect(records).toHaveLength(1);
    expect(records[0].classification).toBe('recorded_unverified');
  });
  it('stops subsequent consumer checks when cancelled by a running tool', async () => {
    await scopedReports(); const phase = await phaseRequest(); const controller = new AbortController();
    producers[0].mockImplementation(async () => { controller.abort(); return { status: 'passed', exit_code: null, log: 'Cancelled' }; });
    await expect(orchestrator.verifyPlanningConsumer({ agent: 'validation_agent', selection: request.selection,
      profile: phase.profile, tools: phase.tools, signal: controller.signal })).rejects.toThrow('planning_progress_cancelled');
    expect(producers[1]).not.toHaveBeenCalled(); expect(await history.list('AI-123', change)).toEqual([]);
  });
  it('records a failed prerequisite without borrowing previous approvals', async () => {
    await scopedReports(); const phase = await phaseRequest();
    const first = await orchestrator.verifyPlanningConsumer({ agent: 'validation_agent', selection: request.selection,
      profile: phase.profile, tools: phase.tools });
    producers[0].mockResolvedValue({ status: 'failed', exit_code: null, log: 'Failed prerequisite' });
    const next = await orchestrator.verifyPlanningConsumer({ agent: 'validation_agent', selection: request.selection,
      profile: phase.profile, tools: phase.tools, previousRecordId: first.record_id });
    const record = await history.show('AI-123', change, next.record_id);
    expect(record.steps.every(step => step.recorded_status !== 'verified')).toBe(true);
  });
  it('rejects consumer verification when cancelled before preparing inputs', async () => {
    const phase = await phaseRequest(); const controller = new AbortController(); controller.abort();
    await expect(orchestrator.verifyPlanningConsumer({ agent: 'implementation_agent', selection: request.selection,
      profile: phase.profile, tools: phase.tools, signal: controller.signal })).rejects.toThrow('planning_progress_cancelled');
    expectNoChecks();
  });
  async function publishableReport(agent: 'implementation_agent' | 'critic_agent' | 'validation_agent' | 'delivery_agent') {
    const { criticInput, implementation, critic } = await scopedReports();
    const validation = (await new ValidationAgent().run({ ...criticInput.input, implementation_report: implementation,
      critic_report: critic }, await consumerContext('validation_agent'))).output;
    await write(manager.getValidationRef('AI-123', change), validation);
    const prepared = await orchestrator.preparePlanningConsumerInput({ agent, selection: request.selection });
    const context = await consumerContext(agent); context.envelope.run_id = 'publish-' + agent;
    const agents = { implementation_agent: new ImplementationAgent(), critic_agent: new CriticAgent(),
      validation_agent: new ValidationAgent(), delivery_agent: new DeliveryAgent() };
    const result = await agents[agent].run(prepared.input as never, context);
    const ref = agent === 'implementation_agent' ? manager.getImplementationRef('AI-123', change) : agent === 'critic_agent'
      ? manager.getCriticRef('AI-123', change) : agent === 'validation_agent' ? manager.getValidationRef('AI-123', change)
        : manager.getDeliveryClosureRef('AI-123', change);
    const now = new Date().toISOString();
    await manager.writeAgentRun('AI-123', change, { runtime_version: 1, created_at: now, updated_at: now,
      agent_run_id: context.envelope.run_id, agent_name: agent, ticket_key: 'AI-123', session_id: context.envelope.session_id,
      cycle_id: context.envelope.cycle_id, status: 'SUCCEEDED', started_at: now, ended_at: now, output_ref: ref });
    return { selection: request.selection, identity: { ticket_key: 'AI-123', change_name: change,
      producer_run_id: context.envelope.run_id, producer_agent: agent }, output: result.output, ref };
  }
  it.each(['implementation_agent', 'critic_agent', 'validation_agent', 'delivery_agent'] as const)(
    'publishes and seals an observed %s result under the active selection', async agent => {
      const publication = await publishableReport(agent);
      const result = await orchestrator.publishConsumerReport(publication);
      const output = await read(publication.ref);
      expect(result).toMatchObject({ published: true, classification: 'recorded_unverified' });
      expect(output.plan_verification.status).toBe('unverified');
      expect((await new ConsumerReportStore(root).captureBindings([{ ref: publication.ref,
        sha256: result.report_sha256, provenance: output.report_provenance }])).bindings).toHaveLength(1);
      if (agent === 'validation_agent') expect(output.archive_eligible).toBe(false);
      if (agent === 'delivery_agent') expect(output.archive_allowed).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled(); expectNoChecks();
    });
  it.each(['plan', 'producer', 'cycle'])('rejects incompatible publication %s without replacing the old report', async fault => {
    const publication = await publishableReport('validation_agent'); const old = await fs.readFile(path.join(root, publication.ref), 'utf8');
    if (fault === 'plan') publication.output.plan_verification!.revision = 'c'.repeat(64);
    if (fault === 'producer') publication.identity.producer_run_id = 'foreign-run';
    if (fault === 'cycle') publication.output.report_provenance!.cycle_id = 'cycle-002';
    await expect(orchestrator.publishConsumerReport(publication)).rejects.toThrow();
    expect(await fs.readFile(path.join(root, publication.ref), 'utf8')).toBe(old);
  });
  it('rejects a replan during publication staging and keeps the previous operational report', async () => {
    const publication = await publishableReport('validation_agent'); const old = await fs.readFile(path.join(root, publication.ref), 'utf8');
    const original = ContextFile.readAiContextFile; let changed = false;
    vi.spyOn(ContextFile, 'readAiContextFile').mockImplementation(async (...args) => {
      const result = await original(...args);
      if (!changed && args[1].endsWith('/operational.tmp')) {
        changed = true; await manager.writePlanningAiState('AI-123', change, { run_id: 'other-planning', has_effective_output: false });
      }
      return result;
    });
    await expect(orchestrator.publishConsumerReport(publication)).rejects.toThrow('stale_context');
    expect(changed).toBe(true); expect(await fs.readFile(path.join(root, publication.ref), 'utf8')).toBe(old);
  });
  it.each(['implementation_agent', 'critic_agent', 'validation_agent', 'delivery_agent'] as const)(
    'blocks previous archive authority when publishing %s', async agent => {
      const publication = await publishableReport(agent);
      await manager.writeChangeJson('AI-123', change, 'delivery', 'archive-decision.json', {
        planning_run_id: request.selection.planning_run_id, archive_ready: true, archive_allowed: true,
        worklog_allowed: true, approval_required: false, blocking_reasons: [],
      });
      const store = new RuntimeStore(); const state = (await store.getChangeRuntime('AI-123', change))!;
      await store.saveChangeRuntime({ ...state, archive_eligible: true });
      await orchestrator.publishConsumerReport(publication);
      expect(await new ApprovalManager().evaluateArchiveGovernance(change)).toMatchObject({ governed: true, allowed: false });
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  it.each(['decision', 'change'] as const)('revokes prior %s authority and keeps it blocked after legacy overwrite and replan', async authority => {
    const publication = await publishableReport('implementation_agent');
    // Restore a legacy-only starting state: no earlier v2 publication/barrier in this fixture.
    await fs.rm(path.join(root, manager.getConsumerArchiveBarrierRef('AI-123', change)), { recursive: true });
    for (const ref of [manager.getCriticRef('AI-123', change), manager.getValidationRef('AI-123', change)]) await fs.unlink(path.join(root, ref));
    const legacy = structuredClone(publication.output); delete legacy.plan_verification; delete legacy.report_provenance;
    await write(publication.ref, legacy);
    await manager.writeChangeJson('AI-123', change, 'delivery', 'archive-decision.json', {
      planning_run_id: request.selection.planning_run_id, archive_ready: true, archive_allowed: authority === 'decision',
      worklog_allowed: true, approval_required: false, blocking_reasons: [],
    });
    const store = new RuntimeStore(); const state = (await store.getChangeRuntime('AI-123', change))!;
    await store.saveChangeRuntime({ ...state, archive_eligible: authority === 'change' });
    expect(await new ApprovalManager().evaluateArchiveGovernance(change)).toMatchObject({ allowed: true });
    await orchestrator.publishConsumerReport(publication);
    expect(await new ApprovalManager().evaluateArchiveGovernance(change)).toMatchObject({ allowed: false });
    await write(publication.ref, legacy); await planRequest();
    expect(await new ApprovalManager().evaluateArchiveGovernance(change)).toMatchObject({ allowed: false,
      reason: expect.stringContaining('v2 consumer publication') });
  });
  it('blocks a barrier created during the final archive-decision read', async () => {
    await manager.writeChangeJson('AI-123', change, 'delivery', 'archive-decision.json', {
      planning_run_id: request.selection.planning_run_id, archive_allowed: true, archive_ready: true,
      worklog_allowed: true, blocking_reasons: [],
    });
    const ref = manager.getArchiveDecisionRef('AI-123', change);
    const original = ArtifactManager.prototype.readJsonRef; let reads = 0;
    vi.spyOn(ArtifactManager.prototype, 'readJsonRef').mockImplementation(async function (...args) {
      const result = await original.apply(this, args);
      if (args[0] === ref && ++reads === 2) await fs.mkdir(path.join(root, manager.getConsumerArchiveBarrierRef('AI-123', change)), { recursive: true });
      return result;
    });
    expect(await new ApprovalManager().evaluateArchiveGovernance(change)).toMatchObject({ allowed: false,
      reason: expect.stringContaining('v2 consumer publication') });
    expect(reads).toBe(2);
  });
  it('does not reuse an already approved archive request for a published v2 output', async () => {
    const publication = await publishableReport('validation_agent'); const approvals = new ApprovalManager();
    const approval = await approvals.ensureApproval({ ticketKey: 'AI-123', changeName: change,
      sessionId: publication.output.report_provenance!.session_id, scope: 'archive', reason: 'Earlier approval', evidenceRefs: [] });
    const store = new RuntimeStore();
    await store.saveApprovalRequest({ ...approval, status: 'APPROVED', resolved_at: new Date().toISOString() });
    const state = (await store.getChangeRuntime('AI-123', change))!;
    await store.saveChangeRuntime({ ...state, archive_eligible: true });
    await manager.writeChangeJson('AI-123', change, 'delivery', 'archive-decision.json', {
      planning_run_id: request.selection.planning_run_id, archive_allowed: true, archive_ready: true,
      worklog_allowed: true, blocking_reasons: [], approval_id: approval.approval_id, approval_status: 'APPROVED',
    });
    await orchestrator.publishConsumerReport(publication);
    expect((await approvals.findApprovalById(approval.approval_id))!.status).toBe('APPROVED');
    expect(await approvals.evaluateArchiveGovernance(change)).toMatchObject({ allowed: false });
  });
  it('refuses to approve pending archive requests after a v2 publication', async () => {
    const publication = await publishableReport('validation_agent'); const approvals = new ApprovalManager();
    const approval = await approvals.ensureApproval({ ticketKey: 'AI-123', changeName: change,
      sessionId: publication.output.report_provenance!.session_id, scope: 'archive', reason: 'Fixture request', evidenceRefs: [] });
    await orchestrator.publishConsumerReport(publication);
    await expect(approvals.resolveApproval(approval.approval_id, 'APPROVED')).rejects.toThrow('v2 consumer publication');
    expect((await approvals.findApprovalById(approval.approval_id))!.status).toBe('PENDING');
  });
  it('blocks pre-barrier v2 artifacts and fails closed when a report cannot be inspected', async () => {
    await scopedReports(); await fs.rm(path.join(root, manager.getConsumerArchiveBarrierRef('AI-123', change)), { recursive: true });
    const approvals = new ApprovalManager();
    expect(await approvals.evaluateArchiveGovernance(change)).toMatchObject({ allowed: false, reason: expect.stringContaining('v2 consumer publication') });
    await fs.writeFile(path.join(root, manager.getImplementationRef('AI-123', change)), '{invalid');
    expect(await approvals.evaluateArchiveGovernance(change)).toMatchObject({ allowed: false, reason: expect.stringContaining('could not be verified') });
  });
  it.each(['implementation_agent', 'critic_agent', 'validation_agent', 'delivery_agent'] as const)(
    'rejects missing and wrongly typed fields in %s before replacing its output', async agent => {
      const publication = await publishableReport(agent);
      const old = await fs.readFile(path.join(root, publication.ref), 'utf8').catch(error => {
        if (error.code === 'ENOENT') return null; throw error;
      });
      const field = { implementation_agent: 'changes_applied', critic_agent: 'findings', validation_agent: 'checks', delivery_agent: 'closure_summary' }[agent];
      for (const invalid of [undefined, 'invalid']) {
        const output = { ...publication.output, [field]: invalid };
        await expect(orchestrator.publishConsumerReport({ ...publication, output })).rejects.toThrow('consumer_report_invalid_schema');
      }
      const runRef = manager.toProjectRelative(new RuntimeStore().getAgentRunsDir('AI-123', change, root));
      await expect(fs.stat(path.join(root, runRef, publication.identity.producer_run_id, 'consumer-report'))).rejects.toMatchObject({ code: 'ENOENT' });
      if (old !== null) expect(await fs.readFile(path.join(root, publication.ref), 'utf8')).toBe(old);
      else await expect(fs.stat(path.join(root, publication.ref))).rejects.toMatchObject({ code: 'ENOENT' });
    });
  it('rejects the metadata-only Implementation report before publication and preserves usable Critic input', async () => {
    const publication = await publishableReport('implementation_agent'); const old = await fs.readFile(path.join(root, publication.ref), 'utf8');
    await expect(orchestrator.publishConsumerReport({ ...publication, output: {
      plan_verification: publication.output.plan_verification, report_provenance: publication.output.report_provenance,
    } })).rejects.toThrow('consumer_report_invalid_schema');
    expect(await fs.readFile(path.join(root, publication.ref), 'utf8')).toBe(old);
    const prepared = await orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection });
    await expect(new CriticAgent().run(prepared.input, await consumerContext('critic_agent'))).resolves.toMatchObject({ status: 'SUCCEEDED' });
  });
  it('rejects malformed stored report structure before preparing a consumer', async () => {
    await scopedReports(); const ref = manager.getImplementationRef('AI-123', change); const value = await read(ref);
    delete value.changes_applied; await fs.writeFile(path.join(root, ref), JSON.stringify(value));
    await expect(orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection })).rejects.toThrow('consumer_report_invalid_schema');
  });
  async function executionRequest(agent: 'validation_agent' | 'delivery_agent' = 'validation_agent') {
    await publishableReport(agent);
    const phase = await phaseRequest();
    for (const binding of phase.profile.bindings) binding.phase = agent === 'validation_agent' ? 'validation' : 'delivery';
    return { agent, selection: request.selection, profile: phase.profile, tools: phase.tools,
      context: await consumerContext(agent), timeoutMs: 10000 };
  }
  async function executionFailure(pending: Promise<unknown>) {
    const error = await pending.catch(error => error);
    expect(error).toBeInstanceOf(ConsumerExecutionError);
    expect(await read(error.run_ref)).toMatchObject({ agent_run_id: error.run_id, status: 'FAILED' });
    return error as ConsumerExecutionError;
  }
  it.each(['validation_agent', 'delivery_agent'] as const)('executes opt-in %s with a fresh run, checks and sealed output', async agent => {
    const input = await executionRequest(agent);
    const result = await orchestrator.executePlanningConsumer(input);
    expect(result.status).toBe('SUCCEEDED');
    expect(result.run_id).not.toBe(input.context.envelope.run_id);
    expect(await read(result.run_ref)).toMatchObject({ status: 'SUCCEEDED', output_ref: result.publication.operational_ref,
      verification_ref: result.verification.path, planning_run_id: input.selection.planning_run_id });
    expect(result.output.report_provenance?.producer_run_id).toBe(result.run_id);
    expect(result.verification.executed_check_ids).toHaveLength(3);
    for (const producer of producers) expect(producer).toHaveBeenCalledOnce();
    expect((await new ConsumerReportStore(root).captureBindings([{ ref: result.publication.operational_ref,
      sha256: result.publication.report_sha256, provenance: result.output.report_provenance! }])).bindings).toHaveLength(1);
    expect(await new ApprovalManager().evaluateArchiveGovernance(change)).toMatchObject({ allowed: false });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it.each(['validation_agent', 'delivery_agent'] as const)('executes opt-in %s with a pinned file profile', async agent => {
    const input = await executionRequest(agent); const ref = 'execution-profile.json';
    const content = JSON.stringify(input.profile); await fs.writeFile(path.join(root, ref), content);
    const result = await orchestrator.executePlanningConsumer({ ...input, profile: { ref, sha256: sha256(content) } });
    expect(result.verification.profile_binding).toMatchObject({ ref, sha256: sha256(content) });
    expect((await read(result.run_ref)).profile_binding).toEqual(result.verification.profile_binding);
  });
  it('captures execution context and enforces read-only permissions with RUNNING persisted before invocation', async () => {
    const input = await executionRequest(); const original = ValidationAgent.prototype.run;
    const spy = vi.spyOn(ValidationAgent.prototype, 'run').mockImplementation(async function (prepared, context) {
      const dir = manager.toProjectRelative(new RuntimeStore().getAgentRunsDir('AI-123', change, root));
      expect(await read(`${dir}/${context.envelope.run_id}.json`)).toMatchObject({ status: 'RUNNING' });
      expect(context.envelope.constraints).toMatchObject({ canEditCode: false, canEditSpecs: false, canArchive: false, canCommentJira: false });
      expect(context.envelope.autonomy_level).toBe('L0_OBSERVE');
      return original.call(this, prepared, context);
    });
    const pending = orchestrator.executePlanningConsumer(input);
    input.context.envelope.cycle_id = 'mutated'; input.context.ticket.key = 'foreign';
    const result = await pending;
    expect(result.output.report_provenance?.cycle_id).toBe('cycle-001'); expect(spy).toHaveBeenCalledOnce();
  });
  it.each(['implementation_agent', 'critic_agent'] as const)('rejects mutating execution role %s before invocation', async agent => {
    const input = await executionRequest();
    await expect(orchestrator.executePlanningConsumer({ ...input, agent: agent as never })).rejects.toThrow(); expectNoChecks();
  });
  it.each(['context', 'cycle', 'profile', 'own-output'] as const)('rejects execution preflight mismatch in %s', async fault => {
    const input = await executionRequest(); const spy = vi.spyOn(ValidationAgent.prototype, 'run');
    const dir = new RuntimeStore().getAgentRunsDir('AI-123', change, root); const before = await fs.readdir(dir);
    if (fault === 'context') input.context.timerSession.notes = 'not the active context';
    if (fault === 'cycle') input.context.envelope.cycle_id = 'other-cycle';
    if (fault === 'profile') input.profile.plan_sha256 = 'f'.repeat(64);
    if (fault === 'own-output') input.profile.bindings[0].input_refs = [manager.getValidationRef('AI-123', change)];
    await expect(orchestrator.executePlanningConsumer(input)).rejects.toThrow();
    expect(await fs.readdir(dir)).toEqual(before); expect(spy).not.toHaveBeenCalled(); expectNoChecks();
  });
  it('rejects execution already cancelled without invoking consumers or checks', async () => {
    const input = await executionRequest(); const controller = new AbortController(); controller.abort();
    const spy = vi.spyOn(ValidationAgent.prototype, 'run');
    await expect(orchestrator.executePlanningConsumer({ ...input, signal: controller.signal })).rejects.toThrow('cancelled');
    expect(spy).not.toHaveBeenCalled(); expectNoChecks();
  });
  it.each(['cancel', 'timeout'] as const)('rejects a late consumer result after execution %s', async mode => {
    const input = await executionRequest(); const controller = new AbortController();
    const previous = await fs.readFile(path.join(root, manager.getValidationRef('AI-123', change)), 'utf8');
    let entered!: () => void; const started = new Promise<void>(resolve => { entered = resolve; });
    let release!: (value: Awaited<ReturnType<ValidationAgent['run']>>) => void;
    const late = new Promise<Awaited<ReturnType<ValidationAgent['run']>>>(resolve => { release = resolve; });
    let observed!: Awaited<ReturnType<ValidationAgent['run']>>;
    const original = ValidationAgent.prototype.run;
    vi.spyOn(ValidationAgent.prototype, 'run').mockImplementation(async function (...args) {
      observed = await original.apply(this, args); entered(); return late;
    });
    const pending = orchestrator.executePlanningConsumer({ ...input, signal: controller.signal, timeoutMs: mode === 'timeout' ? 1000 : 10000 });
    const failure = executionFailure(pending); await started;
    if (mode === 'cancel') controller.abort();
    const error = await failure; release(observed); await late;
    expect(await fs.readFile(path.join(root, manager.getValidationRef('AI-123', change)), 'utf8')).toBe(previous);
    expect((await read(error.run_ref)).output_ref).toBeUndefined(); expectNoChecks();
  });
  it.each(['throw', 'invalid-output', 'foreign-producer', 'envelope', 'replan'] as const)('fails the execution run on %s before publication', async fault => {
    const input = await executionRequest(); const previous = await fs.readFile(path.join(root, manager.getValidationRef('AI-123', change)), 'utf8');
    const original = ValidationAgent.prototype.run;
    vi.spyOn(ValidationAgent.prototype, 'run').mockImplementation(async function (...args) {
      if (fault === 'throw') throw new Error('fixture error');
      const result = await original.apply(this, args);
      if (fault === 'invalid-output') delete (result.output as Partial<typeof result.output>).checks;
      if (fault === 'foreign-producer') result.output.report_provenance!.producer_run_id = 'another-producer';
      if (fault === 'envelope') result.status = 'FAILED';
      if (fault === 'replan') await manager.writePlanningAiState('AI-123', change, { run_id: 'new-plan', has_effective_output: false });
      return result;
    });
    await executionFailure(orchestrator.executePlanningConsumer(input));
    expect(await fs.readFile(path.join(root, manager.getValidationRef('AI-123', change)), 'utf8')).toBe(previous); expectNoChecks();
  });
  it('invalidates execution when a profile source changes during post-execution verification', async () => {
    const input = await executionRequest(); const previous = await fs.readFile(path.join(root, manager.getValidationRef('AI-123', change)), 'utf8');
    producers[0].mockImplementation(async () => { await fs.writeFile(path.join(root, 'source.txt'), 'changed');
      return { status: 'passed', exit_code: 0, log: 'Changed source' }; });
    await executionFailure(orchestrator.executePlanningConsumer(input));
    expect(producers[1]).not.toHaveBeenCalled();
    expect(await fs.readFile(path.join(root, manager.getValidationRef('AI-123', change)), 'utf8')).toBe(previous);
  });
  it.each(['edit', 'add'] as const)('rejects execution when Validation specs %s during checks', async mode => {
    const input = await executionRequest();
    producers[0].mockImplementation(async () => {
      const specs = path.join(root, 'openspec', 'changes', change, 'specs');
      const entries = await fs.readdir(specs);
      if (mode === 'edit') await fs.appendFile(path.join(specs, entries[0], 'spec.md'), '\nChanged during verification');
      else { await fs.mkdir(path.join(specs, 'new-capability')); await fs.writeFile(path.join(specs, 'new-capability', 'spec.md'), 'Added'); }
      return { status: 'passed', exit_code: null, log: 'Changed specs' };
    });
    await executionFailure(orchestrator.executePlanningConsumer(input)); expect(producers[1]).not.toHaveBeenCalled();
  });
  it('fails execution cancelled during an uncooperative verification tool and ignores its late success', async () => {
    const input = await executionRequest(); const controller = new AbortController();
    let entered!: () => void; const started = new Promise<void>(resolve => { entered = resolve; });
    let release!: (value: { status: 'passed'; exit_code: null; log: string }) => void;
    const late = new Promise<{ status: 'passed'; exit_code: null; log: string }>(resolve => { release = resolve; });
    producers[0].mockImplementation(async () => { entered(); return late; });
    const original = PlanningProgressCoordinator.prototype.verify; let background!: Promise<unknown>;
    vi.spyOn(PlanningProgressCoordinator.prototype, 'verify').mockImplementation(function (...args) {
      background = original.apply(this, args); return background as ReturnType<typeof original>;
    });
    const failure = executionFailure(orchestrator.executePlanningConsumer({ ...input, signal: controller.signal }));
    await started; controller.abort(); await failure;
    release({ status: 'passed', exit_code: null, log: 'Too late' });
    await background.catch(() => {});
    expect(producers[1]).not.toHaveBeenCalled(); expect(await history.list('AI-123', change)).toEqual([]);
  });
  it('publishes read-only diagnostics with failed checks without claiming verified completion', async () => {
    const input = await executionRequest(); producers[0].mockResolvedValue({ status: 'failed', exit_code: null, log: 'Failed check' });
    const result = await orchestrator.executePlanningConsumer(input);
    const record = await history.show('AI-123', change, result.verification.record_id);
    expect(record.steps.every(step => step.recorded_status !== 'verified')).toBe(true);
    expect(result.output.plan_verification?.status).toBe('unverified');
    expect(result.publication.published).toBe(true);
  });
  it('marks execution FAILED when publication fails after producer success was persisted', async () => {
    const input = await executionRequest(); const old = await fs.readFile(path.join(root, manager.getValidationRef('AI-123', change)), 'utf8');
    const original = fs.writeFile.bind(fs);
    vi.spyOn(fs, 'writeFile').mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('/consumer-report/operational.tmp')) throw new Error('disk error');
      return original(...args);
    });
    await executionFailure(orchestrator.executePlanningConsumer(input));
    expect(await fs.readFile(path.join(root, manager.getValidationRef('AI-123', change)), 'utf8')).toBe(old);
  });
  it('fails execution without publishing when persisting SUCCEEDED fails', async () => {
    const input = await executionRequest(); const old = await fs.readFile(path.join(root, manager.getValidationRef('AI-123', change)), 'utf8');
    const original = nodeFs.writeFileSync;
    const spy = vi.spyOn(nodeFs, 'writeFileSync').mockImplementation((...args) => {
      if (String(args[0]).endsWith('.tmp') && String(args[1]).includes('"status": "SUCCEEDED"')) throw new Error('run write failed');
      return Reflect.apply(original, nodeFs, args);
    });
    syncBuiltinESMExports();
    try { await executionFailure(orchestrator.executePlanningConsumer(input)); }
    finally { spy.mockRestore(); syncBuiltinESMExports(); }
    expect(await fs.readFile(path.join(root, manager.getValidationRef('AI-123', change)), 'utf8')).toBe(old);
  });
  it.each(['invalid-id', 'absent-record'] as const)('EXEC-01 rejects %s history before invoking execution', async kind => {
    const input = await executionRequest(); const spy = vi.spyOn(ValidationAgent.prototype, 'run');
    const previousRecordId = kind === 'invalid-id' ? 'invalid' : '11111111-1111-4111-8111-111111111111';
    await expect(orchestrator.executePlanningConsumer({ ...input, previousRecordId })).rejects.toThrow();
    expect(spy).not.toHaveBeenCalled(); expectNoChecks();
  });
  it('EXEC-01 rejects an oversized combined profile/spec manifest before invoking execution', async () => {
    const input = await executionRequest(); const spy = vi.spyOn(ValidationAgent.prototype, 'run');
    await fs.writeFile(path.join(root, 'source.txt'), 'x'.repeat(3 * 1024 * 1024));
    const specs = path.join(root, 'openspec', 'changes', change, 'specs');
    const entries = await fs.readdir(specs); await fs.appendFile(path.join(specs, entries[0], 'spec.md'), '\n' + 'x'.repeat(2 * 1024 * 1024));
    await expect(orchestrator.executePlanningConsumer(input)).rejects.toThrow();
    expect(spy).not.toHaveBeenCalled(); expectNoChecks();
  });
  it('EXEC-01 rejects an own-output alias added by automatic spec capture before execution', async () => {
    const input = await executionRequest(); const spy = vi.spyOn(ValidationAgent.prototype, 'run');
    const specs = path.join(root, 'openspec', 'changes', change, 'specs'); const entries = await fs.readdir(specs);
    const filename = path.join(specs, entries[0], 'spec.md'); await fs.unlink(filename);
    await fs.link(path.join(root, manager.getValidationRef('AI-123', change)), filename);
    await expect(orchestrator.executePlanningConsumer(input)).rejects.toThrow('consumer_execution_profile_references_previous_output');
    expect(spy).not.toHaveBeenCalled(); expectNoChecks();
  });
  it('EXEC-02 rejects a dangling link replacing an absent specs directory', async () => {
    const directory = path.join(root, 'openspec', 'changes', change, 'specs'); await fs.rm(directory, { recursive: true });
    const captured = await captureConsumerValidationInputs(root, change, new AbortController().signal);
    await fs.symlink(path.join(root, 'missing-spec-directory'), directory, process.platform === 'win32' ? 'junction' : 'dir');
    expect(() => captured.guard()).toThrow();
  });
  it('EXEC-03 validates captured specs and tasks without reopening them in the agent', async () => {
    const input = await executionRequest(); let inAgent = false; const reads: string[] = [];
    const readFile = fs.readFile.bind(fs); const original = ValidationAgent.prototype.run;
    vi.spyOn(fs, 'readFile').mockImplementation(async (...args) => {
      if (inAgent && /(?:spec|tasks)\.md$/.test(String(args[0]))) reads.push(String(args[0]));
      return readFile(...args);
    });
    vi.spyOn(ValidationAgent.prototype, 'run').mockImplementation(async function (...args) {
      inAgent = true;
      try { return await original.apply(this, args); } finally { inAgent = false; }
    });
    const result = await orchestrator.executePlanningConsumer(input);
    expect(result.output).toMatchObject({ checks: expect.arrayContaining([{ name: 'openspec_validate', status: 'passed', details: expect.any(String) }]) });
    expect(reads).toEqual([]);
  });
  it('keeps execution successful when cancellation arrives during post-commit cleanup', async () => {
    const input = await executionRequest(); const controller = new AbortController(); const unlink = fs.unlink.bind(fs);
    vi.spyOn(fs, 'unlink').mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('/consumer-report/receipt.tmp')) { controller.abort(); throw new Error('cleanup'); }
      return unlink(...args);
    });
    const result = await orchestrator.executePlanningConsumer({ ...input, signal: controller.signal });
    expect(result.publication).toMatchObject({ published: true, cleanup_pending: true });
    expect((await read(result.run_ref)).status).toBe('SUCCEEDED');
  });
  it('requires a persisted producer and seal rather than accepting matching metadata alone', async () => {
    const prepared = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
    const output = (await new ImplementationAgent().run(prepared.input, await consumerContext('implementation_agent'))).output;
    const filename = path.join(root, manager.getImplementationRef('AI-123', change));
    await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename, JSON.stringify(output));
    await expect(orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection })).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled(); expectNoChecks();
  });
  it('returns verified binding references after constructing a new orchestrator', async () => {
    const { implementation } = await scopedReports();
    const prepared = await new AgentOrchestrator(root).preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection });
    expect(prepared.report_bindings).toHaveLength(1);
    expect(prepared.report_bindings[0]).toMatchObject({ producer_agent: 'implementation_agent',
      producer_run_id: implementation.report_provenance!.producer_run_id });
    expect(prepared.input.implementation_report).toEqual(implementation);
    expect(prepared.input.implementation_report.plan_verification!.status).toBe('unverified');
  });
  it.each(['run', 'artifact', 'receipt'] as const)('rejects a missing persisted %s during preparation', async part => {
    await scopedReports();
    const before = await orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection });
    const binding = before.report_bindings[0];
    await fs.unlink(path.join(root, binding[`${part}_ref`]));
    await expect(orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection })).rejects.toThrow();
  });
  it.each(['run', 'artifact', 'receipt'] as const)('rejects late %s changes after binding validation', async part => {
    await scopedReports();
    const before = await orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection });
    const ref = before.report_bindings[0][`${part}_ref`];
    const tasksPath = path.join(root, 'openspec', 'changes', change, 'tasks.md');
    const original = ContextFile.readAiContextFile; let reads = 0;
    vi.spyOn(ContextFile, 'readAiContextFile').mockImplementation(async (...args) => {
      const value = await original(...args);
      if (args[1] === tasksPath && ++reads === 4) await fs.appendFile(path.join(root, ref), ' ');
      return value;
    });
    await expect(orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection })).rejects.toThrow('stale_context');
    expect(reads).toBe(4); expectNoChecks();
  });
  it('rejects required reports from a replaced Planning run despite an identical plan hash', async () => {
    const { implementation } = await scopedReports();
    const previous = request.selection; request = await planRequest();
    expect(request.selection.plan_sha256).toBe(previous.plan_sha256);
    expect(request.selection.planning_run_id).not.toBe(previous.planning_run_id);
    await expect(orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection }))
      .rejects.toThrow('consumer_report_scope_mismatch');
    expect(await read(manager.getImplementationRef('AI-123', change))).toEqual(implementation);
  });
  it.each(['planning_run_id', 'session_id'] as const)('excludes optional feedback from another %s with a trace and without rewriting it', async field => {
    const { critic } = await scopedReports();
    critic.report_provenance![field] = 'previous';
    const ref = manager.getCriticRef('AI-123', change); await write(ref, critic);
    const result = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
    expect(result.input.previous_critic_report).toBeUndefined();
    expect(result.excluded_feedback).toEqual([{ ref, producer_run_id: critic.report_provenance!.producer_run_id,
      reason: field === 'planning_run_id' ? 'different_planning_run' : 'different_session' }]);
    expect(await read(ref)).toEqual(critic);
  });
  it.each(['workspace_root', 'ticket_key', 'change_name', 'producer_agent', 'plan_sha256'] as const)(
    'rejects optional feedback with incompatible %s rather than hiding it as old feedback', async field => {
      const { critic } = await scopedReports();
      Object.assign(critic.report_provenance!, { [field]: field === 'workspace_root' ? path.join(root, 'other')
        : field === 'producer_agent' ? 'implementation_agent' : field === 'plan_sha256' ? '0'.repeat(64) : 'other' });
      critic.report_provenance!.planning_run_id = 'previous';
      await write(manager.getCriticRef('AI-123', change), critic);
      await expect(orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection }))
        .rejects.toThrow('consumer_report_scope_mismatch');
    });
  it.each(['planning_run_id', 'session_id', 'workspace_root', 'ticket_key', 'change_name', 'producer_agent'] as const)(
    'rejects required report scope mismatch in %s', async field => {
      const { implementation } = await scopedReports();
      Object.assign(implementation.report_provenance!, { [field]: field === 'workspace_root' ? path.join(root, 'other')
        : field === 'producer_agent' ? 'critic_agent' : 'other' });
      await write(manager.getImplementationRef('AI-123', change), implementation);
      await expect(orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection }))
        .rejects.toThrow('consumer_report_scope_mismatch');
    });
  it.each(['implementation_agent', 'critic_agent'] as const)('rejects unbound v2 reports in scoped preparation for %s', async agent => {
    const { implementation, critic } = await scopedReports();
    const output = agent === 'implementation_agent' ? critic : implementation; delete output.report_provenance;
    await write(agent === 'implementation_agent' ? manager.getCriticRef('AI-123', change) : manager.getImplementationRef('AI-123', change), output);
    await expect(orchestrator.preparePlanningConsumerInput({ agent, selection: request.selection }))
      .rejects.toThrow('consumer_report_scope_mismatch');
  });
  it.each([
    ['critic_agent', 'implementation_report'],
    ['validation_agent', 'implementation_report'], ['validation_agent', 'critic_report'],
    ['delivery_agent', 'implementation_report'], ['delivery_agent', 'critic_report'], ['delivery_agent', 'validation_report'],
  ] as const)('rejects another cycle in %s at %s independently', async (agent, field) => {
    const { criticInput, implementation, critic } = await scopedReports();
    const validation = (await new ValidationAgent().run({ ...criticInput.input, implementation_report: implementation,
      critic_report: critic }, await consumerContext('validation_agent'))).output;
    const input = structuredClone({ ...criticInput.input, implementation_report: implementation,
      critic_report: critic, validation_report: validation });
    input[field].report_provenance!.cycle_id = 'other-cycle';
    const consumer = agent === 'critic_agent' ? new CriticAgent() : agent === 'validation_agent' ? new ValidationAgent() : new DeliveryAgent();
    const runner = vi.spyOn(ValidationRunner.prototype, 'runChangeValidation');
    await expect(consumer.run(input, await consumerContext(agent))).rejects.toThrow('consumer_report_scope_mismatch');
    expect(runner).not.toHaveBeenCalled(); expect(fetchSpy).not.toHaveBeenCalled();
  });
  it.each(['planning_run_id', 'session_id'] as const)('excludes Validation feedback from another %s independently', async field => {
    const { criticInput, implementation, critic } = await scopedReports();
    const validation = (await new ValidationAgent().run({ ...criticInput.input, implementation_report: implementation,
      critic_report: critic }, await consumerContext('validation_agent'))).output;
    validation.report_provenance![field] = 'previous';
    const ref = manager.getValidationRef('AI-123', change); await write(ref, validation);
    const prepared = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
    expect(prepared.input.previous_critic_report).toEqual(critic);
    expect(prepared.input.previous_validation_report).toBeUndefined();
    expect(prepared.excluded_feedback).toEqual([{ ref, producer_run_id: validation.report_provenance!.producer_run_id,
      reason: field === 'planning_run_id' ? 'different_planning_run' : 'different_session' }]);
    expect(await read(ref)).toEqual(validation);
  });
  it('allows same-scope feedback from a different cycle without treating it as completion evidence', async () => {
    const { critic } = await scopedReports();
    const prepared = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
    const context = await consumerContext('implementation_agent'); context.envelope.cycle_id = 'cycle-002';
    const output = (await new ImplementationAgent().run(prepared.input, context)).output;
    expect(prepared.input.previous_critic_report).toEqual(critic);
    expect(output.report_provenance!.cycle_id).toBe('cycle-002');
    expect(output.plan_verification!.status).toBe('unverified');
  });
  it.each(['agent_name', 'workspace_root', 'ticket_key', 'change_name', 'session_id'] as const)(
    'rejects execution context mismatch in %s before invocation', async field => {
      const prepared = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
      const context = await consumerContext('implementation_agent');
      Object.assign(context.envelope, { [field]: field === 'workspace_root' ? os.tmpdir()
        : field === 'agent_name' ? 'critic_agent' : 'other' });
      await expect(new ImplementationAgent().run(prepared.input, context)).rejects.toThrow('consumer_execution_scope_mismatch');
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  it('rejects downgrading a scoped report to an unbound direct input', async () => {
    const { criticInput } = await scopedReports(); delete criticInput.input.consumer_scope;
    await expect(new CriticAgent().run(criticInput.input, await consumerContext('critic_agent')))
      .rejects.toThrow('consumer_report_scope_mismatch');
  });
  it.each(['critic_agent', 'validation_agent', 'delivery_agent'] as const)('rejects missing required reports for %s', async agent => {
    await expect(orchestrator.preparePlanningConsumerInput({ agent, selection: request.selection })).rejects.toThrow();
  });
  it.each(['implementation_agent', 'critic_agent'] as const)('rejects legacy feedback/report mixing for %s', async agent => {
    await write(agent === 'implementation_agent' ? manager.getCriticRef('AI-123', change) : manager.getImplementationRef('AI-123', change), {});
    await expect(orchestrator.preparePlanningConsumerInput({ agent, selection: request.selection })).rejects.toThrow('consumer_report_plan_mismatch');
  });
  it.each(['ticket_key', 'change_name', 'planning_run_id', 'plan_id', 'revision', 'plan_sha256'] as const)(
    'rejects incompatible consumer selection %s', async key => {
      request.selection[key] = key === 'revision' || key === 'plan_sha256' ? '0'.repeat(64) : 'other';
      await expect(orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection })).rejects.toThrow();
      expectNoChecks();
    });
  it('rejects an obsolete consumer run even when the baseline content is identical', async () => {
    const selection = request.selection; await planRequest();
    await expect(orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection })).rejects.toThrow();
  });
  it('captures the consumer request before awaiting selection', async () => {
    const selection = structuredClone(request.selection);
    const input = { agent: 'implementation_agent' as const, selection };
    const pending = orchestrator.preparePlanningConsumerInput(input);
    selection.plan_id = 'replaced'; Object.assign(input, { agent: 'delivery_agent' });
    const result = await pending;
    expect(result.agent).toBe('implementation_agent'); expect(result.selection).toEqual(request.selection);
  });
  it('prepares inputs from its own workspace while cwd points to a foreign project', async () => {
    await withForeignSession(async foreign => {
      process.chdir(foreign);
      const result = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
      expect(result.selection).toEqual(request.selection); expect(process.cwd()).toBe(foreign);
      await expect(fs.stat(path.join(foreign, '.openspec/runtime'))).rejects.toMatchObject({ code: 'ENOENT' });
    });
  });
  it.each(['report', 'planning-state', 'cancellation'])('rejects %s changes while preparing report inputs', async fault => {
    const initial = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
    const output = (await new ImplementationAgent().run(initial.input, await consumerContext('implementation_agent'))).output;
    const ref = manager.getImplementationRef('AI-123', change); await write(ref, output);
    const original = ContextFile.readAiContextFile; let changed = false; const controller = new AbortController();
    vi.spyOn(ContextFile, 'readAiContextFile').mockImplementation(async (...args) => {
      const value = await original(...args);
      if (!changed && String(args[1]) === path.join(root, ref)) {
        changed = true;
        if (fault === 'report') await write(ref, { ...output, tasks_remaining: ['changed-during-read'] });
        if (fault === 'planning-state') await manager.writePlanningAiState('AI-123', change, { run_id: 'replacement', has_effective_output: false });
        if (fault === 'cancellation') controller.abort();
      }
      return value;
    });
    await expect(orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection, signal: controller.signal })).rejects.toThrow();
    expect(changed).toBe(true);
  });
  it('rejects cancellation before preparation', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection, signal: controller.signal })).rejects.toThrow('planning_progress_cancelled');
  });
  it('keeps ordinary runAgent on its legacy path', async () => {
    const result = await orchestrator.runAgent('implementation_agent');
    expect(result.artifact_refs).toContain(manager.getImplementationRef('AI-123', change));
    const report = await read(manager.getImplementationRef('AI-123', change));
    expect(report).not.toHaveProperty('plan_verification');
  });

  it('rejects optional feedback that appears after the report set was captured', async () => {
    const original = ContextFile.readAiContextFile; let taskReads = 0;
    const tasksPath = path.join(root, 'openspec', 'changes', change, 'tasks.md');
    vi.spyOn(ContextFile, 'readAiContextFile').mockImplementation(async (...args) => {
      const value = await original(...args);
      // Selection capture and revalidation precede the report snapshot; the next validation sees a new report.
      if (String(args[1]) === tasksPath && ++taskReads === 3) await write(manager.getCriticRef('AI-123', change), {});
      return value;
    });
    await expect(orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection })).rejects.toThrow('planning_consumer_reports_changed');
  });
  it('rejects non-consumer agents before reading selection artifacts', async () => {
    const input = { agent: 'planning_agent', selection: request.selection };
    await expect(orchestrator.preparePlanningConsumerInput(input as never)).rejects.toThrow();
  });

  it.each(['report', 'optional', 'cancel', 'baseline', 'session'])('rejects late %s changes during the last baseline read', async fault => {
    const initial = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
    const output = (await new ImplementationAgent().run(initial.input, await consumerContext('implementation_agent'))).output;
    output.tasks_remaining = ['old'];
    const ref = manager.getImplementationRef('AI-123', change); await write(ref, output);
    const tasksPath = path.join(root, 'openspec', 'changes', change, 'tasks.md');
    const controller = new AbortController(); const original = ContextFile.readAiContextFile; let taskReads = 0;
    vi.spyOn(ContextFile, 'readAiContextFile').mockImplementation(async (...args) => {
      const value = await original(...args);
      if (String(args[1]) === tasksPath && ++taskReads === 4) {
        if (fault === 'report') await write(ref, { ...output, tasks_remaining: ['new'] }); // Same byte length, different digest.
        if (fault === 'optional') await write(manager.getCriticRef('AI-123', change), { plan_verification: output.plan_verification });
        if (fault === 'cancel') controller.abort();
        if (fault === 'baseline') await manager.writePlanningAiState('AI-123', change, { run_id: 'replacement', has_effective_output: false });
        if (fault === 'session') await saveActiveSession({ ...(await getActiveSession(root))!, jira_issue_key: 'OTHER-1' }, root);
      }
      return value;
    });
    await expect(orchestrator.preparePlanningConsumerInput({ agent: fault === 'optional' ? 'implementation_agent' : 'critic_agent',
      selection: request.selection, signal: controller.signal })).rejects.toThrow(fault === 'cancel' ? 'planning_progress_cancelled'
        : fault === 'optional' ? 'planning_consumer_reports_changed' : 'stale_context');
    expect(taskReads).toBe(4); expectNoChecks();
  });
  it.each(['directory', 'oversized', 'external-link'])('rejects a late %s replacement in the bounded final read', async fault => {
    const initial = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
    const output = (await new ImplementationAgent().run(initial.input, await consumerContext('implementation_agent'))).output;
    const ref = manager.getImplementationRef('AI-123', change); await write(ref, output);
    const filename = path.join(root, ref), tasksPath = path.join(root, 'openspec', 'changes', change, 'tasks.md');
    const foreign = await fs.mkdtemp(path.join(os.tmpdir(), 'outside-preparation-'));
    const external = path.join(foreign, 'report.json'); await fs.writeFile(external, JSON.stringify(output));
    try {
      const original = ContextFile.readAiContextFile; let taskReads = 0;
      vi.spyOn(ContextFile, 'readAiContextFile').mockImplementation(async (...args) => {
        const value = await original(...args);
        if (String(args[1]) === tasksPath && ++taskReads === 4) {
          await fs.rm(filename);
          if (fault === 'directory') await fs.mkdir(filename);
          if (fault === 'oversized') await fs.writeFile(filename, Buffer.alloc(4 * 1024 * 1024 + 1));
          if (fault === 'external-link') await fs.symlink(external, filename);
        }
        return value;
      });
      await expect(orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection }))
        .rejects.toThrow(fault === 'directory' ? 'context_limit_or_nonfile' : fault === 'external-link' ? 'symlink_outside_workspace' : 'stale_context');
      expect(taskReads).toBe(4);
    } finally { await fs.rm(foreign, { recursive: true, force: true }); }
  });
  it.skipIf(process.platform === 'win32')('rejects a late FIFO without blocking the final read', async () => {
    const initial = await orchestrator.preparePlanningConsumerInput({ agent: 'implementation_agent', selection: request.selection });
    const output = (await new ImplementationAgent().run(initial.input, await consumerContext('implementation_agent'))).output;
    const ref = manager.getImplementationRef('AI-123', change); await write(ref, output);
    const filename = path.join(root, ref), tasksPath = path.join(root, 'openspec', 'changes', change, 'tasks.md');
    const original = ContextFile.readAiContextFile; let taskReads = 0;
    vi.spyOn(ContextFile, 'readAiContextFile').mockImplementation(async (...args) => {
      const value = await original(...args);
      if (String(args[1]) === tasksPath && ++taskReads === 4) {
        await fs.rm(filename); await promisify(execFile)('mkfifo', [filename], { timeout: 2000 });
      }
      return value;
    });
    await expect(orchestrator.preparePlanningConsumerInput({ agent: 'critic_agent', selection: request.selection })).rejects.toThrow('context_limit_or_nonfile');
    expect(taskReads).toBe(4);
  });
  it('stops verification if cancelled at the end of shared baseline selection', async () => {
    const controller = new AbortController(); const original = ContextFile.readAiContextFile; let taskReads = 0;
    const tasksPath = path.join(root, 'openspec', 'changes', change, 'tasks.md');
    vi.spyOn(ContextFile, 'readAiContextFile').mockImplementation(async (...args) => {
      const value = await original(...args);
      if (String(args[1]) === tasksPath && ++taskReads === 2) controller.abort();
      return value;
    });
    await expect(orchestrator.verifyPlanningProgress({ ...request, signal: controller.signal })).rejects.toThrow('planning_progress_cancelled');
    expectNoChecks(); expect(await history.list('AI-123', change)).toEqual([]);
  });

});
