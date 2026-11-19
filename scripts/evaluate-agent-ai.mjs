#!/usr/bin/env node
// Offline only: synthetic sources and an injected mock backend. Never reads global credentials.
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { PlanningAgent } from '../dist/agents/planning/PlanningAgent.js';
import { AgentAiService } from '../dist/core/runtime/agent-backends/AgentAiService.js';
import { AgentBackendRegistry } from '../dist/core/runtime/agent-backends/BackendRegistry.js';
import { captureAiContext, sha256 } from '../dist/core/runtime/agent-backends/AiContext.js';
import { ArtifactManager } from '../dist/core/runtime/artifacts/ArtifactManager.js';
import { RuntimeStore } from '../dist/storage/fs/RuntimeStore.js';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const fixtureDir = path.join(repo, 'test', 'fixtures', 'agent-ai', 'planning');
// All generated fixture artifacts have explicit names; no discovery or deletion by glob.
const FILES = { corpus: 'corpus.json', protocol: 'protocol.json', baseline: 'baseline.json' };
const planSchema = z.strictObject({
  objective: z.string(),
  steps: z.array(z.strictObject({ id: z.string(), title: z.string(), owner: z.literal('implementation_agent') })),
  files_likely_affected: z.array(z.string()),
  test_strategy: z.array(z.string()),
  rollback_strategy: z.string(),
  estimated_risk: z.enum(['low', 'medium', 'high']),
});
const candidateSchema = z.strictObject({
  plan: planSchema,
  evidence_refs: z.array(z.strictObject({ path: z.string(), sha256: z.string() })),
  proposed_targets: z.array(z.strictObject({ path: z.string(), operation: z.enum(['create', 'modify', 'delete']), justification: z.string().trim().min(1) })),
});

async function readInputs() {
  const corpusText = await fs.readFile(path.join(fixtureDir, FILES.corpus), 'utf8');
  const protocolText = await fs.readFile(path.join(fixtureDir, FILES.protocol), 'utf8');
  const corpus = JSON.parse(corpusText);
  const protocol = JSON.parse(protocolText);
  assert.equal(corpus.origin, 'synthetic');
  assert.equal(corpus.real_ticket_data, false);
  assert.equal(corpus.promotion_eligible, false);
  assert.equal(corpus.fixtures.length, 12);
  assert.equal(corpus.fixtures.filter(item => item.split === 'calibration').length, 8);
  assert.equal(corpus.fixtures.filter(item => item.split === 'reserved').length, 4);
  assert.equal(new Set(corpus.fixtures.map(item => item.id)).size, 12);
  assert.equal(protocol.repetitions, 3);
  assert.equal(protocol.promotion_enabled, false);
  return { corpus, protocol, corpusHash: sha256(corpusText), protocolHash: sha256(protocolText) };
}

async function withWorkspace(corpus, action) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'planning-evaluation-')));
  try {
    for (const item of corpus.workspace_files) {
      const filename = path.resolve(root, ...item.path.split('/'));
      const relative = path.relative(root, filename);
      assert.ok(relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
      await fs.mkdir(path.dirname(filename), { recursive: true });
      await fs.writeFile(filename, item.content, { encoding: 'utf8', flag: 'wx' });
    }
    return await action(root);
  } finally {
    // Remove only the uniquely allocated fixture workspace owned by this invocation.
    await fs.rm(root, { recursive: true, force: true });
  }
}

async function computeBaselines(corpus, root) {
  const planner = new PlanningAgent(new AgentAiService(new AgentBackendRegistry(() => ({ agents: {} }))));
  const baselines = [];
  for (const fixture of corpus.fixtures) {
    // Only the fields consumed by the legacy PlanningAgent; no timer/session/Jira is started.
    const result = await planner.run(fixture.normalized_context, {
      projectRoot: root, ticket: { summary: fixture.summary },
      runtimeSnapshot: { session: { change_name: fixture.change_name } },
    });
    baselines.push({
      fixture_id: fixture.id,
      execution_plan: result.output.execution_plan,
      next_action: result.recommended_next_action,
    });
  }
  return baselines;
}

export async function recordPlanningBaseline() {
  const { corpus, corpusHash } = await readInputs();
  return withWorkspace(corpus, async root => {
    const snapshot = await captureAiContext(root, corpus.workspace_files.map(item => item.path), 65_536);
    const baseline = {
      schema_version: '1', corpus_id: corpus.id, corpus_sha256: corpusHash,
      workspace_snapshot_id: snapshot.id,
      algorithm: 'PlanningAgent legacy v1',
      cases: await computeBaselines(corpus, root),
    };
    // Explicit initial freeze only; rerunning cannot silently replace the approved baseline.
    await fs.writeFile(path.join(fixtureDir, FILES.baseline), JSON.stringify(baseline, null, 2) + '\n', { flag: 'wx' });
    return { baseline_file: FILES.baseline, cases: baseline.cases.length, corpus_sha256: corpusHash };
  });
}

