import { z } from 'zod';

export const AI_OUTCOMES = [
  'not_invoked', 'executed_valid', 'prepared', 'unavailable', 'timed_out',
  'invalid_output', 'failed', 'budget_exceeded', 'rejected', 'cancelled',
] as const;

export const AiPricingSchema = z.strictObject({
  model: z.string().min(1), currency: z.string().min(1), source: z.string().min(1),
  as_of: z.iso.date(),
  input_per_million: z.number().finite().nonnegative(),
  output_per_million: z.number().finite().nonnegative(),
  estimate: z.strictObject({
    input_tokens: z.number().int().nonnegative(), output_tokens: z.number().int().nonnegative(),
    method: z.string().min(1), margin_ratio: z.number().min(0).max(1),
  }).optional(),
});

export const AiCostSchema = z.union([
  z.strictObject({ status: z.literal('unavailable'), amount: z.null(), currency: z.null() }),
  z.strictObject({
    status: z.enum(['measured', 'estimated']), amount: z.number().finite().nonnegative(), currency: z.string().min(1),
    model: z.string().min(1), tariff_source: z.string().min(1), tariff_date: z.string(),
    method: z.string().min(1), input_tokens: z.number().int().nonnegative(), output_tokens: z.number().int().nonnegative(),
    margin_ratio: z.number().min(0).max(1),
  }),
]);
export type AiCost = z.infer<typeof AiCostSchema>;
export type AiPricing = z.infer<typeof AiPricingSchema>;

export const AgentAiExecutionSchema = z.strictObject({
  mode: z.enum(['deterministic', 'shadow', 'assisted']),
  promotion_id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/).optional(),
  on_error: z.enum(['escalate', 'deterministic_fallback']).default('escalate'),
  timeout_ms: z.number().int().positive().max(300_000).default(60_000),
  // The first delivery deliberately has no automatic retries.
  max_attempts: z.literal(1).default(1),
  max_context_bytes: z.number().int().positive().max(1_048_576).default(65_536),
  pricing: AiPricingSchema.optional(),
  cost_policy: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('allow_unmeasured'), reason: z.string().trim().min(1) }),
    z.strictObject({ kind: z.literal('monetary_cap'), amount: z.number().finite().nonnegative(), currency: z.string().min(1) }),
  ]).optional(),
});

export type AgentAiExecutionConfig = z.input<typeof AgentAiExecutionSchema>;
export type AiOutcome = typeof AI_OUTCOMES[number];

export const AiInvocationMetadataV1Schema = z.strictObject({
  schema_version: z.literal('1'),
  run_id: z.string().min(1),
  agent_name: z.string().min(1),
  backend_name: z.string().nullable(),
  model: z.string().nullable(),
  outcome: z.enum(AI_OUTCOMES),
  selected_source: z.enum(['deterministic', 'ai', 'deterministic_fallback']).nullable(),
  prompt_version: z.string().min(1),
  output_schema_version: z.string().min(1),
  context_snapshot_id: z.string().nullable(),
  duration_ms: z.number().nonnegative(),
  attempts: z.number().int().min(0).max(1),
  diagnostics: z.array(z.string()),
  usage: z.strictObject({
    input_tokens: z.number().int().nonnegative().nullable(),
    output_tokens: z.number().int().nonnegative().nullable(),
  }),
  cost: AiCostSchema,
});

