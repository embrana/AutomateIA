import { assertConsumerReportStructure } from './ConsumerReportSchema.js';
import { prepareConsumerArchiveBarrier } from './ConsumerArchiveBarrier.js';
import path from 'node:path';
import { promises as fs, linkSync, renameSync } from 'node:fs';
import { z } from 'zod';
import { RuntimeStore } from '../../../storage/fs/RuntimeStore.js';
import { ArtifactManager } from '../artifacts/ArtifactManager.js';
import { captureAiContext, resolveAiPath, sha256, type AiContextSnapshot } from '../agent-backends/AiContext.js';
import { sanitizeAiDiagnostic } from '../agent-backends/sanitize-ai-diagnostic.js';
import { ConsumerPlanVerificationSchema } from './ConsumerPlan.js';
import { ConsumerReportProvenanceSchema, type ConsumerReportProvenance } from './ConsumerReportProvenance.js';
import { assertPlanningInputsCurrent } from './PlanningInputGuard.js';

const component = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const MAX_BYTES = 4 * 1024 * 1024;
export const ConsumerReportIdentitySchema = z.strictObject({ ticket_key: component, change_name: component, producer_run_id: component,
  producer_agent: z.enum(['implementation_agent', 'critic_agent', 'validation_agent', 'delivery_agent']) });
export type ConsumerReportIdentity = z.infer<typeof ConsumerReportIdentitySchema>;
const ReceiptSchema = z.strictObject({ schema_version: z.literal('1'), provenance: ConsumerReportProvenanceSchema,
  run_ref: z.string(), run_sha256: hash, operational_ref: z.string(), artifact_ref: z.string(), report_sha256: hash });
const RunSchema = z.object({ runtime_version: z.literal(1), agent_run_id: component, agent_name: z.string(),
  ticket_key: component, session_id: z.string(), cycle_id: z.string(), status: z.literal('SUCCEEDED'),
  started_at: z.iso.datetime(), ended_at: z.iso.datetime(), output_ref: z.string() });

function refs(root: string, identityInput: ConsumerReportIdentity) {
  const identity = ConsumerReportIdentitySchema.parse(identityInput);
  const runtime = new RuntimeStore(); const artifacts = new ArtifactManager(runtime, root);
  const { ticket_key: ticket, change_name: change, producer_run_id: run } = identity;
  const runs = artifacts.toProjectRelative(runtime.getAgentRunsDir(ticket, change, root));
  const operational = identity.producer_agent === 'implementation_agent' ? artifacts.getImplementationRef(ticket, change)
    : identity.producer_agent === 'critic_agent' ? artifacts.getCriticRef(ticket, change)
      : identity.producer_agent === 'validation_agent' ? artifacts.getValidationRef(ticket, change)
        : artifacts.getDeliveryClosureRef(ticket, change);
  const directory = `${runs}/${run}/consumer-report`;
  return { operational, run: `${runs}/${run}.json`, directory,
    artifact: `${directory}/report.json`, receipt: `${directory}/receipt.json` };
}

function validateRun(content: string, provenance: ConsumerReportProvenance, operationalRef: string) {
  const run = RunSchema.parse(JSON.parse(content));
  if (run.agent_run_id !== provenance.producer_run_id || run.agent_name !== provenance.producer_agent ||
      run.ticket_key !== provenance.ticket_key || run.session_id !== provenance.session_id ||
      run.cycle_id !== provenance.cycle_id || run.output_ref !== operationalRef ||
      Date.parse(run.ended_at) < Date.parse(run.started_at)) throw new Error('consumer_producer_run_mismatch');
}
function provenanceOf(content: string): ConsumerReportProvenance {
  const report = JSON.parse(content);
  if (!report || typeof report !== 'object' || Array.isArray(report)) throw new Error('consumer_report_invalid_schema');
  const provenance = ConsumerReportProvenanceSchema.parse(report.report_provenance);
  const marker = ConsumerPlanVerificationSchema.parse(report.plan_verification);
  assertConsumerReportStructure(report, provenance.producer_agent);
  if (marker.plan_id !== provenance.plan_id || marker.revision !== provenance.revision ||
      marker.plan_sha256 !== provenance.plan_sha256) throw new Error('consumer_report_plan_mismatch');
  return provenance;
}
const checkCancellation = (signal?: AbortSignal) => () => {
  if (signal?.aborted) throw new Error('planning_progress_cancelled');
};

/** Local historical binding, never a live verification receipt or authentication of a filesystem writer. */
export class ConsumerReportStore {
  constructor(private readonly root: string) {}

