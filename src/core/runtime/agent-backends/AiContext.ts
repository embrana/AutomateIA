import path from 'node:path';
import { promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import { AiContextLimitError, readAiContextFile } from './AiContextFile.js';
export { AiContextLimitError } from './AiContextFile.js';
import type { AiEvidenceReference, AiProposedTarget } from './ai-contracts.js';

export interface AiContextSnapshot {
  id: string;
  root: string;
  entries: Array<AiEvidenceReference & { content: string; size_bytes: number }>;
}

export function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

function within(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

/** Resolve the nearest existing ancestor, including symlinks, before any read. */
export async function resolveAiPath(root: string, ref: string): Promise<string> {
  if (!ref || ref.includes('\0') || path.isAbsolute(ref) || path.win32.isAbsolute(ref)) {
    throw new Error('invalid_relative_path');
  }
  // Portable wire references use "/" on every platform; native Windows paths are accepted on Windows.
  if (process.platform !== 'win32' && ref.includes('\\')) throw new Error('foreign_path_separator');
  const realRoot = await fs.realpath(root);
  const candidate = path.resolve(realRoot, ref);
  if (!within(realRoot, candidate) || candidate === realRoot) throw new Error('path_outside_workspace');
  let ancestor = candidate;
  for (;;) {
    try {
      await fs.lstat(ancestor);
      // A dangling symlink fails here; do not mistake it for a missing ancestor.
      const realAncestor = await fs.realpath(ancestor);
      if (!within(realRoot, realAncestor)) throw new Error('symlink_outside_workspace');
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      // lstat distinguishes a broken link from a path that can safely be created.
      try {
        const entry = await fs.lstat(ancestor);
        if (entry.isSymbolicLink()) throw new Error('dangling_symlink');
      } catch (statError) {
        if ((statError as NodeJS.ErrnoException).code !== 'ENOENT') throw statError;
      }
      const parent = path.dirname(ancestor);
      if (parent === ancestor || !within(realRoot, parent)) throw new Error('missing_workspace');
      ancestor = parent;
    }
  }
}

function wirePath(root: string, filename: string): string {
  return path.relative(root, filename).split(path.sep).join('/');
}

export async function captureAiContext(
  workspaceRoot: string, refs: string[], maxBytes: number, checkCancelled = () => {}
): Promise<AiContextSnapshot> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error('invalid_context_limit');
  const root = await fs.realpath(workspaceRoot);
  const entries: AiContextSnapshot['entries'] = [];
  const seen = new Set<string>();
  let bytes = 0;
  for (const ref of refs) {
    const filename = await resolveAiPath(root, ref);
    const real = await fs.realpath(filename);
    if (seen.has(real)) throw new Error('duplicate_context_reference');
    seen.add(real);
    const buffer = await readAiContextFile(root, filename, maxBytes - bytes, undefined, checkCancelled);
    bytes += buffer.length;
    if (bytes > maxBytes) throw new AiContextLimitError();
    entries.push({
      path: wirePath(root, filename), sha256: sha256(buffer),
      content: buffer.toString('utf8'), size_bytes: buffer.length,
    });
  }
  entries.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const id = sha256(JSON.stringify(entries.map(({ path: ref, sha256: hash, size_bytes }) => ({ path: ref, sha256: hash, size_bytes }))));
  return { root, id, entries };
}

export async function assertAiContextCurrent(snapshot: AiContextSnapshot, checkCancelled = () => {}): Promise<void> {
  for (const entry of snapshot.entries) {
    const filename = await resolveAiPath(snapshot.root, entry.path);
    if (sha256(await readAiContextFile(snapshot.root, filename, entry.size_bytes, entry.size_bytes, checkCancelled)) !== entry.sha256) throw new Error('stale_context');
  }
}

export async function validateAiReferences(
  snapshot: AiContextSnapshot, evidence: AiEvidenceReference[], targets: AiProposedTarget[]
): Promise<void> {
  await assertAiContextCurrent(snapshot);
  for (const ref of evidence) {
    const filename = await resolveAiPath(snapshot.root, ref.path);
    const normalized = wirePath(snapshot.root, filename);
    if (!snapshot.entries.some(entry => entry.path === normalized && entry.sha256 === ref.sha256)) {
      throw new Error('unverified_evidence');
    }
  }
  const seen = new Set<string>();
  for (const target of targets) {
    if (typeof target.justification !== 'string' || !target.justification.trim()) throw new Error('target_justification_required');
    if (!['create', 'modify', 'delete'].includes(target.operation)) throw new Error('invalid_target_operation');
    const filename = await resolveAiPath(snapshot.root, target.path);
    const identity = process.platform === 'win32' ? filename.toLowerCase() : filename;
    if (seen.has(identity)) throw new Error('duplicate_target');
    seen.add(identity);
    let exists = false;
    try {
      const stat = await fs.lstat(filename);
      if (!stat.isFile()) throw new Error('target_not_regular_file');
      exists = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if ((target.operation === 'create') === exists) throw new Error('target_operation_conflict');
  }
}
