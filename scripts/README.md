# OpenSpec Scripts

Utility scripts for OpenSpec maintenance and development.

## update-flake.sh

Updates `flake.nix` pnpm dependency hash automatically.

**When to use**: After updating dependencies (`pnpm install`, `pnpm update`).

**Usage**:
```bash
./scripts/update-flake.sh
```

**What it does**:
1. Reads version from `package.json` (dynamically used by `flake.nix`)
2. Automatically determines the correct pnpm dependency hash
3. Updates the hash in `flake.nix`
4. Verifies the build succeeds

**Example workflow**:
```bash
# After dependency updates
pnpm install
./scripts/update-flake.sh
git add flake.nix
git commit -m "chore: update flake.nix dependency hash"
```

## postinstall.js

Post-installation script that runs after package installation.

## pack-version-check.mjs

Validates package version consistency before publishing.

## codex-implementation-runner.mjs

Runs Codex CLI as a local `ImplementationAgent` backend and converts the final answer into structured `workspace_actions`.

## codex-review-runner.mjs

Runs Codex CLI as a local `CriticAgent` backend in read-only review mode and converts the final answer into structured review JSON.

## gemini-review-runner.mjs

Runs Gemini CLI in headless JSON mode as a local `CriticAgent` backend and converts the final answer into structured review JSON.

## configure-codex-backend.mjs

Writes the global OpenSpec config entry that routes `ImplementationAgent` to the local Codex CLI runner.

## demo-jira-happy-path.mjs

Runs an automated mock Jira happy path end to end:

- issue import
- session creation
- change generation
- validation
- archive
- simulated Jira worklog/comment writes

Use it when you want a fully automated sanity check.

## demo-jira-manual-workflow.mjs

Starts a long-running mock Jira sandbox for manual workflow testing.

Use it when you want to drive the workflow yourself from the terminal, including:

- Jira ticket ingestion
- session creation
- OPSX-guided discovery
- root-spec generation and review
- planning
- implementation
- validation
- archive with simulated Jira writes

Recommended entrypoint:

```bash
npm run demo:jira:manual
```

## demo-jira-codex-ide.mjs

Starts a mock Jira sandbox specifically for running the workflow from the OpenSpec repo root inside Codex IDE.

Use it when:

- you want `osj purpose --jira ... --import-ticket` to create the session in the same workspace used by Codex
- you want `/opsx-explore` and `/opsx-propose` slash commands to attach to that same active session
- you want archive to simulate Jira writes while keeping the developer experience close to daily usage

Recommended entrypoint:

```bash
npm run demo:jira:ide
```