  /** Seal an already persisted successful run/output. Does not execute or mark a run successful. */
  async seal(identityInput: ConsumerReportIdentity, signal?: AbortSignal) {
    const identity = ConsumerReportIdentitySchema.parse(identityInput);
    const checkCancelled = checkCancellation(signal); checkCancelled();
    const root = await fs.realpath(this.root); const paths = refs(root, identity);
    const source = await captureAiContext(root, [paths.operational, paths.run], MAX_BYTES, checkCancelled);
    const output = source.entries.find(entry => entry.path === paths.operational)!;
    const run = source.entries.find(entry => entry.path === paths.run)!;
    const provenance = provenanceOf(output.content);
    if (provenance.workspace_root !== root || Object.entries(identity).some(([key, value]) =>
      provenance[key as keyof ConsumerReportIdentity] !== value)) throw new Error('consumer_report_scope_mismatch');
    validateRun(run.content, provenance, paths.operational);
    if (JSON.stringify(sanitizeAiDiagnostic(JSON.parse(output.content))) !== JSON.stringify(JSON.parse(output.content))) {
      throw new Error('consumer_report_sensitive_data');
    }
    const receipt = ReceiptSchema.parse({ schema_version: '1', provenance, run_ref: paths.run, run_sha256: run.sha256,
      operational_ref: paths.operational, artifact_ref: paths.artifact, report_sha256: output.sha256 });
    const directory = await resolveAiPath(root, paths.directory);
    await fs.mkdir(path.dirname(directory), { recursive: true });
    await resolveAiPath(root, paths.directory);
    await fs.mkdir(directory); // Exclusive claim: never replace another seal, including an incomplete one.
    const artifact = await resolveAiPath(root, paths.artifact);
    await fs.writeFile(artifact, output.content, { flag: 'wx', mode: 0o600 });
    const temporaryRef = `${paths.directory}/receipt.tmp`;
    const temporary = await resolveAiPath(root, temporaryRef);
    await fs.writeFile(temporary, JSON.stringify(receipt) + '\n', { flag: 'wx', mode: 0o600 });
    const persisted = await captureAiContext(root, [paths.artifact, temporaryRef], MAX_BYTES, checkCancelled);
    if (persisted.entries.find(entry => entry.path === paths.artifact)!.sha256 !== output.sha256 ||
        persisted.entries.find(entry => entry.path === temporaryRef)!.sha256 !== sha256(JSON.stringify(receipt) + '\n')) {
      throw new Error('consumer_report_binding_mismatch');
    }
    const filename = await resolveAiPath(root, paths.receipt);
    const blockArchive = await prepareConsumerArchiveBarrier(root, identity.ticket_key, identity.change_name);
    assertPlanningInputsCurrent([source, persisted], [paths.receipt], signal);
    blockArchive();
    linkSync(temporary, filename); // Publish a complete receipt without overwrite or an intervening await.
    let cleanupPending = false;
    try { await fs.unlink(temporary); } catch { cleanupPending = true; }
    return { producer_run_id: identity.producer_run_id, receipt_ref: paths.receipt, artifact_ref: paths.artifact,
      report_sha256: output.sha256, classification: 'recorded_unverified' as const, cleanup_pending: cleanupPending };
  }

