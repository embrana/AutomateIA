import nodeFs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ConsumerReportStore, type ConsumerReportIdentity } from '../../../src/core/runtime/planning/ConsumerReportStore.js';
import { sha256 } from '../../../src/core/runtime/agent-backends/AiContext.js';
import type { ConsumerReportProvenance } from '../../../src/core/runtime/planning/ConsumerReportProvenance.js';
import * as ContextFile from '../../../src/core/runtime/agent-backends/AiContextFile.js';

function payload(agent: ConsumerReportIdentity['producer_agent']) {
  const backend_invocation = { configured: false, mode: 'none', status: 'NOT_CONFIGURED', notes: [] };
  switch (agent) {
    case 'implementation_agent': return { changes_applied: [], tasks_completed: [], tasks_remaining: [], tests_added: [], known_limitations: [],
      scope_assessment: { changed_files_count: 0, diff_lines: 0, high_risk_files: [], requires_human_approval: false, policy_reasons: [] },
      backend_invocation, workspace_execution: { status: 'NOT_REQUESTED', applied_actions: 0, blocked_actions: 0, file_actions: 0,
        command_actions: 0, touched_files: [], command_results: [], errors: [] } };
    case 'critic_agent': return { review_result: 'APPROVED', findings: [], backend_invocation };
    case 'validation_agent': return { validation_result: 'FAILED', checks: [], failure_classification: 'REQUIRES_HUMAN_DECISION', archive_eligible: false, reasons: [] };
    case 'delivery_agent': return { archive_ready: false, archive_allowed: false, worklog_allowed: true, approval_required: false,
      blocking_reasons: [], jira_comment: '', closure_summary: { completed_scope: [], remaining_risks: [], worklog_preview: [] } };
  }
}

