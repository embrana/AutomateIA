import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ArtifactManager } from '../../../src/core/runtime/artifacts/ArtifactManager.js';
import { RuntimeStore } from '../../../src/storage/fs/RuntimeStore.js';
import type { AiResult } from '../../../src/core/runtime/agent-backends/ai-contracts.js';

describe('AI diagnostic artifacts', () => {
  let root: string;
  let temp: string;
  let manager: ArtifactManager;
  let result: AiResult<unknown>;
  beforeEach(async () => {
    temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ai artifacts ')));
    root = path.join(temp, 'workspace'); await fs.mkdir(root);
    manager = new ArtifactManager(new RuntimeStore(), root);
    result = {
      schema_version: '2', phase: 'postflight', validated_evidence_refs: [],
      request: {
        schema_version: '1', run_id: 'run-test', agent_name: 'planning_agent',
        ticket_key: 'AI-1', session_id: null, cycle_id: null, change_name: 'change-a', workspace_root: root,
        input_refs: [], backend_name: 'pilot', model: 'test', prompt_version: 'v2', input_schema_version: 'v1',
        output_schema_version: 'v2', context_snapshot_id: 'snapshot', execution_mode: 'shadow', on_error: 'escalate',
        constraints: { canReadJira: false, canEditSpecs: false, canEditCode: false, canRunValidation: false, canCommentJira: false, canArchive: false },
        budget: { timeout_ms: 1000, max_attempts: 1, max_context_bytes: 65536, remaining_ms: null },
      }, run_id: 'run-test', agent_name: 'planning_agent', backend_name: 'pilot', model: 'test',
      outcome: 'executed_valid', selected_source: 'deterministic', prompt_version: 'v2', output_schema_version: 'v2',
      context_snapshot_id: 'snapshot', duration_ms: 10, attempts: 1, diagnostics: ['shadow_candidate_valid'],
      usage: { input_tokens: null, output_tokens: null }, cost: { status: 'unavailable', amount: null, currency: null },
      effective_output: { plan: 'baseline' }, candidate_output: { plan: 'candidate', notes: 'Authorization: Bearer abc123', api_key: 'hidden-key' },
    };
  });
  afterEach(async () => { await fs.rm(temp, { recursive: true, force: true }); });

  it('writes only an explicit immutable manifest and sanitized diagnostics', async () => {
    const refs = await manager.writeAiDiagnostics('AI-1', 'change-a', { execution: result, input_manifest: { revision: 'r1' } });
    const manifest = JSON.parse(await fs.readFile(path.join(root, refs.at(-1)!), 'utf8'));
    expect(manifest.files).toHaveLength(5);
    for (const name of manifest.files) {
      expect(refs.some(ref => ref.endsWith('/' + name))).toBe(true);
      const text = await fs.readFile(path.join(root, path.dirname(refs.at(-1)!), name), 'utf8');
      expect(text).not.toContain('abc123');
      expect(text).not.toContain('hidden-key');
    }
    const before = await fs.readFile(path.join(root, refs[0]), 'utf8');
    await expect(manager.writeAiDiagnostics('AI-1', 'change-a', { execution: result })).rejects.toMatchObject({ code: 'EEXIST' });
    expect(await fs.readFile(path.join(root, refs[0]), 'utf8')).toBe(before);
  });

  it('does not manufacture candidate artifacts for failed runs', async () => {
    result.candidate_output = null;
    result.effective_output = null;
    result.outcome = 'failed';
    result.selected_source = null;
    const refs = await manager.writeAiDiagnostics('AI-1', 'change-a', { execution: result });
    expect(refs.some(ref => ref.endsWith('/ai-candidate.json'))).toBe(false);
    expect(refs.some(ref => ref.endsWith('/ai-input-manifest.json'))).toBe(false);
  });

  it('rejects raw invocation payloads instead of copying them into metadata', async () => {
    await expect(manager.writeAiDiagnostics('AI-1', 'change-a', {
      execution: { ...result, request_payload: { Authorization: 'secret' } } as never,
    })).rejects.toThrow();
    expect(await fs.readdir(root)).toEqual([]);
  });

  it('refuses legacy writes and foreign artifact destinations', async () => {
    const { request: _r, phase: _p, validated_evidence_refs: _e, ...legacy } = result as Extract<AiResult<unknown>, { schema_version: '2' }>;
    await expect(manager.writeAiDiagnostics('AI-1', 'change-a', { execution: { ...legacy, schema_version: '1' } })).rejects.toThrow('require result schema v2');
    await expect(manager.writeAiDiagnostics('AI-2', 'change-a', { execution: result })).rejects.toThrow('identity mismatch');
    await expect(manager.writeAiDiagnostics('AI-1', 'change-b', { execution: result })).rejects.toThrow('identity mismatch');
    expect(await fs.readdir(root)).toEqual([]);
  });

  it('rejects contradictory output selection before creating an artifact directory', async () => {
    await expect(manager.writeAiDiagnostics('AI-1', 'change-a', {
      execution: { ...result, outcome: 'cancelled', selected_source: null } as never,
    })).rejects.toThrow();
    expect(await fs.readdir(root)).toEqual([]);
  });

  it('rejects a manual handoff attached to an executed run before writing artifacts', async () => {
    result.manual_handoff = { schema_version: '1', run_id: result.run_id,
      context_snapshot_id: 'snapshot', prompt_version: 'v2', output_schema_version: 'v2',
      sanitized: true, automatic_import: false, system_prompt: '', task_prompt: 'Prepare a plan',
    };
    await expect(manager.writeAiDiagnostics('AI-1', 'change-a', { execution: result })).rejects.toThrow('Invalid manual handoff identity');
    expect(await fs.readdir(root)).toEqual([]);
  });

  it('rejects traversal identities for artifacts and state', async () => {
    result.run_id = '../escape';
    await expect(manager.writeAiDiagnostics('AI-1', 'change-a', { execution: result })).rejects.toThrow('identity');
    await expect(manager.writePlanningAiState('../escape', 'change-a', { run_id: 'run-1', has_effective_output: true })).rejects.toThrow('identity');
    expect(await fs.readdir(root)).toEqual([]);
  });

  it('rejects symlink escapes before writing artifacts', async () => {
    const outside = path.join(temp, 'outside'); await fs.mkdir(outside);
    await fs.symlink(outside, path.join(root, '.openspec'), process.platform === 'win32' ? 'junction' : 'dir');
    await expect(manager.writeAiDiagnostics('AI-1', 'change-a', { execution: result })).rejects.toThrow('symlink_outside_workspace');
    expect(await fs.readdir(outside)).toEqual([]);
  });

  it('atomically replaces planning availability without accumulating temporary files', async () => {
    const ref = await manager.writePlanningAiState('AI-1', 'change-a', { run_id: 'run-1', has_effective_output: false });
    await manager.writePlanningAiState('AI-1', 'change-a', { run_id: 'run-2', has_effective_output: true });
    expect(JSON.parse(await fs.readFile(path.join(root, ref), 'utf8'))).toEqual({ run_id: 'run-2', has_effective_output: true });
    expect(await fs.readdir(path.dirname(path.join(root, ref)))).toEqual(['ai-state.json']);
  });
});
