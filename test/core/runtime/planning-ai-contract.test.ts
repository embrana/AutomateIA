import { describe, expect, it } from 'vitest';
import { createCriteriaManifest, ExecutionPlanV2Schema, validateExecutionPlanV2 } from '../../../src/agents/planning/PlanningAiContract.js';
import type { NormalizedContext } from '../../../src/agents/base/Agent.js';

const context: NormalizedContext = {
  problem_statement: 'Export filtered records', acceptance_criteria: ['AC-1: Keep filters', 'Handle empty results'],
  business_rules: [], data_contracts: [], integrations: [], out_of_scope: [], ambiguities: [], risks: [], source_summary: 'test',
};
const manifest = createCriteriaManifest('AI-1', context, 'snapshot');
const expected = { plan_id: 'plan-test', revision: manifest.revision, criterion_refs: manifest.criteria.map(item => item.id), task_ids: ['1.1'] };
function plan(count = 3) {
  return ExecutionPlanV2Schema.parse({
    schema_version: '2', plan_id: expected.plan_id, revision: expected.revision, objective: 'Export',
    criterion_refs: expected.criterion_refs, evidence_refs: [], proposed_targets: [],
    steps: Array.from({ length: count }, (_, index) => ({
      id: 'arbitrary-' + index, title: 'Concrete step ' + index, owner: 'implementation_agent',
      depends_on: index ? ['arbitrary-' + (index - 1)] : [],
      criterion_refs: expected.criterion_refs, task_refs: ['1.1'],
      completion_checks: [{ id: 'check-' + index, description: 'Verify behavior', kind: 'test', criterion_refs: expected.criterion_refs }],
    })),
    uncovered_criterion_refs: [], open_questions: [], estimated_risk: 'low', risks: [], rollback_strategy: 'Revert reviewed change',
  });
}

describe('Planning v2 identity and semantics', () => {
  it('requires a nonempty justification for every proposed target', () => {
    const value = plan();
    const target = { path: 'src/export.ts', operation: 'create' };
    expect(ExecutionPlanV2Schema.safeParse({ ...value, proposed_targets: [target] }).success).toBe(false);
    expect(ExecutionPlanV2Schema.safeParse({ ...value, proposed_targets: [{ ...target, justification: '  ' }] }).success).toBe(false);
    expect(ExecutionPlanV2Schema.safeParse({ ...value, proposed_targets: [{ ...target, justification: 'Implements AC-1 filtered export' }] }).success).toBe(true);
  });
  it('keeps explicit IDs, deterministically generates missing IDs and versions reordering', () => {
    expect(manifest.criteria[0].id).toBe('AC-1');
    expect(createCriteriaManifest('AI-1', context, 'snapshot')).toEqual(manifest);
    const reordered = createCriteriaManifest('AI-1', { ...context, acceptance_criteria: [...context.acceptance_criteria].reverse() }, 'snapshot');
    expect(reordered.revision).not.toBe(manifest.revision);
    expect(reordered.criteria[1].id).toBe('AC-1');
    expect(reordered.criteria[0].id).not.toBe(manifest.criteria[1].id);
  });
  it('rejects duplicate explicit IDs and empty criteria', () => {
    expect(() => createCriteriaManifest('AI-1', { ...context, acceptance_criteria: ['AC-1: first', 'AC-1: second'] }, 'snapshot')).toThrow('invalid_criteria');
    expect(() => createCriteriaManifest('AI-1', { ...context, acceptance_criteria: [] }, 'snapshot')).toThrow('invalid_criteria');
  });
  it.each([1, 3, 8])('validates %i arbitrary step IDs without P1/P2/P3 assumptions', count => {
    expect(() => validateExecutionPlanV2(plan(count), expected)).not.toThrow();
  });
  it.each(['duplicate', 'missing_dependency', 'cycle', 'unknown_task', 'unknown_criterion', 'duplicate_check', 'revision', 'gap'] as const)(
    'rejects %s', fault => {
      const value = plan();
      if (fault === 'duplicate') value.steps[1].id = value.steps[0].id;
      if (fault === 'missing_dependency') value.steps[0].depends_on = ['missing'];
      if (fault === 'cycle') value.steps[0].depends_on = [value.steps[2].id];
      if (fault === 'unknown_task') value.steps[0].task_refs = ['999'];
      if (fault === 'unknown_criterion') value.steps[0].criterion_refs = ['invented'];
      if (fault === 'duplicate_check') value.steps[1].completion_checks[0].id = value.steps[0].completion_checks[0].id;
      if (fault === 'revision') value.revision = '0'.repeat(64);
      if (fault === 'gap') value.steps.forEach(step => step.completion_checks[0].criterion_refs = []);
      expect(() => validateExecutionPlanV2(value, expected)).toThrow();
    }
  );
  it('permits an explicitly reported coverage gap instead of inventing coverage', () => {
    const value = plan();
    value.steps.forEach(step => step.completion_checks[0].criterion_refs = []);
    value.uncovered_criterion_refs = expected.criterion_refs;
    expect(() => validateExecutionPlanV2(value, expected)).not.toThrow();
  });
});
