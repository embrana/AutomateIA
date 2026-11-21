# Manual Jira + OPSX Workflow Test

## Purpose

This test is designed to exercise the full agentic workflow manually, using:

- mock Jira ticket ingestion
- real OpenSpec session creation
- OPSX-guided discovery
- root-spec generation and review
- planning
- implementation
- validation
- delivery
- archive with simulated Jira worklog/comment writes

The goal is not only to prove that commands work, but to observe how the runtime behaves while the workflow advances.

> [!IMPORTANT]
> If you want to use Codex IDE slash commands such as `/opsx-explore` or `/opsx-propose`, the Jira-backed session must be created in the same workspace root that Codex is using. Do not create the session in a nested sandbox folder and then expect the IDE to attach to it.

## Recommended Feature For This Test

Suggested feature to implement:

```text
osj runtime artifacts
```

Suggested user story:

```text
Como developer quiero un comando `osj runtime artifacts`
para inspeccionar que artifacts genero el runtime del ticket o change activo
y poder monitorear el flujo agentico sin navegar manualmente el filesystem.
```

## Why This Is A Good Test Ticket

This feature is a strong test candidate because it is:

- real and useful for the current product
- small enough to reach implementation in one manual workflow
- strongly connected to runtime monitoring, which is the area we want to observe
- rich enough for the root-spec loop to inspect repository evidence
- good for validating Jira import, OPSX discovery, planning, implementation, and archive

It also forces the system to reason about:

- runtime artifact locations
- active ticket vs active change context
- CLI output shape
- JSON stability
- cross-platform path handling

## Mock Ticket Fixture

Fixture file:

- `scripts/fixtures/mock-jira/PROJ-201-runtime-artifacts.issue.json`

Ticket key:

- `PROJ-201`

Ticket summary:

- `Agregar comando runtime artifacts para monitorear artifacts del flujo agentico`

The fixture is intentionally not a complete SDD spec. It includes:

- a clear business goal
- acceptance intent
- initial constraints
- a few intentional TBDs

That is useful because it lets the root-spec discovery loop do real work instead of only reformatting a perfect ticket.

## Test Strategy

This is a manual end-to-end workflow test with controlled external simulation.

### What Is Real

- local repository
- `osj` CLI
- runtime state under `.openspec/runtime/`
- OPSX tracking
- change artifact creation
- planning and implementation loop
- archive logic

### What Is Simulated

- Jira issue retrieval
- Jira worklog creation
- Jira comment creation

### What The Test Should Prove

1. a mock Jira ticket can be ingested by `osj purpose --jira ... --import-ticket`
2. an active session can be created and monitored
3. OPSX discovery can be tracked against the active session
4. the root-spec loop can run from imported Jira context
5. the system can produce a usable change and plan
6. the workflow can advance manually into implementation
7. archive can simulate successful Jira worklog/comment writes
8. the resulting runtime evidence is inspectable throughout the flow

## Recommended Modes

There are two ways to run this test.

### Mode A — Codex IDE mode

Use this when you want the workflow to feel like normal daily development inside Codex.

Characteristics:

- terminal commands run from the OpenSpec repo root
- the active `osj` session also lives in the repo root
- Codex slash commands can attach to the same session
- mock Jira is external, but the workspace is the real repo

Recommended entrypoint:

```bash
npm run demo:jira:ide
```

### Mode B — isolated terminal sandbox mode

Use this when you want a more disposable filesystem sandbox and do not care about using Codex slash commands in the same workspace.

Characteristics:

- the session lives under `demo-output/jira-manual-workflow/product-repo`
- good for pure terminal/manual testing
- not ideal for Codex IDE slash commands because the IDE workspace is different

Recommended entrypoint:

```bash
npm run demo:jira:manual
```

## Why A First Attempt Can Fail

These two issues are easy to hit:

1. `/opsx-explore` is a Codex slash command, not a shell command.
   Running this in `zsh`:

```bash
/opsx-explore: revisa el ticket importado PROJ-201 y detecta vacios o TBDs funcionales
```

will fail because the shell interprets it as a path, not as a Codex workflow command.

2. Codex IDE only sees the session that exists in its current workspace.
   If you create a Jira-backed session in:

```text
demo-output/jira-manual-workflow/product-repo
```

but your Codex thread is rooted at:

```text
/Users/pm-ebrana/Documents/Replace/OpenSpec
```

then `/opsx-explore` will inspect the repo-root session, not the sandbox session.

## Preflight

Build the CLI first:

```bash
pnpm build
```

If you want Codex IDE compatibility, start the IDE-focused sandbox in a dedicated terminal:

```bash
npm run demo:jira:ide
```

