import type { Command } from 'commander';
import { z } from 'zod';
import { AgentBackendRegistry } from '../core/runtime/agent-backends/BackendRegistry.js';
import { AgentAiExecutionSchema } from '../core/runtime/agent-backends/ai-contracts.js';
import { createAiPromotionIdentity } from '../core/runtime/agent-backends/AiPromotionIdentity.js';
import { AiPromotionStore } from '../core/runtime/agent-backends/AiPromotionStore.js';
import { AiPromotionVerifier } from '../core/runtime/agent-backends/AiPromotionVerifier.js';
import { AiPromotionDecisionSchema, AiPromotionCorpusSchema, AiPromotionProtocolSchema, AiPromotionEvaluationSchema, AiPromotionChecksSchema, AiPromotionError } from '../core/runtime/agent-backends/ai-promotion-contracts.js';
import { configuredAiSecrets } from '../core/runtime/agent-backends/sanitize-ai-diagnostic.js';

type Versions = { promptVersion: string; inputSchemaVersion: string; outputSchemaVersion: string };
function versionOptions(command: Command): Command {
  return command.requiredOption('--prompt-version <version>', 'Evaluated prompt version')
    .requiredOption('--input-schema-version <version>', 'Evaluated input contract version')
    .requiredOption('--output-schema-version <version>', 'Evaluated output contract version');
}
export function registerAgentPromotionCommands(agent: Command, workspaceRoot: () => string = () => process.cwd()): void {
  const group = agent.command('promotion').description('Inspect and register reviewed local AI promotions; never enables assisted');
  const run = (operation: (store: AiPromotionStore, registry: AgentBackendRegistry) => Promise<unknown>) => async () => {
    try {
      const registry = new AgentBackendRegistry();
      const store = new AiPromotionStore(workspaceRoot(), { secrets: configuredAiSecrets(registry.getRoutingSnapshot()) });
      console.log(JSON.stringify(await operation(store, registry), null, 2));
    } catch (error) {
      // Do not expose filesystem paths, raw validation inputs or provider credentials on failure.
      console.error(error instanceof AiPromotionError ? error.code : 'promotion_command_failed');
      process.exitCode = 1;
    }
  };
  function identity(registry: AgentBackendRegistry, versions: Versions) {
    const backend = registry.resolveForAgent('planning_agent');
    const routing = registry.getRoutingSnapshot();
    const execution = AgentAiExecutionSchema.parse(routing?.execution?.planning);
    if (!backend) throw new AiPromotionError('promotion_backend_unavailable');
    return createAiPromotionIdentity({ agent_name: 'planning_agent', backend, execution,
      prompt_version: versions.promptVersion, input_schema_version: versions.inputSchemaVersion,
      output_schema_version: versions.outputSchemaVersion });
  }
  group.command('schema <kind>').description('Print JSON schema for decision, corpus, protocol, evaluation or checks')
    .action((kind: string) => run(async () => {
      const schemas = { decision: AiPromotionDecisionSchema, corpus: AiPromotionCorpusSchema, protocol: AiPromotionProtocolSchema, evaluation: AiPromotionEvaluationSchema, checks: AiPromotionChecksSchema };
      if (!Object.hasOwn(schemas, kind)) throw new AiPromotionError('promotion_unknown_schema');
      return z.toJSONSchema(schemas[kind as keyof typeof schemas]);
    })());
  versionOptions(group.command('identity').description('Print the current configured Planning identity without invoking a model'))
    .action((options: Versions) => run(async (_store, registry) => identity(registry, options))());
  group.command('evidence <path>').description('Hash a sanitized JSON evidence file inside the workspace')
    .action((ref: string) => run(store => store.describeEvidence(ref))());
  group.command('register <path>').description('Register a reviewed decision JSON and verify its referenced evaluation; does not activate it')
    .action((ref: string) => run(async store => {
      const input: unknown = JSON.parse((await store.readBytes(ref)).toString('utf8'));
      const decision = await new AiPromotionVerifier(store).register(input);
      return { decision_id: decision.id, registered: true, activated: false };
    })());
  group.command('show <id>').description('Read a stored decision and its revocation marker')
    .action((id: string) => run(async store => ({ decision: await store.readDecision(id), revoked: await store.isRevoked(id) }))());
  versionOptions(group.command('verify <id>').description('Check a decision against current configuration and explicit contract versions'))
    .action((id: string, options: Versions) => run(async (store, registry) => {
      const result = await new AiPromotionVerifier(store).verify(id, identity(registry, options));
      if (!result.allowed) process.exitCode = 1;
      return { ...result, planning_assisted_ready: false };
    })());
  group.command('revoke <id>').description('Persist an immutable revocation; retain previous runs and decisions')
    .requiredOption('--actor <name>', 'Operator recording the revocation')
    .requiredOption('--reason <text>', 'Reason for revocation')
    .action((id: string, options: { actor: string; reason: string }) => run(async store => {
      await store.revoke(id, options.actor, options.reason);
      return { decision_id: id, revoked: true };
    })());
}
