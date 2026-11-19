import { afterEach, describe, expect, it, vi } from 'vitest';
import { runPlanningEvaluation, recordPlanningBaseline, runPlanningShadowEvaluation } from '../../../scripts/evaluate-agent-ai.mjs';

describe('offline Planning evaluation', () => {
  afterEach(() => vi.restoreAllMocks());

  it('runs the real Planning shadow integration and persists v2 diagnostics for 36 mock invocations', async () => {
    const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network forbidden'));
    const report = await runPlanningShadowEvaluation({ includeReserved: true });
    expect(report).toMatchObject({ evaluation_kind: 'offline_runtime_shadow_mock', real_model_calls: 0, promotion_eligible: false,
      summary: { repetitions: 36, valid_candidates: 36, failed_candidates: 0 } });
    expect(report.records.every(item => item.artifact_count === 5 && item.candidate_output.schema_version === '2' && item.selected_source === 'deterministic')).toBe(true);
    expect(network).not.toHaveBeenCalled();
  });

  it('verifies 12 frozen baselines and evaluates only 8 calibration fixtures, three times each', async () => {
    const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network forbidden in offline evaluation'));
    const report = await runPlanningEvaluation();
    expect(report).toMatchObject({
      evaluation_kind: 'offline_mock', baseline_cases_verified: 12,
      reserved_candidates_included: false, real_model_calls: 0,
      promotion_eligible: false, human_rubric_scores: null, quality_improvement_claim: null,
      summary: { repetitions: 24, valid_candidates: 24, failed_candidates: 0 },
    });
    expect(new Set(report.records.map(item => item.fixture_id)).size).toBe(8);
    expect(report.records.every(item => item.split === 'calibration' && item.selected_source === 'deterministic')).toBe(true);
    expect(new Set(report.records.map(item => item.run_id)).size).toBe(24);
    expect(network).not.toHaveBeenCalled();
  });

  it('includes reserved mock repetitions only when explicitly requested', async () => {
    const report = await runPlanningEvaluation({ includeReserved: true });
    expect(report.summary).toEqual({ repetitions: 36, valid_candidates: 36, failed_candidates: 0 });
    expect(report.records.filter(item => item.split === 'reserved')).toHaveLength(12);
    expect(report.promotion_eligible).toBe(false);
  });

  it('records failed repetitions without hiding them or selecting invalid output', async () => {
    const report = await runPlanningEvaluation({
      candidateFactory: ({ baseline, fixture, repetition }) => fixture.id === 'SYN-C01' && repetition === 2
        ? { ...baseline, evidence_refs: [{ path: 'invented.ts', sha256: 'invented' }] }
        : baseline,
    });
    expect(report.summary).toEqual({ repetitions: 24, valid_candidates: 23, failed_candidates: 1 });
    const failed = report.records.find(item => item.outcome === 'invalid_output')!;
    expect(failed.run_id).toBe('SYN-C01-2');
    expect(failed.candidate_output).toBeNull();
    expect(failed.selected_source).toBe('deterministic');
    expect(failed.effective_output).not.toBeNull();
  });

  it('will not overwrite a frozen baseline on a second recording', async () => {
    await expect(recordPlanningBaseline()).rejects.toMatchObject({ code: 'EEXIST' });
  });
});
