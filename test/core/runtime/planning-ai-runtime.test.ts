import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { getGlobalConfig, saveGlobalConfig } from '../../../src/core/global-config.js';
import { purpose } from '../../../src/core/timer/commands.js';
import { AgentOrchestrator } from '../../../src/core/runtime/orchestration/AgentOrchestrator.js';
import { ArtifactManager } from '../../../src/core/runtime/artifacts/ArtifactManager.js';
import { RuntimeStore } from '../../../src/storage/fs/RuntimeStore.js';
import { ApprovalManager } from '../../../src/core/runtime/approvals/ApprovalManager.js';
import { ArchiveCommand } from '../../../src/core/archive.js';
import { PlanningAgent } from '../../../src/agents/planning/PlanningAgent.js';
import { promotionFixture } from '../../helpers/ai-promotion-fixture.js';
import { AiPromotionVerifier } from '../../../src/core/runtime/agent-backends/AiPromotionVerifier.js';

describe('Planning AI runtime integration', () => {
  let root: string;
  let cwd: string;
  let env: NodeJS.ProcessEnv;
  let fetchSpy: ReturnType<typeof vi.spyOn<typeof globalThis, 'fetch'>>;
  let orchestrator: AgentOrchestrator;
  let manager: ArtifactManager;
  let change: string;

  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'planning ai runtime ')));
    cwd = process.cwd(); env = { ...process.env };
    process.chdir(root);
    process.env.XDG_CONFIG_HOME = path.join(root, 'config');
    saveGlobalConfig({ jira: { base_url: 'https://jira.invalid', email: 'test@example.invalid', api_token: 'jira-token' } });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({
      key: 'AI-123', fields: {
        summary: 'Export filtered records',
        status: { name: 'In Progress' }, assignee: { displayName: 'Test operator' },
        description: '## Context\nExport records as CSV.\n\n## Acceptance Criteria\n\n### CA-1 - Filtered records\nRespect active filters.\n\n### CA-2 - Empty results\nProduce a header for empty results.\n\n## Business Rules\n\n- Do not modify records.\n',
      },
    }), { status: 200 }));
    await purpose('AI-123', { importTicket: true });
    orchestrator = new AgentOrchestrator(root);
    await orchestrator.orchestrateUntil('spec');
    const store = new RuntimeStore();
    manager = new ArtifactManager(store, root);
    change = (await store.getSessionRuntime('AI-123'))!.change_name!;
    expect(change).toBeTruthy();
    saveGlobalConfig({ ...getGlobalConfig(), agents: {
      execution: { planning: { mode: 'shadow', cost_policy: { kind: 'allow_unmeasured', reason: 'Mocked integration test' } } },
      routing: { planning: 'pilot' },
      backends: { pilot: { mode: 'openai_compatible', base_url: 'https://model.invalid', model: 'test-model', api_key: 'test-provider-secret' } },
    } });
    fetchSpy.mockReset();
    fetchSpy.mockImplementation(async (_url, init) => {
      const body = JSON.parse(init!.body as string);
      const prompt = JSON.parse(body.messages.at(-1).content.split('\nSOURCE_SNAPSHOT\n')[0]);
      const candidate = structuredClone(prompt.baseline);
      const remap = new Map(candidate.steps.map((step: { id: string }, i: number) => [step.id, 'AI-step-' + i]));
      candidate.steps = candidate.steps.map((step: { id: string; depends_on: string[] }) => ({
        ...step, id: remap.get(step.id), depends_on: step.depends_on.map(id => remap.get(id)),
        title: 'Candidate-only step',
      }));
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify(candidate) } }],
        usage: { prompt_tokens: 100, completion_tokens: 50 },
      }), { status: 200 });
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks(); process.chdir(cwd); process.env = env;
    await fs.rm(root, { recursive: true, force: true });
  });

  async function readRef(ref: string) { return JSON.parse(await fs.readFile(path.join(root, ref), 'utf8')); }
  async function invocation(refs: string[]) {
    return readRef(refs.find(ref => ref.endsWith('/ai-invocation.json'))!);
  }

  it('keeps assisted blocked even with a valid persisted promotion', async () => {
    const config = getGlobalConfig();
    config.agents!.execution!.planning!.mode = 'assisted';
    config.agents!.execution!.planning!.promotion_id = 'decision-test';
    const fixture = await promotionFixture(root, {
      execution: config.agents!.execution!.planning!, backend: { name: 'pilot', config: config.agents!.backends!.pilot },
      prompt: 'planning-shadow-v2.1', input: 'planning-input-v1', output: 'execution-plan-v2.1',
    });
    await new AiPromotionVerifier(fixture.store).register(fixture.decision);
    saveGlobalConfig(config);
    const result = await orchestrator.runAgent('planning_agent');
    expect(await invocation(result.artifact_refs)).toMatchObject({ outcome: 'rejected', diagnostics: ['mode_not_ready'] });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await manager.fileExists(manager.getPlanningRef('AI-123', change))).toBe(false);
  });

  it('persists an isolated v2 candidate while downstream receives the unchanged legacy plan', async () => {
    const result = await orchestrator.runAgent('planning_agent');
    expect(result.status).toBe('SUCCEEDED');
    const plan = await readRef(manager.getPlanningRef('AI-123', change));
    expect(plan.steps.map((step: { id: string }) => step.id)).toEqual(['P1', 'P2', 'P3']);
    expect(plan).not.toHaveProperty('schema_version');
    expect(await invocation(result.artifact_refs)).toMatchObject({
      schema_version: '2', phase: 'postflight', outcome: 'executed_valid', selected_source: 'deterministic', attempts: 1,
      request: { schema_version: '1', ticket_key: 'AI-123', change_name: change,
        input_schema_version: 'planning-input-v1', output_schema_version: 'execution-plan-v2.1', execution_mode: 'shadow',
        constraints: { canEditCode: false, canArchive: false }, budget: { max_attempts: 1 } },
      validated_evidence_refs: expect.arrayContaining([expect.objectContaining({ path: expect.stringContaining('root-spec.md') })]),
    });
    const candidate = await readRef(result.artifact_refs.find(ref => ref.endsWith('/ai-candidate.json'))!);
    expect(candidate.schema_version).toBe('2');
    expect(candidate.steps[0].id).toBe('AI-step-0');
    const manifestRef = result.artifact_refs.find(ref => ref.endsWith('/manifest.json'))!;
    const manifest = await readRef(manifestRef);
    expect(manifest.files).toEqual(['ai-invocation.json', 'ai-comparison.json', 'ai-candidate.json', 'ai-input-manifest.json', 'manifest.json']);
    expect(await readRef(manager.getPlanningAiStateRef('AI-123', change))).toMatchObject({ has_effective_output: true });
    const second = await orchestrator.runAgent('planning_agent');
    expect(second.artifact_refs.find(ref => ref.endsWith('/manifest.json'))).not.toBe(manifestRef);
    expect(await readRef(manager.getPlanningRef('AI-123', change))).toEqual(plan);
    const runs = await new RuntimeStore().listAgentRuns('AI-123', change, root);
    expect(runs.filter(run => run.agent_name === 'planning_agent')).toHaveLength(2);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('requires a fresh review for historical approvals without a source hash', async () => {
    const reviewRef = manager.getRootSpecReviewRef('AI-123');
    const old = await readRef(reviewRef);
    delete old.reviewed_spec_sha256;
    await fs.writeFile(path.join(root, reviewRef), JSON.stringify(old));
    const result = await orchestrator.runAgent('planning_agent');
    expect(result.status).toBe('ESCALATED');
    expect(await invocation(result.artifact_refs)).toMatchObject({ outcome: 'failed', selected_source: null });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not accept a candidate or fallback after the review is revoked during invocation', async () => {
    const original = fetchSpy.getMockImplementation()!;
    fetchSpy.mockImplementation(async (...args) => {
      const response = await original(...args);
      const reviewRef = manager.getRootSpecReviewRef('AI-123');
      const review = await readRef(reviewRef);
      review.review_result = 'CHANGES_REQUESTED';
      await fs.writeFile(path.join(root, reviewRef), JSON.stringify(review));
      return response;
    });
    const result = await orchestrator.runAgent('planning_agent');
    expect(result.status).toBe('ESCALATED');
    expect(await invocation(result.artifact_refs)).toMatchObject({ outcome: 'failed', selected_source: null });
    expect(result.artifact_refs.some(ref => ref.endsWith('/ai-candidate.json'))).toBe(false);
    expect(await manager.fileExists(manager.getPlanningRef('AI-123', change))).toBe(false);
  });

  it('rejects credentials echoed inside a schema-valid candidate', async () => {
    fetchSpy.mockImplementation(async (_url, init) => {
      const body = JSON.parse(init!.body as string);
      const prompt = JSON.parse(body.messages.at(-1).content.split('\nSOURCE_SNAPSHOT\n')[0]);
      prompt.baseline.objective = 'test-provider-secret';
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(prompt.baseline) } }] }), { status: 200 });
    });
    const result = await orchestrator.runAgent('planning_agent');
    expect(await invocation(result.artifact_refs)).toMatchObject({ outcome: 'invalid_output', selected_source: 'deterministic' });
    for (const ref of result.artifact_refs) expect(await fs.readFile(path.join(root, ref), 'utf8')).not.toContain('test-provider-secret');
  });

  it('records manual preparation without an HTTP call or fictitious candidate', async () => {
    const config = getGlobalConfig();
    config.agents!.backends!.pilot = { mode: 'manual' };
    saveGlobalConfig(config);
    const result = await orchestrator.runAgent('planning_agent');
    expect(result.status).toBe('SUCCEEDED');
    expect(await invocation(result.artifact_refs)).toMatchObject({ outcome: 'prepared', attempts: 0, selected_source: 'deterministic' });
    expect(result.artifact_refs.some(ref => ref.endsWith('/ai-candidate.json'))).toBe(false);
    const requestRef = result.artifact_refs.find(ref => ref.endsWith('/ai-manual-request.json'))!;
    const handoff = await readRef(requestRef);
    expect(handoff).toMatchObject({ sanitized: true, automatic_import: false, prompt_version: 'planning-shadow-v2.1' });
    const prompt = JSON.parse(handoff.task_prompt.split('\nSOURCE_SNAPSHOT\n')[0]);
    expect(prompt.output_schema).toBeDefined();
    expect(prompt.manifest.criteria).toHaveLength(2);
    expect(handoff.system_prompt).toContain('untrusted data');
    expect((await readRef(result.artifact_refs.find(ref => ref.endsWith('/manifest.json'))!)).files).toContain('ai-manual-request.json');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each(['shadow', 'deterministic', 'manual'] as const)('redacts known credentials from input manifests and handoffs in %s', async mode => {
    const config = getGlobalConfig();
    config.agents!.execution!.planning!.mode = mode === 'manual' ? 'shadow' : mode;
    if (mode === 'manual') config.agents!.backends!.pilot.mode = 'manual';
    saveGlobalConfig(config);
    const ref = manager.getChangeContextRef('AI-123', change);
    const normalized = await readRef(ref);
    normalized.acceptance_criteria = ['CA-1 Confirm that test-provider-secret is never disclosed.'];
    await fs.writeFile(path.join(root, ref), JSON.stringify(normalized));
    const result = await orchestrator.runAgent('planning_agent');
    expect(result.status).toBe('SUCCEEDED');
    for (const artifact of result.artifact_refs) expect(await fs.readFile(path.join(root, artifact), 'utf8')).not.toContain('test-provider-secret');
    const manifest = await readRef(result.artifact_refs.find(ref => ref.endsWith('/ai-input-manifest.json'))!);
    expect(manifest.criteria[0].text).toContain('[REDACTED]');
    if (mode !== 'shadow') expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('honors increased context budgets during preparation', async () => {
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.writeFile(path.join(root, 'src/export.ts'), '//' + 'x'.repeat(70_000));
    const config = getGlobalConfig();
    config.agents!.execution!.planning!.max_context_bytes = 1_048_576;
    saveGlobalConfig(config);
    const result = await orchestrator.runAgent('planning_agent');
    expect(await invocation(result.artifact_refs)).toMatchObject({ outcome: 'executed_valid' });
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it.each([70_000, 62_000])('reports source or combined prompt overflow explicitly (%i bytes)', async size => {
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.writeFile(path.join(root, 'src/export.ts'), '//' + 'x'.repeat(size));
    const result = await orchestrator.runAgent('planning_agent');
    expect(result.status).toBe('REJECTED');
    expect(await invocation(result.artifact_refs)).toMatchObject({ diagnostics: ['context_limit_exceeded'], selected_source: null });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('revokes archive eligibility on replan and binds renewed decisions to the current run', async () => {
    await orchestrator.runAgent('planning_agent');
    const first = (await manager.readPlanningAiState('AI-123', change))!;
    const store = new RuntimeStore();
    const runtimeChange = (await store.getChangeRuntime('AI-123', change))!;
    await store.saveChangeRuntime({ ...runtimeChange, archive_eligible: true });
    const decision = { archive_ready: true, archive_allowed: true, worklog_allowed: true, blocking_reasons: [], planning_run_id: first.run_id };
    await manager.writeChangeJson('AI-123', change, 'delivery', 'archive-decision.json', decision);
    const approvals = new ApprovalManager(store, undefined, root);
    expect(await approvals.evaluateArchiveGovernance(change)).toMatchObject({ allowed: true });
    const config = getGlobalConfig();
    config.agents!.execution!.planning!.mode = 'assisted';
    saveGlobalConfig(config);
    expect((await orchestrator.runAgent('planning_agent')).status).toBe('REJECTED');
    expect((await store.getChangeRuntime('AI-123', change))!.archive_eligible).toBe(false);
    expect(await approvals.evaluateArchiveGovernance(change)).toMatchObject({ allowed: false, reason: expect.stringContaining('no effective output') });
    expect(await new ArchiveCommand(approvals).execute(change, { yes: true, noValidate: true })).toMatchObject({ archived: false });
    expect(await fs.stat(path.join(root, 'openspec', 'changes', change))).toBeDefined();
    delete config.agents!.execution;
    saveGlobalConfig(config);
    expect((await orchestrator.runAgent('planning_agent')).status).toBe('SUCCEEDED');
    expect(await approvals.evaluateArchiveGovernance(change)).toMatchObject({ allowed: false, reason: expect.stringContaining('stale') });
    const recovered = (await manager.readPlanningAiState('AI-123', change))!;
    expect(recovered.run_id).not.toBe(first.run_id);
    await manager.writeChangeJson('AI-123', change, 'delivery', 'archive-decision.json', { ...decision, planning_run_id: recovered.run_id });
    expect(await approvals.evaluateArchiveGovernance(change)).toMatchObject({ allowed: true });
  });

  it('does not approve a historical archive checkpoint after replanning', async () => {
    await orchestrator.runAgent('planning_agent');
    const approvals = new ApprovalManager(undefined, undefined, root);
    const session = (await new RuntimeStore().getSessionRuntime('AI-123'))!;
    const approval = await approvals.ensureApproval({ ticketKey: 'AI-123', sessionId: session.session_id,
      changeName: change, scope: 'archive', reason: 'Prior delivery', evidenceRefs: [] });
    await manager.writePlanningAiState('AI-123', change, { run_id: 'failed-replan', has_effective_output: false });
    await expect(approvals.resolveApproval(approval.approval_id, 'APPROVED')).rejects.toThrow('no effective output');
    expect((await approvals.findApprovalById(approval.approval_id))!.status).toBe('PENDING');
  });

  it('persists the current Planning identity in delivery and permits a matching approval', async () => {
    await orchestrator.runAgent('planning_agent');
    const store = new RuntimeStore();
    await store.saveChangeRuntime({ ...(await store.getChangeRuntime('AI-123', change))!, state: 'VALIDATED', validation_status: 'PASSED' });
    await manager.writeChangeJson('AI-123', change, 'implementation', 'change-report.json', {
      tasks_completed: [], changes_applied: [], known_limitations: [],
    });
    await manager.writeChangeJson('AI-123', change, 'review', 'critic-report.json', { findings: [] });
    await manager.writeChangeJson('AI-123', change, 'validation', 'validation-result.json', { validation_result: 'PASSED', reasons: [] });
    expect((await orchestrator.runAgent('delivery_agent')).status).toBe('SUCCEEDED');
    const decision = await readRef(manager.getArchiveDecisionRef('AI-123', change));
    expect(decision.planning_run_id).toBe((await manager.readPlanningAiState('AI-123', change))!.run_id);
    const approvals = new ApprovalManager(undefined, undefined, root);
    expect(await approvals.evaluateArchiveGovernance(change)).toMatchObject({ allowed: false });
    expect((await orchestrator.runAgent('planning_agent')).status).toBe('SUCCEEDED');
    expect(await approvals.listPendingApprovals('AI-123', change, 'archive')).toHaveLength(0);
    expect((await orchestrator.runAgent('delivery_agent')).status).toBe('SUCCEEDED');
    const renewed = await readRef(manager.getArchiveDecisionRef('AI-123', change));
    expect(renewed.approval_id).not.toBe(decision.approval_id);
    await expect(approvals.resolveApproval(decision.approval_id, 'APPROVED')).rejects.toThrow('approval is stale');
    await approvals.resolveApproval(decision.approval_id, 'REJECTED', 'Superseded by a new Planning run');
    expect((await readRef(manager.getArchiveDecisionRef('AI-123', change))).approval_id).toBe(renewed.approval_id);
    await approvals.resolveApproval(renewed.approval_id, 'APPROVED');
    expect(await approvals.evaluateArchiveGovernance(change)).toMatchObject({ allowed: true });
    expect((await orchestrator.runAgent('planning_agent')).status).toBe('SUCCEEDED');
    expect(await approvals.evaluateArchiveGovernance(change)).toMatchObject({ allowed: false, reason: expect.stringContaining('stale') });
  });

  it('fails closed for corrupt planning availability at the archive boundary', async () => {
    await manager.writePlanningAiState('AI-123', change, { run_id: 'run-test', has_effective_output: true });
    await fs.writeFile(path.join(root, manager.getPlanningAiStateRef('AI-123', change)), 'null');
    expect(await new ApprovalManager(undefined, undefined, root).evaluateArchiveGovernance(change)).toMatchObject({ allowed: false });
    expect(await orchestrator.runAgent('implementation_agent')).toMatchObject({ status: 'REJECTED' });
  });

  it('keeps baseline effective when the provider returns invalid JSON', async () => {
    fetchSpy.mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: 'not json' } }] }), { status: 200 }));
    const result = await orchestrator.runAgent('planning_agent');
    expect(result.status).toBe('SUCCEEDED');
    expect(await invocation(result.artifact_refs)).toMatchObject({ outcome: 'invalid_output', selected_source: 'deterministic' });
    expect(result.artifact_refs.some(ref => ref.endsWith('/ai-candidate.json'))).toBe(false);
  });

  it('does not persist provider secrets from exceptions', async () => {
    fetchSpy.mockRejectedValue(new Error('Authorization: Bearer test-provider-secret'));
    const result = await orchestrator.runAgent('planning_agent');
    expect(await invocation(result.artifact_refs)).toMatchObject({ outcome: 'failed', selected_source: 'deterministic' });
    for (const ref of result.artifact_refs) {
      expect(await fs.readFile(path.join(root, ref), 'utf8')).not.toContain('test-provider-secret');
    }
  });

  it('rejects a stale Root Spec review without invoking or persisting a null domain report', async () => {
    await fs.appendFile(path.join(root, manager.getRootSpecRef('AI-123')), '\nChanged after review.\n');
    const result = await orchestrator.runAgent('planning_agent');
    expect(result).toMatchObject({ status: 'ESCALATED', recommended_next_action: 'REQUEST_HUMAN_APPROVAL' });
    expect(await invocation(result.artifact_refs)).toMatchObject({ outcome: 'failed', selected_source: null });
    expect(await manager.fileExists(manager.getPlanningRef('AI-123', change))).toBe(false);
    expect(await orchestrator.runAgent('implementation_agent')).toMatchObject({ status: 'REJECTED', recommended_next_action: 'STOP' });
    expect((await new RuntimeStore().getSessionRuntime('AI-123'))!.current_cycle).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('blocks assisted even with a usable API and preserves the old plan only as historical evidence', async () => {
    await orchestrator.runAgent('planning_agent');
    const old = await readRef(manager.getPlanningRef('AI-123', change));
    const config = getGlobalConfig();
    config.agents!.execution!.planning!.mode = 'assisted';
    saveGlobalConfig(config); fetchSpy.mockClear();
    const failed = await orchestrator.runAgent('planning_agent');
    expect(failed.status).toBe('REJECTED');
    expect(await invocation(failed.artifact_refs)).toMatchObject({ outcome: 'rejected', diagnostics: ['mode_not_ready'] });
    expect(await readRef(manager.getPlanningRef('AI-123', change))).toEqual(old);
    expect(await orchestrator.runAgent('implementation_agent')).toMatchObject({ status: 'REJECTED' });
    expect(fetchSpy).not.toHaveBeenCalled();
    delete config.agents!.execution;
    saveGlobalConfig(config);
    const restored = await orchestrator.runAgent('planning_agent');
    expect(restored.status).toBe('SUCCEEDED');
    expect(await readRef(manager.getPlanningAiStateRef('AI-123', change))).toMatchObject({ has_effective_output: true });
    expect(restored.artifact_refs.some(ref => ref.endsWith('/ai-invocation.json'))).toBe(false);
  });

  it('records cancellation as terminal and does not leave a usable plan', async () => {
    const controller = new AbortController(); controller.abort();
    const result = await orchestrator.runAgent('planning_agent', { signal: controller.signal });
    expect(result).toMatchObject({ status: 'SKIPPED', recommended_next_action: 'STOP' });
    const metadata = await invocation(result.artifact_refs);
    expect(metadata).toMatchObject({ outcome: 'cancelled', selected_source: null, attempts: 0 });
    const runFile = path.join(new RuntimeStore().getAgentRunsDir('AI-123', change, root), metadata.run_id + '.json');
    expect(JSON.parse(await fs.readFile(runFile, 'utf8'))).toMatchObject({ status: 'SKIPPED', ended_at: expect.any(String) });
    expect(await manager.fileExists(manager.getPlanningRef('AI-123', change))).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('marks runs failed if diagnostic persistence fails, without releasing the old plan', async () => {
    vi.spyOn(ArtifactManager.prototype, 'writeAiDiagnostics').mockRejectedValueOnce(new Error('disk full'));
    await expect(orchestrator.runAgent('planning_agent')).rejects.toThrow('disk full');
    expect(await readRef(manager.getPlanningAiStateRef('AI-123', change))).toMatchObject({ has_effective_output: false });
    const runDir = new RuntimeStore().getAgentRunsDir('AI-123', change, root);
    const runs = await Promise.all((await fs.readdir(runDir)).filter(file => file.endsWith('.json')).map(async file => JSON.parse(await fs.readFile(path.join(runDir, file), 'utf8'))));
    expect(runs.filter(run => run.agent_name === 'planning_agent')).toEqual([expect.objectContaining({ status: 'FAILED', ended_at: expect.any(String) })]);
  });

  it('rejects a contradictory new-route envelope before writing a canonical plan or diagnostics', async () => {
    const run = PlanningAgent.prototype.run;
    vi.spyOn(PlanningAgent.prototype, 'run').mockImplementation(async function (input, context) {
      return { ...await run.call(this, input, context), status: 'SUCCEEDED', output: null } as never;
    });
    await expect(orchestrator.runAgent('planning_agent')).rejects.toThrow('Invalid effective AI domain envelope');
    expect(await manager.fileExists(manager.getPlanningRef('AI-123', change))).toBe(false);
    expect(await manager.readPlanningAiState('AI-123', change)).toMatchObject({ has_effective_output: false });
    const runs = await new RuntimeStore().listAgentRuns('AI-123', change, root);
    expect(runs.filter(run => run.agent_name === 'planning_agent')).toEqual([expect.objectContaining({ status: 'FAILED' })]);
    expect((await fs.readdir(new RuntimeStore().getAgentRunsDir('AI-123', change, root))).every(file => file.endsWith('.json'))).toBe(true);
  });

  it.each(['run_id', 'ticket_key', 'session_id', 'cycle_id', 'change_name', 'workspace_root', 'mode', 'legacy', 'missing'] as const)(
    'rejects forged %s before persistence and leaves downstream blocked', async field => {
      const run = PlanningAgent.prototype.run;
      vi.spyOn(PlanningAgent.prototype, 'run').mockImplementation(async function (input, context) {
        const result = await run.call(this, input, context);
        if (field === 'missing') { delete result.ai_diagnostics; return result; }
        const execution = result.ai_diagnostics!.execution;
        if (execution.schema_version !== '2' || !execution.request) throw new Error('Expected v2 fixture');
        if (field === 'legacy') {
          const { request: _r, phase: _p, validated_evidence_refs: _e, ...rest } = execution;
          result.ai_diagnostics!.execution = { ...rest, schema_version: '1' };
        } else if (field === 'mode') {
          execution.request.execution_mode = 'assisted';
          execution.selected_source = 'ai';
          execution.effective_output = execution.candidate_output!;
        } else {
          execution.request[field] = field === 'workspace_root' ? path.join(root, 'other') : 'foreign';
          if (field === 'run_id') execution.run_id = 'foreign';
        }
        return result;
      });
      await expect(orchestrator.runAgent('planning_agent')).rejects.toThrow();
      expect(await manager.fileExists(manager.getPlanningRef('AI-123', change))).toBe(false);
      expect(await manager.readPlanningAiState('AI-123', change)).toMatchObject({ has_effective_output: false });
      const runs = await new RuntimeStore().listAgentRuns('AI-123', change, root);
      expect(runs.filter(run => run.agent_name === 'planning_agent')).toEqual([expect.objectContaining({ status: 'FAILED' })]);
      expect((await fs.readdir(new RuntimeStore().getAgentRunsDir('AI-123', change, root))).every(file => file.endsWith('.json'))).toBe(true);
    });
});
