import { promises as fs, constants, lstatSync, statSync, realpathSync, openSync, fstatSync, readSync, closeSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { captureAiContext, assertAiContextCurrent, resolveAiPath, sha256, type AiContextSnapshot } from '../agent-backends/AiContext.js';
import { readAiContextFile } from '../agent-backends/AiContextFile.js';
import { sanitizeAiDiagnostic } from '../agent-backends/sanitize-ai-diagnostic.js';
import { parseProgressPlan, progressPlanHash, VerificationReportSchema, VerificationPolicySchema, type VerificationPolicy, type VerificationReport, type VerificationVerdict } from '../planning/progress-contracts.js';
import type { ExecutionPlanV2 } from '../../../agents/planning/PlanningAiContract.js';
import { RuntimeIdentifierSchema } from '../planning/identifiers.js';
import type { RuntimeValidationExecution } from './ValidationRunner.js';

export interface ObservedCheckResult {
  status: 'passed' | 'failed' | 'skipped';
  exit_code: number | null;
  log: string;
}
export interface VerificationProducer {
  producer: string;
  command_or_check_id: string;
  kind: 'artifact' | 'test';
  type: 'command' | 'structured_check';
  run: () => Promise<ObservedCheckResult>;
}

/** Wrap an existing host-owned command invocation; never execute model-supplied commands. */
export function commandResultAdapter(
  producer: string, commandId: string,
  run: () => Promise<{ exit_code: number | null; log: string }>,
): VerificationProducer {
  return { producer, command_or_check_id: commandId, kind: 'test', type: 'command', run: async () => {
    const result = await run();
    return { ...result, status: result.exit_code === 0 ? 'passed' : 'failed' };
  } };
}

/** OpenSpec document validation cannot stand in for build/product test execution. */
export function openSpecValidationAdapter(run: () => Promise<RuntimeValidationExecution>): VerificationProducer {
  return { producer: 'openspec_validation_runner', command_or_check_id: 'openspec_validate',
    kind: 'artifact', type: 'structured_check', run: async () => {
      const result = await run();
      const check = result.checks.find(item => item.name === 'openspec_validate');
      const status = !result.report.valid || check?.status === 'failed' ? 'failed'
        : check?.status === 'passed' ? 'passed' : 'skipped';
      return { status, exit_code: null, log: JSON.stringify({ check, report: result.report }) };
    } };
}

const MAX_LOG_BYTES = 4 * 1024 * 1024;

/** Final synchronous read avoids yielding between checks in the local process. */
function currentFileHash(root: string, ref: string): string {
  const filename = realpathSync(path.resolve(root, ref));
  const relative = path.relative(root, filename);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('evidence_outside_workspace');
  }
  const before = lstatSync(filename);
  if (!before.isFile() || before.size > MAX_LOG_BYTES) throw new Error('invalid_evidence_file');
  const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NONBLOCK | constants.O_NOFOLLOW);
  const fd = openSync(filename, flags);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_LOG_BYTES) throw new Error('invalid_evidence_file');
    if (stat.dev !== before.dev || stat.ino !== before.ino) throw new Error('evidence_changed_while_reading');
    const buffer = Buffer.alloc(stat.size + 1);
    let count = 0;
    while (count < buffer.length) {
      const read = readSync(fd, buffer, count, buffer.length - count, null);
      if (!read) break;
      count += read;
    }
    const after = fstatSync(fd);
    if (count !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs ||
        realpathSync(path.resolve(root, ref)) !== filename) throw new Error('evidence_changed_while_reading');
    const current = statSync(filename);
    if (current.dev !== stat.dev || current.ino !== stat.ino) throw new Error('evidence_changed_while_reading');
    return sha256(buffer.subarray(0, count));
  } finally { closeSync(fd); }
}

