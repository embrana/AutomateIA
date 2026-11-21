import { z } from 'zod';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { AgentContext, NormalizedContext } from '../base/Agent.js';
import type { ExecutionPlan } from './PlanningAgent.js';
import { ArtifactManager } from '../../core/runtime/artifacts/ArtifactManager.js';
import { RuntimeStore } from '../../storage/fs/RuntimeStore.js';
import { captureAiContext, resolveAiPath, sha256 } from '../../core/runtime/agent-backends/AiContext.js';
import { RuntimeIdentifierSchema as identifier } from '../../core/runtime/planning/identifiers.js';

const refSchema = z.strictObject({ path: z.string().min(1), sha256: z.string().regex(/^[a-f0-9]{64}$/) });
export const ExecutionPlanV2Schema = z.strictObject({
  schema_version: z.literal('2'),
  plan_id: identifier,
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  objective: z.string().min(1),
  criterion_refs: z.array(identifier).min(1),
  evidence_refs: z.array(refSchema),
  proposed_targets: z.array(z.strictObject({ path: z.string().min(1), operation: z.enum(['create', 'modify', 'delete']), justification: z.string().trim().min(1) })),
  steps: z.array(z.strictObject({
    id: identifier, title: z.string().min(1), owner: z.literal('implementation_agent'),
    depends_on: z.array(identifier),
    criterion_refs: z.array(identifier),
    task_refs: z.array(identifier),
    completion_checks: z.array(z.strictObject({
      id: identifier, description: z.string().min(1),
      kind: z.enum(['artifact', 'test', 'manual']), criterion_refs: z.array(identifier),
    })).min(1),
  })).min(1),
  uncovered_criterion_refs: z.array(identifier),
  open_questions: z.array(z.string()),
  estimated_risk: z.enum(['low', 'medium', 'high']),
  risks: z.array(z.string()),
  rollback_strategy: z.string().min(1),
});
export type ExecutionPlanV2 = z.infer<typeof ExecutionPlanV2Schema>;

export function createCriteriaManifest(ticket: string, context: NormalizedContext, sourceSnapshot: string) {
  const revision = sha256(JSON.stringify({ ticket, context, sourceSnapshot }));
  const criteria = context.acceptance_criteria.map((text, index) => {
    const explicit = text.match(/^\s*((?:AC|CA)-\d+)\b/);
    return {
      id: explicit?.[1] ?? 'criterion-' + revision.slice(0, 16) + '-' + (index + 1),
      text, source_index: index, id_origin: explicit ? 'explicit' : 'generated',
    };
  });
  if (!criteria.length || criteria.some(item => !item.text.trim()) ||
      new Set(criteria.map(item => item.id)).size !== criteria.length) throw new Error('invalid_criteria');
  return { schema_version: '1' as const, ticket_key: ticket, revision, criteria };
}

export function validateExecutionPlanV2(
  plan: ExecutionPlanV2,
  expected: { plan_id: string; revision: string; criterion_refs: string[]; task_ids: string[] },
): void {
  if (plan.plan_id !== expected.plan_id || plan.revision !== expected.revision ||
      JSON.stringify(plan.criterion_refs) !== JSON.stringify(expected.criterion_refs)) throw new Error('plan_identity_mismatch');
  const ids = new Set(plan.steps.map(step => step.id));
  if (ids.size !== plan.steps.length) throw new Error('duplicate_step_id');
  const criteria = new Set(expected.criterion_refs);
  const tasks = new Set(expected.task_ids);
  const checkIds = new Set<string>();
  const covered = new Set<string>();
  for (const step of plan.steps) {
    if (step.depends_on.some(id => !ids.has(id) || id === step.id)) throw new Error('invalid_dependency');
    if (step.task_refs.some(id => !tasks.has(id))) throw new Error('unknown_task');
    for (const criterion of step.criterion_refs) {
      if (!criteria.has(criterion)) throw new Error('unknown_criterion');
    }
    for (const check of step.completion_checks) {
      if (checkIds.has(check.id)) throw new Error('duplicate_check_id');
      checkIds.add(check.id);
      for (const id of check.criterion_refs) {
        if (!criteria.has(id) || !step.criterion_refs.includes(id)) throw new Error('invalid_check_criterion');
        covered.add(id);
      }
    }
  }
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const visit = (id: string): void => {
    if (visiting.has(id)) throw new Error('dependency_cycle');
    if (visited.has(id)) return;
    visiting.add(id);
    plan.steps.find(step => step.id === id)!.depends_on.forEach(visit);
    visiting.delete(id);
    visited.add(id);
  };
  plan.steps.forEach(step => visit(step.id));
  const uncovered = new Set(plan.uncovered_criterion_refs);
  if (uncovered.size !== plan.uncovered_criterion_refs.length ||
      [...uncovered].some(id => !criteria.has(id) || covered.has(id)) ||
      expected.criterion_refs.some(id => !covered.has(id) && !uncovered.has(id))) throw new Error('unreported_coverage_gap');
}

