import { z } from 'zod';
import type { ConsumerAgent } from './ConsumerReportProvenance.js';

const strings = z.array(z.string());
const count = z.number().int().nonnegative();
const action = z.discriminatedUnion('type', [
  z.looseObject({ type: z.literal('write_file'), path: z.string(), content: z.string(), create_only: z.boolean().optional() }),
  z.looseObject({ type: z.literal('replace_in_file'), path: z.string(), old: z.string(), new: z.string() }),
  z.looseObject({ type: z.literal('delete_file'), path: z.string() }),
  z.looseObject({ type: z.literal('run_command'), command: strings, reason: z.string().optional() }),
]);
const backend = z.looseObject({
  configured: z.boolean(), backend_name: z.string().optional(),
  mode: z.enum(['none', 'openai_compatible', 'command', 'manual', 'anthropic_native', 'gemini_native']),
  status: z.enum(['NOT_CONFIGURED', 'PREPARED', 'EXECUTED', 'FAILED']),
  system_prompt: z.string().optional(), task_prompt: z.string().optional(),
  request_payload: z.record(z.string(), z.unknown()).optional(), response_payload: z.unknown().optional(),
  structured_output: z.record(z.string(), z.unknown()).nullable().optional(),
  usage: z.looseObject({ input_tokens: count.nullable().optional(), output_tokens: count.nullable().optional() }).optional(),
  notes: strings, error: z.string().optional(),
});
// Validate without rewriting bytes or stripping extension fields. Metadata is checked separately.
const schemas = Object.freeze({
  implementation_agent: z.looseObject({
    changes_applied: z.array(z.looseObject({ file: z.string(), change_type: z.enum(['modified', 'created', 'deleted']), summary: z.string() })),
    tasks_completed: strings, tasks_remaining: strings, tests_added: strings, known_limitations: strings,
    scope_assessment: z.looseObject({ changed_files_count: count, diff_lines: count, high_risk_files: strings,
      requires_human_approval: z.boolean(), policy_reasons: strings }),
    backend_invocation: backend.extend({ proposed_workspace_actions: z.array(action).optional() }),
    workspace_execution: z.looseObject({ status: z.enum(['NOT_REQUESTED', 'APPLIED', 'BLOCKED', 'FAILED']),
      applied_actions: count, blocked_actions: count, file_actions: count, command_actions: count, touched_files: strings,
      command_results: z.array(z.looseObject({ command: strings, exit_code: z.number().int(), stdout: z.string(), stderr: z.string() })), errors: strings }),
  }),
  critic_agent: z.looseObject({ review_result: z.enum(['APPROVED', 'CHANGES_REQUESTED']),
    findings: z.array(z.looseObject({ severity: z.enum(['high', 'medium', 'low']), type: z.string(), file: z.string().optional(), message: z.string() })),
    backend_invocation: backend }),
  validation_agent: z.looseObject({ validation_result: z.enum(['PASSED', 'FAILED']),
    checks: z.array(z.looseObject({ name: z.string(), status: z.enum(['passed', 'failed', 'skipped']), details: z.string().optional() })),
    failure_classification: z.enum(['PASSED', 'RETRYABLE_IMPLEMENTATION_ERROR', 'SPEC_AMBIGUITY', 'ENVIRONMENT_FAILURE', 'REQUIRES_HUMAN_DECISION', 'NON_RECOVERABLE']),
    archive_eligible: z.boolean(), reasons: strings }),
  delivery_agent: z.looseObject({ archive_ready: z.boolean(), archive_allowed: z.boolean(), worklog_allowed: z.boolean(),
    approval_required: z.boolean(), blocking_reasons: strings, jira_comment: z.string(),
    closure_summary: z.looseObject({ completed_scope: strings, remaining_risks: strings, worklog_preview: strings }) }),
});

/** Structure is necessary for consumption; passing this check does not establish truthful claims or live evidence. */
export function assertConsumerReportStructure(output: unknown, agent: ConsumerAgent): void {
  if (!schemas[agent].safeParse(output).success) throw new Error(`consumer_report_invalid_schema:${agent}`);
}
