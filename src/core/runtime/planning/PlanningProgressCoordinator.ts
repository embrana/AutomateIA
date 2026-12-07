import path from 'node:path';
import { promises as fs } from 'node:fs';
import { z } from 'zod';
import type { NormalizedContext } from '../../../agents/base/Agent.js';
import { createCriteriaManifest, validateExecutionPlanV2 } from '../../../agents/planning/PlanningAiContract.js';
import { RuntimeStore } from '../../../storage/fs/RuntimeStore.js';
import { ArtifactManager } from '../artifacts/ArtifactManager.js';
import { captureAiContext, assertAiContextCurrent } from '../agent-backends/AiContext.js';
import { AiInvocationIdentitySchema } from '../agent-backends/ai-contracts.js';
import { VerificationSession, type VerificationProducer } from '../validation/VerificationSession.js';
import { PlanProgressStore } from './PlanProgressStore.js';
import { parseProgressPlan, progressPlanHash, VerificationPolicySchema, type VerificationPolicy, type VerificationReport } from './progress-contracts.js';
import { RuntimeIdentifierSchema } from './identifiers.js';

const component = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const PlanningProgressSelectionSchema = z.strictObject({
  ticket_key: component, change_name: component, planning_run_id: component,
  plan_id: RuntimeIdentifierSchema, revision: hash, plan_sha256: hash,
});
export interface PlanningProgressRequest {
  selection: z.infer<typeof PlanningProgressSelectionSchema>;
  policy: VerificationPolicy;
  inputRefs: string[];
  checks: Readonly<Record<string, VerificationProducer>>;
  checkIds?: readonly string[];
  previousRecordId?: string;
  signal?: AbortSignal;
}

/** Host-only verification of the selected deterministic v2 baseline; no candidate adoption or gate mutation. */
export class PlanningProgressCoordinator {
  constructor(private readonly root: string,
    private readonly activeScope: () => Promise<{ workspaceRoot: string; ticketKey: string; changeName?: string }>) {}

