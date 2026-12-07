import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ExecutionPlanV2Schema } from '../../../src/agents/planning/PlanningAiContract.js';
import { PlanProgressSchema, VerificationReportSchema, progressPlanHash, type VerificationPolicy, readLegacyPlanProgress } from '../../../src/core/runtime/planning/progress-contracts.js';
import { evaluatePlanProgress } from '../../../src/core/runtime/planning/PlanProgress.js';
import { VerificationSession, commandResultAdapter, openSpecValidationAdapter, type VerificationProducer } from '../../../src/core/runtime/validation/VerificationSession.js';
import { ValidationRunner } from '../../../src/core/runtime/validation/ValidationRunner.js';

function makePlan(count = 1) {
  return ExecutionPlanV2Schema.parse({ schema_version: '2', plan_id: 'plan-review', revision: 'a'.repeat(64),
    objective: 'Verify behavior', criterion_refs: ['AC-1'], evidence_refs: [], proposed_targets: [],
    steps: Array.from({ length: count }, (_, index) => ({ id: 'step-' + index, title: 'Step ' + index,
      owner: 'implementation_agent', depends_on: index ? ['step-' + (index - 1)] : [],
      criterion_refs: ['AC-1'], task_refs: ['1.1'], completion_checks: [{ id: 'check-' + index,
        description: 'Verify AC-1', kind: 'test', criterion_refs: ['AC-1'] }] })),
    uncovered_criterion_refs: [], open_questions: [], estimated_risk: 'low', risks: [], rollback_strategy: 'Revert',
  });
}

