import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { captureAiContext, resolveAiPath, validateAiReferences } from '../../../src/core/runtime/agent-backends/AiContext.js';

describe('AI context containment and evidence', () => {
  let temp: string;
  let root: string;
  let outside: string;
  beforeEach(async () => {
    temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ai context ')));
    root = path.join(temp, 'workspace with spaces');
    outside = path.join(temp, 'outside');
    await fs.mkdir(root);
    await fs.mkdir(outside);
    await fs.mkdir(path.join(root, 'src'));
    await fs.writeFile(path.join(root, 'src', 'file.ts'), 'export const value = 1;\n');
    await fs.writeFile(path.join(outside, 'private.txt'), 'not authorized');
  });
  afterEach(async () => { await fs.rm(temp, { recursive: true, force: true }); });

  it('uses native paths and portable serialized references, independent of input order', async () => {
    await fs.writeFile(path.join(root, 'other.txt'), 'other');
    const first = await captureAiContext(root, [path.join('src', 'file.ts'), 'other.txt'], 1000);
    const second = await captureAiContext(root, ['other.txt', path.join('src', 'file.ts')], 1000);
    expect(first.id).toBe(second.id);
    expect(first.entries.map(entry => entry.path)).toEqual(['other.txt', ['src', 'file.ts'].join('/')]);
    expect(await resolveAiPath(root, path.join('src', 'file.ts'))).toBe(path.join(root, 'src', 'file.ts'));
  });

  it.each(['../outside/private.txt', '/etc/passwd', 'C:\\outside\\private.txt', '\\\\server\\share\\file.txt', '', '.', 'a\u0000b'])(
    'rejects an absolute, escape or invalid reference: %s', async ref => {
      await expect(resolveAiPath(root, ref)).rejects.toThrow();
    }
  );

  it('rejects a symlink escape both for evidence and a target not yet created', async () => {
    await fs.symlink(outside, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    await expect(captureAiContext(root, [path.join('linked', 'private.txt')], 1000)).rejects.toThrow('symlink_outside_workspace');
    await expect(resolveAiPath(root, path.join('linked', 'new', 'file.ts'))).rejects.toThrow('symlink_outside_workspace');
  });

  it('rejects a dangling symlink rather than treating it as a safe new directory', async () => {
    await fs.symlink(path.join(outside, 'missing'), path.join(root, 'dangling'), process.platform === 'win32' ? 'junction' : 'dir');
    await expect(resolveAiPath(root, path.join('dangling', 'new.ts'))).rejects.toThrow();
  });

  it('accepts nested new targets but rejects them as evidence', async () => {
    const snapshot = await captureAiContext(root, [path.join('src', 'file.ts')], 1000);
    const target = path.join('new directory', 'nested', 'new.ts');
    await expect(validateAiReferences(snapshot, [], [{ path: target, operation: 'create', justification: 'Add requested behavior' }])).resolves.toBeUndefined();
    await expect(validateAiReferences(snapshot, [{ path: target, sha256: 'not-real' }], [])).rejects.toThrow('unverified_evidence');
    expect(await fs.readdir(root)).toEqual(['src']);
  });

  it('rechecks create targets when another writer creates the file', async () => {
    const snapshot = await captureAiContext(root, [], 1000);
    await validateAiReferences(snapshot, [], [{ path: 'new.ts', operation: 'create', justification: 'Add requested behavior' }]);
    await fs.writeFile(path.join(root, 'new.ts'), 'other work');
    await expect(validateAiReferences(snapshot, [], [{ path: 'new.ts', operation: 'create', justification: 'Add requested behavior' }])).rejects.toThrow('target_operation_conflict');
    expect(await fs.readFile(path.join(root, 'new.ts'), 'utf8')).toBe('other work');
  });

  it('requires existing modify/delete targets and rejects duplicate target operations', async () => {
    const snapshot = await captureAiContext(root, [], 1000);
    for (const operation of ['modify', 'delete'] as const) {
      await expect(validateAiReferences(snapshot, [], [{ path: 'missing.ts', operation, justification: 'Update requested behavior' }])).rejects.toThrow('target_operation_conflict');
    }
    const ref = path.join('src', 'file.ts');
    await expect(validateAiReferences(snapshot, [], [{ path: ref, operation: 'modify', justification: 'Update behavior' }, { path: ref, operation: 'delete', justification: 'Remove behavior' }])).rejects.toThrow('duplicate_target');
  });

  it('does not accept changed sources even when no output evidence refs are supplied', async () => {
    const snapshot = await captureAiContext(root, [path.join('src', 'file.ts')], 1000);
    await fs.writeFile(path.join(root, 'src', 'file.ts'), 'changed');
    await expect(validateAiReferences(snapshot, [], [])).rejects.toThrow('stale_context');
  });

  it('rejects directories, duplicate sources and oversized content', async () => {
    await expect(captureAiContext(root, ['src'], 1000)).rejects.toThrow('context_limit_or_nonfile');
    const ref = path.join('src', 'file.ts');
    await expect(captureAiContext(root, [ref, ref], 1000)).rejects.toThrow('duplicate_context_reference');
    await expect(captureAiContext(root, [ref], 2)).rejects.toThrow('context_limit_exceeded');
  });

  it('rechecks a link that changes to point outside the workspace', async () => {
    const link = path.join(root, 'alias');
    await fs.symlink(path.join(root, 'src'), link, process.platform === 'win32' ? 'junction' : 'dir');
    const snapshot = await captureAiContext(root, [path.join('alias', 'file.ts')], 1000);
    await fs.unlink(link);
    await fs.symlink(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
    await expect(validateAiReferences(snapshot, [], [])).rejects.toThrow('symlink_outside_workspace');
  });
});