export async function runPlanningEvaluation({ includeReserved = false, candidateFactory } = {}) {
  const { corpus, protocol, corpusHash, protocolHash } = await readInputs();
  const frozenText = await fs.readFile(path.join(fixtureDir, FILES.baseline), 'utf8');
  const frozen = JSON.parse(frozenText);
  assert.equal(frozen.corpus_sha256, corpusHash, 'Corpus changed: establish a new reviewed baseline version.');
  return withWorkspace(corpus, async root => {
    const inputRefs = corpus.workspace_files.map(item => item.path);
    const snapshot = await captureAiContext(root, inputRefs, 65_536);
    assert.equal(snapshot.id, frozen.workspace_snapshot_id);
    const current = await computeBaselines(corpus, root);
    assert.deepEqual(current, frozen.cases, 'Legacy Planning baseline changed.');
    const records = [];
    for (const fixture of corpus.fixtures.filter(item => includeReserved || item.split === 'calibration')) {
      const baseline = frozen.cases.find(item => item.fixture_id === fixture.id);
      const baselineOutput = {
        plan: baseline.execution_plan,
        evidence_refs: snapshot.entries.map(({ path, sha256 }) => ({ path, sha256 })),
        proposed_targets: [],
      };
      for (let repetition = 1; repetition <= protocol.repetitions; repetition++) {
        const routing = {
          execution: {
            planning: {
              mode: 'shadow', max_attempts: 1,
              cost_policy: { kind: 'allow_unmeasured', reason: 'Offline injected mock; no billable provider.' },
            },
          },
          routing: { planning: 'offline-mock' },
          backends: { 'offline-mock': { mode: 'openai_compatible', base_url: 'https://offline.invalid', model: 'mock-baseline-copy' } },
        };
        const backend = {
          mode: 'openai_compatible',
          async invoke(_config, request) {
            const output = candidateFactory
              ? await candidateFactory({ fixture: structuredClone(fixture), baseline: structuredClone(baselineOutput), repetition })
              : structuredClone(baselineOutput);
            return {
              backend_name: request.backend_name, mode: 'openai_compatible', status: 'executed',
              task_prompt: request.task_prompt, structured_output: output, notes: [],
            };
          },
        };
        const service = new AgentAiService(new AgentBackendRegistry(() => ({ agents: routing }), { openai_compatible: backend }));
        const result = await service.execute({
          agent_name: 'planning_agent', run_id: fixture.id + '-' + repetition,
          workspace_root: root, input_refs: inputRefs, prompt_version: 'offline-harness-v1',
          task_prompt: JSON.stringify(fixture.normalized_context),
          contract: {
            version: 'offline-legacy-plan-v1', schema: candidateSchema,
            evidence: output => output.evidence_refs, targets: output => output.proposed_targets,
          },
          baseline: () => structuredClone(baselineOutput),
        });
        assert.ok(result);
        assert.equal(result.selected_source, 'deterministic', 'Shadow must preserve baseline even when a mock fails.');
        assert.deepEqual(result.effective_output, baselineOutput);
        records.push({ fixture_id: fixture.id, split: fixture.split, repetition, ...result });
      }
    }
    return {
      schema_version: '1', evaluation_kind: 'offline_mock', corpus_id: corpus.id,
      corpus_sha256: corpusHash, protocol_sha256: protocolHash, baseline_sha256: sha256(frozenText),
      baseline_cases_verified: frozen.cases.length, reserved_candidates_included: includeReserved,
      real_model_calls: 0, promotion_eligible: false, human_rubric_scores: null,
      quality_improvement_claim: null, records,
      summary: {
        repetitions: records.length,
        valid_candidates: records.filter(item => item.outcome === 'executed_valid').length,
        failed_candidates: records.filter(item => item.outcome !== 'executed_valid').length,
      },
    };
  });
}

