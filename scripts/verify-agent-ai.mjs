#!/usr/bin/env node
// Offline verification of the current checkout. No installation, remote writes or real AI calls.
import { promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const inputRoots = ['src', 'bin', 'test', 'scripts', 'openspec/changes/add-shared-ai-agent-capabilities/specs'];
const inputFiles = ['package.json', 'pnpm-lock.yaml', 'build.js', 'tsconfig.json', 'vitest.config.ts',
  'vitest.setup.ts', 'eslint.config.js', '.gitattributes', '.github/workflows/agent-ai-pilot.yml'];
const regressionInputs = ['test/core/runtime', 'test/core/global-config.test.ts', 'test/core/archive.test.ts',
  'test/cli/archive-routing.test.ts', 'test/core/timer-archive-comment.test.ts', 'test/scripts/agent-ai-verification.test.ts'];

/** Fingerprint executable inputs, fixtures, specs and workflow, including untracked local files. */
export async function sourceFingerprint(root) {
  const names = [];
  async function walk(relative) {
    const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
    for (const entry of entries) {
      const name = relative + '/' + entry.name;
      if (entry.isDirectory()) await walk(name);
      else if (entry.isFile()) names.push(name);
      else throw new Error('Unsupported source entry: ' + name);
    }
  }
  for (const name of inputRoots) await walk(name);
  names.push(...inputFiles);
  const files = [];
  for (const name of names.sort()) {
    const bytes = await fs.readFile(path.join(root, name));
    // Reviewed Planning fixtures use byte hashes in the harness; never normalize them.
    // Git may check out CRLF for other known textual source formats.
    const content = !name.startsWith('test/fixtures/agent-ai/planning/') && /\.(?:[cm]?[jt]s|tsx|json|ya?ml|md|py|txt|sh|ps1|snap)$/.test(name)
      ? Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n')) : bytes;
    files.push({ path: name, sha256: createHash('sha256').update(content).digest('hex') });
  }
  return { algorithm: 'sha256-lf-fixture-bytes-v2', sha256: createHash('sha256').update(JSON.stringify(files)).digest('hex'), files };
}

/** Only these POSIX cases are inapplicable on Windows; unexpected skips still fail. */
export function nonApplicableTests(root, platform = process.platform) {
  if (platform !== 'win32') return [];
  return [
    ['test/core/runtime/planning-progress-coordinator.test.ts',
      'Host verification coordinated by AgentOrchestrator rejects a late FIFO without blocking the final read'],
    ['test/core/runtime/plan-progress.test.ts',
      'Plan progress with observed verification evidence rejects FIFO verification logs in async and synchronous checks without blocking'],
    ['test/core/runtime/ai-context.test.ts',
      'AI context containment and evidence rejects FIFO replacements before capture and during revalidation without a writer'],
  ].map(([file, fullName]) => ({ file: path.resolve(root, file), fullName, reason: 'POSIX FIFO is not applicable on Windows' }));
}

/** A green exit code alone is insufficient evidence of a complete regression run. */
export function summarizeTests(report, expectedFiles, notApplicable = []) {
  const fail = () => { throw new Error('Regression report is missing, incomplete, skipped or failed'); };
  const key = (file, name) => JSON.stringify([path.normalize(file), name]);
  const allowed = new Map();
  if (!Array.isArray(notApplicable)) fail();
  for (const entry of notApplicable) {
    if (!entry || typeof entry.file !== 'string' || !path.isAbsolute(entry.file) ||
        typeof entry.fullName !== 'string' || !entry.fullName.trim() || typeof entry.reason !== 'string' || !entry.reason.trim()) fail();
    const id = key(entry.file, entry.fullName);
    if (allowed.has(id)) fail();
    allowed.set(id, entry);
  }
  const observed = new Set();
  const keys = ['numTotalTests', 'numPassedTests', 'numFailedTests', 'numPendingTests', 'numTodoTests',
    'numTotalTestSuites', 'numPassedTestSuites', 'numFailedTestSuites', 'numPendingTestSuites'];
  if (!report || keys.some(key => !Number.isSafeInteger(report[key]) || report[key] < 0) ||
      report.success !== true || report.numTotalTests === 0 || report.numFailedTests !== 0 ||
      report.numPendingTests !== allowed.size || report.numTodoTests !== 0 ||
      report.numPassedTests === 0 || report.numPassedTests + report.numPendingTests !== report.numTotalTests ||
      report.numTotalTestSuites === 0 || report.numFailedTestSuites !== 0 || report.numPendingTestSuites !== 0 ||
      report.numPassedTestSuites !== report.numTotalTestSuites || !Array.isArray(report.testResults) ||
      report.testResults.length === 0) fail();
  const files = new Set();
  let assertions = 0;
  let passed = 0;
  for (const file of report.testResults) {
    if (!file || typeof file.name !== 'string' || !path.isAbsolute(file.name) || file.status !== 'passed' ||
        !Array.isArray(file.assertionResults) || file.assertionResults.length === 0 || file.message) fail();
    const name = path.normalize(file.name);
    if (files.has(name)) fail();
    files.add(name);
    for (const assertion of file.assertionResults) {
      if (!assertion || typeof assertion.fullName !== 'string' || !assertion.fullName.trim() ||
          !Array.isArray(assertion.failureMessages) || assertion.failureMessages.length) fail();
      const id = key(file.name, assertion.fullName);
      if (allowed.has(id)) {
        if (assertion.status !== 'pending' || observed.has(id)) fail();
        observed.add(id);
      } else {
        if (assertion.status !== 'passed') fail();
        passed++;
      }
      assertions++;
    }
  }
  if (assertions !== report.numTotalTests || passed !== report.numPassedTests || observed.size !== allowed.size) fail();
  if (expectedFiles) {
    const expected = new Set(expectedFiles.map(name => path.normalize(name)));
    if (expected.size !== files.size || [...expected].some(name => !files.has(name))) fail();
  }
  return { total: assertions, passed, failed: 0, skipped: observed.size,
    ...(allowed.size ? { not_applicable: [...allowed.values()] } : {}) };
}

export async function expectedRegressionFiles(root) {
  const files = [];
  async function visit(name) {
    const stat = await fs.stat(name);
    if (stat.isDirectory()) {
      for (const entry of await fs.readdir(name)) await visit(path.join(name, entry));
    } else if (name.endsWith('.test.ts')) files.push(name);
  }
  for (const name of regressionInputs) await visit(path.join(root, name));
  return files.sort();
}

// Resolve existing ancestors too: a symlink/junction must not bypass output validation.
async function canonicalPath(filename) {
  try { return await fs.realpath(filename); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const parent = path.dirname(filename);
    if (parent === filename) throw error;
    return path.join(await canonicalPath(parent), path.basename(filename));
  }
}
export async function validateOutput(root, destination) {
  const output = await canonicalPath(path.resolve(destination));
  for (const name of [...inputRoots, 'dist', 'node_modules', '.git']) {
    const relative = path.relative(await canonicalPath(path.join(root, name)), output);
    if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) {
      throw new Error('Output must be outside executable input and managed directories (including dist)');
    }
  }
  return output;
}

