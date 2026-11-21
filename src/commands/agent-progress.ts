import type { Command } from 'commander';
import { PlanProgressStore } from '../core/runtime/planning/PlanProgressStore.js';

export function registerAgentProgressCommands(agent: Command, workspaceRoot: () => string = () => process.cwd()): void {
  const group = agent.command('progress').description('Inspect recorded plan progress; history never authorizes execution or archive');
  const run = async (operation: (store: PlanProgressStore) => Promise<unknown>) => {
    try { console.log(JSON.stringify(await operation(new PlanProgressStore(workspaceRoot())), null, 2)); }
    catch { console.error('progress_inspection_failed'); process.exitCode = 1; }
  };
  group.command('list <ticket> <change>').description('List historical progress records in the current workspace')
    .action((ticket: string, change: string) => run(store => store.list(ticket, change)));
  group.command('show <ticket> <change> <id>').description('Show recorded statuses with current trust explicitly unverified')
    .action((ticket: string, change: string, id: string) => run(store => store.show(ticket, change, id)));
}