describe('Plan progress with observed verification evidence', () => {
  let root: string;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'plan progress ñ '));
    await fs.writeFile(path.join(root, 'source.txt'), 'original\n');
  });
  afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });
  const success = () => commandResultAdapter('host_test_tool', 'unit-tests', async () => ({ exit_code: 0, log: '2 tests passed' }));
  // Test-only approved policy fixture. Production callers supply an independently reviewed host policy.
  function policyFor(plan: ReturnType<typeof makePlan>, checks: Record<string, VerificationProducer>): VerificationPolicy {
    return { schema_version: '1', policy_id: 'approved-tests', revision: 'c'.repeat(64),
      plan_id: plan.plan_id, plan_revision: plan.revision, plan_sha256: progressPlanHash(plan),
      required_checks: plan.steps.flatMap(step => step.completion_checks.map(check => ({
        step_id: step.id, check_id: check.id, kind: check.kind,
        producer: checks[check.id]?.producer ?? 'missing', command_or_check_id: checks[check.id]?.command_or_check_id ?? 'missing',
      }))) };
  }
  async function session(plan = makePlan(), checks?: Record<string, VerificationProducer>, policy?: VerificationPolicy) {
    const producers = checks ?? Object.fromEntries(plan.steps.map((_, i) => ['check-' + i, success()]));
    return VerificationSession.create({ workspaceRoot: root, plan, inputRefs: ['source.txt'],
      checks: producers, policy: policy ?? policyFor(plan, producers) });
  }
  it.each([1, 3, 8])('verifies %i arbitrary steps only with all required checks and dependencies', async count => {
    const plan = makePlan(count);
    const verifier = await session(plan);
    const reports: Record<string, unknown> = {};
    const pending = await evaluatePlanProgress({ plan, session: verifier, reports, inProgress: ['step-0'] });
    expect(pending.steps[0].status).toBe('in_progress');
    expect(pending.steps.slice(1).every(step => step.status === 'blocked')).toBe(true);
    for (let i = count - 1; i >= 0; i--) reports['check-' + i] = await verifier.run('step-' + i, 'check-' + i);
    const complete = await evaluatePlanProgress({ plan, session: verifier, reports });
    expect(complete.steps.map(step => step.status)).toEqual(Array(count).fill('verified'));
    expect(complete.steps.every(step => step.evidence_refs.length === 1 && step.verification_run_ids.length === 1)).toBe(true);
  });
  it('requires every check rather than just one green result or historical verified state', async () => {
    const plan = makePlan();
    plan.steps[0].completion_checks.push({ ...plan.steps[0].completion_checks[0], id: 'extra' });
    const verifier = await session(plan, { 'check-0': success(), extra: success() });
    const report = await verifier.run('step-0', 'check-0');
    const partial = await evaluatePlanProgress({ plan, session: verifier, reports: { 'check-0': report } });
    expect(partial.steps[0].status).toBe('pending');
    partial.steps[0].status = 'verified';
    partial.steps[0].reasons = [];
    expect((await evaluatePlanProgress({ plan, session: verifier, reports: {}, previous: partial })).steps[0].status).toBe('pending');
  });
  it.each(['duplicate', 'cycle', 'unknown_dependency'] as const)('rejects malformed graphs: %s', async fault => {
    const plan = makePlan(3);
    if (fault === 'duplicate') plan.steps[1].id = plan.steps[0].id;
    if (fault === 'cycle') plan.steps[0].depends_on = ['step-2'];
    if (fault === 'unknown_dependency') plan.steps[0].depends_on = ['missing'];
    await expect(session(plan)).rejects.toThrow();
  });
  it('does not infer completion from checked tasks, diffs, test files or model JSON', async () => {
    await fs.writeFile(path.join(root, 'tasks.md'), '- [x] 1.1 done');
    await fs.writeFile(path.join(root, 'new.test.ts'), 'test code');
    const plan = makePlan();
    const verifier = await session(plan);
    expect((await evaluatePlanProgress({ plan, session: verifier, reports: {} })).steps[0].status).toBe('pending');
    const fabricated = { status: 'passed', tests: 99, diff: '+code', verified: true };
    expect(await verifier.verify(fabricated, 'step-0', 'check-0')).toBe('unverified');
  });
  it.each(['status', 'producer', 'scope', 'snapshot', 'exit', 'time', 'log_path'] as const)('rejects altered receipt field: %s', async field => {
    const verifier = await session();
    const report = await verifier.run('step-0', 'check-0');
    if (field === 'status') report.status = 'skipped';
    if (field === 'producer') report.producer = 'model';
    if (field === 'scope') report.scope.step_id = 'different';
    if (field === 'snapshot') report.workspace_snapshot_id = 'b'.repeat(64);
    if (field === 'exit') report.exit_code = 7;
    if (field === 'time') report.finished_at = '2000-01-01T00:00:00.000Z';
    if (field === 'log_path') report.log_refs[0].path = 'C:\\outside\\log';
    expect(await verifier.verify(report, 'step-0', 'check-0')).toBe('unverified');
  });
  it('accepts a copied receipt only in its originating live session', async () => {
    const plan = makePlan();
    const verifier = await session(plan);
    const observed = await verifier.run('step-0', 'check-0');
    const copied = JSON.parse(await fs.readFile(path.join(root, '.openspec/runtime/verification', observed.run_id + '.json'), 'utf8'));
    expect(await verifier.verify(copied, 'step-0', 'check-0')).toBe('passed');
    expect(await (await session(plan)).verify(copied, 'step-0', 'check-0')).toBe('unverified');
  });
  it('supersedes an older success when the newest attempt fails', async () => {
    let code = 0;
    const verifier = await session(makePlan(), { 'check-0': commandResultAdapter('host', 'test', async () => ({ exit_code: code, log: 'result' })) });
    const passed = await verifier.run('step-0', 'check-0');
    code = 7;
    const failed = await verifier.run('step-0', 'check-0');
    expect(await verifier.verify(passed, 'step-0', 'check-0')).toBe('unverified');
    expect(await verifier.verify(failed, 'step-0', 'check-0')).toBe('failed');
  });
  it('invalidates prior success while a newer attempt is still running', async () => {
    let release!: () => void;
    let started!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const entered = new Promise<void>(resolve => { started = resolve; });
    let attempt = 0;
    const verifier = await session(makePlan(), { 'check-0': commandResultAdapter('host', 'test', async () => {
      if (++attempt === 2) { started(); await waiting; }
      return { exit_code: 0, log: 'passed' };
    }) });
    const old = await verifier.run('step-0', 'check-0');
    const ongoing = verifier.run('step-0', 'check-0');
    await entered;
    try { expect(await verifier.verify(old, 'step-0', 'check-0')).toBe('unverified'); }
    finally { release(); }
    expect(await verifier.verify(await ongoing, 'step-0', 'check-0')).toBe('passed');
  });
  it('blocks progress when another attempt starts during evaluation', async () => {
    const plan = makePlan();
    const verifier = await session(plan);
    const report = await verifier.run('step-0', 'check-0');
    const verify = verifier.verify.bind(verifier);
    vi.spyOn(verifier, 'verify').mockImplementationOnce(async (...args) => {
      const verdict = await verify(...args);
      await verifier.run('step-0', 'check-0');
      return verdict;
    });
    const progress = await evaluatePlanProgress({ plan, session: verifier, reports: { 'check-0': report } });
    expect(progress.steps[0].status).toBe('blocked');
    expect(progress.steps[0].reasons).toContain('verification_changed_during_evaluation');
  });
  it('rejects removed, changed or symlink-escaped log evidence', async () => {
    const verifier = await session();
    const report = await verifier.run('step-0', 'check-0');
    const filename = path.join(root, report.log_refs[0].path);
    await fs.writeFile(filename, 'forged');
    expect(await verifier.verify(report, 'step-0', 'check-0')).toBe('unverified');
    await fs.unlink(filename);
    expect(await verifier.verify(report, 'step-0', 'check-0')).toBe('unverified');
    // Use a directory junction on Windows, which does not require symlink privilege.
    const logs = path.dirname(filename);
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'outside verification '));
    try {
      await fs.unlink(path.join(logs, report.run_id + '.json'));
      await fs.rmdir(logs);
      await fs.writeFile(path.join(outside, path.basename(filename)), '2 tests passed');
      await fs.symlink(outside, logs, process.platform === 'win32' ? 'junction' : 'dir');
      expect(await verifier.verify(report, 'step-0', 'check-0')).toBe('unverified');
    } finally { await fs.rm(outside, { recursive: true, force: true }); }
  });
  it.skipIf(process.platform === 'win32')('rejects FIFO verification logs in async and synchronous checks without blocking', async () => {
    const plan = makePlan(), policy = policyFor(plan, { 'check-0': success() });
    const moduleUrl = pathToFileURL(path.resolve('dist/core/runtime/validation/VerificationSession.js')).href;
    const script = path.join(root, 'fifo-evidence.mjs');
    await fs.writeFile(script, `
      import { promises as fs } from 'node:fs';
      import path from 'node:path';
      import { execFileSync } from 'node:child_process';
      import { VerificationSession, commandResultAdapter } from ${JSON.stringify(moduleUrl)};
      const root = await fs.realpath(process.cwd());
      const mode = process.argv[2];
      const verifier = await VerificationSession.create({workspaceRoot:root, inputRefs:['source.txt'],
        plan:${JSON.stringify(plan)}, policy:${JSON.stringify(policy)},
        checks:{'check-0':commandResultAdapter('host_test_tool','unit-tests',async()=>({exit_code:0,log:'passed'}))}});
      const report = await verifier.run('step-0','check-0');
      const filename = path.join(root, report.log_refs[0].path);
      if (mode === 'sync') {
        await fs.unlink(filename); execFileSync('mkfifo',[filename]);
        if (verifier.isEvidenceSetCurrent([report])) throw new Error('FIFO accepted');
      } else {
        const original = fs.stat; let replaced = false;
        fs.stat = async function(file, ...args) {
          const stat = await original.call(this,file,...args);
          if (!replaced && String(file) === filename) {
            replaced = true; await fs.unlink(filename); execFileSync('mkfifo',[filename]);
          }
          return stat;
        };
        if (await verifier.verify(report,'step-0','check-0') !== 'unverified' || !replaced) throw new Error('Replacement accepted');
      }
      console.log('rejected');
    `);
    const results = await Promise.all(['sync', 'async'].map(mode =>
      promisify(execFile)(process.execPath, [script, mode], { cwd: root, timeout: 3000 })));
    expect(results.map(result => result.stdout.trim())).toEqual(['rejected', 'rejected']);
  }, 10000);
  it('blocks stale snapshots and refuses changes made while a check is running', async () => {
    const plan = makePlan();
    const verifier = await session(plan);
    const report = await verifier.run('step-0', 'check-0');
    await fs.writeFile(path.join(root, 'source.txt'), 'changed');
    const progress = await evaluatePlanProgress({ plan, session: verifier, reports: { 'check-0': report } });
    expect(progress.steps[0].status).toBe('blocked');
    expect(progress.steps[0].reasons).toContain('stale_snapshot');
    const changing = await session(plan, { 'check-0': commandResultAdapter('host', 'test', async () => {
      await fs.writeFile(path.join(root, 'source.txt'), 'changed again');
      return { exit_code: 0, log: 'passed' };
    }) });
    await expect(changing.run('step-0', 'check-0')).rejects.toThrow('stale_context');
  });
  it.each(['revision', 'semantics', 'snapshot'] as const)('invalidates prior evidence on %s changes', async change => {
    const plan = makePlan(3);
    const verifier = await session(plan);
    const report = await verifier.run('step-0', 'check-0');
    const previous = await evaluatePlanProgress({ plan, session: verifier, reports: { 'check-0': report } });
    if (change === 'revision') plan.revision = 'b'.repeat(64);
    if (change === 'semantics') plan.steps[0].completion_checks[0].description = 'A different obligation';
    if (change === 'snapshot') await fs.writeFile(path.join(root, 'source.txt'), 'new revision');
    const nextSession = await session(plan);
    const next = await evaluatePlanProgress({ plan, session: nextSession, previous, reports: { 'check-0': report } });
    expect(next.invalidated_step_ids).toEqual(['step-0', 'step-1', 'step-2']);
    expect(next.supersedes?.plan_sha256).toBe(previous.plan_sha256);
    expect(next.steps[0].status).toBe('blocked');
    expect(previous.steps[0].status).toBe('verified');
  });
  it('retains historical v1 progress explicitly as unverified', () => {
    const progress = readLegacyPlanProgress({ steps: [{ id: 'P1' }, { id: 'P3' }] }, { completed_steps: ['P1', 'P3'] });
    expect(progress.classification).toBe('legacy_unverified');
    expect(progress.steps.every(step => step.status === 'legacy_unverified')).toBe(true);
  });
  it('rejects unsupported/manual checks and unknown steps before invoking tools', async () => {
    const plan = makePlan();
    let invoked = false;
    const producer = commandResultAdapter('host', 'tests', async () => {
      invoked = true;
      return { exit_code: 0, log: 'passed' };
    });
    plan.steps[0].completion_checks[0].kind = 'manual';
    await expect(session(plan, { 'check-0': producer })).rejects.toThrow('required_verification_producer_mismatch');
    plan.steps[0].completion_checks[0].kind = 'test';
    const verifier = await session(plan, { 'check-0': producer });
    await expect(verifier.run('unknown', 'check-0')).rejects.toThrow('verification_producer_not_allowed');
    expect(invoked).toBe(false);
  });
  it('rejects progress with a different plan and structurally unsupported verified claims', async () => {
    const plan = makePlan();
    const verifier = await session(plan);
    const progress = await evaluatePlanProgress({ plan, session: verifier, reports: {} });
    progress.steps[0].status = 'verified';
    expect(PlanProgressSchema.safeParse(progress).success).toBe(false);
    plan.steps[0].title = 'Different meaning';
    await expect(evaluatePlanProgress({ plan, session: verifier, reports: {} })).rejects.toThrow('progress_plan_session_mismatch');
  });
  it.each([7, null])('does not override command failure %s', async exit => {
    const verifier = await session(makePlan(), { 'check-0': commandResultAdapter('host', 'tests', async () => ({ exit_code: exit, log: 'AI says passed' })) });
    const report = await verifier.run('step-0', 'check-0');
    expect(report.status).toBe('failed');
    expect(await verifier.verify(report, 'step-0', 'check-0')).toBe('failed');
    expect(VerificationReportSchema.safeParse({ ...report, status: 'passed' }).success).toBe(false);
  });
  it('classifies tool errors and skipped results without granting completion', async () => {
    const plan = makePlan();
    const failure = success();
    failure.run = async () => { throw new Error('secret backend error'); };
    const failed = await session(plan, { 'check-0': failure });
    expect((await failed.run('step-0', 'check-0')).status).toBe('failed');
    const skip = success();
    skip.run = async () => ({ status: 'skipped', exit_code: null, log: 'not run' });
    const skipped = await session(plan, { 'check-0': skip });
    const report = await skipped.run('step-0', 'check-0');
    expect((await evaluatePlanProgress({ plan, session: skipped, reports: { 'check-0': report } })).steps[0].status).toBe('blocked');
  });
  it('keeps document validation distinct from product test evidence', async () => {
    const plan = makePlan();
    const adapter = openSpecValidationAdapter(() => new ValidationRunner().runChangeValidation(root, 'missing-change'));
    await expect(session(plan, { 'check-0': adapter })).rejects.toThrow('required_verification_producer_mismatch');
    plan.steps[0].completion_checks[0].kind = 'artifact';
    const verifier = await session(plan, { 'check-0': adapter });
    const report = await verifier.run('step-0', 'check-0');
    expect(report).toMatchObject({ producer: 'openspec_validation_runner', command_or_check_id: 'openspec_validate', status: 'failed', exit_code: null });
    expect(await verifier.verify(report, 'step-0', 'check-0')).toBe('failed');
  });
  it('adapts a real local command executed in a workspace with spaces and Unicode', async () => {
    const command = commandResultAdapter('node_fixture', 'source_assertion', async () => {
      const { stdout, stderr } = await promisify(execFile)(process.execPath,
        ['-e', 'const fs=require("node:fs"); require("node:assert/strict").equal(fs.readFileSync("source.txt","utf8"),"original\\n"); console.log("source verified");'],
        { cwd: root, timeout: 5000 });
      return { exit_code: 0, log: stdout + stderr };
    });
    const plan = makePlan();
    const verifier = await session(plan, { 'check-0': command });
    const report = await verifier.run('step-0', 'check-0');
    const progress = await evaluatePlanProgress({ plan, session: verifier, reports: { 'check-0': report } });
    expect(progress.steps[0].status).toBe('verified');
    expect(await fs.readFile(path.join(root, report.log_refs[0].path), 'utf8')).toBe('source verified\n');
  });
  it.each(['alter', 'remove', 'symlink'] as const)('blocks all dependent progress when a previously checked log changes: %s', async mode => {
    const plan = makePlan(2), verifier = await session(plan);
    const first = await verifier.run('step-0', 'check-0');
    const second = await verifier.run('step-1', 'check-1');
    const verify = verifier.verify.bind(verifier);
    const filename = path.join(root, first.log_refs[0].path);
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'evidence-outside-'));
    try {
      vi.spyOn(verifier, 'verify').mockImplementation(async (...args) => {
        const verdict = await verify(...args);
        if (args[2] === 'check-1') {
          if (mode === 'alter') await fs.writeFile(filename, 'tampered');
          if (mode === 'remove') await fs.unlink(filename);
          if (mode === 'symlink') {
            const logs = path.dirname(filename);
            await fs.cp(logs, outside, { recursive: true });
            await fs.rm(logs, { recursive: true });
            await fs.symlink(outside, logs, process.platform === 'win32' ? 'junction' : 'dir');
          }
        }
        return verdict;
      });
      const progress = await evaluatePlanProgress({ plan, session: verifier, reports: { 'check-0': first, 'check-1': second } });
      expect(progress.steps.map(step => step.status)).toEqual(['blocked', 'blocked']);
      expect(progress.steps[0].reasons).toContain('evidence_changed_during_evaluation');
    } finally { await fs.rm(outside, { recursive: true, force: true }); }
  });
  it('requires a new evaluation when consuming a result after a log mutation', async () => {
    const plan = makePlan(), verifier = await session(plan);
    const report = await verifier.run('step-0', 'check-0');
    const options = { plan, session: verifier, reports: { 'check-0': report } };
    expect((await evaluatePlanProgress(options)).steps[0].status).toBe('verified');
    await fs.writeFile(path.join(root, report.log_refs[0].path), 'later mutation');
    expect(verifier.isEvidenceSetCurrent([report])).toBe(false);
    expect((await evaluatePlanProgress(options)).steps[0].status).toBe('blocked');
  });
  it.each(['absent', 'omitted', 'kind', 'step', 'producer', 'command', 'revision', 'digest', 'duplicate'] as const)(
    'rejects an invalid required-check policy before executing: %s', async fault => {
      const plan = makePlan(), checks = { 'check-0': success() };
      let policy: VerificationPolicy | undefined = policyFor(plan, checks);
      if (fault === 'absent') policy = undefined;
      if (fault === 'omitted') policy!.required_checks.push({ ...policy!.required_checks[0], check_id: 'required-extra' });
      if (fault === 'kind') policy!.required_checks[0].kind = 'artifact';
      if (fault === 'step') policy!.required_checks[0].step_id = 'different-step';
      if (fault === 'producer') policy!.required_checks[0].producer = 'different-producer';
      if (fault === 'command') policy!.required_checks[0].command_or_check_id = 'different-command';
      if (fault === 'revision') policy!.plan_revision = 'e'.repeat(64);
      if (fault === 'digest') policy!.plan_sha256 = 'f'.repeat(64);
      if (fault === 'duplicate') policy!.required_checks.push({ ...policy!.required_checks[0] });
      const tool = vi.spyOn(checks['check-0'], 'run');
      await expect(VerificationSession.create({ workspaceRoot: root, plan, inputRefs: ['source.txt'], checks, policy: policy! })).rejects.toThrow();
      expect(tool).not.toHaveBeenCalled();
    });
  it('does not turn unused permitted producers into mandatory checks', async () => {
    const plan = makePlan(), checks = { 'check-0': success(), optional: success() };
    const policy = policyFor(plan, checks);
    const optional = vi.spyOn(checks.optional, 'run');
    const verifier = await session(plan, checks, policy);
    const report = await verifier.run('step-0', 'check-0');
    expect((await evaluatePlanProgress({ plan, session: verifier, reports: { 'check-0': report } })).steps[0].status).toBe('verified');
    expect(optional).not.toHaveBeenCalled();
  });
  it('binds reports and progress to policy revision and preserves unbound history without trusting it', async () => {
    const plan = makePlan(), checks = { 'check-0': success() }, policy = policyFor(plan, checks);
    const verifier = await session(plan, checks, policy);
    const report = await verifier.run('step-0', 'check-0');
    const previous = await evaluatePlanProgress({ plan, session: verifier, reports: { 'check-0': report } });
    policy.revision = 'd'.repeat(64);
    const next = await session(plan, checks, policy);
    expect(next.planIdentity.policy_sha256).not.toBe(verifier.planIdentity.policy_sha256);
    const progress = await evaluatePlanProgress({ plan, session: next, previous, reports: { 'check-0': report } });
    expect(progress.invalidated_step_ids).toEqual(['step-0']);
    expect(progress.steps[0].status).toBe('blocked');
    const unbound = { ...report };
    delete (unbound as Partial<typeof report>).policy_sha256;
    expect(VerificationReportSchema.parse(unbound).policy_sha256).toBeNull();
    expect(await verifier.verify(unbound, 'step-0', 'check-0')).toBe('unverified');
  });
  it.each(['plan', 'step', 'check', 'dependency', 'criterion', 'task', 'producer', 'command'] as const)(
    'rejects noncanonical %s identifiers instead of trimming them', async field => {
      const plan = makePlan(2), checks = { 'check-0': success(), 'check-1': success() };
      if (field === 'plan') plan.plan_id = ' plan-review ';
      if (field === 'step') plan.steps[0].id = ' step-0 ';
      if (field === 'check') plan.steps[0].completion_checks[0].id = ' check-0 ';
      if (field === 'dependency') plan.steps[1].depends_on[0] = ' step-0 ';
      if (field === 'criterion') plan.criterion_refs[0] = ' AC-1 ';
      if (field === 'task') plan.steps[0].task_refs[0] = ' 1.1 ';
      if (field === 'producer') checks['check-0'].producer = ' host ';
      if (field === 'command') checks['check-0'].command_or_check_id = ' unit-tests ';
      await expect(session(plan, checks)).rejects.toThrow();
    });
  it('preserves internal spaces and Unicode identities consistently', async () => {
    const plan = makePlan();
    plan.plan_id = 'plan revisión'; plan.steps[0].id = 'paso ñ'; plan.steps[0].completion_checks[0].id = 'check ñ';
    const verifier = await session(plan, { 'check ñ': success() });
    const report = await verifier.run('paso ñ', 'check ñ');
    expect(report.scope.plan_id).toBe('plan revisión');
    expect((await evaluatePlanProgress({ plan, session: verifier, reports: { 'check ñ': report } })).steps[0].step_id).toBe('paso ñ');
    expect(await verifier.verify(report, 'paso ñ', 'check ñ')).toBe('passed');
    expect(VerificationReportSchema.safeParse({ ...report, scope: { ...report.scope, plan_id: ' plan revisión ' } }).success).toBe(false);
  });
  it('rejects expanded sanitized logs before persistence and invalidates earlier success', async () => {
    let log = 'small';
    const verifier = await session(makePlan(), { 'check-0': commandResultAdapter('host', 'test', async () => ({ exit_code: 0, log })) });
    const first = await verifier.run('step-0', 'check-0');
    const directory = path.join(root, '.openspec/runtime/verification');
    const files = await fs.readdir(directory);
    log = 'password=x\n'.repeat(300000);
    expect(Buffer.byteLength(log)).toBeLessThan(4 * 1024 * 1024);
    await expect(verifier.run('step-0', 'check-0')).rejects.toThrow('sanitized_verification_log_too_large');
    expect(await fs.readdir(directory)).toEqual(files);
    expect(await verifier.verify(first, 'step-0', 'check-0')).toBe('unverified');
  });
  it('accepts the exact log byte limit and rejects the next byte without truncation', async () => {
    let log = 'x'.repeat(4 * 1024 * 1024);
    const verifier = await session(makePlan(), { 'check-0': commandResultAdapter('host', 'test', async () => ({ exit_code: 0, log })) });
    const report = await verifier.run('step-0', 'check-0');
    expect(await verifier.verify(report, 'step-0', 'check-0')).toBe('passed');
    log += 'x';
    await expect(verifier.run('step-0', 'check-0')).rejects.toThrow('invalid_verification_log');
  });

});
