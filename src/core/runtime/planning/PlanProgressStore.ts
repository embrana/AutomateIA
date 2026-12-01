import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { RuntimeStore } from '../../../storage/fs/RuntimeStore.js';
import { ExecutionPlanV2Schema } from '../../../agents/planning/PlanningAiContract.js';
import { resolveAiPath } from '../agent-backends/AiContext.js';
import { sanitizeAiDiagnostic } from '../agent-backends/sanitize-ai-diagnostic.js';
import { evaluatePlanProgress } from './PlanProgress.js';
import { parseProgressPlan, progressPlanHash, PlanProgressSchema } from './progress-contracts.js';
import type { VerificationSession } from '../validation/VerificationSession.js';

const component = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
const recordId = z.string().uuid();
const MAX_BYTES = 4 * 1024 * 1024;
const RecordSchema = z.strictObject({
  schema_version: z.literal('1'), record_id: recordId, previous_record_id: recordId.nullable(),
  workspace_root: z.string().min(1), ticket_key: component, change_name: component,
  planning_run_id: component.optional(),
  recorded_at: z.iso.datetime(), plan: ExecutionPlanV2Schema, progress: PlanProgressSchema,
});
type ProgressRecord = z.infer<typeof RecordSchema>;

export class PlanProgressStore {
  constructor(private readonly workspaceRoot: string) {}

  private directory(ticket: string, change: string): string {
    component.parse(ticket); component.parse(change);
    return path.relative(this.workspaceRoot, new RuntimeStore().getPlanProgressDir(ticket, change, this.workspaceRoot)).split(path.sep).join('/');
  }

