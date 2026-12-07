import path from 'node:path';
import { promises as fs, readdirSync, realpathSync } from 'node:fs';
import { captureAiContext, resolveAiPath } from '../agent-backends/AiContext.js';
import { assertPlanningInputsCurrent } from './PlanningInputGuard.js';

/** ValidationRunner reads specs/<capability>/spec.md, including the directory membership. */
export async function captureConsumerValidationInputs(root: string, change: string, signal: AbortSignal) {
  const ref = `openspec/changes/${change}/specs`;
  const directory = await resolveAiPath(root, ref);
  const scan = () => {
    try {
      const relative = path.relative(root, realpathSync(directory));
      if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new Error('symlink_outside_workspace');
      const entries = readdirSync(directory, { withFileTypes: true });
      if (entries.length > 256) throw new Error('consumer_execution_spec_limit');
      return entries.map(entry => ({ name: entry.name, directory: entry.isDirectory() })).sort((a, b) => a.name.localeCompare(b.name));
    } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
  };
  const listing = scan(); const refs: string[] = []; const missing: string[] = listing === null ? [ref] : [];
  for (const entry of listing ?? []) {
    if (!entry.directory) continue;
    const file = `${ref}/${entry.name}/spec.md`;
    const filename = await resolveAiPath(root, file);
    try { await fs.lstat(filename); refs.push(file); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') missing.push(file); else throw error; }
  }
  const snapshot = await captureAiContext(root, refs, 4 * 1024 * 1024, () => {
    if (signal.aborted) throw new Error('consumer_execution_cancelled_or_expired');
  });
  const guard = () => {
    if (JSON.stringify(scan()) !== JSON.stringify(listing)) throw new Error('consumer_execution_specs_changed');
    assertPlanningInputsCurrent([snapshot], missing, signal);
  };
  guard();
  const specs = snapshot.entries.map(entry => ({ name: path.posix.basename(path.posix.dirname(entry.path)), content: entry.content }));
  return { snapshot, refs, specs, guard };
}