export const AiExecutionRequestSchema = z.strictObject({
  schema_version: z.literal('1'), agent_name: z.string().min(1), run_id: z.string().min(1),
  ticket_key: z.string().min(1).nullable(), session_id: z.string().min(1).nullable(),
  cycle_id: z.string().min(1).nullable(), change_name: z.string().min(1).nullable(),
  workspace_root: z.string().min(1), input_refs: z.array(z.string().min(1)),
  backend_name: z.string().nullable(), model: z.string().nullable(),
  prompt_version: z.string().min(1), input_schema_version: z.string().min(1), output_schema_version: z.string().min(1),
  execution_mode: z.enum(['deterministic', 'shadow', 'assisted']),
  on_error: z.enum(['escalate', 'deterministic_fallback']),
  context_snapshot_id: z.string().nullable(),
  constraints: z.strictObject({
    canReadJira: z.boolean(), canEditSpecs: z.boolean(), canEditCode: z.boolean(),
    canRunValidation: z.boolean(), canCommentJira: z.boolean(), canArchive: z.boolean(),
  }),
  budget: z.strictObject({
    timeout_ms: z.number().int().positive().max(300_000), max_attempts: z.literal(1),
    max_context_bytes: z.number().int().positive().max(1_048_576), remaining_ms: z.number().nonnegative().nullable(),
  }),
});
export type AiExecutionRequest = z.infer<typeof AiExecutionRequestSchema>;
const evidenceSchema = z.strictObject({ path: z.string().min(1), sha256: z.string().regex(/^[a-f0-9]{64}$/) });
export const AiInvocationMetadataV2Schema = AiInvocationMetadataV1Schema.extend({
  schema_version: z.literal('2'),
  phase: z.enum(['preflight', 'invocation', 'postflight']),
  request: AiExecutionRequestSchema.nullable(),
  validated_evidence_refs: z.array(evidenceSchema),
  promotion: z.strictObject({
    decision_id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/).nullable(),
    evidence_fingerprint: z.string().regex(/^[a-f0-9]{64}$/).nullable(), verified: z.boolean(),
  }).optional(),
});
/** Historical records have no execution mode; never infer one when reading v1. */
export const AiInvocationMetadataSchema = z.discriminatedUnion('schema_version', [AiInvocationMetadataV1Schema, AiInvocationMetadataV2Schema]);
export type AiInvocationMetadata = z.infer<typeof AiInvocationMetadataSchema>;

function invocationIdentityIssues(metadata: AiInvocationMetadata): string[] {
  if (metadata.schema_version !== '2' || !metadata.request) return [];
  const request = metadata.request;
  return (['agent_name', 'run_id', 'backend_name', 'model', 'prompt_version', 'output_schema_version', 'context_snapshot_id'] as const)
    .filter(key => request[key] !== metadata[key])
    .map(key => 'Request/result identity mismatch: ' + key);
}

/** Cross-field identity for metadata readers; does not invent outputs or a manual handoff. */
export const AiInvocationIdentitySchema = AiInvocationMetadataSchema.superRefine((metadata, ctx) => {
  for (const message of invocationIdentityIssues(metadata)) ctx.addIssue({ code: 'custom', message });
});
export const AiManualHandoffSchema = z.strictObject({
  schema_version: z.literal('1'), run_id: z.string().min(1),
  prompt_version: z.string().min(1), output_schema_version: z.string().min(1),
  context_snapshot_id: z.string().min(1),
  sanitized: z.literal(true), automatic_import: z.literal(false),
  system_prompt: z.string(), task_prompt: z.string().min(1),
});
type AiResultMetadata = Omit<z.infer<typeof AiInvocationMetadataV1Schema>, 'selected_source'>
  | Omit<z.infer<typeof AiInvocationMetadataV2Schema>, 'selected_source'>;
export type AiResult<T> = AiResultMetadata & (
  | { selected_source: null; candidate_output: null; effective_output: null }
  | { selected_source: 'deterministic'; candidate_output: T | null; effective_output: NonNullable<T> }
  | { selected_source: 'ai'; candidate_output: NonNullable<T>; effective_output: NonNullable<T> }
  | { selected_source: 'deterministic_fallback'; candidate_output: null; effective_output: NonNullable<T> }
) & {
  manual_handoff?: z.infer<typeof AiManualHandoffSchema>;
};

