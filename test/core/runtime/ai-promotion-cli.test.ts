import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Command } from 'commander';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerAgentPromotionCommands } from '../../../src/commands/agent-promotion.js';
import { saveGlobalConfig, getGlobalConfig } from '../../../src/core/global-config.js';
import { promotionFixture } from '../../helpers/ai-promotion-fixture.js';

describe('AI promotion CLI', () => {
  let root: string;
  let oldEnv: NodeJS.ProcessEnv;
  let previousExitCode: typeof process.exitCode;
  let fixture: Awaited<ReturnType<typeof promotionFixture>>;
  let output: ReturnType<typeof vi.spyOn>;
  async function run(...args: string[]) {
    process.exitCode = 0;
    const command = new Command(); registerAgentPromotionCommands(command, () => root);
    await command.parseAsync(['node', 'agent', 'promotion', ...args]);
  }
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'promotion cli ')));
    oldEnv = { ...process.env }; previousExitCode = process.exitCode;
    process.env.XDG_CONFIG_HOME = path.join(root, 'config');
    fixture = await promotionFixture(root);
    saveGlobalConfig({ agents: { execution: { planning: fixture.execution }, routing: { planning: 'pilot' }, backends: { pilot: fixture.backend.config } } });
    output = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(async () => { vi.restoreAllMocks(); process.env = oldEnv; process.exitCode = previousExitCode; await fs.rm(root, { recursive: true, force: true }); });
  const versions = ['--prompt-version','prompt-v1','--input-schema-version','input-v1','--output-schema-version','output-v1'];
  it('registers, inspects, verifies and revokes without changing mode', async () => {
    await fs.writeFile(path.join(root, 'decision.json'), JSON.stringify(fixture.decision));
    await run('identity', ...versions);
    expect(JSON.parse(output.mock.calls.at(-1)![0])).toEqual(fixture.identity);
    await run('register', 'decision.json');
    expect(JSON.parse(output.mock.calls.at(-1)![0])).toMatchObject({ registered: true, activated: false });
    await run('show', 'decision-test');
    expect(JSON.parse(output.mock.calls.at(-1)![0])).toMatchObject({ revoked: false });
    await run('verify', 'decision-test', ...versions);
    expect(JSON.parse(output.mock.calls.at(-1)![0])).toMatchObject({ allowed: true, planning_assisted_ready: false });
    await run('revoke', 'decision-test', '--actor', 'Operator', '--reason', 'Regression');
    await run('verify', 'decision-test', ...versions);
    expect(process.exitCode).toBe(1);
    expect(JSON.parse(output.mock.calls.at(-1)![0])).toMatchObject({ allowed: false, code: 'promotion_revoked' });
    expect(getGlobalConfig().agents!.execution!.planning!.mode).toBe('shadow');
  });
  it('prints bounded evidence descriptors and refuses outside paths', async () => {
    for (const kind of ['decision', 'corpus', 'protocol', 'evaluation', 'checks']) {
      await run('schema', kind);
      expect(process.exitCode).toBe(0);
      expect(JSON.parse(output.mock.calls.at(-1)![0])).toMatchObject({ type: 'object', additionalProperties: false });
    }
    await run('evidence', 'source.json');
    expect(JSON.parse(output.mock.calls.at(-1)![0])).toMatchObject({ path: 'source.json', sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
    await run('evidence', '../outside.json');
    expect(process.exitCode).toBe(1);
  });
  it('rejects a mock evaluation and does not create a decision', async () => {
    fixture.evaluation.evaluation_kind = 'mock'; await fixture.save();
    await fs.writeFile(path.join(root, 'decision.json'), JSON.stringify(fixture.decision));
    await run('register', 'decision.json');
    expect(console.error).toHaveBeenCalledWith('promotion_mock_evaluation');
    await expect(fixture.store.readDecision('decision-test')).rejects.toThrow();
  });
  it('rejects contradictory check evidence through the registration command', async () => {
    fixture.checksReports[0].invariants_passed = false;
    await fixture.save();
    await fs.writeFile(path.join(root, 'decision.json'), JSON.stringify(fixture.decision));
    await run('register', 'decision.json');
    expect(process.exitCode).toBe(1);
    expect(console.error).toHaveBeenCalledWith('promotion_checks_result_mismatch');
    await expect(fixture.store.readDecision('decision-test')).rejects.toThrow();
  });
});