  /** Stage a host-observed output and seal before replacing the visible operational report.
   * The successful producer run must already exist. This method never invokes agents or grants gates.
   */
  async publish(identityInput: ConsumerReportIdentity, output: unknown,
    options: { signal?: AbortSignal; beforePublish?: () => void } = {}) {
    const identity = ConsumerReportIdentitySchema.parse(identityInput);
    const captured = structuredClone(output);
    const { signal, beforePublish } = options;
    const checkCancelled = checkCancellation(signal); checkCancelled();
    if (beforePublish !== undefined && typeof beforePublish !== 'function') throw new Error('invalid_publication_guard');
    assertConsumerReportStructure(captured, identity.producer_agent);
    const content = JSON.stringify(captured, null, 2) + '\n';
    if (Buffer.byteLength(content) > MAX_BYTES) throw new Error('consumer_report_too_large');
    const provenance = provenanceOf(content);
    if (JSON.stringify(sanitizeAiDiagnostic(captured)) !== JSON.stringify(captured)) throw new Error('consumer_report_sensitive_data');
    const root = await fs.realpath(this.root); const paths = refs(root, identity);
    if (provenance.workspace_root !== root || Object.entries(identity).some(([key, value]) =>
      provenance[key as keyof ConsumerReportIdentity] !== value)) throw new Error('consumer_report_scope_mismatch');
    const operational = await resolveAiPath(root, paths.operational);
    let existed = true;
    try { await fs.lstat(operational); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; existed = false; }
    const source = await captureAiContext(root, [paths.run, ...(existed ? [paths.operational] : [])], MAX_BYTES, checkCancelled);
    const run = source.entries.find(entry => entry.path === paths.run)!;
    validateRun(run.content, provenance, paths.operational);
    const reportHash = sha256(content);
    const receipt = ReceiptSchema.parse({ schema_version: '1', provenance, run_ref: paths.run, run_sha256: run.sha256,
      operational_ref: paths.operational, artifact_ref: paths.artifact, report_sha256: reportHash });
    const receiptContent = JSON.stringify(receipt) + '\n';
    const directory = await resolveAiPath(root, paths.directory);
    await fs.mkdir(path.dirname(directory), { recursive: true });
    await resolveAiPath(root, paths.directory); await fs.mkdir(directory);
    const artifact = await resolveAiPath(root, paths.artifact);
    const receiptTempRef = `${paths.directory}/receipt.tmp`, outputTempRef = `${paths.directory}/operational.tmp`;
    const receiptTemp = await resolveAiPath(root, receiptTempRef), outputTemp = await resolveAiPath(root, outputTempRef);
    await fs.writeFile(artifact, content, { flag: 'wx', mode: 0o600 });
    await fs.writeFile(receiptTemp, receiptContent, { flag: 'wx', mode: 0o600 });
    await fs.writeFile(outputTemp, content, { flag: 'wx', mode: 0o600 });
    // Match the budget needed to consume this complete producer/report binding.
    const stored = await captureAiContext(root, [paths.run, paths.artifact, receiptTempRef], MAX_BYTES, checkCancelled);
    const staged = await captureAiContext(root, [outputTempRef], MAX_BYTES, checkCancelled);
    if (stored.entries.find(entry => entry.path === paths.artifact)!.sha256 !== reportHash ||
        stored.entries.find(entry => entry.path === receiptTempRef)!.sha256 !== sha256(receiptContent) ||
        staged.entries[0].sha256 !== reportHash) throw new Error('consumer_report_binding_mismatch');
    await fs.mkdir(path.dirname(operational), { recursive: true });
    const receiptFile = await resolveAiPath(root, paths.receipt);
    await resolveAiPath(root, paths.operational);
    const blockArchive = await prepareConsumerArchiveBarrier(root, identity.ticket_key, identity.change_name);
    if (beforePublish?.() !== undefined) throw new Error('publication_guard_must_be_synchronous');
    assertPlanningInputsCurrent([source, stored, staged], [paths.receipt, ...(existed ? [] : [paths.operational])], signal);
    // No await between final checks and commit. Receipt-first makes the new output consumable as soon as it is visible.
    blockArchive();
    linkSync(receiptTemp, receiptFile);
    renameSync(outputTemp, operational); // Commit point: old output survives every failure before this replacement.
    let cleanupPending = false;
    try { await fs.unlink(receiptTemp); } catch { cleanupPending = true; }
    return { producer_run_id: identity.producer_run_id, operational_ref: paths.operational,
      receipt_ref: paths.receipt, artifact_ref: paths.artifact, report_sha256: reportHash,
      classification: 'recorded_unverified' as const, published: true as const, cleanup_pending: cleanupPending };
  }

  /** Capture all bindings together, with one aggregate budget, for a caller's final consistency check. */
  async captureBindings(reports: readonly { ref: string; sha256: string; provenance: ConsumerReportProvenance }[], signal?: AbortSignal) {
    const captured = structuredClone(reports);
    const checkCancelled = checkCancellation(signal); checkCancelled();
    const root = await fs.realpath(this.root);
    const expected = captured.map(report => ({ report, paths: refs(root, { ticket_key: report.provenance.ticket_key,
      change_name: report.provenance.change_name, producer_run_id: report.provenance.producer_run_id,
      producer_agent: report.provenance.producer_agent }) }));
    const snapshot: AiContextSnapshot = await captureAiContext(root,
      expected.flatMap(({ paths }) => [paths.run, paths.receipt, paths.artifact]), MAX_BYTES, checkCancelled);
    const entry = (ref: string) => snapshot.entries.find(item => item.path === ref)!;
    const bindings = expected.map(({ report, paths }) => {
      const receipt = ReceiptSchema.parse(JSON.parse(entry(paths.receipt).content));
      const provenance = ConsumerReportProvenanceSchema.parse(report.provenance);
      if (provenance.workspace_root !== root || report.ref !== paths.operational ||
          JSON.stringify(receipt.provenance) !== JSON.stringify(provenance) ||
          receipt.run_ref !== paths.run || receipt.operational_ref !== paths.operational || receipt.artifact_ref !== paths.artifact ||
          receipt.run_sha256 !== entry(paths.run).sha256 || receipt.report_sha256 !== entry(paths.artifact).sha256 ||
          receipt.report_sha256 !== report.sha256) throw new Error('consumer_report_binding_mismatch');
      assertConsumerReportStructure(JSON.parse(entry(paths.artifact).content), provenance.producer_agent);
      validateRun(entry(paths.run).content, provenance, paths.operational);
      return { producer_run_id: provenance.producer_run_id, producer_agent: provenance.producer_agent,
        run_ref: paths.run, receipt_ref: paths.receipt, artifact_ref: paths.artifact, report_sha256: receipt.report_sha256 };
    });
    return { snapshot, bindings };
  }
}