export async function finalizeEvidence(output, report, isolation) {
  try {
    await fs.writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  } finally {
    // A disk/path error must not leave the temporary configuration behind.
    await fs.rm(isolation, { recursive: true, force: true });
  }
}

async function terminateStep(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    // taskkill owns only this child's tree. Bound the cleanup helper as well.
    await new Promise(resolve => {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      const timer = setTimeout(() => { killer.kill(); resolve(); }, 1000);
      const done = () => { clearTimeout(timer); resolve(); };
      killer.once('error', done);
      killer.once('close', done);
    });
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); }
    catch (error) { if (error.code !== 'ESRCH') child.kill('SIGKILL'); }
  }
  child.kill('SIGKILL');
}

export async function runStep(command, args, { cwd, log, env = process.env, timeoutMs = 180_000 }) {
  const started = performance.now();
  const handle = await fs.open(log, 'wx');
  try {
    return await new Promise(resolve => {
      // Direct file descriptors avoid waiting for inherited stdout/stderr pipes.
      const child = spawn(command, args, { cwd, env, shell: false, windowsHide: true,
        detached: process.platform !== 'win32', stdio: ['ignore', handle.fd, handle.fd] });
      let spawnError = null;
      let timedOut = false;
      let settled = false;
      const finish = (code, signal) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        child.unref();
        resolve({ exit_code: code, signal, timed_out: timedOut, spawn_error: spawnError,
          duration_ms: Math.round(performance.now() - started),
          status: code === 0 && !timedOut && !spawnError ? 'passed' : 'failed' });
      };
      const timer = setTimeout(async () => {
        timedOut = true;
        try { await terminateStep(child); }
        catch (error) { spawnError = error.code ?? 'cleanup_failed'; }
        finish(child.exitCode, child.signalCode);
      }, timeoutMs);
      child.once('error', error => { spawnError = error.code ?? 'spawn_failed'; finish(null, null); });
      child.once('close', (code, signal) => { if (!timedOut) finish(code, signal); });
    });
  } finally {
    await handle.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--output') throw new Error('Usage: node scripts/verify-agent-ai.mjs --output NEW_DIRECTORY');
  const output = await validateOutput(repo, args[1]);
  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.mkdir(output);
  const isolation = await fs.mkdtemp(path.join(os.tmpdir(), 'agent ai verification '));
  const report = { schema_version: '1', task: 'AIC-01/2.7', started_at: new Date().toISOString(),
    platform: process.platform, arch: process.arch, node: process.version, os_release: os.release(),
    git_commit: null, source_fingerprint: null, source_unchanged: false, tests: null,
    status: 'failed', matrix_complete: false, steps: [] };
  const env = { ...process.env, XDG_CONFIG_HOME: path.join(isolation, 'config'), XDG_DATA_HOME: path.join(isolation, 'data'),
    OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1', OPEN_SPEC_INTERACTIVE: '0' };
  const steps = [
    ['build', process.execPath, ['build.js']],
    ['regression', process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ...regressionInputs,
      '--reporter=default', '--reporter=json', '--outputFile.json=' + path.join(output, 'tests.json')]],
    ['baseline-mock', process.execPath, ['scripts/evaluate-agent-ai.mjs']],
    ['planning-shadow-mock', process.execPath, ['scripts/evaluate-agent-ai.mjs', '--runtime-shadow', '--include-reserved']],
    ['specs', process.execPath, ['bin/openspec.js', 'validate', 'add-shared-ai-agent-capabilities', '--strict']],
    ['diagrams', process.env.PYTHON ?? 'python3', ['scripts/generate-runtime-coherence.py', '--check']],
  ];
  report.steps = steps.map(([id]) => ({ id, status: 'not_run', log: id + '.log' }));
  try {
    try { report.git_commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
    catch { /* A source export without Git can still carry an exact content fingerprint. */ }
    const expectedFiles = await expectedRegressionFiles(repo);
    const before = await sourceFingerprint(repo);
    report.source_fingerprint = { algorithm: before.algorithm, sha256: before.sha256, file_count: before.files.length };
    await fs.writeFile(path.join(output, 'source-inputs.json'), JSON.stringify(before, null, 2) + '\n', { flag: 'wx' });
    for (let i = 0; i < steps.length; i++) {
      const [id, command, argv] = steps[i];
      console.log('Verifying ' + id + ' on ' + process.platform);
      Object.assign(report.steps[i], await runStep(command, argv, { cwd: repo, env, log: path.join(output, id + '.log') }));
      if (report.steps[i].status !== 'passed') break;
      if (id === 'regression') report.tests = summarizeTests(JSON.parse(await fs.readFile(path.join(output, 'tests.json'), 'utf8')), expectedFiles, nonApplicableTests(repo));
    }
    report.source_unchanged = before.sha256 === (await sourceFingerprint(repo)).sha256;
    report.status = report.source_unchanged && report.tests && report.steps.every(step => step.status === 'passed') ? 'passed' : 'failed';
  } catch (error) {
    report.error = error.message;
  } finally {
    report.finished_at = new Date().toISOString();
    await finalizeEvidence(output, report, isolation);
  }
  console.log(JSON.stringify({ status: report.status, platform: report.platform, tests: report.tests, report: path.join(output, 'verification.json') }));
  if (report.status !== 'passed') process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