export async function runPlanningShadowEvaluation({ includeReserved = false } = {}) {
  const { corpus, corpusHash, protocolHash, protocol } = await readInputs();
  const frozen = JSON.parse(await fs.readFile(path.join(fixtureDir, FILES.baseline), 'utf8'));
  assert.equal(frozen.corpus_sha256, corpusHash);
  return withWorkspace(corpus, async root => {
    assert.deepEqual(await computeBaselines(corpus, root), frozen.cases);
    const manager = new ArtifactManager(new RuntimeStore(), root);
    const records = [];
    for (const fixture of corpus.fixtures.filter(item => includeReserved || item.split === 'calibration')) {
      // These approvals exist only inside an isolated synthetic fixture workspace.
      const rootSpec = '# Synthetic fixture Root Spec\n' + fixture.source_text + '\n';
      await manager.writeTicketMarkdown(fixture.id, 'discovery', 'root-spec.md', rootSpec);
      await manager.writeTicketJson(fixture.id, 'discovery', 'root-spec-review.json', {
        review_result: 'APPROVED', blocker_classification: 'ACCEPTABLE',
        reviewed_spec_sha256: sha256(rootSpec), fixture_approval_only: true,
      });
      const changeDir = path.join(root, 'openspec', 'changes', fixture.change_name);
      await fs.mkdir(changeDir, { recursive: true });
      await fs.writeFile(path.join(changeDir, 'tasks.md'), '- [ ] 1.1 Implement the synthetic behavior\n', { flag: 'wx' });
      for (let repetition = 1; repetition <= protocol.repetitions; repetition++) {
        const routing = {
          execution: { planning: { mode: 'shadow', cost_policy: { kind: 'allow_unmeasured', reason: 'Offline fixture mock' } } },
          routing: { planning: 'mock' },
          backends: { mock: { mode: 'openai_compatible', model: 'mock-v2', base_url: 'https://offline.invalid' } },
        };
        const backend = { mode: 'openai_compatible', async invoke(_config, request) {
          const prompt = JSON.parse(request.task_prompt.split('\nSOURCE_SNAPSHOT\n')[0]);
          return { backend_name: 'mock', mode: 'openai_compatible', status: 'executed',
            task_prompt: request.task_prompt, structured_output: prompt.baseline, notes: [] };
        } };
        const planner = new PlanningAgent(new AgentAiService(new AgentBackendRegistry(
          () => ({ agents: routing }), { openai_compatible: backend })));
        const run = fixture.id + '-shadow-' + repetition;
        const result = await planner.run(fixture.normalized_context, {
          projectRoot: root, ticket: { key: fixture.id, summary: fixture.summary },
          envelope: { run_id: run, budget: { maxMinutes: 1 } },
          runtimeSnapshot: { session: { change_name: fixture.change_name } },
        });
        assert.equal(result.status, 'SUCCEEDED');
        assert.equal(result.ai_diagnostics?.execution.outcome, 'executed_valid');
        assert.deepEqual(result.output.execution_plan, frozen.cases.find(item => item.fixture_id === fixture.id).execution_plan);
        const artifactRefs = await manager.writeAiDiagnostics(fixture.id, fixture.change_name, result.ai_diagnostics);
        records.push({ fixture_id: fixture.id, repetition, artifact_count: artifactRefs.length,
          ...result.ai_diagnostics.execution });
      }
    }
    return { evaluation_kind: 'offline_runtime_shadow_mock', baseline_cases_verified: frozen.cases.length,
      corpus_sha256: corpusHash, protocol_sha256: protocolHash, real_model_calls: 0, promotion_eligible: false,
      summary: { repetitions: records.length, valid_candidates: records.length, failed_candidates: 0 }, records };
  });
}

async function main() {
  const args = process.argv.slice(2);
  const known = new Set(['--record-baseline', '--include-reserved', '--output', '--runtime-shadow']);
  let output;
  for (let i = 0; i < args.length; i++) {
    if (!known.has(args[i])) throw new Error('Unknown argument: ' + args[i]);
    if (args[i] === '--output') {
      output = args[++i];
      if (!output || output.startsWith('--')) throw new Error('--output requires a filename');
    }
  }
  if (args.includes('--record-baseline')) {
    if (output || args.includes('--include-reserved') || args.includes('--runtime-shadow')) throw new Error('Baseline recording cannot be combined with evaluation flags.');
    console.log(JSON.stringify(await recordPlanningBaseline(), null, 2));
    return;
  }
  const evaluate = args.includes('--runtime-shadow') ? runPlanningShadowEvaluation : runPlanningEvaluation;
  const report = await evaluate({ includeReserved: args.includes('--include-reserved') });
  if (output) await fs.writeFile(path.resolve(output), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({
    evaluation_kind: report.evaluation_kind, baseline_cases_verified: report.baseline_cases_verified,
    ...report.summary, real_model_calls: 0, promotion_eligible: false, output: output ?? null,
  }, null, 2));
  if (report.summary.failed_candidates > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