If you want the isolated terminal sandbox instead:

```bash
npm run demo:jira:manual
```

The IDE-focused script will:

- start a mock Jira server
- keep the working repo as the OpenSpec repo root
- print the exact commands to run from that same workspace
- persist captured worklogs and comments when you stop it with `Ctrl+C`

The isolated sandbox script will:

- start a mock Jira server
- create a temporary product workspace under `demo-output/jira-manual-workflow/product-repo`
- create a temporary config home under `demo-output/jira-manual-workflow/config-home`
- print the exact commands to run in the manual test terminal
- persist captured worklogs and comments when you stop it with `Ctrl+C`

## Manual Workflow

### Recommended Flow For Codex IDE

This is the recommended path if you want terminal commands and Codex slash commands to cooperate.

### 0. Ensure There Is No Other Active Session In The Repo Root

Before starting `PROJ-201`, inspect:

```bash
osj runtime status
osj timer report
```

If another Jira-backed session is still active in the repo root, close it first with the appropriate command, for example:

```bash
osj archive <change> --yes
```

or, if it is only a timer session you want to discard:

```bash
osj timer cancel
```

### 1. Start The Mock Jira Server For IDE Mode

In a dedicated terminal:

```bash
npm run demo:jira:ide
```

This will print a real URL such as:

```text
http://127.0.0.1:59574
```

Important:

- replace `<MOCK_JIRA_URL>` with the real printed URL
- do not type the angle brackets literally in the shell

### 2. Configure The Repo-Root Workspace

In the OpenSpec repo root:

```bash
osj config set jira.base_url <MOCK_JIRA_URL>
osj config set jira.email demo@example.com
osj config set jira.api_token demo-token
osj config set worklog.rounding minute
osj config set worklog.min_seconds 60
```

Optional but recommended if you do not want the generated test change tracked by git:

```bash
printf '\n# Local Codex IDE Jira+OPSX workflow test\nopenspec/changes/runtime-artifacts-monitoring/\n' >> .git/info/exclude
```

Checkpoint:

- `osj tickets` should list `PROJ-201`

### 3. Ingest The Ticket In The Same Workspace Used By Codex

```bash
osj purpose --jira PROJ-201 --import-ticket
```

Checkpoint:

- `.openspec/runtime/tickets/PROJ-201/` now exists in the repo root
- `osj runtime status` shows `PROJ-201` as the active runtime ticket
- `osj ticket show --json` shows the imported fixture content

### 4. Start OPSX Tracking From Terminal

```bash
osj opsx track explore
osj opsx track propose discovery
```

Checkpoint:

- `osj timer report` should show `human_agent_interaction / spec`

### 5. Continue Discovery In Codex IDE

Now switch to Codex chat and use slash commands there, not in the shell.

Good examples:

```text
/opsx-explore revisa el ticket importado PROJ-201 y detecta vacios o TBDs funcionales
/opsx-explore inspecciona el repo y dime que constraints tecnicos relevantes ves para implementar osj runtime artifacts
/opsx-propose propone la mejor version de la spec raiz para PROJ-201 preservando los TBDs que no deban inventarse
```

Because the active session now lives in the same repo root workspace, these slash commands can attach to the correct runtime context.

### 6. Create The Change Through The Root-Spec Flow

Back in the terminal:

```bash
osj opsx create-change runtime-artifacts-monitoring
```

Expected behavior:

- persists `discovery/change-name-hint.json`
- orchestrates until `spec`
- creates discovery artifacts and change artifacts in the real repo workspace

From here, continue with the same planning, implementation, validation, and archive checkpoints described below.

## Alternate Manual Workflow For Isolated Terminal Sandbox

Run the following in a second terminal, using the paths printed by the sandbox script.

### 1. Configure The Sandbox Workspace

```bash
cd demo-output/jira-manual-workflow/product-repo
export XDG_CONFIG_HOME=../config-home
export OPENSPEC_TELEMETRY=0
export OPENSPEC_TELEMETRY_DISABLED=1

osj config set jira.base_url <MOCK_JIRA_URL>
osj config set jira.email demo@example.com
osj config set jira.api_token demo-token
osj config set worklog.rounding minute
osj config set worklog.min_seconds 60
```

Checkpoint:

- `osj tickets` should list `PROJ-201`

### 2. Ingest The Ticket And Create The Session

```bash
osj purpose --jira PROJ-201 --import-ticket
```

Checkpoint:

- `.openspec/session.json` exists
- `.openspec/runtime/tickets/PROJ-201/` exists
- `osj runtime status` shows an active session
- `osj ticket show --json` shows imported ticket content

Monitoring commands:

```bash
osj runtime status
osj runtime explain
osj timer report
```