  private async readRecord(ticket: string, change: string, id: string): Promise<ProgressRecord> {
    recordId.parse(id);
    const filename = await resolveAiPath(this.workspaceRoot, `${this.directory(ticket, change)}/${id}.json`);
    const before = await fs.stat(filename);
    if (!before.isFile() || before.size > MAX_BYTES) throw new Error('progress_record_too_large_or_nonfile');
    // On POSIX a FIFO substituted after stat must not block open before fstat can reject it.
    const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NONBLOCK);
    const handle = await fs.open(filename, flags);
    let bytes: Buffer;
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('progress_record_too_large_or_nonfile');
      if (stat.dev !== before.dev || stat.ino !== before.ino) throw new Error('progress_record_changed_while_reading');
      await resolveAiPath(this.workspaceRoot, `${this.directory(ticket, change)}/${id}.json`);
      const buffer = Buffer.alloc(stat.size + 1);
      let size = 0;
      while (size < buffer.length) {
        const read = await handle.read(buffer, size, buffer.length - size, size);
        if (!read.bytesRead) break;
        size += read.bytesRead;
      }
      if (size !== stat.size) throw new Error('progress_record_changed_while_reading');
      bytes = buffer.subarray(0, size);
    } finally { await handle.close(); }
    const record = RecordSchema.parse(JSON.parse(bytes.toString('utf8')));
    const plan = parseProgressPlan(record.plan);
    if (record.record_id !== id || record.ticket_key !== ticket || record.change_name !== change ||
        record.workspace_root !== await fs.realpath(this.workspaceRoot) || record.previous_record_id === id ||
        record.progress.plan_id !== plan.plan_id || record.progress.revision !== plan.revision ||
        record.progress.plan_sha256 !== progressPlanHash(plan) ||
        JSON.stringify(record.progress.steps.map(step => step.step_id)) !== JSON.stringify(plan.steps.map(step => step.id))) {
      throw new Error('progress_record_identity_mismatch');
    }
    return record;
  }

  /** Always evaluate using a live session. Never accept externally supplied progress as verified. */
  async record(options: {
    ticketKey: string; changeName: string; plan: unknown; session: VerificationSession;
    reports: Readonly<Record<string, unknown>>; inProgress?: readonly string[]; previousRecordId?: string; planningRunId?: string;
  }): Promise<{ record_id: string; path: string; classification: 'recorded_unverified'; cleanup_pending: boolean }> {
    // Capture the whole request before yielding. Never validate one session/scope and use another.
    const { ticketKey, changeName, session, previousRecordId } = options;
    const planningRunId = options.planningRunId === undefined ? undefined : component.parse(options.planningRunId);
    const directory = this.directory(ticketKey, changeName);
    const plan = parseProgressPlan(options.plan);
    const reports = structuredClone(options.reports);
    const inProgress = options.inProgress === undefined ? undefined : [...options.inProgress];
    const previous = previousRecordId
      ? await this.readRecord(ticketKey, changeName, previousRecordId) : undefined;
    if (!await session.isWorkspace(this.workspaceRoot)) throw new Error('progress_workspace_mismatch');
    const progress = await evaluatePlanProgress({ plan, session, reports, inProgress, previous: previous?.progress });
    const id = randomUUID();
    const record = RecordSchema.parse({ schema_version: '1', record_id: id,
      previous_record_id: previousRecordId ?? null, workspace_root: await fs.realpath(this.workspaceRoot),
      ticket_key: ticketKey, change_name: changeName, planning_run_id: planningRunId, recorded_at: new Date().toISOString(), plan, progress });
    // Preserve identity/hash bindings: refuse sensitive content instead of rewriting the stored plan.
    if (JSON.stringify(sanitizeAiDiagnostic(record)) !== JSON.stringify(record)) throw new Error('progress_record_sensitive_data');
    const content = JSON.stringify(record, null, 2) + '\n';
    if (Buffer.byteLength(content) > MAX_BYTES) throw new Error('progress_record_too_large');
    const ref = `${directory}/${id}.json`;
    const filename = await resolveAiPath(this.workspaceRoot, ref);
    await fs.mkdir(path.dirname(filename), { recursive: true });
    await resolveAiPath(this.workspaceRoot, ref);
    const temporary = filename + '.tmp';
    const handle = await fs.open(temporary, 'wx', 0o600);
    let cleanupPending = false;
    try {
      await handle.writeFile(content); await handle.sync(); await handle.close();
      await resolveAiPath(this.workspaceRoot, ref);
      // Publish complete records atomically; never overwrite an existing history item.
      await fs.link(temporary, filename);
    } finally {
      await handle.close().catch(() => {});
      // Cleanup cannot turn a published record into a reported failure or mask an earlier error.
      try { await fs.rm(temporary, { force: true }); }
      catch { cleanupPending = true; }
    }
    return { record_id: id, path: ref, classification: 'recorded_unverified', cleanup_pending: cleanupPending };
  }

  /** Historical observations are not fresh execution evidence, even in the originating process. */
  async show(ticket: string, change: string, id: string) {
    const record = await this.readRecord(ticket, change, id);
    return { classification: 'recorded_unverified' as const, requires_reverification: true as const,
      record_id: record.record_id, previous_record_id: record.previous_record_id, recorded_at: record.recorded_at,
      planning_run_id: record.planning_run_id,
      ticket_key: record.ticket_key, change_name: record.change_name,
      plan_id: record.progress.plan_id, revision: record.progress.revision, plan_sha256: record.progress.plan_sha256,
      policy_sha256: record.progress.policy_sha256, workspace_snapshot_id: record.progress.workspace_snapshot_id,
      supersedes: record.progress.supersedes, invalidated_step_ids: record.progress.invalidated_step_ids,
      steps: record.progress.steps.map(step => ({ step_id: step.step_id, recorded_status: step.status,
        current_status: 'unverified' as const, reasons: step.reasons,
        verification_run_ids: step.verification_run_ids, evidence_refs: step.evidence_refs })) };
  }

  async list(ticket: string, change: string) {
    const directory = await resolveAiPath(this.workspaceRoot, this.directory(ticket, change));
    let names: string[];
    try { names = await fs.readdir(directory); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
    const entries = [];
    for (const name of names.sort()) {
      if (!name.endsWith('.json') || !recordId.safeParse(name.slice(0, -5)).success) continue;
      const record = await this.show(ticket, change, name.slice(0, -5));
      entries.push({ record_id: record.record_id, recorded_at: record.recorded_at,
        planning_run_id: record.planning_run_id,
        previous_record_id: record.previous_record_id, plan_id: record.plan_id, revision: record.revision,
        classification: record.classification, requires_reverification: record.requires_reverification });
    }
    return entries.sort((a, b) => a.recorded_at.localeCompare(b.recorded_at) || a.record_id.localeCompare(b.record_id));
  }
}
