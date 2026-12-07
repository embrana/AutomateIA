import path from 'node:path';
import { constants, lstatSync, realpathSync, openSync, fstatSync, readSync, closeSync } from 'node:fs';
import { sha256, type AiContextSnapshot } from '../agent-backends/AiContext.js';

const MAX_SNAPSHOT_BYTES = 4 * 1024 * 1024;
const inside = (root: string, filename: string) => {
  const relative = path.relative(root, filename);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};

/** Resolve even absent paths through their nearest existing ancestor; never follow a dangling link. */
function checkedPath(root: string, ref: string): string {
  if (!ref || ref.includes('\0') || path.isAbsolute(ref) || path.win32.isAbsolute(ref) ||
      (process.platform !== 'win32' && ref.includes('\\'))) throw new Error('invalid_relative_path');
  const filename = path.resolve(root, ref);
  if (filename === root || !inside(root, filename)) throw new Error('path_outside_workspace');
  let ancestor = filename;
  for (;;) {
    try { lstatSync(ancestor); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      ancestor = path.dirname(ancestor);
      continue;
    }
    // realpath errors on dangling links must propagate, rather than becoming an absence.
    if (!inside(root, realpathSync(ancestor))) throw new Error('symlink_outside_workspace');
    return filename;
  }
}

/** Final bounded check without yielding. Does not lock out filesystem changes by other processes. */
export function assertPlanningInputsCurrent(
  snapshots: readonly AiContextSnapshot[], missing: readonly string[], signal?: AbortSignal,
): void {
  const cancelled = () => { if (signal?.aborted) throw new Error('planning_progress_cancelled'); };
  cancelled();
  const root = snapshots[0]?.root;
  if (!root || realpathSync(root) !== root || snapshots.some(snapshot => snapshot.root !== root)) {
    throw new Error('planning_progress_active_scope_mismatch');
  }
  for (const snapshot of snapshots) {
    let bytes = 0;
    for (const entry of snapshot.entries) {
      cancelled();
      bytes += entry.size_bytes;
      if (!Number.isSafeInteger(entry.size_bytes) || entry.size_bytes < 0 || bytes > MAX_SNAPSHOT_BYTES) {
        throw new Error('context_limit_exceeded');
      }
      const filename = checkedPath(root, entry.path);
      const real = realpathSync(filename);
      if (!inside(root, real)) throw new Error('symlink_outside_workspace');
      const before = lstatSync(real);
      if (!before.isFile()) throw new Error('context_limit_or_nonfile');
      const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NONBLOCK | constants.O_NOFOLLOW);
      const fd = openSync(real, flags);
      try {
        const stat = fstatSync(fd);
        if (!stat.isFile()) throw new Error('context_limit_or_nonfile');
        if (stat.size !== entry.size_bytes || stat.dev !== before.dev || stat.ino !== before.ino) throw new Error('stale_context');
        const currentPathStat = () => {
          // Re-resolve the original reference too: a directory link may have been retargeted.
          if (realpathSync(checkedPath(root, entry.path)) !== real) throw new Error('stale_context');
          const current = lstatSync(real);
          if (!current.isFile() || current.dev !== stat.dev || current.ino !== stat.ino) throw new Error('stale_context');
          return current;
        };
        currentPathStat();
        // One extra byte detects growth without an unbounded read/allocation.
        const buffer = Buffer.alloc(entry.size_bytes + 1);
        let count = 0;
        while (count < buffer.length) {
          const read = readSync(fd, buffer, count, buffer.length - count, null);
          if (!read) break;
          count += read;
        }
        const after = fstatSync(fd);
        const current = currentPathStat();
        if (!after.isFile() || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs ||
            current.size !== after.size || current.mtimeMs !== after.mtimeMs || current.ctimeMs !== after.ctimeMs ||
            count !== entry.size_bytes || sha256(buffer.subarray(0, count)) !== entry.sha256) throw new Error('stale_context');
      } finally { closeSync(fd); }
    }
  }
  for (const ref of missing) {
    const filename = checkedPath(root, ref);
    try { lstatSync(filename); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error; }
    throw new Error('planning_consumer_reports_changed');
  }
  cancelled();
}
