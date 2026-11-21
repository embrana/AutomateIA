import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { constants, promises as fs } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { PlanProgressStore } from '../../../src/core/runtime/planning/PlanProgressStore.js';
import { VerificationSession, commandResultAdapter } from '../../../src/core/runtime/validation/VerificationSession.js';
import { progressPlanHash, type VerificationPolicy } from '../../../src/core/runtime/planning/progress-contracts.js';
import { ExecutionPlanV2Schema } from '../../../src/agents/planning/PlanningAiContract.js';
import { RuntimeStore } from '../../../src/storage/fs/RuntimeStore.js';
import { runCLI } from '../../helpers/run-cli.js';

const ticketKey = 'AI-7', changeName = 'progress-history';
describe('Persisted plan progress remains historical and scoped', () => {
  let root: string;
  let store: PlanProgressStore;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'history con espacios ñ '));
    await fs.writeFile(path.join(root, 'source.txt'), 'source');
    store = new PlanProgressStore(root);
  });
  afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); });
  async function fixture(revision = 'a'.repeat(64), workspaceRoot = root) {
    const plan = ExecutionPlanV2Schema.parse({ schema_version: '2', plan_id: 'history-plan', revision,
      objective: 'Persist audit progress', criterion_refs: ['AC-1'], evidence_refs: [], proposed_targets: [],
      steps: [{ id: 'custom-step', title: 'Verify source', owner: 'implementation_agent', depends_on: [],
        criterion_refs: ['AC-1'], task_refs: ['1.1'], completion_checks: [{ id: 'source-check', kind: 'test',
          description: 'Verify source', criterion_refs: ['AC-1'] }] }],
      uncovered_criterion_refs: [], open_questions: [], estimated_risk: 'low', risks: [], rollback_strategy: 'Revert' });
    const policy: VerificationPolicy = { schema_version: '1', policy_id: 'reviewed', revision: 'b'.repeat(64),
      plan_id: plan.plan_id, plan_revision: revision, plan_sha256: progressPlanHash(plan), required_checks: [{
        step_id: 'custom-step', check_id: 'source-check', kind: 'test', producer: 'host', command_or_check_id: 'tests' }] };
    const session = await VerificationSession.create({ workspaceRoot, plan, policy, inputRefs: ['source.txt'],
      checks: { 'source-check': commandResultAdapter('host', 'tests', async () => ({ exit_code: 0, log: 'ok' })) } });
    const report = await session.run('custom-step', 'source-check');
    return { ticketKey, changeName, plan, session, reports: { 'source-check': report } };
  }
  it('records a live evaluation and exposes only unverified history after reading', async () => {
    const options = await fixture();
    const saved = await store.record(options);
    expect(saved.cleanup_pending).toBe(false);
    const view = await new PlanProgressStore(root).show(ticketKey, changeName, saved.record_id);
    expect(view).toMatchObject({ classification: 'recorded_unverified', requires_reverification: true,
      steps: [{ recorded_status: 'verified', current_status: 'unverified' }] });
    expect((await store.list(ticketKey, changeName)).map(row => row.record_id)).toEqual([saved.record_id]);
    const raw = JSON.parse(await fs.readFile(path.join(root, saved.path), 'utf8'));
    expect(raw.progress.plan_sha256).toBe(progressPlanHash(options.plan));
  });
  it('recomputes stale evidence instead of saving an externally claimed verified state', async () => {
    const options = await fixture();
    await fs.writeFile(path.join(root, options.reports['source-check'].log_refs[0].path), 'changed');
    const saved = await store.record(options);
    expect((await store.show(ticketKey, changeName, saved.record_id)).steps[0].recorded_status).toBe('blocked');
  });
  it('preserves previous records and revision invalidation links', async () => {
    const first = await store.record(await fixture());
    const before = await fs.readFile(path.join(root, first.path), 'utf8');
    const second = await store.record({ ...await fixture('c'.repeat(64)), previousRecordId: first.record_id });
    const view = await store.show(ticketKey, changeName, second.record_id);
    expect(view.previous_record_id).toBe(first.record_id);
    expect(view.invalidated_step_ids).toEqual(['custom-step']);
    expect(view.supersedes?.revision).toBe('a'.repeat(64));
    expect(await fs.readFile(path.join(root, first.path), 'utf8')).toBe(before);
  });
  it('publishes concurrent records with distinct identities and no temporary artifacts', async () => {
    const options = await fixture();
    const saved = await Promise.all([store.record(options), store.record(options)]);
    expect(new Set(saved.map(row => row.record_id)).size).toBe(2);
    const directory = new RuntimeStore().getPlanProgressDir(ticketKey, changeName, root);
    expect((await fs.readdir(directory)).sort()).toEqual(saved.map(row => row.record_id + '.json').sort());
  });
  it.each(['ticket', 'change', 'id'] as const)('rejects escaping %s components', async component => {
    await expect(store.show(component === 'ticket' ? '../escape' : ticketKey,
      component === 'change' ? '../escape' : changeName,
      component === 'id' ? '../escape' : '00000000-0000-4000-8000-000000000000')).rejects.toThrow();
  });
  it('returns an empty history without creating directories', async () => {
    expect(await store.list(ticketKey, changeName)).toEqual([]);
    await expect(fs.stat(path.join(root, '.openspec'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('refuses a session or copied record from another workspace', async () => {
    const foreign = await fs.mkdtemp(path.join(os.tmpdir(), 'foreign-progress-'));
    try {
      await fs.writeFile(path.join(foreign, 'source.txt'), 'source');
      await expect(store.record(await fixture('a'.repeat(64), foreign))).rejects.toThrow('progress_workspace_mismatch');
      const saved = await store.record(await fixture());
      const filename = path.join(foreign, saved.path);
      await fs.mkdir(path.dirname(filename), { recursive: true });
      await fs.copyFile(path.join(root, saved.path), filename);
      await expect(new PlanProgressStore(foreign).show(ticketKey, changeName, saved.record_id)).rejects.toThrow('progress_record_identity_mismatch');
    } finally { await fs.rm(foreign, { recursive: true, force: true }); }
  });
  it.each(['identity', 'digest', 'steps'] as const)('refuses a structurally inconsistent stored %s', async fault => {
    const saved = await store.record(await fixture());
    const filename = path.join(root, saved.path);
    const value = JSON.parse(await fs.readFile(filename, 'utf8'));
    if (fault === 'identity') value.ticket_key = 'AI-OTHER';
    if (fault === 'digest') value.progress.plan_sha256 = '0'.repeat(64);
    if (fault === 'steps') value.progress.steps[0].step_id = 'invented';
    await fs.writeFile(filename, JSON.stringify(value));
    await expect(store.show(ticketKey, changeName, saved.record_id)).rejects.toThrow('progress_record_identity_mismatch');
    await expect(store.list(ticketKey, changeName)).rejects.toThrow();
  });
  it('refuses symlink escapes on reading and writing', async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'outside-progress-'));
    try {
      const options = await fixture();
      const directory = new RuntimeStore().getPlanProgressDir(ticketKey, changeName, root);
      await fs.mkdir(path.dirname(directory), { recursive: true });
      await fs.symlink(outside, directory, process.platform === 'win32' ? 'junction' : 'dir');
      await expect(store.record(options)).rejects.toThrow('symlink_outside_workspace');
      await expect(store.list(ticketKey, changeName)).rejects.toThrow('symlink_outside_workspace');
      expect(await fs.readdir(outside)).toEqual([]);
    } finally { await fs.rm(outside, { recursive: true, force: true }); }
  });
  it('rejects oversized or malformed stored JSON without treating it as empty history', async () => {
    const saved = await store.record(await fixture());
    const filename = path.join(root, saved.path);
    await fs.writeFile(filename, 'x'.repeat(4 * 1024 * 1024 + 1));
    await expect(store.show(ticketKey, changeName, saved.record_id)).rejects.toThrow('progress_record_too_large');
    await fs.writeFile(filename, '{broken');
    await expect(store.show(ticketKey, changeName, saved.record_id)).rejects.toThrow();
  });
  it('does not reuse another ticket history as the previous record', async () => {
    const options = await fixture();
    const saved = await store.record(options);
    await expect(store.record({ ...options, ticketKey: 'AI-OTHER', previousRecordId: saved.record_id })).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('exposes list/show through a native CLI with no write or activation command', async () => {
    const saved = await store.record(await fixture());
    const env = { XDG_CONFIG_HOME: path.join(root, 'config'), XDG_DATA_HOME: path.join(root, 'data'), OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1' };
    const listed = await runCLI(['agent', 'progress', 'list', ticketKey, changeName], { cwd: root, env, timeoutMs: 5000 });
    expect(listed.exitCode, listed.stderr).toBe(0);
    expect(JSON.parse(listed.stdout)[0].record_id).toBe(saved.record_id);
    const shown = await runCLI(['agent', 'progress', 'show', ticketKey, changeName, saved.record_id], { cwd: root, env, timeoutMs: 5000 });
    expect(shown.exitCode, shown.stderr).toBe(0);
    expect(JSON.parse(shown.stdout).steps[0]).toMatchObject({ recorded_status: 'verified', current_status: 'unverified' });
    const missing = await runCLI(['agent', 'progress', 'show', ticketKey, changeName, 'invalid'], { cwd: root, env, timeoutMs: 5000 });
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr.trim()).toBe('progress_inspection_failed');
    const denied = await runCLI(['agent', 'progress', 'register'], { cwd: root, env, timeoutMs: 5000 });
    expect(denied.exitCode).not.toBe(0);
  });

  it.each(['ticketKey', 'changeName'] as const)('captures %s before the first await', async key => {
    const options = await fixture();
    const pending = store.record(options);
    options[key] = 'changed-scope';
    const saved = await pending;
    expect(await store.show(ticketKey, changeName, saved.record_id)).toMatchObject({ ticket_key: ticketKey, change_name: changeName });
    expect(await store.list(options.ticketKey, options.changeName)).toEqual([]);
  });
  it('keeps the checked session when the caller replaces it with a foreign session', async () => {
    const foreignRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'foreign-progress-'));
    try {
      await fs.writeFile(path.join(foreignRoot, 'source.txt'), 'different foreign source');
      const options = await fixture();
      const identity = options.session.planIdentity;
      const originalRun = options.reports['source-check'].run_id;
      const foreign = await fixture('a'.repeat(64), foreignRoot);
      const pending = store.record(options);
      options.session = foreign.session;
      options.reports = foreign.reports;
      const saved = await pending;
      const view = await store.show(ticketKey, changeName, saved.record_id);
      expect(view.workspace_snapshot_id).toBe(identity.workspace_snapshot_id);
      expect(view.steps[0]).toMatchObject({ recorded_status: 'verified', current_status: 'unverified', verification_run_ids: [originalRun] });
      await expect(fs.stat(path.join(root, view.steps[0].evidence_refs[0].path))).resolves.toBeDefined();
    } finally { await fs.rm(foreignRoot, { recursive: true, force: true }); }
  });
  it('captures nested reports and plan data before yielding', async () => {
    const options = await fixture();
    const digest = progressPlanHash(options.plan);
    const pending = store.record(options);
    options.reports['source-check'].log_refs[0].sha256 = '0'.repeat(64);
    options.plan.steps[0].title = 'Changed title';
    const saved = await pending;
    const view = await store.show(ticketKey, changeName, saved.record_id);
    expect(view.plan_sha256).toBe(digest);
    expect(view.steps[0].recorded_status).toBe('verified');
  });
  it('captures the requested active steps before yielding', async () => {
    const options = { ...await fixture(), reports: {}, inProgress: ['custom-step'] };
    const pending = store.record(options);
    options.inProgress[0] = 'invented';
    const saved = await pending;
    expect((await store.show(ticketKey, changeName, saved.record_id)).steps[0].recorded_status).toBe('in_progress');
  });
  it('persists the same previous record that was read even if its parameter changes', async () => {
    const previous = await store.record(await fixture());
    const options = { ...await fixture('c'.repeat(64)), previousRecordId: previous.record_id };
    const pending = store.record(options);
    options.previousRecordId = '00000000-0000-4000-8000-000000000000';
    const saved = await pending;
    expect(await store.show(ticketKey, changeName, saved.record_id)).toMatchObject({
      previous_record_id: previous.record_id, supersedes: { revision: 'a'.repeat(64) }, invalidated_step_ids: ['custom-step'],
    });
  });
  it('returns the published identity with cleanup_pending if deleting the temporary fails', async () => {
    const options = await fixture();
    vi.spyOn(fs, 'rm').mockRejectedValueOnce(Object.assign(new Error('cleanup denied'), { code: 'EACCES' }));
    const saved = await store.record(options);
    expect(saved.cleanup_pending).toBe(true);
    expect((await store.list(ticketKey, changeName)).map(row => row.record_id)).toEqual([saved.record_id]);
    expect((await store.show(ticketKey, changeName, saved.record_id)).steps[0].recorded_status).toBe('verified');
    await expect(fs.stat(path.join(root, saved.path + '.tmp'))).resolves.toBeDefined();
  });
  it.each([false, true])('preserves publication failure when cleanup also fails: %s', async failCleanup => {
    const options = await fixture();
    const originalError = Object.assign(new Error('link unsupported'), { code: 'ENOTSUP' });
    vi.spyOn(fs, 'link').mockRejectedValueOnce(originalError);
    if (failCleanup) vi.spyOn(fs, 'rm').mockRejectedValueOnce(Object.assign(new Error('cleanup denied'), { code: 'EACCES' }));
    await expect(store.record(options)).rejects.toBe(originalError);
    expect(await store.list(ticketKey, changeName)).toEqual([]);
    const files = await fs.readdir(new RuntimeStore().getPlanProgressDir(ticketKey, changeName, root));
    expect(files.length).toBe(failCleanup ? 1 : 0);
    expect(files.every(name => name.endsWith('.tmp'))).toBe(true);
  });
  it('rejects a directory masquerading as a history record before opening it', async () => {
    const saved = await store.record(await fixture());
    const filename = path.join(root, saved.path);
    await fs.rm(filename);
    await fs.mkdir(filename);
    const open = vi.spyOn(fs, 'open');
    await expect(store.show(ticketKey, changeName, saved.record_id)).rejects.toThrow('progress_record_too_large_or_nonfile');
    await expect(store.list(ticketKey, changeName)).rejects.toThrow('progress_record_too_large_or_nonfile');
    expect(open).not.toHaveBeenCalled();
  });
  it('rejects replacement by another regular file between stat and open', async () => {
    const saved = await store.record(await fixture());
    const filename = path.join(root, saved.path);
    const originalOpen = fs.open;
    vi.spyOn(fs, 'open').mockImplementationOnce(async (name, flags, mode) => {
      await fs.rename(filename, filename + '.previous');
      await fs.copyFile(filename + '.previous', filename);
      return originalOpen(name, flags, mode);
    });
    await expect(store.show(ticketKey, changeName, saved.record_id)).rejects.toThrow('progress_record_changed_while_reading');
  });
  // POSIX-specific filesystem fixtures are not available on Windows; portable cases above still run there.
  if (process.platform !== 'win32') {
    it.each(['show', 'list'])('rejects a FIFO through native CLI %s without timing out', async command => {
      const saved = await store.record(await fixture());
      const filename = path.join(root, saved.path);
      await fs.rm(filename);
      execFileSync('mkfifo', [filename]);
      const args = ['agent', 'progress', command, ticketKey, changeName, ...(command === 'show' ? [saved.record_id] : [])];
      const result = await runCLI(args, { cwd: root, timeoutMs: 3000, env: {
        XDG_CONFIG_HOME: path.join(root, 'config'), XDG_DATA_HOME: path.join(root, 'data'), OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1',
      } });
      expect(result.timedOut).toBe(false);
      expect(result.exitCode).toBe(1);
      expect(result.stderr.trim()).toBe('progress_inspection_failed');
    });
    it('rejects a FIFO substituted after stat using nonblocking open and descriptor validation', async () => {
      const saved = await store.record(await fixture());
      const filename = path.join(root, saved.path);
      const originalOpen = fs.open;
      vi.spyOn(fs, 'open').mockImplementationOnce(async (name, flags, mode) => {
        // Fail safely before opening if nonblocking protection regresses.
        expect(typeof flags === 'number' && (flags & constants.O_NONBLOCK) !== 0).toBe(true);
        await fs.rm(filename);
        execFileSync('mkfifo', [filename]);
        return originalOpen(name, flags, mode);
      });
      await expect(store.show(ticketKey, changeName, saved.record_id)).rejects.toThrow('progress_record_too_large_or_nonfile');
    });
  }
});
