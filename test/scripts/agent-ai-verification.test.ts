import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { runStep, sourceFingerprint, summarizeTests, nonApplicableTests, validateOutput, finalizeEvidence } from '../../scripts/verify-agent-ai.mjs';

describe('Native AI verification evidence', () => {
  let root: string;
  beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'verification evidence ')); });
  afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });
  const file = { name: path.resolve('example.test.ts'), status: 'passed', message: '', assertionResults: [
    { fullName: 'first test', status: 'passed', failureMessages: [] },
    { fullName: 'second test', status: 'passed', failureMessages: [] },
  ] };
  const green = { success: true, numTotalTests: 2, numPassedTests: 2, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0,
    numTotalTestSuites: 1, numPassedTestSuites: 1, numFailedTestSuites: 0, numPendingTestSuites: 0, testResults: [file] };
  it.each([
    { ...green, success: false }, { ...green, numPendingTests: 1 }, { ...green, numTodoTests: 1 },
    { ...green, numTotalTests: 0, numPassedTests: 0 }, { ...green, numPassedTests: 1 }, {},
    null, { ...green, testResults: [] }, { ...green, numFailedTestSuites: 1 },
    { ...green, numPendingTestSuites: 1 }, { ...green, testResults: [file, file] },
    { ...green, testResults: [{ ...file, assertionResults: [] }] },
    { ...green, testResults: [{ ...file, status: 'failed' }] },
    { ...green, testResults: [{ ...file, assertionResults: [file.assertionResults[0]] }] },
    { ...green, testResults: [{ ...file, assertionResults: [file.assertionResults[0], { ...file.assertionResults[1], status: 'pending' }] }] },
    { ...green, testResults: [{ ...file, assertionResults: [file.assertionResults[0], { ...file.assertionResults[1], failureMessages: ['failure'] }] }] },
  ])('refuses incomplete or skipped test evidence %#', report => {
    expect(() => summarizeTests(report)).toThrow();
    expect(summarizeTests(green)).toEqual({ total: 2, passed: 2, failed: 0, skipped: 0 });
  });
  it('accepts only a declared non-applicable assertion and preserves its reason in evidence', () => {
    const exception = { file: file.name, fullName: 'second test', reason: 'POSIX only' };
    const report = structuredClone(green); report.numPassedTests = 1; report.numPendingTests = 1;
    report.testResults[0].assertionResults[1].status = 'pending';
    expect(summarizeTests(report, [file.name], [exception])).toEqual({ total: 2, passed: 1, failed: 0,
      skipped: 1, not_applicable: [exception] });
    expect(() => summarizeTests(report, [file.name])).toThrow();
  });
  it.each(['wrong-name', 'wrong-file', 'duplicate', 'missing-reason', 'not-pending', 'unexpected-skip'])(
    'rejects an invalid platform exception: %s', fault => {
      const exception = { file: file.name, fullName: 'second test', reason: 'POSIX only' };
      const report = structuredClone(green); report.numPassedTests = 1; report.numPendingTests = 1;
      report.testResults[0].assertionResults[1].status = 'pending';
      let exceptions = [exception];
      if (fault === 'wrong-name') exception.fullName = 'unknown';
      if (fault === 'wrong-file') exception.file = path.resolve('other.test.ts');
      if (fault === 'duplicate') exceptions = [exception, exception];
      if (fault === 'missing-reason') exception.reason = '';
      if (fault === 'not-pending') report.testResults[0].assertionResults[1].status = 'passed';
      if (fault === 'unexpected-skip') {
        report.testResults[0].assertionResults[0].status = 'pending'; report.numPassedTests = 0; report.numPendingTests = 2;
      }
      expect(() => summarizeTests(report, [file.name], exceptions)).toThrow();
    });
  it('declares exactly the three FIFO cases on Windows and no exceptions on POSIX', () => {
    expect(nonApplicableTests(root, 'darwin')).toEqual([]); expect(nonApplicableTests(root, 'linux')).toEqual([]);
    const windows = nonApplicableTests(root, 'win32');
    expect(windows).toHaveLength(3);
    expect(windows.every(entry => path.isAbsolute(entry.file) && entry.fullName.includes('FIFO') && entry.reason.includes('POSIX'))).toBe(true);
    expect(new Set(windows.map(entry => entry.file)).size).toBe(3);
  });
  it('preserves argv with spaces and reports a nonzero process exit as failure', async () => {
    const script = path.join(root, 'script with spaces.mjs');
    await fs.writeFile(script, 'console.log(process.argv[2]); process.exit(7);');
    const log = path.join(root, 'process.log');
    expect(await runStep(process.execPath, [script, 'un argumento ñ'], { cwd: root, log })).toMatchObject({ status: 'failed', exit_code: 7, timed_out: false });
    expect((await fs.readFile(log, 'utf8')).trim()).toBe('un argumento ñ');
  });
  it('does not report timed out or missing executables as passing', async () => {
    expect(await runStep(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd: root, log: path.join(root, 'timeout.log'), timeoutMs: 100 })).toMatchObject({ status: 'failed', timed_out: true });
    expect(await runStep(path.join(root, 'does-not-exist'), [], { cwd: root, log: path.join(root, 'missing.log') })).toMatchObject({ status: 'failed', spawn_error: 'ENOENT' });
  });
  it('fingerprints untracked inputs and normalizes CRLF without masking substantive edits', async () => {
    for (const directory of ['src', 'bin', 'test', 'scripts', 'openspec/changes/add-shared-ai-agent-capabilities/specs', '.github/workflows']) {
      await fs.mkdir(path.join(root, directory), { recursive: true });
    }
    for (const name of ['package.json', 'pnpm-lock.yaml', 'build.js', 'tsconfig.json', 'vitest.config.ts', 'vitest.setup.ts', 'eslint.config.js', '.gitattributes', '.github/workflows/agent-ai-pilot.yml']) {
      await fs.writeFile(path.join(root, name), '\n');
    }
    const source = path.join(root, 'src/new.ts');
    await fs.writeFile(source, 'first\r\nsecond\r\n');
    const first = await sourceFingerprint(root);
    await fs.writeFile(source, 'first\nsecond\n');
    expect((await sourceFingerprint(root)).sha256).toBe(first.sha256);
    await fs.writeFile(source, 'first\nchanged\n');
    expect((await sourceFingerprint(root)).sha256).not.toBe(first.sha256);
    expect(first.files.some(file => file.path === 'src/new.ts')).toBe(true);
  });
  it('requires all expected test files even when the reported subset is internally green', () => {
    expect(summarizeTests(green, [file.name]).total).toBe(2);
    expect(() => summarizeTests(green, [file.name, path.resolve('omitted.test.ts')])).toThrow();
    expect(() => summarizeTests(green, [path.resolve('different.test.ts')])).toThrow();
  });

  it('bounds timeout with inherited output, cleans the child tree and persists failure', async () => {
    const log = path.join(root, 'tree.log');
    const parent = path.join(root, 'parent.mjs');
    await fs.writeFile(parent, `import { spawn } from 'node:child_process';
      const child = spawn(process.execPath, ['-e', 'console.log("descendant-ready"); setTimeout(() => {}, 5000)'], { stdio: 'inherit' });
      console.log('child-pid:' + child.pid);
      setInterval(() => {}, 1000);`);
    let descendant: number | undefined;
    try {
      const result = await runStep(process.execPath, [parent], { cwd: root, log, timeoutMs: 700 });
      const content = await fs.readFile(log, 'utf8');
      descendant = Number(content.match(/child-pid:(\d+)/)?.[1]);
      expect(content).toContain('descendant-ready');
      expect(result).toMatchObject({ status: 'failed', timed_out: true });
      expect(result.duration_ms).toBeLessThan(2500);
      const pid = descendant;
      expect(Number.isSafeInteger(pid) && pid > 0).toBe(true);
      await expect.poll(() => {
        try { process.kill(pid, 0); return true; } catch { return false; }
      }, { timeout: 2000 }).toBe(false);
      const isolation = await fs.mkdtemp(path.join(root, 'isolation'));
      await finalizeEvidence(root, { steps: [result], status: 'failed' }, isolation);
      expect(JSON.parse(await fs.readFile(path.join(root, 'verification.json'), 'utf8')).status).toBe('failed');
      await expect(fs.stat(isolation)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      if (descendant && Number.isSafeInteger(descendant)) {
        try { process.kill(descendant, 'SIGKILL'); } catch { /* Already cleaned by the runner. */ }
      }
    }
  });

  it.each(['dist', 'src', 'node_modules', '.git'])('rejects managed output in %s before running a step', async directory => {
    await expect(validateOutput(root, path.join(root, directory, 'evidence'))).rejects.toThrow('Output must be outside');
    await expect(fs.stat(path.join(root, directory))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects aliases into dist but accepts a new evidence directory', async () => {
    const dist = path.join(root, 'dist');
    await fs.mkdir(dist);
    const alias = path.join(root, 'alias');
    await fs.symlink(dist, alias, process.platform === 'win32' ? 'junction' : 'dir');
    await expect(validateOutput(root, path.join(alias, 'nested', 'evidence'))).rejects.toThrow();
    expect(await validateOutput(root, path.join(root, 'evidence', 'new')))
      .toBe(path.join(await fs.realpath(root), 'evidence', 'new'));
  });

  it('rejects dist through the real CLI before build can delete existing files', async () => {
    const repository = fileURLToPath(new URL('../../', import.meta.url));
    await fs.mkdir(path.join(root, 'scripts'));
    await fs.copyFile(path.join(repository, 'scripts/verify-agent-ai.mjs'), path.join(root, 'scripts/verify-agent-ai.mjs'));
    await fs.mkdir(path.join(root, 'dist'));
    const sentinel = path.join(root, 'dist', 'keep.txt');
    await fs.writeFile(sentinel, 'keep');
    const log = path.join(root, 'cli.log');
    const result = await runStep(process.execPath, ['scripts/verify-agent-ai.mjs', '--output', 'dist/evidence'], { cwd: root, log });
    expect(result).toMatchObject({ status: 'failed', exit_code: 1 });
    expect(await fs.readFile(log, 'utf8')).toContain('Output must be outside');
    expect(await fs.readFile(sentinel, 'utf8')).toBe('keep');
    await expect(fs.stat(path.join(root, 'dist/evidence'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('cleans isolation even when evidence persistence fails and never overwrites a report', async () => {
    const isolation = await fs.mkdtemp(path.join(root, 'isolation'));
    await expect(finalizeEvidence(path.join(root, 'missing'), {}, isolation)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.stat(isolation)).rejects.toMatchObject({ code: 'ENOENT' });
    await fs.writeFile(path.join(root, 'verification.json'), 'original');
    const second = await fs.mkdtemp(path.join(root, 'isolation'));
    await expect(finalizeEvidence(root, {}, second)).rejects.toMatchObject({ code: 'EEXIST' });
    expect(await fs.readFile(path.join(root, 'verification.json'), 'utf8')).toBe('original');
    await expect(fs.stat(second)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('keeps reviewed fixtures LF under autocrlf and fingerprints their exact bytes', async () => {
    const repository = fileURLToPath(new URL('../../', import.meta.url));
    await fs.copyFile(path.join(repository, '.gitattributes'), path.join(root, '.gitattributes'));
    const fixtures = path.join(root, 'test/fixtures/agent-ai/planning');
    await fs.mkdir(fixtures, { recursive: true });
    await fs.copyFile(path.join(repository, 'test/fixtures/agent-ai/planning/corpus.json'), path.join(fixtures, 'corpus.json'));
    await fs.writeFile(path.join(root, 'ordinary.txt'), 'ordinary\n');
    const git = (...args: string[]) => execFileSync('git', ['-c', 'core.autocrlf=true', ...args], { cwd: root, stdio: 'pipe' });
    git('init');
    git('add', '.gitattributes', 'test', 'ordinary.txt');
    const original = await fs.readFile(path.join(fixtures, 'corpus.json'), 'utf8');
    await fs.unlink(path.join(fixtures, 'corpus.json'));
    await fs.unlink(path.join(root, 'ordinary.txt'));
    git('checkout-index', '-a');
    expect(await fs.readFile(path.join(fixtures, 'corpus.json'), 'utf8')).toBe(original);
    const baseline = JSON.parse(await fs.readFile(path.join(repository, 'test/fixtures/agent-ai/planning/baseline.json'), 'utf8'));
    expect(createHash('sha256').update(original).digest('hex')).toBe(baseline.corpus_sha256);
    expect(await fs.readFile(path.join(root, 'ordinary.txt'), 'utf8')).toBe('ordinary\r\n');
    for (const directory of ['src', 'bin', 'scripts', 'openspec/changes/add-shared-ai-agent-capabilities/specs', '.github/workflows']) {
      await fs.mkdir(path.join(root, directory), { recursive: true });
    }
    for (const name of ['package.json', 'pnpm-lock.yaml', 'build.js', 'tsconfig.json', 'vitest.config.ts', 'vitest.setup.ts', 'eslint.config.js', '.github/workflows/agent-ai-pilot.yml']) {
      await fs.writeFile(path.join(root, name), '\n');
    }
    const before = await sourceFingerprint(root);
    await fs.writeFile(path.join(fixtures, 'corpus.json'), original.replace(/\n/g, '\r\n'));
    expect((await sourceFingerprint(root)).sha256).not.toBe(before.sha256);
    expect(before.algorithm).toBe('sha256-lf-fixture-bytes-v2');
  });

});
