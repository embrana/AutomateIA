import { parseProgressPlan, progressPlanHash, PlanProgressSchema, VerificationReportSchema, type PlanProgress } from './progress-contracts.js';
import type { VerificationSession } from '../validation/VerificationSession.js';

/** Recompute completion from live evidence. Prior progress and model suggestions never grant verified. */
export async function evaluatePlanProgress(options: {
  plan: unknown;
  session: VerificationSession;
  reports: Readonly<Record<string, unknown>>;
  inProgress?: readonly string[];
  previous?: unknown;
}): Promise<PlanProgress> {
  const plan = parseProgressPlan(options.plan);
  const identity = options.session.planIdentity;
  const evidenceGeneration = options.session.evidenceGeneration;
  if (plan.plan_id !== identity.plan_id || plan.revision !== identity.revision ||
      progressPlanHash(plan) !== identity.plan_sha256) throw new Error('progress_plan_session_mismatch');
  const requested = new Set(options.inProgress ?? []);
  const reports = structuredClone(options.reports);
  if ([...requested].some(id => !plan.steps.some(step => step.id === id))) throw new Error('unknown_progress_step');
  const previous = options.previous === undefined ? null : PlanProgressSchema.parse(options.previous);
  const changed = previous !== null && (previous.plan_id !== identity.plan_id || previous.revision !== identity.revision ||
    previous.plan_sha256 !== identity.plan_sha256 || previous.workspace_snapshot_id !== identity.workspace_snapshot_id || previous.policy_sha256 !== identity.policy_sha256);
  const observedReports: ReturnType<typeof VerificationReportSchema.parse>[] = [];
  const states = new Map<string, PlanProgress['steps'][number]>();
  const visit = async (stepId: string): Promise<PlanProgress['steps'][number]> => {
    const found = states.get(stepId);
    if (found) return found;
    const step = plan.steps.find(item => item.id === stepId)!;
    const dependencies = [];
    for (const dependency of step.depends_on) dependencies.push(await visit(dependency));
    const state: PlanProgress['steps'][number] = {
      step_id: step.id, status: 'pending', verification_run_ids: [], evidence_refs: [], reasons: [],
    };
    let complete = true;
    let invalid = false;
    for (const check of step.completion_checks) {
      if (!Object.hasOwn(reports, check.id)) {
        complete = false;
        state.reasons.push('missing_check:' + check.id);
        continue;
      }
      const value = reports[check.id];
      const verdict = await options.session.verify(value, step.id, check.id);
      if (verdict !== 'passed') {
        complete = false;
        invalid = true;
        state.reasons.push(verdict + '_check:' + check.id);
      }
      if (verdict !== 'unverified') {
        const report = VerificationReportSchema.parse(value);
        observedReports.push(report);
        state.verification_run_ids.push(report.run_id);
        state.evidence_refs.push(...report.log_refs);
      }
    }
    for (const dependency of dependencies) {
      if (dependency.status !== 'verified') {
        invalid = true;
        state.reasons.push('dependency_not_verified:' + dependency.step_id);
      }
    }
    state.status = invalid ? 'blocked' : complete ? 'verified' : requested.has(step.id) ? 'in_progress' : 'pending';
    states.set(stepId, state);
    return state;
  };
  for (const step of plan.steps) await visit(step.id);
  try { await options.session.assertCurrent(); }
  catch {
    for (const state of states.values()) {
      state.status = 'blocked';
      state.reasons.push('stale_snapshot');
    }
  }
  if (evidenceGeneration !== options.session.evidenceGeneration) {
    for (const state of states.values()) {
      state.status = 'blocked';
      state.reasons.push('verification_changed_during_evaluation');
    }
  }
  if (!options.session.isEvidenceSetCurrent(observedReports)) {
    // Conservatively invalidate all steps, including dependants already visited.
    for (const state of states.values()) {
      state.status = 'blocked';
      state.reasons.push('evidence_changed_during_evaluation');
    }
  }
  return PlanProgressSchema.parse({ schema_version: '2', ...identity, updated_at: new Date().toISOString(),
    supersedes: changed ? { plan_id: previous.plan_id, revision: previous.revision,
      plan_sha256: previous.plan_sha256, policy_sha256: previous.policy_sha256, workspace_snapshot_id: previous.workspace_snapshot_id } : null,
    // Conservative until cross-revision semantic mapping is reviewed: invalidate every prior step.
    invalidated_step_ids: changed ? previous.steps.map(step => step.step_id) : [],
    steps: plan.steps.map(step => states.get(step.id)),
  });
}
