import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { promotionFixture } from '../../helpers/ai-promotion-fixture.js';
import { runCLI } from '../../helpers/run-cli.js';

describe('Promotion CLI in a native process with spaced Unicode paths', () => {
  let root: string;
  let workspace: string;
  let env: NodeJS.ProcessEnv;
  let fixture: Awaited<ReturnType<typeof promotionFixture>>;
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'native promotion ')));
    workspace = path.join(root, 'proyecto con espacios ñ');
    await fs.mkdir(workspace);
    fixture = await promotionFixture(workspace);
    const config = path.join(root, 'config con espacios');
    await fs.mkdir(path.join(config, 'openspec'), { recursive: true });
    await fs.writeFile(path.join(config, 'openspec', 'config.json'), JSON.stringify({ agents: {
      execution: { planning: fixture.execution }, routing: { planning: 'pilot' }, backends: { pilot: fixture.backend.config },
    } }));
    env = { XDG_CONFIG_HOME: config, XDG_DATA_HOME: path.join(root, 'data'), OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1' };
    await fs.mkdir(path.join(workspace, 'evidencia revisada'));
    await fs.writeFile(path.join(workspace, 'evidencia revisada', 'decisión.json'), JSON.stringify(fixture.decision));
  });
  afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });
  async function command(...args: string[]) {
    return runCLI(['agent', 'promotion', ...args], { cwd: workspace, env, timeoutMs: 5000 });
  }
  const versions = ['--prompt-version', 'prompt-v1', '--input-schema-version', 'input-v1', '--output-schema-version', 'output-v1'];
  it('registers, verifies and revokes using native argv and filesystem paths', async () => {
    const configBefore = await fs.readFile(path.join(env.XDG_CONFIG_HOME!, 'openspec/config.json'), 'utf8');
    const registered = await command('register', path.join('evidencia revisada', 'decisión.json'));
    expect(registered, registered.stderr).toMatchObject({ exitCode: 0, timedOut: false });
    expect(JSON.parse(registered.stdout)).toMatchObject({ registered: true, activated: false });
    const verified = await command('verify', fixture.decision.id, ...versions);
    expect(verified, verified.stderr).toMatchObject({ exitCode: 0, timedOut: false });
    expect(JSON.parse(verified.stdout)).toMatchObject({ allowed: true, planning_assisted_ready: false });
    const revoked = await command('revoke', fixture.decision.id, '--actor', 'Operador local', '--reason', 'Regresión detectada');
    expect(revoked, revoked.stderr).toMatchObject({ exitCode: 0, timedOut: false });
    const denied = await command('verify', fixture.decision.id, ...versions);
    expect(denied).toMatchObject({ exitCode: 1, timedOut: false });
    expect(JSON.parse(denied.stdout)).toMatchObject({ allowed: false, code: 'promotion_revoked' });
    expect(await fs.readFile(path.join(env.XDG_CONFIG_HOME!, 'openspec/config.json'), 'utf8')).toBe(configBefore);
  });
  it('refuses an outside evidence path without changing the outside file', async () => {
    const outside = path.join(root, 'outside.json');
    await fs.writeFile(outside, '{"outside":true}');
    const denied = await command('evidence', path.join('..', 'outside.json'));
    expect(denied).toMatchObject({ exitCode: 1, timedOut: false });
    expect(denied.stdout).toBe('');
    expect(await fs.readFile(outside, 'utf8')).toBe('{"outside":true}');
  });
});