describe('Consumer report persisted bindings', () => {
  let root: string, store: ConsumerReportStore, operational: string, runRef: string;
  let identity: ConsumerReportIdentity, provenance: ConsumerReportProvenance, report: Record<string, unknown>, run: Record<string, unknown>;
  async function write(ref: string, value: unknown) {
    await fs.mkdir(path.dirname(path.join(root, ref)), { recursive: true });
    await fs.writeFile(path.join(root, ref), JSON.stringify(value));
  }
  async function binding() {
    const content = await fs.readFile(path.join(root, operational));
    return [{ ref: operational, sha256: sha256(content), provenance }];
  }
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'consumer binding ñ ')));
    store = new ConsumerReportStore(root);
    identity = { ticket_key: 'AI-123', change_name: 'scoped-change', producer_run_id: 'consumer-001', producer_agent: 'implementation_agent' };
    provenance = { ...identity, schema_version: '1', workspace_root: root, session_id: 'session-1', planning_run_id: 'planning-1',
      cycle_id: 'cycle-001', plan_id: 'plan-1', revision: 'a'.repeat(64), plan_sha256: 'b'.repeat(64) };
    operational = '.openspec/runtime/tickets/AI-123/changes/scoped-change/implementation/change-report.json';
    runRef = '.openspec/runtime/tickets/AI-123/changes/scoped-change/agent-runs/consumer-001.json';
    report = { ...payload(identity.producer_agent), report_provenance: provenance, plan_verification: { schema_version: '2', plan_id: 'plan-1', revision: 'a'.repeat(64),
      plan_sha256: 'b'.repeat(64), status: 'unverified' }, observations: ['fixture'] };
    run = { runtime_version: 1, agent_run_id: 'consumer-001', agent_name: 'implementation_agent', ticket_key: 'AI-123',
      session_id: 'session-1', cycle_id: 'cycle-001', status: 'SUCCEEDED', started_at: '2026-12-02T10:00:00.000Z',
      ended_at: '2026-12-02T10:00:01.000Z', output_ref: operational };
    await write(operational, report); await write(runRef, run);
  });
  afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); });

  it('stages a sealed replacement before changing the visible report', async () => {
    const old = await fs.readFile(path.join(root, operational), 'utf8');
    const next = { ...report, observations: ['published'] }; let guarded = false;
    const result = await store.publish(identity, next, { beforePublish: () => {
      guarded = true; expect(nodeFs.readFileSync(path.join(root, operational), 'utf8')).toBe(old);
    } });
    expect(guarded).toBe(true); expect(result.published).toBe(true);
    expect(await fs.readFile(path.join(root, result.artifact_ref), 'utf8')).toBe(await fs.readFile(path.join(root, operational), 'utf8'));
    expect((await new ConsumerReportStore(root).captureBindings(await binding())).bindings).toHaveLength(1);
    await fs.appendFile(path.join(root, operational), ' ');
    expect(sha256(await fs.readFile(path.join(root, result.artifact_ref)))).toBe(result.report_sha256);
  });
  it('publishes the first operational report and captures caller values before awaiting', async () => {
    await fs.unlink(path.join(root, operational));
    const next = structuredClone(report); const id = { ...identity };
    const pending = store.publish(id, next); id.producer_run_id = 'different'; next.observations = ['mutated'];
    const result = await pending;
    expect(JSON.parse(await fs.readFile(path.join(root, operational), 'utf8')).observations).toEqual(['fixture']);
    expect(result.producer_run_id).toBe('consumer-001');
  });
  it.each(['RUNNING', 'FAILED'])('rejects publication from a %s producer', async status => {
    await write(runRef, { ...run, status }); const old = await fs.readFile(path.join(root, operational), 'utf8');
    await expect(store.publish(identity, report)).rejects.toThrow();
    expect(await fs.readFile(path.join(root, operational), 'utf8')).toBe(old);
  });
  it.each(['report.json', 'receipt.tmp', 'operational.tmp'])('preserves the old output when staging %s fails', async stage => {
    const old = await fs.readFile(path.join(root, operational), 'utf8'), original = fs.writeFile.bind(fs);
    vi.spyOn(fs, 'writeFile').mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('/consumer-report/' + stage)) throw new Error('disk failure');
      return original(...args);
    });
    await expect(store.publish(identity, { ...report, observations: ['new'] })).rejects.toThrow('disk failure');
    expect(await fs.readFile(path.join(root, operational), 'utf8')).toBe(old);
  });
  it.each(['run', 'operational', 'artifact', 'receipt', 'stage'])('rejects a late %s mutation before publication', async target => {
    const old = await fs.readFile(path.join(root, operational), 'utf8');
    const original = ContextFile.readAiContextFile; let changed = false;
    vi.spyOn(ContextFile, 'readAiContextFile').mockImplementation(async (...args) => {
      const result = await original(...args);
      if (!changed && args[1].endsWith('/operational.tmp')) {
        changed = true; const dir = path.dirname(args[1]);
        const filename = target === 'run' ? path.join(root, runRef) : target === 'operational' ? path.join(root, operational)
          : path.join(dir, target === 'artifact' ? 'report.json' : target === 'receipt' ? 'receipt.tmp' : 'operational.tmp');
        await fs.appendFile(filename, ' ');
      }
      return result;
    });
    await expect(store.publish(identity, report)).rejects.toThrow('stale_context'); expect(changed).toBe(true);
    expect(await fs.readFile(path.join(root, operational), 'utf8')).toBe(old + (target === 'operational' ? ' ' : ''));
  });
  it.each(['guard', 'cancel'])('preserves the operational report when the final %s rejects', async mode => {
    const old = await fs.readFile(path.join(root, operational), 'utf8'), controller = new AbortController();
    await expect(store.publish(identity, report, { signal: controller.signal, beforePublish: () => {
      if (mode === 'guard') throw new Error('active selection changed'); controller.abort();
    } })).rejects.toThrow();
    expect(await fs.readFile(path.join(root, operational), 'utf8')).toBe(old);
  });
  it('preserves the previous output if the final rename fails after preparing the receipt', async () => {
    const old = await fs.readFile(path.join(root, operational), 'utf8');
    const spy = vi.spyOn(nodeFs, 'renameSync').mockImplementation(() => { throw new Error('rename failed'); });
    syncBuiltinESMExports();
    try { await expect(store.publish(identity, report)).rejects.toThrow('rename failed'); }
    finally { spy.mockRestore(); syncBuiltinESMExports(); }
    expect(await fs.readFile(path.join(root, operational), 'utf8')).toBe(old);
    await expect(store.publish(identity, report)).rejects.toMatchObject({ code: 'EEXIST' });
  });
  it('reports successful publication even if cleanup fails or cancellation arrives after commit', async () => {
    const controller = new AbortController();
    vi.spyOn(fs, 'unlink').mockImplementation(async () => { controller.abort(); throw new Error('cleanup failure'); });
    const result = await store.publish(identity, report, { signal: controller.signal });
    expect(result).toMatchObject({ published: true, cleanup_pending: true, classification: 'recorded_unverified' });
    expect((await store.captureBindings(await binding())).bindings).toHaveLength(1);
  });
  it('never replaces an existing seal on concurrent publication of the same run', async () => {
    const results = await Promise.allSettled([store.publish(identity, report), store.publish(identity, report)]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect((await store.captureBindings(await binding())).bindings).toHaveLength(1);
  });
  it('rejects a new binding whose combined run, receipt and report exceed the read budget', async () => {
    await write(runRef, { ...run, diagnostics: 'x'.repeat(1024 * 1024) });
    const old = await fs.readFile(path.join(root, operational), 'utf8');
    await expect(store.publish(identity, { ...report, observations: ['x'.repeat(3 * 1024 * 1024)] })).rejects.toThrow();
    expect(await fs.readFile(path.join(root, operational), 'utf8')).toBe(old);
    await expect(fs.stat(path.join(root, runRef.replace('.json', '/consumer-report/receipt.json')))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('rejects cancellation before claiming a publication directory', async () => {
    const controller = new AbortController(); controller.abort();
    const old = await fs.readFile(path.join(root, operational), 'utf8');
    await expect(store.publish(identity, report, { signal: controller.signal })).rejects.toThrow('planning_progress_cancelled');
    await expect(fs.stat(path.join(root, runRef.replace('.json', '/consumer-report')))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fs.readFile(path.join(root, operational), 'utf8')).toBe(old);
  });
  it('does not replace a report that appears after capturing an absent destination', async () => {
    await fs.unlink(path.join(root, operational));
    await expect(store.publish(identity, report, { beforePublish: () => {
      nodeFs.writeFileSync(path.join(root, operational), 'external report');
    } })).rejects.toThrow('planning_consumer_reports_changed');
    expect(await fs.readFile(path.join(root, operational), 'utf8')).toBe('external report');
  });
  it('preserves the old output if publishing the receipt fails', async () => {
    const old = await fs.readFile(path.join(root, operational), 'utf8');
    const spy = vi.spyOn(nodeFs, 'linkSync').mockImplementation(() => { throw new Error('receipt link failed'); });
    syncBuiltinESMExports();
    try { await expect(store.publish(identity, report)).rejects.toThrow('receipt link failed'); }
    finally { spy.mockRestore(); syncBuiltinESMExports(); }
    expect(await fs.readFile(path.join(root, operational), 'utf8')).toBe(old);
  });
  it('rejects a competing producer that captured the same old operational report', async () => {
    const secondId = { ...identity, producer_run_id: 'consumer-002' };
    const secondProvenance = { ...provenance, producer_run_id: secondId.producer_run_id };
    await write(runRef.replace('consumer-001', 'consumer-002'), { ...run, agent_run_id: secondId.producer_run_id });
    const original = fs.writeFile.bind(fs); let arrivals = 0;
    let release!: () => void;
    const bothStaged = new Promise<void>(resolve => { release = resolve; });
    vi.spyOn(fs, 'writeFile').mockImplementation(async (...args) => {
      const result = await original(...args);
      if (String(args[0]).endsWith('/operational.tmp')) {
        if (++arrivals === 2) release();
        await bothStaged;
      }
      return result;
    });
    const results = await Promise.allSettled([store.publish(identity, report),
      store.publish(secondId, { ...report, report_provenance: secondProvenance })]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(result => result.status === 'rejected')).toMatchObject({ reason: { message: 'stale_context' } });
    const content = await fs.readFile(path.join(root, operational), 'utf8');
    expect((await store.captureBindings([{ ref: operational, sha256: sha256(content),
      provenance: JSON.parse(content).report_provenance }])).bindings).toHaveLength(1);
  });
  it('leaves the archive barrier in place when receipt publication fails', async () => {
    const old = await fs.readFile(path.join(root, operational), 'utf8');
    const spy = vi.spyOn(nodeFs, 'linkSync').mockImplementation(() => { throw new Error('receipt failed'); });
    syncBuiltinESMExports();
    try { await expect(store.publish(identity, report)).rejects.toThrow('receipt failed'); }
    finally { spy.mockRestore(); syncBuiltinESMExports(); }
    expect((await fs.stat(path.join(root, '.openspec/runtime/tickets/AI-123/changes/scoped-change/planning/consumer-v2-archive-block'))).isDirectory()).toBe(true);
    expect(await fs.readFile(path.join(root, operational), 'utf8')).toBe(old);
  });
  it('does not publish if establishing the archive barrier fails', async () => {
    const old = await fs.readFile(path.join(root, operational), 'utf8'); const mkdir = nodeFs.mkdirSync;
    const spy = vi.spyOn(nodeFs, 'mkdirSync').mockImplementation((...args) => {
      if (String(args[0]).endsWith('/consumer-v2-archive-block')) throw new Error('barrier failed');
      return Reflect.apply(mkdir, nodeFs, args);
    });
    syncBuiltinESMExports();
    try { await expect(store.publish(identity, report)).rejects.toThrow('barrier failed'); }
    finally { spy.mockRestore(); syncBuiltinESMExports(); }
    expect(await fs.readFile(path.join(root, operational), 'utf8')).toBe(old);
    await expect(fs.stat(path.join(root, runRef.replace('.json', '/consumer-report/receipt.json')))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('rejects a malformed historical payload even when all stored hashes agree', async () => {
    const sealed = await store.seal(identity);
    const invalid = { plan_verification: report.plan_verification, report_provenance: provenance };
    await write(operational, invalid); await write(sealed.artifact_ref, invalid);
    const receipt = JSON.parse(await fs.readFile(path.join(root, sealed.receipt_ref), 'utf8'));
    receipt.report_sha256 = sha256(await fs.readFile(path.join(root, operational))); await write(sealed.receipt_ref, receipt);
    await expect(store.captureBindings(await binding())).rejects.toThrow('consumer_report_invalid_schema');
  });
  it.each(['publish', 'seal'] as const)('rejects invalid output before claiming a seal through %s', async method => {
    const invalid = { report_provenance: provenance, plan_verification: report.plan_verification };
    if (method === 'seal') await write(operational, invalid);
    const old = await fs.readFile(path.join(root, operational), 'utf8');
    await expect(method === 'seal' ? store.seal(identity) : store.publish(identity, invalid)).rejects.toThrow('consumer_report_invalid_schema');
    await expect(fs.stat(path.join(root, runRef.replace('.json', '/consumer-report')))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fs.readFile(path.join(root, operational), 'utf8')).toBe(old);
  });
  it('seals exact bytes and validates after restart without mutating run or operational output', async () => {
    const beforeRun = await fs.readFile(path.join(root, runRef), 'utf8');
    const beforeReport = await fs.readFile(path.join(root, operational), 'utf8');
    const sealed = await store.seal(identity);
    expect(sealed.classification).toBe('recorded_unverified'); expect(sealed.cleanup_pending).toBe(false);
    expect(await fs.readFile(path.join(root, sealed.artifact_ref), 'utf8')).toBe(beforeReport);
    expect(await fs.readFile(path.join(root, runRef), 'utf8')).toBe(beforeRun);
    expect(await fs.readFile(path.join(root, operational), 'utf8')).toBe(beforeReport);
    const captured = await new ConsumerReportStore(root).captureBindings(await binding());
    expect(captured.snapshot.entries).toHaveLength(3);
    expect(captured.bindings[0]).toMatchObject({ producer_run_id: 'consumer-001', report_sha256: sha256(beforeReport), run_ref: runRef });
  });
  it.each(['implementation_agent', 'critic_agent', 'validation_agent', 'delivery_agent'] as const)(
    'seals the designated operational report for %s', async agent => {
      const files = { implementation_agent: 'implementation/change-report.json', critic_agent: 'review/critic-report.json',
        validation_agent: 'validation/validation-result.json', delivery_agent: 'delivery/closure-summary.json' };
      identity.producer_agent = agent; provenance.producer_agent = agent;
      report = { ...report, ...payload(agent) };
      operational = '.openspec/runtime/tickets/AI-123/changes/scoped-change/' + files[agent];
      run.agent_name = agent; run.output_ref = operational;
      await write(operational, report); await write(runRef, run);
      await store.seal(identity);
      expect((await store.captureBindings(await binding())).bindings[0].producer_agent).toBe(agent);
    });
  it('captures the sealing request before its first await', async () => {
    const pending = store.seal(identity); identity.producer_run_id = 'other';
    expect((await pending).producer_run_id).toBe('consumer-001');
  });
  it.each(['RUNNING', 'FAILED', 'ESCALATED', 'REJECTED', 'SKIPPED'])('rejects producer status %s before writing a seal', async status => {
    await write(runRef, { ...run, status });
    await expect(store.seal(identity)).rejects.toThrow();
    await expect(fs.stat(path.join(root, path.dirname(runRef), 'consumer-001'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it.each(['agent_run_id', 'agent_name', 'ticket_key', 'session_id', 'cycle_id', 'output_ref'])('rejects producer mismatch in %s', async field => {
    await write(runRef, { ...run, [field]: 'other' });
    await expect(store.seal(identity)).rejects.toThrow('consumer_producer_run_mismatch');
  });
  it('rejects a missing run and malformed completion times', async () => {
    await fs.unlink(path.join(root, runRef)); await expect(store.seal(identity)).rejects.toThrow();
    await write(runRef, { ...run, ended_at: '2026-12-02T09:00:00.000Z' });
    await expect(store.seal(identity)).rejects.toThrow('consumer_producer_run_mismatch');
  });
  it.each(['operational', 'artifact', 'run', 'receipt'])('rejects changes to the %s after sealing', async target => {
    const sealed = await store.seal(identity);
    const ref = target === 'operational' ? operational : target === 'artifact' ? sealed.artifact_ref
      : target === 'run' ? runRef : sealed.receipt_ref;
    const value = JSON.parse(await fs.readFile(path.join(root, ref), 'utf8'));
    if (target === 'run') value.updated_at = '2026-12-02T11:00:00.000Z';
    else if (target === 'receipt') value.report_sha256 = 'c'.repeat(64);
    else value.observations = ['changed'];
    await write(ref, value);
    await expect(store.captureBindings(await binding())).rejects.toThrow('consumer_report_binding_mismatch');
  });
  it('rejects changed payload even if both mutable and immutable reports are rewritten together', async () => {
    const sealed = await store.seal(identity); const changed = { ...report, observations: ['changed'] };
    await write(operational, changed); await write(sealed.artifact_ref, changed);
    await expect(store.captureBindings(await binding())).rejects.toThrow('consumer_report_binding_mismatch');
  });
  it.each(['artifact', 'receipt', 'run'])('rejects a missing %s after sealing', async target => {
    const sealed = await store.seal(identity);
    await fs.unlink(path.join(root, target === 'artifact' ? sealed.artifact_ref : target === 'receipt' ? sealed.receipt_ref : runRef));
    await expect(store.captureBindings(await binding())).rejects.toThrow();
  });
  it('does not overwrite a seal, including on concurrent publication', async () => {
    const results = await Promise.allSettled([store.seal(identity), store.seal(identity)]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1);
    await expect(store.seal(identity)).rejects.toMatchObject({ code: 'EEXIST' });
    await expect(store.captureBindings(await binding())).resolves.toHaveProperty('bindings');
  });
  it('rejects a replan with identical plan hash when using the previous receipt', async () => {
    await store.seal(identity);
    const requested = await binding(); requested[0].provenance = { ...provenance, planning_run_id: 'planning-2' };
    await expect(store.captureBindings(requested)).rejects.toThrow('consumer_report_binding_mismatch');
  });
  it.each(['../escape', '/absolute', 'bad/name'])('rejects unsafe producer id %s', async producer_run_id => {
    await expect(store.seal({ ...identity, producer_run_id })).rejects.toThrow();
  });
  it('rejects a binding from another workspace', async () => {
    await store.seal(identity);
    const requested = await binding(); requested[0].provenance = { ...provenance, workspace_root: path.dirname(root) };
    await expect(store.captureBindings(requested)).rejects.toThrow('consumer_report_binding_mismatch');
  });
  it('rejects a non-file or oversized artifact without reading unbounded bytes', async () => {
    const sealed = await store.seal(identity); const file = path.join(root, sealed.artifact_ref);
    await fs.unlink(file); await fs.mkdir(file);
    await expect(store.captureBindings(await binding())).rejects.toThrow('context_limit_or_nonfile');
    await fs.rmdir(file); await fs.writeFile(file, Buffer.alloc(4 * 1024 * 1024 + 1));
    await expect(store.captureBindings(await binding())).rejects.toThrow('context_limit_exceeded');
  });
  it('rejects cancellation before publication without creating artifacts', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(store.seal(identity, controller.signal)).rejects.toThrow('planning_progress_cancelled');
    await expect(fs.stat(path.join(root, path.dirname(runRef), 'consumer-001'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('rejects a late source mutation before publishing the receipt', async () => {
    const original = ContextFile.readAiContextFile; let changed = false;
    vi.spyOn(ContextFile, 'readAiContextFile').mockImplementation(async (...args) => {
      const result = await original(...args);
      if (args[1].endsWith('/receipt.tmp')) { changed = true; await write(runRef, { ...run, status: 'FAILED' }); }
      return result;
    });
    await expect(store.seal(identity)).rejects.toThrow('stale_context'); expect(changed).toBe(true);
    await expect(store.captureBindings(await binding())).rejects.toThrow();
  });
  it('never publishes a receipt if writing its temporary file fails', async () => {
    const original = fs.writeFile.bind(fs);
    vi.spyOn(fs, 'writeFile').mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('/receipt.tmp')) throw new Error('simulated disk failure');
      return original(...args);
    });
    await expect(store.seal(identity)).rejects.toThrow('simulated disk failure');
    await expect(store.captureBindings(await binding())).rejects.toThrow();
  });
});
