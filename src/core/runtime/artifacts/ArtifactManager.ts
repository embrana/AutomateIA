import { promises as fs } from 'fs';
import path from 'path';
import { z } from 'zod';
import type { AgentRun } from '../types.js';
import { RuntimeStore } from '../../../storage/fs/RuntimeStore.js';
import { AiInvocationMetadataSchema, AiManualHandoffSchema, createAiResultSchema, type AiResult } from '../agent-backends/ai-contracts.js';
import { resolveAiPath } from '../agent-backends/AiContext.js';
import { sanitizeAiDiagnostic } from '../agent-backends/sanitize-ai-diagnostic.js';

export const AI_ARTIFACT_FILES = {
  invocation: 'ai-invocation.json', candidate: 'ai-candidate.json',
  comparison: 'ai-comparison.json', input: 'ai-input-manifest.json', manifest: 'manifest.json',
  manual: 'ai-manual-request.json',
} as const;

async function writeTextFile(filePath: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf-8');
}

async function writeJsonFile(filePath: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf-8');
}

export class ArtifactManager {
  constructor(
    private readonly runtimeStore = new RuntimeStore(),
    private readonly projectRoot = process.cwd()
  ) {}

  getProjectRoot(): string {
    return this.projectRoot;
  }

  async writeAiDiagnostics(ticketKey: string, changeName: string,
    diagnostics: { execution: AiResult<unknown>; input_manifest?: unknown }): Promise<string[]> {
    const { candidate_output, effective_output, manual_handoff, ...rawMetadata } = createAiResultSchema(z.unknown()).parse(diagnostics.execution);
    const metadata = AiInvocationMetadataSchema.parse(rawMetadata);
    if (metadata.schema_version === '2' && metadata.request) {
      if (metadata.request.ticket_key !== ticketKey || metadata.request.change_name !== changeName ||
        path.resolve(metadata.request.workspace_root) !== path.resolve(this.projectRoot)) throw new Error('AI artifact destination identity mismatch');
    }
    const handoff = manual_handoff === undefined ? undefined : AiManualHandoffSchema.parse(manual_handoff);
    if (handoff && (metadata.outcome !== 'prepared' || handoff.run_id !== metadata.run_id ||
      handoff.context_snapshot_id !== metadata.context_snapshot_id)) throw new Error('Invalid manual handoff identity');
    for (const component of [ticketKey, changeName, metadata.run_id]) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(component)) throw new Error('Invalid AI artifact identity');
    }
    const parentRef = this.toProjectRelative(this.runtimeStore.getAgentRunsDir(ticketKey, changeName, this.projectRoot));
    const parent = await resolveAiPath(this.projectRoot, parentRef);
    await fs.mkdir(parent, { recursive: true });
    const runRef = path.join(parentRef, metadata.run_id);
    const runDir = await resolveAiPath(this.projectRoot, runRef);
    await fs.mkdir(runDir); // Unique immutable run; retries cannot overwrite previous evidence.
    const entries: Array<[string, unknown]> = [
      [AI_ARTIFACT_FILES.invocation, metadata],
      [AI_ARTIFACT_FILES.comparison, {
        selected_source: metadata.selected_source, baseline: metadata.selected_source === 'deterministic' ? effective_output : null,
        candidate_available: candidate_output !== null, outcome: metadata.outcome,
        effective_output_available: effective_output !== null,
      }],
    ];
    if (candidate_output !== null) entries.push([AI_ARTIFACT_FILES.candidate, candidate_output]);
    if (diagnostics.input_manifest !== undefined) entries.push([AI_ARTIFACT_FILES.input, diagnostics.input_manifest]);
    if (handoff) entries.push([AI_ARTIFACT_FILES.manual, handoff]);
    entries.push([AI_ARTIFACT_FILES.manifest, { schema_version: '1', run_id: metadata.run_id,
      files: entries.map(([name]) => name).concat(AI_ARTIFACT_FILES.manifest) }]);
    const refs: string[] = [];
    for (const [filename, value] of entries) {
      const file = await resolveAiPath(this.projectRoot, path.join(runRef, filename));
      await fs.writeFile(file, JSON.stringify(sanitizeAiDiagnostic(value), null, 2) + '\n', { flag: 'wx' });
      refs.push(this.toProjectRelative(file));
    }
    return refs;
  }

  getPlanningAiStateRef(ticketKey: string, changeName: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getChangeDir(ticketKey, changeName, this.projectRoot), 'planning', 'ai-state.json'));
  }

  async readPlanningAiState(ticketKey: string, changeName: string): Promise<{ run_id: string; has_effective_output: boolean } | null> {
    const filename = await resolveAiPath(this.projectRoot, this.getPlanningAiStateRef(ticketKey, changeName));
    let text: string;
    try { text = await fs.readFile(filename, 'utf8'); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    const state = JSON.parse(text);
    if (!state || typeof state.run_id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(state.run_id) ||
      typeof state.has_effective_output !== 'boolean') throw new Error('Invalid planning state');
    return state;
  }

  async writePlanningAiState(ticketKey: string, changeName: string, value: { run_id: string; has_effective_output: boolean }): Promise<string> {
    for (const component of [ticketKey, changeName, value.run_id]) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(component)) throw new Error('Invalid planning run identity');
    }
    const ref = this.getPlanningAiStateRef(ticketKey, changeName);
    const filename = await resolveAiPath(this.projectRoot, ref);
    await fs.mkdir(path.dirname(filename), { recursive: true });
    await resolveAiPath(this.projectRoot, ref);
    const temporaryRef = path.join(path.dirname(ref), value.run_id + '-ai-state.tmp');
    const temporary = await resolveAiPath(this.projectRoot, temporaryRef);
    await fs.writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
    try {
      await resolveAiPath(this.projectRoot, ref);
      await fs.rename(temporary, filename);
    } catch (error) {
      await fs.unlink(temporary);
      throw error;
    }
    return ref;
  }

  async writeTicketJson(ticketKey: string, category: string, filename: string, value: unknown): Promise<string> {
    const filePath = path.join(this.runtimeStore.getTicketDir(ticketKey, this.projectRoot), category, filename);
    await writeJsonFile(filePath, value);
    return this.toProjectRelative(filePath);
  }

  async writeTicketMarkdown(ticketKey: string, category: string, filename: string, content: string): Promise<string> {
    const filePath = path.join(this.runtimeStore.getTicketDir(ticketKey, this.projectRoot), category, filename);
    await writeTextFile(filePath, content.endsWith('\n') ? content : `${content}\n`);
    return this.toProjectRelative(filePath);
  }

  async writeChangeJson(ticketKey: string, changeName: string, category: string, filename: string, value: unknown): Promise<string> {
    const filePath = path.join(this.runtimeStore.getChangeDir(ticketKey, changeName, this.projectRoot), category, filename);
    await writeJsonFile(filePath, value);
    return this.toProjectRelative(filePath);
  }

  async writeChangeMarkdown(ticketKey: string, changeName: string, category: string, filename: string, content: string): Promise<string> {
    const filePath = path.join(this.runtimeStore.getChangeDir(ticketKey, changeName, this.projectRoot), category, filename);
    await writeTextFile(filePath, content.endsWith('\n') ? content : `${content}\n`);
    return this.toProjectRelative(filePath);
  }

  async writeAgentRun(ticketKey: string, changeName: string | undefined, run: AgentRun): Promise<string> {
    if (changeName) {
      return this.writeChangeJson(ticketKey, changeName, 'agent-runs', `${run.agent_run_id}.json`, run);
    }
    return this.writeTicketJson(ticketKey, 'agent-runs', `${run.agent_run_id}.json`, run);
  }

  async readJsonRef<T>(ref: string): Promise<T | null> {
    const filePath = path.isAbsolute(ref) ? ref : path.join(this.projectRoot, ref);
    try {
      const raw = await fs.readFile(filePath, 'utf-8');
      return JSON.parse(raw) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  async fileExists(ref: string): Promise<boolean> {
    const filePath = path.isAbsolute(ref) ? ref : path.join(this.projectRoot, ref);
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  getTicketContextRef(ticketKey: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getTicketDir(ticketKey, this.projectRoot), 'context', 'normalized-context.json'));
  }

  getChangeContextRef(ticketKey: string, changeName: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getChangeDir(ticketKey, changeName, this.projectRoot), 'context', 'normalized-context.json'));
  }

  getProjectEvidenceRef(ticketKey: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getTicketDir(ticketKey, this.projectRoot), 'discovery', 'project-evidence.json'));
  }

  getRootSpecRef(ticketKey: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getTicketDir(ticketKey, this.projectRoot), 'discovery', 'root-spec.md'));
  }

  getRootSpecMetadataRef(ticketKey: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getTicketDir(ticketKey, this.projectRoot), 'discovery', 'root-spec-metadata.json'));
  }

  getRootSpecReviewRef(ticketKey: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getTicketDir(ticketKey, this.projectRoot), 'discovery', 'root-spec-review.json'));
  }

  getChangeNameHintRef(ticketKey: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getTicketDir(ticketKey, this.projectRoot), 'discovery', 'change-name-hint.json'));
  }

  getPlanningRef(ticketKey: string, changeName: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getChangeDir(ticketKey, changeName, this.projectRoot), 'planning', 'execution-plan.json'));
  }

  getImplementationRef(ticketKey: string, changeName: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getChangeDir(ticketKey, changeName, this.projectRoot), 'implementation', 'change-report.json'));
  }

  getCriticRef(ticketKey: string, changeName: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getChangeDir(ticketKey, changeName, this.projectRoot), 'review', 'critic-report.json'));
  }

  getValidationRef(ticketKey: string, changeName: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getChangeDir(ticketKey, changeName, this.projectRoot), 'validation', 'validation-result.json'));
  }

  getDeliveryClosureRef(ticketKey: string, changeName: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getChangeDir(ticketKey, changeName, this.projectRoot), 'delivery', 'closure-summary.json'));
  }

  getConsumerArchiveBarrierRef(ticketKey: string, changeName: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getChangeDir(ticketKey, changeName, this.projectRoot), 'planning', 'consumer-v2-archive-block'));
  }

  getArchiveDecisionRef(ticketKey: string, changeName: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getChangeDir(ticketKey, changeName, this.projectRoot), 'delivery', 'archive-decision.json'));
  }

  getApprovalRef(ticketKey: string, approvalId: string): string {
    return this.toProjectRelative(path.join(this.runtimeStore.getApprovalsDir(ticketKey, this.projectRoot), `${approvalId}.json`));
  }

  toProjectRelative(filePath: string): string {
    return path.relative(this.projectRoot, filePath).split(path.sep).join('/');
  }
}
