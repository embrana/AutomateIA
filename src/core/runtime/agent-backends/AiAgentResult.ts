import { z } from 'zod';
import path from 'node:path';
import type { AgentName, AgentResultEnvelope, AgentRunEnvelope, NextAction } from '../../../agents/base/Agent.js';
import { createAiResultSchema, type AiResult } from './ai-contracts.js';

type Fields<T> = Omit<AgentResultEnvelope<T>, 'status' | 'output' | 'recommended_next_action'>;
export type AiAgentResultEnvelope<T> = Fields<T> & (
  | { status: 'SUCCEEDED'; output: NonNullable<T>; recommended_next_action: NextAction }
  | { status: 'REJECTED' | 'SKIPPED'; output: null; recommended_next_action: 'STOP' }
  | { status: 'ESCALATED'; output: NonNullable<T> | null; recommended_next_action: 'REQUEST_HUMAN_APPROVAL' }
);

export interface AiExpectedExecution {
  envelope: AgentRunEnvelope;
  require_ai?: boolean;
  execution_mode?: 'deterministic' | 'shadow' | 'assisted' | null;
  allowed_modes?: Array<'deterministic' | 'shadow' | 'assisted'>;
}

/** Validate new-route envelopes without changing legacy domain reports or their verdicts. */
export function validateAiAgentEnvelope(result: AgentResultEnvelope<unknown>, expected?: AiExpectedExecution): void {
  if (expected && result.agent_name !== expected.envelope.agent_name) throw new Error('AI envelope agent mismatch');
  if (!result.ai_diagnostics) {
    if (expected?.require_ai) throw new Error('Missing AI diagnostics for an opted-in execution');
    return;
  }
  const execution = createAiResultSchema(z.unknown()).parse(result.ai_diagnostics.execution);
  if (execution.agent_name !== result.agent_name) throw new Error('AI envelope agent mismatch');
  if (expected) {
    const envelope = expected.envelope;
    if (execution.run_id !== envelope.run_id) throw new Error('AI execution identity mismatch: run_id');
    if (execution.schema_version === '2' && execution.request) {
      const request = execution.request;
      for (const key of ['ticket_key', 'session_id', 'cycle_id', 'change_name'] as const) {
        if (request[key] !== (envelope[key] ?? null)) throw new Error('AI execution identity mismatch: ' + key);
      }
      if (path.resolve(request.workspace_root) !== path.resolve(envelope.workspace_root)) throw new Error('AI execution identity mismatch: workspace_root');
      if (expected.execution_mode && request.execution_mode !== expected.execution_mode) throw new Error('AI execution mode mismatch');
      if (execution.effective_output !== null && expected.allowed_modes && !expected.allowed_modes.includes(request.execution_mode)) throw new Error('AI mode is not ready for this consumer');
    }
  }
  if (execution.effective_output !== null) {
    if (result.output == null || !['SUCCEEDED', 'ESCALATED'].includes(result.status)) throw new Error('Invalid effective AI domain envelope');
    if (result.status === 'ESCALATED' && result.recommended_next_action !== 'REQUEST_HUMAN_APPROVAL') throw new Error('Escalated AI domain output requires human approval');
    return;
  }
  const cancelled = execution.outcome === 'cancelled';
  const rejected = execution.outcome === 'rejected';
  if (result.output !== null || result.status !== (cancelled ? 'SKIPPED' : rejected ? 'REJECTED' : 'ESCALATED') ||
    result.recommended_next_action !== (cancelled || rejected ? 'STOP' : 'REQUEST_HUMAN_APPROVAL')) {
    throw new Error('AI envelope cannot continue without effective output');
  }
}

export function adaptAiAgentResult<T>(options: {
  agent_name: AgentName;
  diagnostics: { execution: AiResult<unknown>; input_manifest?: unknown };
  domain_output: () => NonNullable<T>;
  next_action: NextAction;
  domain_status?: 'SUCCEEDED' | 'ESCALATED';
  human_questions?: string[];
}): AiAgentResultEnvelope<T> {
  const execution = createAiResultSchema(z.unknown()).parse(options.diagnostics.execution);
  const common = { agent_name: options.agent_name, ai_diagnostics: options.diagnostics, artifact_refs: [] };
  let result: AiAgentResultEnvelope<T>;
  if (execution.effective_output !== null) {
    if (options.domain_status === 'ESCALATED') {
      if (options.next_action !== 'REQUEST_HUMAN_APPROVAL') throw new Error('Escalated AI domain output requires human approval');
      result = { ...common, status: 'ESCALATED', output: options.domain_output(), recommended_next_action: 'REQUEST_HUMAN_APPROVAL', human_questions: options.human_questions };
    } else result = { ...common, status: 'SUCCEEDED', output: options.domain_output(), recommended_next_action: options.next_action };
  } else if (execution.outcome === 'cancelled' || execution.outcome === 'rejected') {
    result = { ...common, status: execution.outcome === 'cancelled' ? 'SKIPPED' : 'REJECTED', output: null, recommended_next_action: 'STOP' };
  } else {
    result = { ...common, status: 'ESCALATED', output: null, recommended_next_action: 'REQUEST_HUMAN_APPROVAL', human_questions: options.human_questions };
  }
  validateAiAgentEnvelope(result);
  return result;
}
