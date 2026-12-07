import path from 'node:path';
import { constants, promises as fs } from 'node:fs';

export class AiContextLimitError extends Error {
  constructor() { super('context_limit_exceeded'); }
}

const within = (root: string, candidate: string) => {
  const relative = path.relative(root, candidate);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};

/** Bounded regular-file read. Rechecks the opened object; does not lock the filesystem. */
export async function readAiContextFile(
  root: string, filename: string, maxBytes: number, expectedSize?: number, checkCancelled = () => {},
): Promise<Buffer> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new AiContextLimitError();
  const sizeError = () => expectedSize === undefined ? new AiContextLimitError() : new Error('stale_context');
  checkCancelled();
  const real = await fs.realpath(filename);
  if (!within(root, real)) throw new Error('symlink_outside_workspace');
  const before = await fs.lstat(real);
  if (!before.isFile()) throw new Error('context_limit_or_nonfile');
  if (before.size > maxBytes || (expectedSize !== undefined && before.size !== expectedSize)) throw sizeError();
  checkCancelled();
  const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NONBLOCK | constants.O_NOFOLLOW);
  const handle = await fs.open(real, flags);
  try {
    checkCancelled();
    const opened = await handle.stat();
    if (!opened.isFile()) throw new Error('context_limit_or_nonfile');
    if (opened.dev !== before.dev || opened.ino !== before.ino) throw new Error('stale_context');
    if (opened.size > maxBytes || (expectedSize !== undefined && opened.size !== expectedSize)) throw sizeError();
    // Re-resolve both paths after open, before consuming any bytes from the descriptor.
    if (!within(root, await fs.realpath(filename)) || !within(root, await fs.realpath(real))) {
      throw new Error('symlink_outside_workspace');
    }
    const current = await fs.stat(filename);
    if (current.dev !== opened.dev || current.ino !== opened.ino) throw new Error('stale_context');
    const chunks: Buffer[] = [];
    let total = 0;
    for (;;) {
      checkCancelled();
      // At most one byte beyond the remaining budget, even if the file grows after stat.
      const chunk = Buffer.alloc(Math.min(64 * 1024, maxBytes - total + 1));
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      checkCancelled();
      total += bytesRead;
      if (total > maxBytes) throw sizeError();
      if (!bytesRead) break;
      chunks.push(chunk.subarray(0, bytesRead));
    }
    const after = await handle.stat();
    if (total !== opened.size || after.size !== opened.size || after.mtimeMs !== opened.mtimeMs ||
        after.ctimeMs !== opened.ctimeMs) throw new Error('stale_context');
    if (!within(root, await fs.realpath(filename))) throw new Error('symlink_outside_workspace');
    const final = await fs.stat(filename);
    if (final.dev !== opened.dev || final.ino !== opened.ino) throw new Error('stale_context');
    checkCancelled();
    return Buffer.concat(chunks, total);
  } finally { await handle.close(); }
}