/** Schema validation cannot replace domain/evidence validation, which remains the host's responsibility. */
export function createAiResultSchema<T>(outputSchema: z.ZodType<T>, options: { allowLegacyRead?: boolean } = {}) {
  const outputs = {
    candidate_output: outputSchema.nullable(), effective_output: outputSchema.nullable(),
    manual_handoff: AiManualHandoffSchema.optional(),
  };
  return z.discriminatedUnion('schema_version', [
    AiInvocationMetadataV1Schema.extend(outputs), AiInvocationMetadataV2Schema.extend(outputs),
  ]).superRefine((result, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    const { selected_source: source, outcome, candidate_output: candidate, effective_output: effective } = result;
    if (candidate === undefined || effective === undefined) fail('Explicit nullable outputs are required');
    if ((source === null) !== (effective === null)) fail('Selected source must agree with effective output');
    if ((outcome === 'executed_valid') !== (candidate !== null)) fail('Only executed_valid carries a validated candidate');
    if (source === 'ai' && (outcome !== 'executed_valid' || JSON.stringify(candidate) !== JSON.stringify(effective))) fail('AI output must equal the validated candidate');
    if (outcome === 'executed_valid' && !['ai', 'deterministic'].includes(source ?? '')) fail('Validated execution must select an output');
    if (outcome === 'not_invoked' && (source !== 'deterministic' || result.attempts !== 0)) fail('Not-invoked requires a deterministic baseline and zero attempts');
    if (['cancelled', 'rejected'].includes(outcome) && source !== null) fail('Cancelled/rejected results cannot continue');
    if (source === 'deterministic_fallback' && !['unavailable', 'timed_out', 'invalid_output', 'failed', 'budget_exceeded'].includes(outcome)) fail('Outcome is not eligible for fallback');
    if (outcome === 'prepared' && result.attempts !== 0) fail('Manual preparation is not an invocation');
    if (result.manual_handoff && (outcome !== 'prepared' || result.manual_handoff.run_id !== result.run_id ||
      result.manual_handoff.context_snapshot_id !== result.context_snapshot_id)) fail('Invalid manual handoff identity');
    if (result.schema_version !== '2') {
      if (!options.allowLegacyRead) fail('New AI executions require result schema v2');
      return;
    }
    const request = result.request;
    if (!request) {
      if (outcome !== 'rejected' || result.phase !== 'preflight' || result.attempts !== 0) fail('Missing request is only valid for preflight rejection');
      return;
    }
    for (const message of invocationIdentityIssues(result)) fail(message);
    if (result.promotion && (!result.promotion.verified && source !== null)) fail('Unverified promotion cannot select an output');
    const mode = request.execution_mode;
    if (mode === 'deterministic' && (result.attempts !== 0 || !['not_invoked', 'failed', 'timed_out', 'budget_exceeded', 'rejected', 'cancelled'].includes(outcome))) fail('Deterministic mode cannot invoke');
    if (mode === 'deterministic' && source !== null && outcome !== 'not_invoked') fail('Deterministic mode cannot recover an error as a successful baseline');
    if (mode !== 'deterministic' && outcome === 'not_invoked') fail('Not-invoked requires deterministic mode');
    if (source === 'ai' && mode !== 'assisted') fail('Only assisted may select AI output');
    if (source === 'deterministic' && mode === 'assisted') fail('Assisted fallback must be explicit');
    if (mode === 'shadow' && ['prepared', 'unavailable', 'invalid_output'].includes(outcome) && source !== 'deterministic') fail('Shadow must preserve its valid baseline');
    if (source === 'deterministic_fallback' && (mode !== 'assisted' || request.on_error !== 'deterministic_fallback' ||
      !['planning_agent', 'context_agent', 'project_evidence_resolver_agent', 'spec_agent', 'validation_agent', 'delivery_agent', 'root_spec_author_agent'].includes(result.agent_name))) fail('Fallback policy/role mismatch');
    if (result.phase === 'preflight' && result.attempts !== 0) fail('Preflight cannot have invocation attempts');
    if (result.phase === 'preflight' && source !== null && !['not_invoked', 'unavailable'].includes(outcome)) fail('Preflight failure cannot select an output');
    if (['not_invoked', 'unavailable'].includes(outcome) && result.phase !== 'preflight') fail('Local selection must finish in preflight');
    if (['executed_valid', 'invalid_output'].includes(outcome) && (result.phase !== 'postflight' || result.attempts !== 1)) fail('Candidate evaluation requires an executed invocation');
    if (outcome === 'prepared' && (result.phase !== 'postflight' || !result.manual_handoff)) fail('Prepared requires an exported manual handoff');
    if (outcome === 'budget_exceeded' && source !== null) fail('Exhausted execution budget cannot fallback');
    if (source === null && result.validated_evidence_refs.length) fail('No selected output can claim effective evidence');
  });
}

/** Explicit historical reader; runtime emission and persistence use the v2-only default. */
export function createAiResultReaderSchema<T>(outputSchema: z.ZodType<T>) {
  return createAiResultSchema(outputSchema, { allowLegacyRead: true });
}

export type { AiPromotionIdentity } from './ai-promotion-contracts.js';

export interface AiEvidenceReference {
  path: string;
  sha256: string;
}

export interface AiProposedTarget {
  path: string;
  operation: 'create' | 'modify' | 'delete';
  justification: string;
}
