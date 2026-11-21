import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Run from the repository root after `node build.js`. All workspaces are temporary.
const repo = process.cwd();
const moduleAt = relative => import(pathToFileURL(path.join(repo, 'dist', relative)).href);
const { PlanProgressStore } = await moduleAt('core/runtime/planning/PlanProgressStore.js');
const { VerificationSession, commandResultAdapter } = await moduleAt('core/runtime/validation/VerificationSession.js');
const { progressPlanHash } = await moduleAt('core/runtime/planning/progress-contracts.js');
const { ExecutionPlanV2Schema } = await moduleAt('agents/planning/PlanningAiContract.js');
const temporaryRoots = [];
async function workspace(content = 'source') {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'audit-progress-'));
  temporaryRoots.push(root);
  await fs.writeFile(path.join(root, 'source.txt'), content);
  return root;
}
async function fixture(root) {
  const plan = ExecutionPlanV2Schema.parse({ schema_version: '2', plan_id: 'audit-history', revision: 'a'.repeat(64),
    objective: 'Audit history', criterion_refs: ['AC-1'], evidence_refs: [], proposed_targets: [],
    steps: [{ id: 'step', title: 'Check source', owner: 'implementation_agent', depends_on: [],
      criterion_refs: ['AC-1'], task_refs: ['1.1'], completion_checks: [{ id: 'check', kind: 'test',
        description: 'Check source', criterion_refs: ['AC-1'] }] }],
    uncovered_criterion_refs: [], open_questions: [], estimated_risk: 'low', risks: [], rollback_strategy: 'Revert' });
  const policy = { schema_version: '1', policy_id: 'host-policy', revision: 'b'.repeat(64),
    plan_id: plan.plan_id, plan_revision: plan.revision, plan_sha256: progressPlanHash(plan),
    required_checks: [{ step_id: 'step', check_id: 'check', kind: 'test', producer: 'host', command_or_check_id: 'test-source' }] };
  const session = await VerificationSession.create({ workspaceRoot: root, plan, policy, inputRefs: ['source.txt'],
    checks: { check: commandResultAdapter('host', 'test-source', async () => ({ exit_code: 0, log: 'ok' })) } });
  return { ticketKey: 'AI-7', changeName: 'history', plan, session, reports: { check: await session.run('step', 'check') } };
}
async function outcome(operation) {
  try { return { ok: true, value: await operation() }; }
  catch (error) { return { ok: false, error: error.message, code: error.code ?? null }; }
}
const results = { observed_at: new Date().toISOString(), platform: process.platform, node: process.version, probes: {} };
try {
  {
    const root = await workspace();
    const options = await fixture(root);
    const store = new PlanProgressStore(root);
    const pending = store.record(options);
    options.ticketKey = 'AI-8';
    const saved = await pending;
    const raw = JSON.parse(await fs.readFile(path.join(root, saved.path), 'utf8'));
    const original = await outcome(() => store.show('AI-7', 'history', saved.record_id));
    const changed = await outcome(() => store.show('AI-8', 'history', saved.record_id));
    assert.equal(raw.ticket_key, 'AI-8');
    assert.equal(original.error, 'progress_record_identity_mismatch');
    assert.equal(changed.code, 'ENOENT');
    results.probes.mutable_scope = { record_succeeded: true, directory_ticket: 'AI-7', stored_ticket: raw.ticket_key,
      original_scope_read: original.error, changed_scope_read: changed.code };
  }
  {
    const root = await workspace('local source');
    const foreignRoot = await workspace('different foreign source');
    const local = await fixture(root);
    const foreign = await fixture(foreignRoot);
    const localSnapshot = local.session.planIdentity.workspace_snapshot_id;
    const store = new PlanProgressStore(root);
    const pending = store.record(local);
    local.session = foreign.session;
    local.reports = foreign.reports;
    const saved = await pending;
    const view = await store.show('AI-7', 'history', saved.record_id);
    const evidence = await outcome(() => fs.stat(path.join(root, view.steps[0].evidence_refs[0].path)));
    assert.equal(view.steps[0].recorded_status, 'verified');
    assert.equal(view.workspace_snapshot_id, foreign.session.planIdentity.workspace_snapshot_id);
    assert.notEqual(view.workspace_snapshot_id, localSnapshot);
    assert.equal(evidence.code, 'ENOENT');
    results.probes.mutable_session = { record_succeeded: true, recorded_status: view.steps[0].recorded_status,
      current_status: view.steps[0].current_status, foreign_snapshot_stored: true, evidence_in_destination: evidence.code };
  }
  {
    const root = await workspace();
    const store = new PlanProgressStore(root);
    const options = await fixture(root);
    const originalRm = fs.rm;
    let injected = false;
    let result;
    try {
      // Fault injection only in cleanup, after publication. Restore before inspecting/cleaning fixtures.
      fs.rm = async (filename, ...args) => {
        if (!injected && String(filename).endsWith('.json.tmp')) {
          injected = true;
          throw Object.assign(new Error('Injected cleanup denial'), { code: 'EACCES' });
        }
        return originalRm.call(fs, filename, ...args);
      };
      result = await outcome(() => store.record(options));
    } finally { fs.rm = originalRm; }
    const records = await store.list('AI-7', 'history');
    assert.equal(result.code, 'EACCES');
    assert.equal(records.length, 1);
    results.probes.post_publication_cleanup = { caller_result: result.code, published_records: records.length,
      readable_record: (await store.show('AI-7', 'history', records[0].record_id)).classification };
  }
  {
    const root = await workspace();
    const cli = path.join(repo, 'bin/openspec.js');
    const env = { ...process.env, XDG_CONFIG_HOME: path.join(root, 'config'), XDG_DATA_HOME: path.join(root, 'data'),
      OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1' };
    const run = args => spawnSync(process.execPath, [cli, 'agent', 'progress', ...args],
      { cwd: root, env, encoding: 'utf8', timeout: 3000, killSignal: 'SIGKILL' });
    const baseline = run(['list', 'AI-7', 'history']);
    assert.equal(baseline.status, 0, baseline.stderr);
    if (process.platform === 'win32') {
      results.probes.nonregular_file = { skipped: 'POSIX FIFO reproduction; Windows not assessed' };
    } else {
      const id = randomUUID();
      const directory = path.join(root, '.openspec/runtime/tickets/AI-7/changes/history/planning/progress');
      await fs.mkdir(directory, { recursive: true });
      const made = spawnSync('mkfifo', [path.join(directory, id + '.json')], { encoding: 'utf8' });
      assert.equal(made.status, 0, made.stderr);
      const shown = run(['show', 'AI-7', 'history', id]);
      const listed = run(['list', 'AI-7', 'history']);
      assert.equal(shown.error?.code, 'ETIMEDOUT');
      assert.equal(listed.error?.code, 'ETIMEDOUT');
      results.probes.nonregular_file = { baseline_exit: baseline.status, show: shown.error.code,
        list: listed.error.code, timeout_ms_each: 3000, terminated_with: 'SIGKILL' };
    }
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  for (const root of temporaryRoots) await fs.rm(root, { recursive: true, force: true });
}
