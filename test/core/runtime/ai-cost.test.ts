import { describe, expect, it } from 'vitest';
import { calculateAiCost } from '../../../src/core/runtime/agent-backends/AiCost.js';
import { AgentAiExecutionSchema, AiCostSchema, type AiPricing } from '../../../src/core/runtime/agent-backends/ai-contracts.js';
import type { AgentInvocationResult } from '../../../src/core/runtime/agent-backends/types.js';

const tariff: AiPricing = {
  model: 'synthetic-model', currency: 'USD', source: 'synthetic test tariff, not market prices',
  as_of: '2026-11-15', input_per_million: 2, output_per_million: 4,
};
function result(usage?: AgentInvocationResult['usage']): AgentInvocationResult {
  return { backend_name: 'test', mode: 'openai_compatible', status: 'executed', task_prompt: '', notes: [], usage };
}

describe('AI cost provenance', () => {
  it('calculates measured cost from reported usage and declared rates', () => {
    const cost = calculateAiCost(tariff, result({ input_tokens: 1000, output_tokens: 500 }));
    expect(cost).toMatchObject({ status: 'measured', amount: 0.004, currency: 'USD', margin_ratio: 0 });
    expect(AiCostSchema.safeParse(cost).success).toBe(true);
  });
  it('keeps missing usage and missing tariffs unavailable, not zero', () => {
    for (const cost of [calculateAiCost(tariff, result()), calculateAiCost(undefined, result({ input_tokens: 10, output_tokens: 20 }))]) {
      expect(cost).toEqual({ status: 'unavailable', amount: null, currency: null });
    }
  });
  it('only estimates with an explicit method, token assumptions and margin', () => {
    const cost = calculateAiCost({ ...tariff, estimate: {
      input_tokens: 1000, output_tokens: 500, method: 'Operator-provided fixture estimate', margin_ratio: 0.25,
    } }, result());
    expect(cost).toMatchObject({ status: 'estimated', amount: 0.005, input_tokens: 1000, output_tokens: 500, margin_ratio: 0.25 });
    expect(AiCostSchema.safeParse(cost).success).toBe(true);
  });
  it('uses available usage but labels partial measurement as an estimate', () => {
    const cost = calculateAiCost({ ...tariff, estimate: {
      input_tokens: 1000, output_tokens: 500, method: 'Fixture estimate', margin_ratio: 0,
    } }, result({ input_tokens: 2000 }));
    expect(cost).toMatchObject({ status: 'estimated', amount: 0.006, input_tokens: 2000, output_tokens: 500 });
  });
  it('does not calculate a bill for a prepared or absent invocation', () => {
    const pricing = { ...tariff, estimate: { input_tokens: 1000, output_tokens: 500, method: 'Fixture estimate', margin_ratio: 0.25 } };
    expect(calculateAiCost(pricing, undefined).status).toBe('unavailable');
    expect(calculateAiCost(pricing, { ...result(), status: 'prepared' }).status).toBe('unavailable');
  });
  it('accepts genuinely reported zero usage and does not confuse it with unknown', () => {
    expect(calculateAiCost(tariff, result({ input_tokens: 0, output_tokens: 0 }))).toMatchObject({ status: 'measured', amount: 0 });
  });
  it('rejects malformed pricing at configuration validation', () => {
    for (const pricing of [
      { ...tariff, input_per_million: -1 }, { ...tariff, as_of: '2026-99-99' },
      { ...tariff, estimate: { input_tokens: 10, output_tokens: 20, method: '', margin_ratio: 0 } },
    ]) expect(AgentAiExecutionSchema.safeParse({ mode: 'shadow', pricing }).success).toBe(false);
  });
});
