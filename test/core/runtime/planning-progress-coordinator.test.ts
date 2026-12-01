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
import { commandResultAdapter, openSpecValidationAdapter, type VerificationProducer } from '../../../src/core/runtime/validation/VerificationSession.js';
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
});
