import { createConsumerReportProvenance, type ConsumerReportProvenance } from '../../core/runtime/planning/ConsumerReportProvenance.js';
import { prepareConsumerPlan, consumerPlanVerification, assertConsumerReportPlan, type ConsumerPlanInput, type ConsumerPlanVerification } from '../../core/runtime/planning/ConsumerPlan.js';
import path from 'path';
import { getTaskProgressForChange } from '../../utils/task-progress.js';
import { ValidationClassifier } from '../../core/runtime/validation/ValidationClassifier.js';
import type { ValidationFailureClassification } from '../../core/runtime/validation/ValidationClassifier.js';
import { ValidationRunner } from '../../core/runtime/validation/ValidationRunner.js';
import type { RuntimeValidationCheck } from '../../core/runtime/validation/ValidationRunner.js';
import type {
  Agent,
  AgentContext,
  AgentResultEnvelope,
  NormalizedContext,
} from '../base/Agent.js';
import type { CriticAgentOutput } from '../critic/CriticAgent.js';
import type { ImplementationAgentOutput } from '../implementation/ImplementationAgent.js';

export interface ValidationAgentInput extends ConsumerPlanInput {
  normalized_context: NormalizedContext;
  implementation_report: ImplementationAgentOutput;
  critic_report: CriticAgentOutput;
}

export interface ValidationAgentOutput {
  plan_verification?: ConsumerPlanVerification;
  report_provenance?: ConsumerReportProvenance;
  validation_result: 'PASSED' | 'FAILED';
  checks: RuntimeValidationCheck[];
  failure_classification: ValidationFailureClassification;
  archive_eligible: boolean;
  reasons: string[];
}

export class ValidationAgent implements Agent<ValidationAgentInput, ValidationAgentOutput> {
  readonly name = 'validation_agent' as const;

  constructor(
    private readonly validationRunner = new ValidationRunner(),
    private readonly validationClassifier = new ValidationClassifier(),
    private readonly readTaskProgress = getTaskProgressForChange
  ) {}

  async canRun(context: AgentContext): Promise<boolean> {
    return Boolean(context.runtimeSnapshot.session.change_name);
  }

  async run(
    input: ValidationAgentInput,
    context: AgentContext
  ): Promise<AgentResultEnvelope<ValidationAgentOutput>> {
    input = prepareConsumerPlan(input);
    const provenance = createConsumerReportProvenance(input, context, this.name);
    assertConsumerReportPlan(input.execution_plan_v2, input.implementation_report, input.consumer_scope, 'implementation_agent', context.envelope.cycle_id);
    assertConsumerReportPlan(input.execution_plan_v2, input.critic_report, input.consumer_scope, 'critic_agent', context.envelope.cycle_id);
    const changeName = context.runtimeSnapshot.session.change_name;
    if (!changeName) {
      throw new Error('ValidationAgent requires an active change.');
    }

    let environmentFailure: string | undefined;
    let validationChecks: RuntimeValidationCheck[] = [];
    try {
      const validationExecution = await this.validationRunner.runChangeValidation(context.projectRoot, changeName);
      validationChecks = validationExecution.checks;
    } catch (error) {
      environmentFailure = error instanceof Error ? error.message : 'Unknown validation runner failure';
    }

    const taskProgress = await this.readTaskProgress(path.join(context.projectRoot, 'openspec', 'changes'), changeName);
    const tasksComplete = taskProgress.total > 0 && taskProgress.completed === taskProgress.total;
    const criticBlockingFindings = input.critic_report.findings.filter((finding) => finding.severity === 'high' || finding.severity === 'medium');

    const checks: RuntimeValidationCheck[] = [
      ...validationChecks,
      {
        name: 'critic_review',
        status: criticBlockingFindings.length === 0 ? 'passed' : 'failed',
        details: criticBlockingFindings.length === 0
          ? 'Critic review approved the current implementation.'
          : `${criticBlockingFindings.length} blocking critic finding(s) remain.`,
      },
      {
        name: 'tasks_complete',
        status: tasksComplete ? 'passed' : 'failed',
        details: tasksComplete
          ? 'tasks.md is fully complete for the active change.'
          : `${taskProgress.completed}/${taskProgress.total} task(s) complete in tasks.md.`,
      },
    ];

    if (input.execution_plan_v2) checks.push({ name: 'plan_v2_verification', status: 'failed',
      details: 'Live v2 completion evidence is not connected to operational validation; host integration is required.' });

    const classification = this.validationClassifier.classify({
      checks,
      hasCriticBlockingFindings: criticBlockingFindings.length > 0,
      hasScopeEscalation: input.implementation_report.scope_assessment.requires_human_approval,
      hasSpecAmbiguity: input.normalized_context.ambiguities.length > 0,
      tasksComplete,
      environmentFailure,
    });

    if (input.execution_plan_v2 && classification.classification === 'RETRYABLE_IMPLEMENTATION_ERROR') {
      classification.classification = 'REQUIRES_HUMAN_DECISION';
    }
    const output: ValidationAgentOutput = {
      ...(input.execution_plan_v2 ? { plan_verification: consumerPlanVerification(input.execution_plan_v2) } : {}),
      ...(provenance ? { report_provenance: provenance } : {}),
      validation_result: classification.classification === 'PASSED' ? 'PASSED' : 'FAILED',
      checks,
      failure_classification: classification.classification,
      archive_eligible: classification.archiveEligible,
      reasons: classification.reasons,
    };

    const recommendedNextAction = classification.classification === 'PASSED'
      ? 'RUN_DELIVERY_AGENT'
      : classification.classification === 'REQUIRES_HUMAN_DECISION' || classification.classification === 'SPEC_AMBIGUITY'
        ? 'REQUEST_HUMAN_APPROVAL'
        : classification.classification === 'ENVIRONMENT_FAILURE' || classification.classification === 'NON_RECOVERABLE'
          ? 'OPEN_RECOVERY_FLOW'
          : 'RUN_IMPLEMENTATION_AGENT';

    return {
      agent_name: this.name,
      status: 'SUCCEEDED',
      output,
      artifact_refs: [],
      recommended_next_action: recommendedNextAction,
    };
  }
}
