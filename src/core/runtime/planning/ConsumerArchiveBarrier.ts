import path from 'node:path';
import { promises as fs, mkdirSync, realpathSync } from 'node:fs';
import { ArtifactManager } from '../artifacts/ArtifactManager.js';
import { RuntimeStore } from '../../../storage/fs/RuntimeStore.js';
import { resolveAiPath } from '../agent-backends/AiContext.js';
import { readAiContextFile } from '../agent-backends/AiContextFile.js';
import { assertPlanningInputsCurrent } from './PlanningInputGuard.js';

const reason = 'Archive is blocked: v2 consumer publication requires live verification and explicit closeout integration.';
const within = (root: string, filename: string) => {
  const relative = path.relative(root, filename);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};

/** Prepare a persistent change-wide barrier. Presence blocks, even after a failed commit or replan. */
export async function prepareConsumerArchiveBarrier(root: string, ticket: string, change: string): Promise<() => void> {
  const artifacts = new ArtifactManager(new RuntimeStore(), root);
  const filename = await resolveAiPath(root, artifacts.getConsumerArchiveBarrierRef(ticket, change));
  await fs.mkdir(path.dirname(filename), { recursive: true });
  return () => {
    if (!within(root, realpathSync(path.dirname(filename)))) throw new Error('symlink_outside_workspace');
    try { mkdirSync(filename, { mode: 0o700 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  };
}

/** Last non-yielding check before returning permission; inspection errors also block. */
export function consumerArchiveBarrierBlock(root: string, ticket: string, change: string): string | null {
  try {
    const physicalRoot = realpathSync(root);
    const artifacts = new ArtifactManager(new RuntimeStore(), physicalRoot);
    assertPlanningInputsCurrent([{ root: physicalRoot, id: 'archive-barrier', entries: [] }],
      [artifacts.getConsumerArchiveBarrierRef(ticket, change)]);
    return null;
  } catch { return reason; }
}

/** Conservative governance check, including v2 outputs published before the barrier existed. */
export async function consumerArchiveBlock(root: string, ticket: string, change: string): Promise<string | null> {
  try {
    root = await fs.realpath(root);
    const barrier = consumerArchiveBarrierBlock(root, ticket, change);
    if (barrier) return barrier;
    const artifacts = new ArtifactManager(new RuntimeStore(), root);
    let remaining = 4 * 1024 * 1024;
    for (const ref of [artifacts.getImplementationRef(ticket, change), artifacts.getCriticRef(ticket, change),
      artifacts.getValidationRef(ticket, change), artifacts.getDeliveryClosureRef(ticket, change)]) {
      const filename = await resolveAiPath(root, ref);
      try { await fs.lstat(filename); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error; }
      const bytes = await readAiContextFile(root, filename, remaining);
      remaining -= bytes.length;
      const report = JSON.parse(bytes.toString('utf8'));
      if (!report || typeof report !== 'object' || Array.isArray(report)) throw new Error('invalid_report');
      if (report.plan_verification !== undefined || report.report_provenance !== undefined) return reason;
    }
    return consumerArchiveBarrierBlock(root, ticket, change);
  } catch { return 'Archive is blocked: consumer publication state could not be verified.'; }
}
