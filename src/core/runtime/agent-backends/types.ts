import type { AgentBudget, AgentConstraints, AgentName } from '../../../agents/base/Agent.js';
import type { AgentBackendConfig, AgentBackendMode } from './config.js';

export interface AgentInvocationRequest {
  agent_name: AgentName;
  backend_name: string;
  mode: AgentBackendMode;
  run_id?: string;
  ticket_key?: string;
  session_id?: string;
  workspace_root: string;
  change_name?: string;
  input_refs: string[];
  constraints: AgentConstraints;
  budget?: AgentBudget;
  system_prompt?: string;
  task_prompt: string;
  metadata?: Record<string, unknown>;
  /** Optional caller cancellation; never serialized into an HTTP payload. */
  signal?: AbortSignal;
}

export interface AgentInvocationResult {
  backend_name: string;
  mode: AgentBackendMode;
  status: 'prepared' | 'executed';
  system_prompt?: string;
  task_prompt: string;
  request_payload?: Record<string, unknown>;
  response_payload?: unknown;
  structured_output?: Record<string, unknown> | null;
  usage?: {
    input_tokens?: number | null;
    output_tokens?: number | null;
  };
  notes: string[];
}

export interface ResolvedAgentBackend {
  name: string;
  config: AgentBackendConfig;
}