  /** Read-only selection shared by verification and consumer input preparation. No live evidence is conferred. */
  async select(selectionInput: PlanningProgressRequest['selection'], signal?: AbortSignal) {
    const selection = PlanningProgressSelectionSchema.parse(selectionInput);
    const checkCancelled = () => { if (signal?.aborted) throw new Error('planning_progress_cancelled'); };
    checkCancelled();
    const workspaceRoot = await fs.realpath(this.root);
    const assertScope = async () => {
      if (signal?.aborted) throw new Error('planning_progress_cancelled');
      const active = await this.activeScope();
      if (await fs.realpath(active.workspaceRoot) !== workspaceRoot ||
          active.ticketKey !== selection.ticket_key || active.changeName !== selection.change_name) {
        throw new Error('planning_progress_active_scope_mismatch');
      }
      if (signal?.aborted) throw new Error('planning_progress_cancelled');
    };
    await assertScope();
    const runtime = new RuntimeStore();
    const artifacts = new ArtifactManager(runtime, workspaceRoot);
    const { ticket_key: ticket, change_name: change, planning_run_id: runId } = selection;
    const runsDir = artifacts.toProjectRelative(runtime.getAgentRunsDir(ticket, change, workspaceRoot));
    const stateRef = artifacts.getPlanningAiStateRef(ticket, change);
    const runRef = `${runsDir}/${runId}.json`;
    const comparisonRef = `${runsDir}/${runId}/ai-comparison.json`;
    const invocationRef = `${runsDir}/${runId}/ai-invocation.json`;
    const manifestRef = `${runsDir}/${runId}/ai-input-manifest.json`;
    const legacyRef = artifacts.getPlanningRef(ticket, change);
    const contextRef = artifacts.getChangeContextRef(ticket, change);
    const rootRef = artifacts.getRootSpecRef(ticket);
    const reviewRef = artifacts.getRootSpecReviewRef(ticket);
    const tasksRef = path.posix.join('openspec', 'changes', change, 'tasks.md');
    const snapshot = await captureAiContext(workspaceRoot,
      [stateRef, runRef, comparisonRef, invocationRef, manifestRef, legacyRef, contextRef, rootRef, reviewRef, tasksRef], 4 * 1024 * 1024, checkCancelled);
    const entry = (ref: string) => snapshot.entries.find(item => item.path === ref)!;
    const json = (ref: string): unknown => JSON.parse(entry(ref).content);
    z.object({ run_id: z.literal(runId), has_effective_output: z.literal(true) }).parse(json(stateRef));
    const run = z.object({ agent_name: z.literal('planning_agent'), agent_run_id: z.literal(runId),
      ticket_key: z.literal(ticket), status: z.literal('SUCCEEDED'), session_id: z.string(), cycle_id: z.string() }).parse(json(runRef));
    const invocation = AiInvocationIdentitySchema.parse(json(invocationRef));
    if (invocation.schema_version !== '2' || invocation.run_id !== runId || invocation.selected_source !== 'deterministic' ||
        !invocation.request || invocation.request.agent_name !== 'planning_agent' ||
        !['shadow', 'deterministic'].includes(invocation.request.execution_mode) ||
        invocation.request.ticket_key !== ticket || invocation.request.change_name !== change ||
        invocation.request.session_id !== run.session_id || invocation.request.cycle_id !== run.cycle_id ||
        !path.isAbsolute(invocation.request.workspace_root) ||
        await fs.realpath(invocation.request.workspace_root) !== workspaceRoot) {
      throw new Error('planning_progress_invocation_mismatch');
    }
    const comparison = z.object({ selected_source: z.literal('deterministic'),
      effective_output_available: z.literal(true), baseline: z.unknown() }).parse(json(comparisonRef));
    const plan = parseProgressPlan(comparison.baseline);
    if (plan.plan_id !== selection.plan_id || plan.revision !== selection.revision || progressPlanHash(plan) !== selection.plan_sha256) {
      throw new Error('planning_progress_selection_mismatch');
    }
    const manifest = z.object({ plan_id: z.string(), revision: hash, source_snapshot_id: hash,
      root_spec_ref: z.literal(rootRef), root_spec_sha256: hash, root_review_ref: z.literal(reviewRef), root_review_sha256: hash,
      task_ids: z.array(z.string()), criteria: z.array(z.object({ id: z.string() })).min(1) }).parse(json(manifestRef));
    const review = z.object({ review_result: z.literal('APPROVED'), blocker_classification: z.literal('ACCEPTABLE'),
      reviewed_spec_sha256: hash }).parse(json(reviewRef));
    const strings = z.array(z.string());
    const normalized: NormalizedContext = z.object({ problem_statement: z.string(), acceptance_criteria: strings.min(1),
      business_rules: strings, data_contracts: strings, integrations: strings, out_of_scope: strings,
      ambiguities: strings, risks: strings, source_summary: z.string() }).parse(json(contextRef));
    const criteria = createCriteriaManifest(ticket, normalized, manifest.source_snapshot_id + manifest.root_review_sha256);
    const taskIds = [...entry(tasksRef).content.matchAll(/^\s*-\s+\[[ xX]\]\s+(\d+(?:\.\d+)*)\b/gm)].map(match => match[1]);
    if (entry(rootRef).sha256 !== manifest.root_spec_sha256 || entry(reviewRef).sha256 !== manifest.root_review_sha256 ||
        review.reviewed_spec_sha256 !== entry(rootRef).sha256 || criteria.revision !== manifest.revision ||
        JSON.stringify(criteria.criteria.map(item => item.id)) !== JSON.stringify(manifest.criteria.map(item => item.id)) ||
        JSON.stringify(taskIds) !== JSON.stringify(manifest.task_ids)) throw new Error('planning_progress_inputs_changed');
    validateExecutionPlanV2(plan, { plan_id: manifest.plan_id, revision: manifest.revision,
      criterion_refs: manifest.criteria.map(item => item.id), task_ids: manifest.task_ids });
    const legacy = z.object({ objective: z.string(), steps: z.array(z.object({ id: z.string(), title: z.string(),
      owner: z.literal('implementation_agent') })), estimated_risk: z.enum(['low', 'medium', 'high']), rollback_strategy: z.string(),
      files_likely_affected: z.array(z.string()), test_strategy: z.array(z.string()) }).parse(json(legacyRef));
    if (legacy.objective !== plan.objective || legacy.estimated_risk !== plan.estimated_risk || legacy.rollback_strategy !== plan.rollback_strategy ||
        JSON.stringify(legacy.steps) !== JSON.stringify(plan.steps.map(({ id, title, owner }) => ({ id, title, owner })))) {
      throw new Error('planning_progress_baseline_mismatch');
    }
    const assertCurrent = async () => {
      await assertScope();
      await assertAiContextCurrent(snapshot, checkCancelled);
      if (signal?.aborted) throw new Error('planning_progress_cancelled');
    };
    await assertCurrent();
    return { selection, workspaceRoot, snapshot, plan, legacy, normalized, assertCurrent };
  }

