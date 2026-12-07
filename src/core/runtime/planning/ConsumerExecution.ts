import { captureAiContext } from '../agent-backends/AiContext.js';
import { PlanProgressStore } from './PlanProgressStore.js';
import { ValidationRunner } from '../validation/ValidationRunner.js';
import { countTasksFromContent } from '../../../utils/task-progress.js';
import { captureConsumerValidationInputs } from './ConsumerValidationInputs.js';
import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { promises as fs, writeFileSync, linkSync, renameSync, unlinkSync } from 'node:fs';
import { z } from 'zod';
import { ValidationAgent } from '../../../agents/validation/ValidationAgent.js';
import { DeliveryAgent } from '../../../agents/delivery/DeliveryAgent.js';
import type { AgentContext } from '../../../agents/base/Agent.js';
import { SessionManager } from '../session/SessionManager.js';
import { RuntimeStore } from '../../../storage/fs/RuntimeStore.js';
import { ArtifactManager } from '../artifacts/ArtifactManager.js';
import type { AgentRun } from '../types.js';
import { resolveAiPath, sha256 } from '../agent-backends/AiContext.js';
import { assertPlanningInputsCurrent } from './PlanningInputGuard.js';
import { assertConsumerReportPlan } from './ConsumerPlan.js';
import { ConsumerReportStore } from './ConsumerReportStore.js';
import { captureConsumerVerification, type ConsumerVerificationRequest } from './ConsumerVerification.js';
import type { PlanningProgressCoordinator } from './PlanningProgressCoordinator.js';

export interface ConsumerExecutionRequest extends Omit<ConsumerVerificationRequest, 'agent'> {
  agent: 'validation_agent' | 'delivery_agent';
  /** Host context is copied; its envelope is replaced with restricted permissions and a fresh run ID. */
  context: AgentContext;
  timeoutMs?: number;
}
export class ConsumerExecutionError extends Error {
  constructor(readonly run_id: string, readonly run_ref: string, cause: unknown) {
    super('consumer_execution_failed', { cause });
  }
}

