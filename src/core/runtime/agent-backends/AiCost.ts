import type { AiCost, AiPricing } from './ai-contracts.js';
import type { AgentInvocationResult } from './types.js';

export function calculateAiCost(pricing: AiPricing | undefined, invocation: AgentInvocationResult | undefined): AiCost {
  const unavailable: AiCost = { status: 'unavailable', amount: null, currency: null };
  // A timeout, a prepared prompt, or an unconfigured tariff does not establish a billable amount.
  if (!pricing || invocation?.status !== 'executed') return unavailable;
  const validTokens = (value: unknown): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  const input = invocation.usage?.input_tokens;
  const output = invocation.usage?.output_tokens;
  const measured = validTokens(input) && validTokens(output);
  if (!measured && !pricing.estimate) return unavailable;
  const inputTokens = validTokens(input) ? input : pricing.estimate!.input_tokens;
  const outputTokens = validTokens(output) ? output : pricing.estimate!.output_tokens;
  const margin = measured ? 0 : pricing.estimate!.margin_ratio;
  const amount = ((inputTokens * pricing.input_per_million + outputTokens * pricing.output_per_million) / 1_000_000) * (1 + margin);
  if (!Number.isFinite(amount)) return unavailable;
  return {
    status: measured ? 'measured' : 'estimated', amount, currency: pricing.currency,
    model: pricing.model, tariff_source: pricing.source, tariff_date: pricing.as_of,
    method: measured ? 'reported_usage_times_configured_tariff' : pricing.estimate!.method,
    input_tokens: inputTokens, output_tokens: outputTokens, margin_ratio: margin,
  };
}