### 3. Start OPSX Discovery

```bash
osj opsx track explore
osj opsx track propose discovery
```

Checkpoint:

- timer block changes should be reflected in `osj timer report`
- runtime should still be tied to `PROJ-201`

Suggested conversational prompts during discovery:

- `/opsx-explore: revisa el ticket importado PROJ-201 y detecta vacios o TBDs funcionales`
- `/opsx-explore: inspecciona el repo y dime que constraints tecnicos relevantes ves para implementar un comando runtime artifacts`
- `/opsx-propose: propone la mejor version de la spec raiz para PROJ-201 preservando los TBDs que no deban inventarse`

### 4. Create The Change Through The Root-Spec Flow

```bash
osj opsx create-change runtime-artifacts-monitoring
```

What this should do:

- persist `discovery/change-name-hint.json`
- run:
  - `context`
  - `project-evidence`
  - `root-spec`
  - `root-spec-review`
  - `spec`

Checkpoint:

- `osj runtime explain` should point to the next governed step
- discovery artifacts should exist:
  - `.openspec/runtime/tickets/PROJ-201/discovery/project-evidence.json`
  - `.openspec/runtime/tickets/PROJ-201/discovery/root-spec.md`
  - `.openspec/runtime/tickets/PROJ-201/discovery/root-spec-review.json`
- change artifacts should exist:
  - `openspec/changes/runtime-artifacts-monitoring/root-spec.md`
  - `openspec/changes/runtime-artifacts-monitoring/proposal.md`
  - `openspec/changes/runtime-artifacts-monitoring/tasks.md`

Monitoring commands:

```bash
osj runtime status
osj runtime explain
osj approval show
```

### 5. Advance To Planning

```bash
osj orchestrate --until planning
```

Checkpoint:

- planning artifacts exist
- if an approval is opened, `osj approval show` explains why

If blocked:

```bash
osj approval show
osj approval accept <approval-id> --reason "manual test approval"
```

### 6. Manual Implementation Phase

From here, continue manually with:

```bash
osj orchestrate --until implementation
```

Expected outcome:

- runtime enters implementation or opens an implementation approval if policy requires it
- implementation artifacts appear under:
  - `implementation/change-report.json`
  - `implementation/change-report.md`

Suggested implementation scope for the feature:

- add a command `osj runtime artifacts`
- default to the active session/ticket
- include grouped artifact references by stage
- include human output plus `--json`

### 7. Review, Validation, And Delivery

Continue manually:

```bash
osj orchestrate --until critic
osj orchestrate --until validation
osj orchestrate --until delivery
```

Checkpoint:

- critic report exists
- validation result exists
- delivery artifacts exist
- `osj runtime explain` explains whether archive is ready or blocked

### 8. Simulate Archive And Jira Writes

First preview:

```bash
osj archive runtime-artifacts-monitoring --dry-run --comment "Manual runtime workflow test"
```

Then execute:

```bash
osj archive runtime-artifacts-monitoring --yes --comment "Manual runtime workflow test"
```

Checkpoint:

- active session should close or move to the appropriate synced state
- the mock Jira sandbox should receive:
  - at least one worklog
  - one archive comment or summary comment

## What To Monitor During The Test

Use these commands repeatedly:

```bash
osj runtime status
osj runtime explain
osj approval show
osj timer report
```

Also inspect on disk:

```bash
find .openspec/runtime/tickets/PROJ-201 -maxdepth 4 -type f | sort
find openspec/changes/runtime-artifacts-monitoring -maxdepth 3 -type f | sort
```

If you want to inspect the simulated Jira side while the sandbox is still running:

```bash
curl -sS <MOCK_JIRA_URL>/_sandbox/issues
curl -sS <MOCK_JIRA_URL>/_sandbox/worklogs
curl -sS <MOCK_JIRA_URL>/_sandbox/comments
```

## Exit Criteria

The test is successful if all of the following happen:

1. `PROJ-201` is discoverable through `osj tickets`
2. `osj purpose --jira PROJ-201 --import-ticket` creates a live session
3. OPSX tracking modifies session evidence without breaking runtime state
4. `osj opsx create-change runtime-artifacts-monitoring` produces discovery artifacts and change artifacts
5. planning completes or opens a rational approval
6. implementation can start or open a rational approval
7. archive preview works
8. archive real write creates mock Jira worklogs/comments
9. the generated runtime artifacts are easy to inspect throughout the workflow

## Recommendation

Start with `PROJ-201` and the `osj runtime artifacts` feature before trying a more product-heavy ticket.

It is the best balance between:

- realistic repository-driven discovery
- runtime observability
- bounded implementation scope
- archive verification