/** First opt-in execution slice: fixed read-only consumers, without automatic routing or closeout effects. */
export async function executePlanningConsumer(coordinator: PlanningProgressCoordinator, request: ConsumerExecutionRequest) {
  const agent = z.enum(['validation_agent', 'delivery_agent']).parse(request.agent);
  const timeout = z.number().int().min(1).max(300000).parse(request.timeoutMs ?? 60000);
  const deadline = Date.now() + timeout;
  const callerSignal = request.signal;
  const controller = new AbortController();
  const abort = () => controller.abort();
  callerSignal?.addEventListener('abort', abort, { once: true });
  if (callerSignal?.aborted) abort();
  const timer = setTimeout(abort, timeout);
  const check = () => {
    if (Date.now() >= deadline) abort();
    if (controller.signal.aborted) throw new Error('consumer_execution_cancelled_or_expired');
  };
  // Race uncooperative read-only agents/tools; attach rejection handlers so late completion cannot escape.
  const wait = <T>(pending: Promise<T>): Promise<T> => new Promise((resolve, reject) => {
    const cancelled = () => { cleanup(); reject(new Error('consumer_execution_cancelled_or_expired')); };
    const cleanup = () => controller.signal.removeEventListener('abort', cancelled);
    controller.signal.addEventListener('abort', cancelled, { once: true });
    pending.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
    if (controller.signal.aborted) cancelled();
  });
  try {
    check();
    const { sessionManager: _manager, signal: _signal, ...data } = request.context;
    const copied = structuredClone(data);
    // captureConsumerVerification captures selection/profile/tool methods synchronously before its first await.
    const captured = await wait(captureConsumerVerification(coordinator, { ...request, agent, signal: controller.signal }));
    const { prepared } = captured; const root = captured.snapshots[0].root;
    const { ticket_key: ticket, change_name: change } = prepared.selection;
    const scope = prepared.input.consumer_scope!;
    const activeSession = JSON.parse(captured.snapshots.flatMap(snapshot => snapshot.entries).find(entry => entry.path === '.openspec/session.json')!.content);
    if (!isDeepStrictEqual(copied.timerSession, activeSession) || await fs.realpath(copied.projectRoot) !== root || await fs.realpath(copied.envelope.workspace_root) !== root ||
        copied.ticket.key !== ticket || copied.envelope.ticket_key !== ticket || copied.envelope.change_name !== change ||
        copied.envelope.agent_name !== agent || copied.envelope.session_id !== scope.session_id ||
        copied.runtimeSnapshot.session.session_id !== scope.session_id || copied.runtimeSnapshot.session.change_name !== change ||
        copied.timerSession.session_id !== scope.session_id || copied.timerSession.jira_issue_key !== ticket ||
        copied.timerSession.openspec_change?.name !== change) throw new Error('consumer_execution_context_mismatch');
    const cycle = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).parse(copied.envelope.cycle_id);
    // Required upstream reports must belong to the execution cycle, before invoking either tools or agent.
    for (const [key, producer] of [['implementation_report', 'implementation_agent'], ['critic_report', 'critic_agent'],
      ['validation_report', 'validation_agent']] as const) {
      if (key in prepared.input) assertConsumerReportPlan(prepared.input.execution_plan_v2,
        (prepared.input as unknown as Record<string, Parameters<typeof assertConsumerReportPlan>[1]>)[key], scope, producer, cycle);
    }
    const artifacts = new ArtifactManager(new RuntimeStore(), root);
    const outputRef = agent === 'validation_agent' ? artifacts.getValidationRef(ticket, change) : artifacts.getDeliveryClosureRef(ticket, change);
    const validationInputs = agent === 'validation_agent'
      ? await captureConsumerValidationInputs(root, change, controller.signal) : undefined;
    if (validationInputs) {
      captured.snapshots.push(validationInputs.snapshot);
      captured.compiled.inputRefs = [...new Set([...captured.compiled.inputRefs, ...validationInputs.refs])];
    }
    // Preflight uses the final manifest, including automatically captured specs.
    captured.snapshots.push(await captureAiContext(root, captured.compiled.inputRefs, 4 * 1024 * 1024, check));
    // A pre-publication check must not accidentally validate the previous output as this run's output.
    if (captured.compiled.inputRefs.includes(outputRef)) throw new Error('consumer_execution_profile_references_previous_output');
    const ownStat = await fs.stat(await resolveAiPath(root, outputRef)).catch(error => {
      if (error.code === 'ENOENT') return undefined; throw error;
    });
    if (ownStat) for (const ref of captured.compiled.inputRefs) {
      const stat = await fs.stat(await resolveAiPath(root, ref));
      if (stat.dev === ownStat.dev && stat.ino === ownStat.ino) throw new Error('consumer_execution_profile_references_previous_output');
    }
    if (captured.compiled.previousRecordId !== undefined) {
      const id = z.string().uuid().parse(captured.compiled.previousRecordId);
      await new PlanProgressStore(root).show(ticket, change, id);
    }
    const tasksRef = `openspec/changes/${change}/tasks.md`;
    const taskContent = captured.snapshots[0].entries.find(entry => entry.path === tasksRef)!.content;
    const runId = randomUUID();
    const runRef = artifacts.toProjectRelative(new RuntimeStore().getAgentRunsDir(ticket, change, root)) + `/${runId}.json`;
    const filename = await resolveAiPath(root, runRef);
    await fs.mkdir(path.dirname(filename), { recursive: true });
    const guard = () => { check(); captured.guard(); validationInputs?.guard(); };
    const now = new Date().toISOString();
    const run: AgentRun = { runtime_version: 1, created_at: now, updated_at: now,
      agent_run_id: runId, agent_name: agent, session_id: scope.session_id, ticket_key: ticket, cycle_id: cycle,
      status: 'RUNNING', started_at: now, ended_at: null };
    let lastContent: string | undefined;
    let verificationRef: string | undefined;
    const persist = (status: AgentRun['status']) => {
      const updated = new Date().toISOString();
      const record = { ...run, status, planning_run_id: prepared.selection.planning_run_id,
        profile_binding: captured.metadata.profile_binding, verification_ref: verificationRef, updated_at: updated, ended_at: status === 'RUNNING' ? null : updated,
        ...(status === 'SUCCEEDED' ? { output_ref: outputRef } : {}) };
      const content = JSON.stringify(record, null, 2) + '\n';
      assertPlanningInputsCurrent([{ root, id: 'consumer-run', entries: lastContent === undefined ? [] : [
        { path: runRef, content: lastContent, size_bytes: Buffer.byteLength(lastContent), sha256: sha256(lastContent) },
      ] }], lastContent === undefined ? [runRef] : []);
      const temporary = filename + '.' + randomUUID() + '.tmp';
      writeFileSync(temporary, content, { flag: 'wx', mode: 0o600 });
      try {
        if (lastContent === undefined) linkSync(temporary, filename); else renameSync(temporary, filename);
        lastContent = content;
      } finally { try { unlinkSync(temporary); } catch { /* A leftover temporary does not undo a published run. */ } }
    };
    guard(); persist('RUNNING');
    try {
      const context: AgentContext = { ...copied, projectRoot: root, signal: controller.signal, sessionManager: new SessionManager(),
        envelope: { ...copied.envelope, run_id: runId, workspace_root: root, autonomy_level: 'L0_OBSERVE',
          input_refs: [...captured.compiled.inputRefs], constraints: { canReadJira: false, canEditSpecs: false,
            canEditCode: false, canRunValidation: agent === 'validation_agent', canCommentJira: false, canArchive: false } } };
      guard();
      const result = await wait<Awaited<ReturnType<ValidationAgent['run']>> | Awaited<ReturnType<DeliveryAgent['run']>>>(agent === 'validation_agent'
        ? new ValidationAgent(new ValidationRunner(undefined, validationInputs!.specs), undefined,
            async () => countTasksFromContent(taskContent)).run(prepared.input as Parameters<ValidationAgent['run']>[0], context)
        : new DeliveryAgent().run(prepared.input as Parameters<DeliveryAgent['run']>[0], context));
      guard();
      if (result.agent_name !== agent || result.status !== 'SUCCEEDED') throw new Error('consumer_execution_unsuccessful_envelope');
      const output = structuredClone(result.output);
      assertConsumerReportPlan(prepared.input.execution_plan_v2, output, scope, agent, cycle);
      if (output.report_provenance?.producer_run_id !== runId) throw new Error('consumer_execution_producer_mismatch');
      const verification = await wait(coordinator.verify(captured.compiled, guard));
      guard(); verificationRef = verification.path; persist('SUCCEEDED');
      // Publication owns the commit boundary. Never race cancellation against cleanup after a successful rename.
      const publication = await new ConsumerReportStore(root).publish({ ticket_key: ticket, change_name: change,
        producer_agent: agent, producer_run_id: runId }, output, { signal: controller.signal, beforePublish: guard });
      return { status: 'SUCCEEDED' as const, run_id: runId, run_ref: runRef, output,
        verification: { ...verification, ...captured.metadata }, publication };
    } catch (error) {
      try { persist('FAILED'); }
      catch (persistenceError) { throw new ConsumerExecutionError(runId, runRef, new AggregateError([error, persistenceError], 'consumer_failure_persistence_failed')); }
      throw new ConsumerExecutionError(runId, runRef, error);
    }
  } finally { clearTimeout(timer); callerSignal?.removeEventListener('abort', abort); }
}
