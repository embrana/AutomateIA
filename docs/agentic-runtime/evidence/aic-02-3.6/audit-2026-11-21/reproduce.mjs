import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const repo = process.cwd();
const mod = relative => import(pathToFileURL(path.join(repo, 'dist', relative)).href);
const { saveGlobalConfig, getGlobalConfig } = await mod('core/global-config.js');
const { purpose } = await mod('core/timer/commands.js');
const { getActiveSession, clearActiveSession } = await mod('core/timer/store.js');
const { AgentOrchestrator } = await mod('core/runtime/orchestration/AgentOrchestrator.js');
const { RuntimeStore } = await mod('storage/fs/RuntimeStore.js');
const { ArtifactManager } = await mod('core/runtime/artifacts/ArtifactManager.js');
const { PlanProgressStore } = await mod('core/runtime/planning/PlanProgressStore.js');
const { parseProgressPlan, progressPlanHash } = await mod('core/runtime/planning/progress-contracts.js');
const { createAiResultSchema } = await mod('core/runtime/agent-backends/ai-contracts.js');
const { z } = await import(pathToFileURL(path.join(repo, 'node_modules/zod/index.js')).href);
const parents = [];
const originalFetch = globalThis.fetch, originalLog = console.log, originalEnv = { ...process.env };
console.log = () => {};
const results = { observed_at: new Date().toISOString(), platform: process.platform, node: process.version, probes: {} };
async function outcome(fn) {
  try { return { ok: true, result: await fn() }; }
  catch (error) { return { ok: false, error: error.message }; }
}
async function fixture(alias = false) {
  const parent = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'audit-coordinator-')));
  parents.push(parent);
  const real = path.join(parent, 'actual');
  await fs.mkdir(real);
  const root = alias ? path.join(parent, 'alias') : real;
  if (alias) await fs.symlink(real, root, process.platform === 'win32' ? 'junction' : 'dir');
  process.chdir(root);
  process.env.XDG_CONFIG_HOME = path.join(real, 'config');
  process.env.OPENSPEC_TELEMETRY = '0'; process.env.DO_NOT_TRACK = '1';
  saveGlobalConfig({ jira: { base_url: 'https://jira.invalid', email: 'test@example.invalid', api_token: 'fixture' } });
  let fetches = 0;
  globalThis.fetch = async () => {
    if (fetches++) throw new Error('Unexpected network call');
    return new Response(JSON.stringify({ key: 'AI-123', fields: {
      summary: 'Export filtered records', status: { name: 'In Progress' },
      description: '## Context\nExport records.\n\n## Acceptance Criteria\n\n### CA-1 - Filter records\nRespect active filters.\n\n## Business Rules\n\n- Keep data unchanged.\n',
    } }), { status: 200 });
  };
  await purpose('AI-123', { importTicket: true });
  const orchestrator = new AgentOrchestrator(root);
  await orchestrator.orchestrateUntil('spec');
  const runtime = new RuntimeStore(), manager = new ArtifactManager(runtime, root);
  const change = (await runtime.getSessionRuntime('AI-123')).change_name;
  await fs.writeFile(path.join(real, 'source.txt'), 'source');
  saveGlobalConfig({ ...getGlobalConfig(), agents: { execution: { planning: { mode: 'deterministic' } } } });
  const planning = await orchestrator.runAgent('planning_agent');
  assert.equal(planning.status, 'SUCCEEDED');
  const read = async ref => JSON.parse(await fs.readFile(path.join(root, ref), 'utf8'));
  const plan = parseProgressPlan((await read(planning.artifact_refs.find(ref => ref.endsWith('/ai-comparison.json')))).baseline);
  const state = await manager.readPlanningAiState('AI-123', change);
  let calls = 0;
  const checks = {};
  const required_checks = plan.steps.flatMap(step => step.completion_checks.map(check => {
    checks[check.id] = { producer: 'host', command_or_check_id: check.id, kind: check.kind,
      type: check.kind === 'test' ? 'command' : 'structured_check', run: async () => {
        calls++;
        return { status: 'passed', exit_code: check.kind === 'test' ? 0 : null, log: 'Observed fixture result' };
      } };
    return { step_id: step.id, check_id: check.id, kind: check.kind, producer: 'host', command_or_check_id: check.id };
  }));
  const request = { selection: { ticket_key: 'AI-123', change_name: change, planning_run_id: state.run_id,
    plan_id: plan.plan_id, revision: plan.revision, plan_sha256: progressPlanHash(plan) },
  policy: { schema_version: '1', policy_id: 'reviewed-host-policy', revision: 'b'.repeat(64), plan_id: plan.plan_id,
    plan_revision: plan.revision, plan_sha256: progressPlanHash(plan), required_checks }, inputRefs: ['source.txt'], checks };
  return { root, real, orchestrator, planning, request, read, plan, change, calls: () => calls,
    history: new PlanProgressStore(root) };
}
try {
  {
    const f = await fixture(true);
    const result = await outcome(() => f.orchestrator.verifyPlanningProgress(f.request));
    assert.equal(result.error, 'planning_progress_invocation_mismatch');
    assert.equal(f.calls(), 0);
    results.probes.workspace_alias = { planning_status: f.planning.status, same_real_directory: await fs.realpath(f.root) === f.real,
      verification: result.error, check_calls: f.calls() };
  }
  {
    const a = await fixture();
    const b = await fixture();
    assert.equal(a.change, b.change);
    await clearActiveSession(a.root);
    assert.equal(await getActiveSession(a.root), null);
    assert.equal(process.cwd(), b.real);
    assert.equal((await getActiveSession()).cwd, b.real);
    const saved = await a.orchestrator.verifyPlanningProgress(a.request);
    const view = await a.history.show('AI-123', a.change, saved.record_id);
    assert.equal(a.calls(), 3);
    assert.ok(view.steps.every(step => step.recorded_status === 'verified'));
    results.probes.foreign_active_workspace = { destination_has_active_session: false, active_session_is_foreign: true,
      record_succeeded: true, check_calls: a.calls(), recorded_statuses: view.steps.map(step => step.recorded_status),
      current_statuses: view.steps.map(step => step.current_status) };
  }
  {
    const f = await fixture();
    const ref = f.planning.artifact_refs.find(ref => ref.endsWith('/ai-invocation.json'));
    const invocation = await f.read(ref);
    invocation.request.run_id = 'another-planning-run';
    const validation = createAiResultSchema(z.unknown()).safeParse({ ...invocation, effective_output: f.plan, candidate_output: null });
    assert.equal(validation.success, false);
    await fs.writeFile(path.join(f.root, ref), JSON.stringify(invocation));
    const saved = await f.orchestrator.verifyPlanningProgress(f.request);
    const view = await f.history.show('AI-123', f.change, saved.record_id);
    assert.equal(f.calls(), 3);
    assert.ok(view.steps.every(step => step.recorded_status === 'verified'));
    results.probes.inconsistent_invocation_identity = { canonical_result_contract_accepts: validation.success,
      request_run_differs_from_metadata: true, coordinator_accepts: true, check_calls: f.calls(),
      recorded_statuses: view.steps.map(step => step.recorded_status), current_statuses: view.steps.map(step => step.current_status) };
  }
  originalLog(JSON.stringify(results, null, 2));
} finally {
  globalThis.fetch = originalFetch; console.log = originalLog; process.chdir(repo); process.env = originalEnv;
  for (const parent of parents) await fs.rm(parent, { recursive: true, force: true });
}
