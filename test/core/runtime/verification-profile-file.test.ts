import nodeFs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { captureVerificationProfileFile, VerificationProfileSourceSchema } from '../../../src/core/runtime/planning/VerificationProfileFile.js';
import { sha256 } from '../../../src/core/runtime/agent-backends/AiContext.js';
import * as ContextFile from '../../../src/core/runtime/agent-backends/AiContextFile.js';

const profile = { schema_version: '1', profile_id: 'project-reviewed', plan_id: 'plan', plan_revision: 'a'.repeat(64),
  plan_sha256: 'b'.repeat(64), bindings: [{ phase: 'validation', step_id: 'step', check_id: 'test', kind: 'test',
    tool_id: 'unit', producer: 'host', command_or_check_id: 'unit', input_refs: ['source.ts'] }] };
describe('Pinned project verification profiles', () => {
  let root: string;
  const ref = 'profiles/revisión.json';
  const content = JSON.stringify(profile, null, 2) + '\n';
  const pin = () => ({ ref, sha256: sha256(content) });
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'profile ñ ')));
    await fs.mkdir(path.join(root, 'profiles')); await fs.writeFile(path.join(root, ref), content);
  });
  afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); });
  it('captures the exact reviewed bytes and physical workspace without invoking tools', async () => {
    const result = await captureVerificationProfileFile(root, pin());
    expect(result.profile).toEqual(profile);
    expect(result.binding).toEqual({ ...pin(), profile_id: profile.profile_id });
    expect(result.snapshot.root).toBe(root); expect(result.snapshot.entries[0].content).toBe(content);
  });
  it.each(['../profile.json', '/profile.json', 'C:/profile.json', './profiles/p.json', 'profiles\\p.json', ' profiles/p.json'])('rejects noncanonical reference %s', async ref => {
    await expect(captureVerificationProfileFile(root, { ...pin(), ref })).rejects.toThrow();
  });
  it('rejects a hash mismatch including a whitespace-only edit', async () => {
    await fs.appendFile(path.join(root, ref), ' ');
    await expect(captureVerificationProfileFile(root, pin())).rejects.toThrow('verification_profile_digest_mismatch');
  });
  it.each(['missing', 'directory', 'oversized'])('rejects a %s profile', async mode => {
    await fs.rm(path.join(root, ref));
    if (mode === 'directory') await fs.mkdir(path.join(root, ref));
    if (mode === 'oversized') await fs.writeFile(path.join(root, ref), 'x'.repeat(4 * 1024 * 1024 + 1));
    await expect(captureVerificationProfileFile(root, pin())).rejects.toThrow();
  });
  it.each(['invalid-json', 'invalid-profile', 'ambiguous-source'])('rejects %s even without executing checks', async mode => {
    if (mode === 'ambiguous-source') {
      expect(VerificationProfileSourceSchema.safeParse({ ...profile, ...pin() }).success).toBe(false); return;
    }
    const bytes = mode === 'invalid-json' ? '{' : JSON.stringify({ ...profile, bindings: [] });
    await fs.writeFile(path.join(root, ref), bytes);
    await expect(captureVerificationProfileFile(root, { ref, sha256: sha256(bytes) })).rejects.toThrow();
  });
  it('rejects an external directory link before reading a pinned profile', async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'profile-outside-'));
    try {
      await fs.writeFile(path.join(outside, 'review.json'), content);
      await fs.symlink(outside, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
      await expect(captureVerificationProfileFile(root, { ...pin(), ref: 'linked/review.json' })).rejects.toThrow('symlink_outside_workspace');
    } finally { await fs.rm(outside, { recursive: true, force: true }); }
  });
  it.each(['cancel', 'edit'])('rejects %s immediately after reading the profile', async fault => {
    const original = ContextFile.readAiContextFile; const controller = new AbortController();
    vi.spyOn(ContextFile, 'readAiContextFile').mockImplementation(async (...args) => {
      const bytes = await original(...args);
      if (fault === 'cancel') controller.abort(); else await fs.appendFile(path.join(root, ref), ' ');
      return bytes;
    });
    await expect(captureVerificationProfileFile(root, pin(), controller.signal)).rejects.toThrow(
      fault === 'cancel' ? 'planning_progress_cancelled' : 'stale_context');
  });
  it.each(['replace', 'rewrite', 'retarget'] as const)('rejects a profile %s during the final synchronous read', async mode => {
    const filename = path.join(root, ref), replacement = path.join(root, 'replacement.json');
    await fs.writeFile(replacement, content + ' ');
    const changed = content.replace('project-reviewed', 'project-replaced');
    expect(Buffer.byteLength(changed)).toBe(Buffer.byteLength(content));
    let selected = pin();
    if (mode === 'retarget') {
      await fs.mkdir(path.join(root, 'other')); await fs.writeFile(path.join(root, 'other', 'revisión.json'), content + ' ');
      await fs.symlink(path.join(root, 'profiles'), path.join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
      selected = { ...pin(), ref: 'link/revisión.json' };
    }
    const identity = nodeFs.statSync(filename), original = nodeFs.readSync; let mutated = false;
    const spy = vi.spyOn(nodeFs, 'readSync').mockImplementation((...args) => {
      const count = Reflect.apply(original, nodeFs, args) as number;
      const stat = nodeFs.fstatSync(args[0]);
      if (!mutated && count > 0 && stat.dev === identity.dev && stat.ino === identity.ino) {
        mutated = true;
        if (mode === 'replace') nodeFs.renameSync(replacement, filename);
        if (mode === 'rewrite') nodeFs.writeFileSync(filename, changed);
        if (mode === 'retarget') {
          nodeFs.unlinkSync(path.join(root, 'link'));
          nodeFs.symlinkSync(path.join(root, 'other'), path.join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
        }
      }
      return count;
    });
    syncBuiltinESMExports();
    try { await expect(captureVerificationProfileFile(root, selected)).rejects.toThrow('stale_context'); expect(mutated).toBe(true); }
    finally { spy.mockRestore(); syncBuiltinESMExports(); }
  });
  it('rejects an identical-byte inode replacement between lstat and open', async () => {
    const filename = path.join(root, ref), replacement = path.join(root, 'replacement.json');
    await fs.writeFile(replacement, content);
    const original = nodeFs.openSync; let replaced = false;
    const spy = vi.spyOn(nodeFs, 'openSync').mockImplementation((...args) => {
      if (!replaced && String(args[0]) === filename) { replaced = true; nodeFs.renameSync(replacement, filename); }
      return Reflect.apply(original, nodeFs, args) as number;
    });
    syncBuiltinESMExports();
    try { await expect(captureVerificationProfileFile(root, pin())).rejects.toThrow('stale_context'); expect(replaced).toBe(true); }
    finally { spy.mockRestore(); syncBuiltinESMExports(); }
  });
  it('accepts an unchanged internal directory link', async () => {
    await fs.symlink(path.join(root, 'profiles'), path.join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
    const result = await captureVerificationProfileFile(root, { ...pin(), ref: 'link/revisión.json' });
    expect(result.profile).toEqual(profile); expect(result.binding.ref).toBe('link/revisión.json');
  });
  it('captures the supplied pin before awaiting filesystem access', async () => {
    const value = pin(); const pending = captureVerificationProfileFile(root, value);
    value.sha256 = 'c'.repeat(64); value.ref = 'missing.json';
    expect((await pending).binding.ref).toBe(ref);
  });
});