export async function preparePlanningInput(context: AgentContext, normalized: NormalizedContext, legacy: ExecutionPlan, maxContextBytes = 65_536) {
  const manager = new ArtifactManager(new RuntimeStore(), context.projectRoot);
  const rootRef = manager.getRootSpecRef(context.ticket.key);
  const reviewRef = manager.getRootSpecReviewRef(context.ticket.key);
  const reviewPath = await resolveAiPath(context.projectRoot, reviewRef);
  // Read only bounded review data; its raw backend payload is never sent to the model.
  if ((await fs.stat(reviewPath)).size > 1_048_576) throw new Error('oversized_root_review');
  const reviewText = await fs.readFile(reviewPath, 'utf8');
  const review = z.object({
    review_result: z.literal('APPROVED'),
    blocker_classification: z.literal('ACCEPTABLE'),
    reviewed_spec_sha256: z.string().regex(/^[a-f0-9]{64}$/),
  }).parse(JSON.parse(reviewText));
  const tasksRef = path.join('openspec', 'changes', context.runtimeSnapshot.session.change_name!, 'tasks.md');
  const inputRefs = [...new Set([rootRef, tasksRef, ...legacy.files_likely_affected])];
  const snapshot = await captureAiContext(context.projectRoot, inputRefs, maxContextBytes);
  const root = snapshot.entries.find(entry => entry.path === rootRef)!;
  if (!root || review.reviewed_spec_sha256 !== root.sha256) throw new Error('stale_root_review');
  const taskEntry = snapshot.entries.find(entry => entry.path === tasksRef.split(path.sep).join('/'))!;
  const taskIds = [...taskEntry.content.matchAll(/^\s*-\s+\[[ xX]\]\s+(\d+(?:\.\d+)*)\b/gm)].map(match => match[1]);
  const criteria = createCriteriaManifest(context.ticket.key, normalized, snapshot.id + sha256(reviewText));
  const planId = 'plan-' + sha256(context.ticket.key + ':' + context.runtimeSnapshot.session.change_name).slice(0, 20);
  const criterionRefs = criteria.criteria.map(item => item.id);
  const baseline: ExecutionPlanV2 = {
    schema_version: '2', plan_id: planId, revision: criteria.revision, objective: legacy.objective,
    criterion_refs: criterionRefs,
    evidence_refs: snapshot.entries.map(({ path, sha256 }) => ({ path, sha256 })),
    proposed_targets: [],
    steps: legacy.steps.map((step, index) => ({
      ...step, depends_on: index ? [legacy.steps[index - 1].id] : [],
      criterion_refs: index === legacy.steps.length - 1 ? criterionRefs : [], task_refs: [],
      completion_checks: [{
        id: step.id + '-check', description: index === legacy.steps.length - 1
          ? 'Verify the acceptance criteria using the declared test strategy; execution evidence is still required.'
          : 'Review the artifacts for this step; no completion is inferred from file presence.',
        kind: index === legacy.steps.length - 1 ? 'test' : 'artifact',
        criterion_refs: index === legacy.steps.length - 1 ? criterionRefs : [],
      }],
    })),
    uncovered_criterion_refs: [], open_questions: normalized.ambiguities,
    estimated_risk: legacy.estimated_risk, risks: normalized.risks, rollback_strategy: legacy.rollback_strategy,
  };
  const manifest = {
    ...criteria, plan_id: planId, source_snapshot_id: snapshot.id,
    root_spec_ref: rootRef, root_spec_sha256: root.sha256,
    root_review_ref: reviewRef, root_review_sha256: sha256(reviewText),
    task_ids: taskIds, previous_revision_mapping: 'not_inferred',
  };
  const assertCurrentReview = async (): Promise<void> => {
    const currentPath = await resolveAiPath(context.projectRoot, reviewRef);
    if (sha256(await fs.readFile(currentPath)) !== manifest.root_review_sha256) throw new Error('root_review_changed');
  };
  return { baseline, manifest, inputRefs, assertCurrentReview };
}