  async verify(request: PlanningProgressRequest, guard?: () => void) {
    // Capture data and producer callbacks before any asynchronous work.
    const selection = PlanningProgressSelectionSchema.parse(request.selection);
    const policy = VerificationPolicySchema.parse(request.policy);
    const inputRefs = z.array(z.string().min(1)).min(1).parse(request.inputRefs);
    const checks = Object.fromEntries(Object.entries(request.checks).map(([id, producer]) => {
      const captured = { ...producer };
      if (guard) {
        const run = captured.run;
        captured.run = async () => { guard(); const value = await run.call(producer); guard(); return value; };
      }
      return [id, captured];
    }));
    const requestedIds = request.checkIds === undefined ? undefined : [...request.checkIds];
    const previousRecordId = request.previousRecordId === undefined ? undefined : z.string().uuid().parse(request.previousRecordId);
    const signal = request.signal;
    const { workspaceRoot, snapshot, plan, assertCurrent } = await this.select(selection, signal);
    guard?.();
    const { ticket_key: ticket, change_name: change, planning_run_id: runId } = selection;
    const store = new PlanProgressStore(workspaceRoot);
    if (previousRecordId) await store.show(ticket, change, previousRecordId);
    const bindings = plan.steps.flatMap(step => step.completion_checks.map(check => ({ ...check, step_id: step.id })));
    const ids = requestedIds ?? bindings.map(check => check.id);
    if (new Set(ids).size !== ids.length || ids.some(id => {
      const check = bindings.find(item => item.id === id);
      const producer = Object.hasOwn(checks, id) ? checks[id] : undefined;
      return !check || !producer || check.kind !== producer.kind || (check.kind === 'test' && producer.type !== 'command');
    })) throw new Error('planning_progress_checks_not_allowed');
    const session = await VerificationSession.create({ workspaceRoot, plan, policy, checks,
      inputRefs: [...new Set([...snapshot.entries.map(item => item.path), ...inputRefs])] });
    const reports: Record<string, VerificationReport> = Object.create(null);
    for (const id of ids) {
      await assertCurrent();
      guard?.();
      reports[id] = await session.run(bindings.find(check => check.id === id)!.step_id, id);
    }
    await assertCurrent();
    guard?.();
    const saved = await store.record({ ticketKey: ticket, changeName: change, plan, session, reports,
      previousRecordId, planningRunId: runId });
    // History may already be published if a concurrent change occurs here; it never becomes gate authority.
    await assertCurrent();
    guard?.();
    return { ...saved, planning_run_id: runId, verification_run_ids: Object.values(reports).map(report => report.run_id) };
  }
}