/** Local live receipts establish provenance. Serialized reports alone never establish trust. */
export class VerificationSession {
  private readonly receipts = new Map<string, string>();
  private readonly latestRuns = new Map<string, string>();
  private generation = 0;
  private readonly checks: ReadonlyMap<string, Readonly<VerificationProducer>>;
  private constructor(
    private readonly plan: ExecutionPlanV2, private readonly snapshot: AiContextSnapshot,
    private readonly policy: VerificationPolicy,
    checks: Readonly<Record<string, VerificationProducer>>,
  ) {
    this.checks = new Map(Object.entries(checks).map(([key, value]) => [key, Object.freeze({ ...value })]));
  }

  static async create(options: {
    workspaceRoot: string; plan: unknown; inputRefs: string[]; policy: VerificationPolicy;
    checks: Readonly<Record<string, VerificationProducer>>;
  }): Promise<VerificationSession> {
    const plan = parseProgressPlan(options.plan);
    const policy = VerificationPolicySchema.parse(options.policy);
    const checks = Object.fromEntries(Object.entries(options.checks).map(([key, producer]) => [key, { ...producer }]));
    if (policy.plan_id !== plan.plan_id || policy.plan_revision !== plan.revision || policy.plan_sha256 !== progressPlanHash(plan)) {
      throw new Error('verification_policy_plan_mismatch');
    }
    for (const [checkId, producer] of Object.entries(checks)) {
      RuntimeIdentifierSchema.parse(checkId);
      RuntimeIdentifierSchema.parse(producer.producer);
      RuntimeIdentifierSchema.parse(producer.command_or_check_id);
      if (!['artifact', 'test'].includes(producer.kind) || !['command', 'structured_check'].includes(producer.type) || typeof producer.run !== 'function') throw new Error('invalid_verification_producer');
    }
    for (const required of policy.required_checks) {
      const check = plan.steps.find(step => step.id === required.step_id)?.completion_checks.find(item => item.id === required.check_id);
      if (!check || check.kind !== required.kind) throw new Error('required_verification_check_missing_or_changed');
      const producer = Object.hasOwn(checks, required.check_id) ? checks[required.check_id] : undefined;
      if (!producer || producer.kind !== required.kind || producer.producer !== required.producer ||
          producer.command_or_check_id !== required.command_or_check_id ||
          (required.kind === 'test' && producer.type !== 'command')) throw new Error('required_verification_producer_mismatch');
    }
    if (!options.inputRefs.length) throw new Error('verification_inputs_required');
    const snapshot = await captureAiContext(options.workspaceRoot, options.inputRefs, 4 * 1024 * 1024);
    return new VerificationSession(plan, snapshot, policy, checks);
  }

  get planIdentity() {
    return { plan_id: this.plan.plan_id, revision: this.plan.revision, plan_sha256: progressPlanHash(this.plan),
      workspace_snapshot_id: this.snapshot.id, policy_sha256: sha256(JSON.stringify(this.policy)) };
  }
  get evidenceGeneration(): number { return this.generation; }
  async isWorkspace(root: string): Promise<boolean> { return await fs.realpath(root) === this.snapshot.root; }
  async assertCurrent(): Promise<void> { await assertAiContextCurrent(this.snapshot); }

  private binding(stepId: string, checkId: string) {
    const step = this.plan.steps.find(item => item.id === stepId);
    const check = step?.completion_checks.find(item => item.id === checkId);
    const producer = this.checks.get(checkId);
    if (!check || !producer || check.kind !== producer.kind ||
        (check.kind === 'test' && producer.type !== 'command')) throw new Error('verification_producer_not_allowed');
    return producer;
  }

  async run(stepId: string, checkId: string): Promise<VerificationReport> {
    const producer = this.binding(stepId, checkId);
    await this.assertCurrent();
    const runId = randomUUID();
    // A newer attempt supersedes older success immediately, including while it is running.
    this.latestRuns.set(checkId, runId);
    this.generation++;
    const startedAt = new Date().toISOString();
    let result: ObservedCheckResult;
    try { result = await producer.run(); }
    catch { result = { status: 'failed', exit_code: null, log: 'Host verification tool failed; no successful result observed.' }; }
    const finishedAt = new Date().toISOString();
    await this.assertCurrent();
    if (typeof result.log !== 'string' || Buffer.byteLength(result.log) > MAX_LOG_BYTES) throw new Error('invalid_verification_log');
    const log = String(sanitizeAiDiagnostic(result.log));
    if (Buffer.byteLength(log) > MAX_LOG_BYTES) throw new Error('sanitized_verification_log_too_large');
    const ref = `.openspec/runtime/verification/${runId}.log`;
    const report = VerificationReportSchema.parse({
      schema_version: '1', run_id: runId, workspace_snapshot_id: this.snapshot.id,
      policy_sha256: this.planIdentity.policy_sha256,
      scope: { plan_id: this.plan.plan_id, revision: this.plan.revision, plan_sha256: progressPlanHash(this.plan),
        step_id: stepId, completion_check_id: checkId },
      producer: producer.producer, producer_type: producer.type, command_or_check_id: producer.command_or_check_id,
      started_at: startedAt, finished_at: finishedAt, status: result.status, exit_code: result.exit_code,
      log_refs: [{ path: ref, sha256: sha256(log) }],
    });
    const filename = await resolveAiPath(this.snapshot.root, ref);
    await fs.mkdir(path.dirname(filename), { recursive: true });
    await resolveAiPath(this.snapshot.root, ref);
    await fs.writeFile(filename, log, { flag: 'wx' });
    await this.assertCurrent();
    const reportPath = await resolveAiPath(this.snapshot.root, `.openspec/runtime/verification/${runId}.json`);
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    await this.assertCurrent();
    this.receipts.set(runId, sha256(JSON.stringify(report)));
    return report;
  }

  /** Revalidate every observed report/log and the source set without asynchronous gaps.
   * Consumers must recompute at gate time; this is not a filesystem lock or a durable authorization.
   */
  isEvidenceSetCurrent(reports: readonly VerificationReport[]): boolean {
    try {
      for (const ref of this.snapshot.entries) {
        if (currentFileHash(this.snapshot.root, ref.path) !== ref.sha256) return false;
      }
      for (const value of reports) {
        const report = VerificationReportSchema.parse(value);
        if (this.latestRuns.get(report.scope.completion_check_id) !== report.run_id ||
            this.receipts.get(report.run_id) !== sha256(JSON.stringify(report))) return false;
        for (const ref of report.log_refs) {
          if (currentFileHash(this.snapshot.root, ref.path) !== ref.sha256) return false;
        }
      }
      return true;
    } catch { return false; }
  }

  async verify(value: unknown, stepId: string, checkId: string): Promise<VerificationVerdict> {
    try {
      const producer = this.binding(stepId, checkId);
      const report = VerificationReportSchema.parse(value);
      const identity = this.planIdentity;
      if (this.latestRuns.get(checkId) !== report.run_id ||
          this.receipts.get(report.run_id) !== sha256(JSON.stringify(report)) ||
          report.workspace_snapshot_id !== identity.workspace_snapshot_id || report.policy_sha256 !== identity.policy_sha256 ||
          report.scope.plan_id !== identity.plan_id || report.scope.revision !== identity.revision ||
          report.scope.plan_sha256 !== identity.plan_sha256 || report.scope.step_id !== stepId ||
          report.scope.completion_check_id !== checkId || report.producer !== producer.producer ||
          report.producer_type !== producer.type || report.command_or_check_id !== producer.command_or_check_id) return 'unverified';
      await this.assertCurrent();
      for (const ref of report.log_refs) {
        const filename = await resolveAiPath(this.snapshot.root, ref.path);
        if (sha256(await readAiContextFile(this.snapshot.root, filename, MAX_LOG_BYTES)) !== ref.sha256) return 'unverified';
      }
      await this.assertCurrent();
      return this.latestRuns.get(checkId) === report.run_id ? report.status : 'unverified';
    } catch { return 'unverified'; }
  }
}
