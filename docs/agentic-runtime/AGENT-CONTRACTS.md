# Agent Contracts

Mapa revisado del estado implementado (2026-11-17): [Mermaid, UML, BPMN y evidencia de coherencia](RUNTIME-FLOW-COHERENCE.md). Distingue las rutas legacy del piloto Planning opt-in.

See also: [ARCHITECTURE](./ARCHITECTURE.md), [STATE-MACHINES](./STATE-MACHINES.md), [AGENT-BACKENDS](./AGENT-BACKENDS.md), [AUTONOMY-POLICY](./AUTONOMY-POLICY.md), [CURRENT-IMPLEMENTATION](./CURRENT-IMPLEMENTATION.md)

## Purpose

Accuracy note (updated 2026-11-16): interface examples below are historical design contracts, not an exact mirror of current TypeScript. Use src/agents/base/Agent.ts and role-specific types for implemented interfaces; see CURRENT-IMPLEMENTATION.md for the ten-agent catalog. Shared AI contracts now validate a serializable request v1 and invocation/result v2, including mode/outcome/source invariants and explicit nullable outputs. AiAgentResult.ts provides discriminated new-route envelopes and the common compatibility adapter; the orchestrator validates them before persistence. Historical invocation v1 remains readable without inferring a mode. Planning's ExecutionPlan v2 is diagnostic in shadow while the default orchestrator flow supplies the legacy v1 baseline. Since 2026-12-01 the four downstream agents also accept explicit dual inputs; [current transitional contract](CONSUMER-PLAN-V2.md). Persistent promotion verification is implemented as of 2026-11-19 ([contracts and operation](AI-PROMOTIONS.md)); domain consumers in [the new design](../../openspec/changes/add-shared-ai-agent-capabilities/design.md) remain pending; see [implementation evidence](AI-PILOT-IMPLEMENTATION.md).

Each agent receives a common runtime envelope plus role-specific inputs, and returns a structured result plus durable artifacts. This document defines those contracts so orchestration can stay deterministic.

## Core Rules

1. Every agent run must be addressable by `agent_run_id`.
2. Every agent receives explicit permissions; no agent infers capabilities from its name.
3. Every important output must be persisted as an artifact or event.
4. Every run must recommend the next action, even when it fails or escalates.
5. The orchestrator, not the agent, owns retry decisions and final state transitions.

## Shared TypeScript Interfaces

```ts
export interface AgentConstraints {
  canReadJira: boolean;
  canEditSpecs: boolean;
  canEditCode: boolean;
  canRunValidation: boolean;
  canCommentJira: boolean;
  canArchive: boolean;
  maxFilesToEdit?: number;
  maxDiffLines?: number;
  highRiskPaths?: string[];
}

export interface AgentBudget {
  maxMinutes?: number;
  maxTokens?: number;
  maxRetriesRemaining?: number;
}

export interface RuntimeEvent {
  event_id: string;
  event_type: string;
  timestamp: string;
  payload: unknown;
}

export interface AgentRunEnvelope {
  run_id: string;
  agent_name: string;
  ticket_key: string;
  session_id: string;
  cycle_id: string;
  change_name?: string;
  autonomy_level: 'L0_OBSERVE' | 'L1_DRAFT' | 'L2_ASSISTED' | 'L3_SUPERVISED_AUTONOMY' | 'L4_HIGH_AUTONOMY';
  workspace_root: string;
  input_refs: string[];
  constraints: AgentConstraints;
  budget?: AgentBudget;
}

export interface AgentContext {
  repo_root: string;
  runtime_root: string;
  ticket_state: string;
  session_state: string;
  change_state?: string;
  cycle_state?: string;
  readRef(ref: string): Promise<string>;
  emit(event: RuntimeEvent): Promise<void>;
}

export interface AgentResultEnvelope<TOutput> {
  agent_name: string;
  status: 'SUCCEEDED' | 'FAILED' | 'ESCALATED' | 'REJECTED' | 'SKIPPED';
  output: TOutput;
  artifact_refs: string[];
  human_questions?: string[];
  recommended_next_action: NextAction;
}

export interface Agent<Input, Output> {
  name: string;
  canRun(context: AgentContext): Promise<boolean>;
  run(input: Input, context: AgentContext): Promise<AgentResultEnvelope<Output>>;
}
```

## Common Runtime Envelope

All agents receive this baseline payload shape:

```json
{
  "run_id": "run_123",
  "agent_name": "spec_agent",
  "ticket_key": "PROJ-123",
  "session_id": "sess_001",
  "cycle_id": "cyc_001",
  "autonomy_level": "L2_ASSISTED",
  "workspace_root": "/repo",
  "change_name": "implement-worklog-sync",
  "input_refs": [
    ".openspec/runtime/tickets/PROJ-123/changes/implement-worklog-sync/context/normalized-context.json",
    "openspec/changes/implement-worklog-sync/jira-ticket.md"
  ],
  "constraints": {
    "canReadJira": true,
    "canEditSpecs": true,
    "canEditCode": false,
    "canRunValidation": false,
    "canCommentJira": false,
    "canArchive": false
  },
  "budget": {
    "maxMinutes": 15,
    "maxRetriesRemaining": 2
  }
}
```

## Next Action Enum

The orchestrator should consume a closed set of next actions:

```ts
type NextAction =
  | 'RUN_CONTEXT_AGENT'
  | 'RUN_SPEC_AGENT'
  | 'RUN_PLANNING_AGENT'
  | 'RUN_IMPLEMENTATION_AGENT'
  | 'RUN_CRITIC_AGENT'
  | 'RUN_VALIDATION_AGENT'
  | 'RUN_DELIVERY_AGENT'
  | 'REQUEST_HUMAN_APPROVAL'
  | 'REQUEST_ARCHIVE_APPROVAL'
  | 'OPEN_RECOVERY_FLOW'
  | 'STOP';
```

## Agent Catalog

| Agent | Responsibility | Side effects |
| --- | --- | --- |
| `ContextAgent` | Normalize Jira + repo + artifact context | runtime context artifacts only |
| `SpecAgent` | Generate or update OpenSpec change artifacts | OpenSpec files and spec summaries |
| `PlanningAgent` | Produce execution plan and test strategy | planning artifacts only |
| `ImplementationAgent` | Apply code and test changes within policy | working tree + implementation report |
| `CriticAgent` | Review diff, assumptions, and plan adherence | review artifacts only |
| `ValidationAgent` | Execute checks and classify results | validation artifacts only |
| `DeliveryAgent` | Prepare closure summary, Jira draft, archive readiness | delivery artifacts and approval request seeds |

## 1. Context Agent

### Inputs

- Jira issue payload
- active session metadata
- existing OpenSpec artifacts, if any
- repo metadata and current branch

### Output Contract

```json
{
  "agent_name": "context_agent",
  "status": "SUCCEEDED",
  "output": {
    "normalized_context": {
      "problem_statement": "...",
      "acceptance_criteria": [],
      "business_rules": [],
      "data_contracts": [],
      "integrations": [],
      "out_of_scope": [],
      "ambiguities": [],
      "risks": []
    }
  },
  "artifact_refs": [
    ".openspec/runtime/tickets/PROJ-123/changes/implement-worklog-sync/context/normalized-context.json",
    ".openspec/runtime/tickets/PROJ-123/changes/implement-worklog-sync/context/context-summary.md"
  ],
  "human_questions": [],
  "recommended_next_action": "RUN_SPEC_AGENT"
}
```

## 2. Spec Agent

### Inputs

- normalized context
- Jira description and acceptance criteria
- existing `proposal.md`, `tasks.md`, `jira-ticket.md`, `spec.md`, if present

### Output Contract

```json
{
  "agent_name": "spec_agent",
  "status": "SUCCEEDED",
  "output": {
    "change_name": "implement-worklog-sync",
    "created_files": [
      "openspec/changes/implement-worklog-sync/proposal.md",
      "openspec/changes/implement-worklog-sync/tasks.md",
      "openspec/changes/implement-worklog-sync/jira-ticket.md",
      "openspec/changes/implement-worklog-sync/specs/implement-worklog-sync/spec.md"
    ],
    "scenarios_generated": 6,
    "ambiguities_remaining": 1
  },
  "artifact_refs": [
    ".openspec/runtime/tickets/PROJ-123/changes/implement-worklog-sync/spec/spec-diff-summary.md"
  ],
  "recommended_next_action": "RUN_PLANNING_AGENT"
}
```

## 3. Planning Agent

### Inputs

- normalized context
- OpenSpec change artifacts
- repo tree and code hotspots
- optional prior validation/review history

### Output Contract

```json
{
  "agent_name": "planning_agent",
  "status": "SUCCEEDED",
  "output": {
    "execution_plan": {
      "objective": "Implement automatic Jira worklog creation on archive",
      "steps": [
        { "id": "P1", "title": "Add session sync service", "owner": "implementation_agent" },
        { "id": "P2", "title": "Add worklog payload builder", "owner": "implementation_agent" },
        { "id": "P3", "title": "Add integration tests", "owner": "implementation_agent" }
      ],
      "files_likely_affected": [
        "src/core/archive.ts",
        "src/core/timer/commands.ts",
        "src/core/timer/worklog-payload.ts"
      ],
      "test_strategy": ["unit_tests", "integration_tests"],
      "rollback_strategy": "feature_flag_or_cli_guard",
      "estimated_risk": "medium"
    }
  },
  "artifact_refs": [
    ".openspec/runtime/tickets/PROJ-123/changes/implement-worklog-sync/planning/execution-plan.json",
    ".openspec/runtime/tickets/PROJ-123/changes/implement-worklog-sync/planning/execution-plan.md"
  ],
  "recommended_next_action": "REQUEST_HUMAN_APPROVAL"
}
```

## 4. Implementation Agent

### Inputs

- approved execution plan
- OpenSpec artifacts
- codebase and tests
- capability constraints and risk guards

### Output Contract

```json
{
  "agent_name": "implementation_agent",
  "status": "SUCCEEDED",
  "output": {
    "changes_applied": [
      {
        "file": "src/core/archive.ts",
        "change_type": "modified",
        "summary": "Added archive readiness check before Jira sync"
      }
    ],
    "tasks_completed": ["P1", "P2"],
    "tasks_remaining": ["P3"],
    "tests_added": ["test/core/runtime/archive-readiness.test.ts"],
    "known_limitations": [],
    "backend_invocation": {
      "configured": true,
      "backend_name": "shared",
      "mode": "openai_compatible",
      "status": "EXECUTED"
    },
    "workspace_execution": {
      "status": "APPLIED",
      "applied_actions": 3,
      "blocked_actions": 0,
      "file_actions": 2,
      "command_actions": 1,
      "touched_files": [
        "src/core/archive.ts",
        "test/core/runtime/archive-readiness.test.ts"
      ],
      "command_results": [
        {
          "command": ["node", "--test", "test/core/runtime/archive-readiness.test.ts"],
          "exit_code": 0,
          "stdout": "...",
          "stderr": ""
        }
      ],
      "errors": []
    }
  },
  "artifact_refs": [
    ".openspec/runtime/tickets/PROJ-123/changes/implement-worklog-sync/implementation/change-report.json"
  ],
  "recommended_next_action": "RUN_CRITIC_AGENT"
}
```

### Current Implementation Note

Today this agent is a bounded workspace adapter with pluggable backend routing. It inspects the active diff, test files, and task progress, and writes a structured implementation report. When configured, it also persists backend prompt/request/response artifacts and can apply runtime-controlled local workspace actions.

Supported connectivity modes today:

- `manual`
- `openai_compatible`
- `command`
- `anthropic_native`
- `gemini_native`

Backends can optionally return `workspace_actions` inside structured output. The runtime supports these actions today:

- `write_file`
- `replace_in_file`
- `delete_file`
- `run_command`

The runtime, not the backend, decides whether those actions actually execute.

## 5. Critic Agent

### Inputs

- current diff
- execution plan
- spec artifacts
- implementation report

### Output Contract

```json
{
  "agent_name": "critic_agent",
  "status": "SUCCEEDED",
  "output": {
    "review_result": "CHANGES_REQUESTED",
    "findings": [
      {
        "severity": "high",
        "type": "missing_validation",
        "file": "src/core/archive.ts",
        "message": "Archive path does not preserve sync_pending when Jira comment creation fails"
      }
    ]
  },
  "artifact_refs": [
    ".openspec/runtime/tickets/PROJ-123/changes/implement-worklog-sync/review/critic-report-001.json",
    ".openspec/runtime/tickets/PROJ-123/changes/implement-worklog-sync/review/critic-report-001.md"
  ],
  "recommended_next_action": "RUN_IMPLEMENTATION_AGENT"
}
```

## 6. Validation Agent

### Inputs

- current codebase state
- test strategy
- raw test output
- critic report

### Output Contract

```json
{
  "agent_name": "validation_agent",
  "status": "SUCCEEDED",
  "output": {
    "validation_result": "FAILED",
    "checks": [
      { "name": "unit_tests", "status": "passed" },
      { "name": "integration_tests", "status": "failed" },
      { "name": "openspec_validate", "status": "passed" }
    ],
    "failure_classification": "RETRYABLE_IMPLEMENTATION_ERROR",
    "archive_eligible": false
  },
  "artifact_refs": [
    ".openspec/runtime/tickets/PROJ-123/changes/implement-worklog-sync/validation/validation-001.json"
  ],
  "recommended_next_action": "RUN_IMPLEMENTATION_AGENT"
}
```

### Failure Classification Enum

```ts
type FailureClassification =
  | 'PASSED'
  | 'RETRYABLE_IMPLEMENTATION_ERROR'
  | 'SPEC_AMBIGUITY'
  | 'ENVIRONMENT_FAILURE'
  | 'REQUIRES_HUMAN_DECISION'
  | 'NON_RECOVERABLE';
```

### Current Implementation Note

Today the validation loop wraps:

- `openspec validate` semantics through the existing delta validator
- critic approval state
- `tasks.md` completion state

It does not yet run a generalized test matrix or CI pipeline adapter.

## 7. Delivery Agent

### Inputs

- successful validation result
- task completion status
- work blocks and session summary
- Jira context

### Output Contract

```json
{
  "agent_name": "delivery_agent",
  "status": "SUCCEEDED",
  "output": {
    "archive_ready": true,
    "jira_comment": "Implemented automatic worklog creation on archive. Added retry-safe sync flow and integration tests.",
    "closure_summary": {
      "completed_scope": [],
      "remaining_risks": [],
      "worklog_preview": []
    }
  },
  "artifact_refs": [
    ".openspec/runtime/tickets/PROJ-123/changes/implement-worklog-sync/delivery/closure-summary.json"
  ],
  "recommended_next_action": "REQUEST_ARCHIVE_APPROVAL"
}
```

### Current Implementation Note

Today `DeliveryAgent` produces:

- `closure-summary.json`
- `archive-decision.json`
- `closure-summary.md`

Under the default `L2_ASSISTED` autonomy level, it requests explicit archive approval instead of allowing direct closeout.

## Capability Matrix

| Agent | Read Jira | Edit specs | Edit code | Run tests | Comment Jira | Archive |
| --- | --- | --- | --- | --- | --- | --- |
| Context | Yes | No | No | No | No | No |
| Spec | Yes | Yes | No | No | No | No |
| Planning | Yes | Yes | No | No | No | No |
| Implementation | Yes | No | Yes | Optional | No | No |
| Critic | Yes | No | No | No | No | No |
| Validation | Yes | No | No | Yes | No | No |
| Delivery | Yes | Yes | No | No | Draft only | No |

## Event Contract

Each run should emit:

```json
{
  "event_id": "evt_001",
  "event_type": "AGENT_RUN_COMPLETED",
  "timestamp": "2026-04-21T17:00:00Z",
  "ticket_key": "PROJ-123",
  "session_id": "sess_001",
  "change_name": "implement-worklog-sync",
  "cycle_id": "cyc_002",
  "payload": {
    "agent_run_id": "run_123",
    "agent_name": "planning_agent",
    "status": "SUCCEEDED",
    "artifact_refs": [
      ".openspec/runtime/tickets/PROJ-123/changes/implement-worklog-sync/planning/execution-plan.json"
    ]
  }
}
```

## Contract Rule For Codex Integration

When the implementation agent is backed by Codex or another code-editing model:

- the adapter must receive only the files and permissions granted by policy
- the agent report must summarize what changed independent of the raw diff
- the orchestrator must store the report before moving to critique or validation
- failure to persist artifacts is a runtime failure even if code edits were applied
- the same backend abstraction should remain reusable by the other agents so connectivity stays uniform across the runtime

## Progress/verification foundation (AIC-02/3.5)

[PlanProgress v2 and VerificationReport v1](PLAN-PROGRESS-VERIFICATION.md) are implemented as isolated runtime modules. They bind results to plan/revision/content digest, step/check and source snapshot, with live producer receipts and verified logs. Production agent envelopes still carry the v1 operational plan; immutable progress history and read-only CLI inspection are available; automatic recording and consumer integration remain pending. A serialized report is not automatically trusted after restart.

Contrato adicional del host (2026-11-21): `AgentOrchestrator.verifyPlanningProgress` recibe selección explícita de ticket/change/planning_run_id/plan_id/revision/digest, política, inputs y productores permitidos. Selecciona exclusivamente el baseline determinista v2 vigente; devuelve referencia histórica, planning_run_id y UUIDs de verificaciones, sin cambiar envelopes ni gates operativos. [Campos, controles y límites](PLANNING-PROGRESS-ORCHESTRATION.md).

Corrección del contrato de verificación (2026-11-21): la sesión proviene del workspace explícito y sus rutas se comparan mediante realpath. AiInvocationIdentitySchema comparte con createAiResultSchema los siete campos de identidad request/metadatos; no reconstruye outputs ni handoffs para leer diagnósticos. [Cierre y regresiones](AIC-02-TASK-3.6-ORCHESTRATION-AUDIT.md).

Entrega por fases (2026-11-22): PhaseVerificationProfile v1 y `AgentOrchestrator.verifyPlanningPhase` implementados. Cobertura exacta de checks, manifiestos explícitos y herramientas contrastadas antes de ejecutar la fase seleccionada; sin heredar aprobados entre sesiones. 33 regresiones nuevas y 566 tests locales aprobados. [Contrato y evidencia](PHASE-VERIFICATION.md). Perfiles concretos por consumidor, entradas operativas v2 y disparadores automáticos pendientes; 3.5/3.6 parciales, backlog 10/41.

Corrección de herramientas por fase (2026-11-22): captura explícita de run y vinculación al receptor original para conservar métodos de clase y estado privado; tres regresiones adicionales, 569 tests locales aprobados. [Cierre y límites](PHASE-VERIFICATION.md#corrección-de-métodos-del-host--2026-11-22). Sin cierre de tareas: 3.5/3.6 parciales y backlog 10/41.

Entrega inicial de consumidores (2026-12-01, anterior a la corrección A36-C01/A36-C02): entradas duales v1/v2 explícitas en Implementation, Critic, Validation y Delivery; identidad semántica común y rechazo de reportes incompatibles antes de ejecutar. V2 permanece unverified y bloquea archive incluso ante checkboxes completos o claims de éxito. 19 regresiones nuevas; **588 tests locales aprobados** (528 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. El flujo automático sigue usando v1; selección/entrada desde Orchestrator, evidencia viva y vigencia entre fases pendientes. 3.5/3.6 parciales, 3.7 y 2.7 abiertas; backlog **10/41**. [Contrato, flujo y siguiente bloque](CONSUMER-PLAN-V2.md).

Corrección de consumidores (2026-12-01): A36-C01/A36-C02 cerrados; copia propia de la entrada antes de validar y esperar, y hints v1 explícitos en los prompts v2 de Implementation/Critic. Ocho regresiones nuevas, 27 de consumidores y **596 tests locales aprobados** (536 runtime/configuración, 31 archive/cierre y 29 del colector). Build, lint, harnesses mock, specs y mapas aprobados. Integración automática/evidencia viva pendientes; 3.5/3.6 parciales y backlog 10/41. [Cierre de auditoría](AIC-02-TASK-3.6-CONSUMER-AUDIT.md).

Registro histórico de preparación (2026-12-01, anterior al contrato de procedencia): `AgentOrchestrator.preparePlanningConsumerInput` selecciona el baseline v2 vigente y ensambla entradas duales con reportes locales compatibles. Selección compartida con la verificación, control de lecturas y cancelación, sin ejecutar agentes ni escribir estado. 23 regresiones nuevas, 75 de coordinación y **619 tests aprobados** (559 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. `runAgent`/`orchestrateUntil` conservan v1; procedencia de reportes por run, ejecución opt-in y evidencia viva siguen pendientes. 3.5/3.6 parciales; backlog 10/41. [Contrato y siguientes pasos](PLANNING-CONSUMER-INPUT.md).

Corrección de preparación (2026-12-02): A36-I01/A36-I02 cerrados con comprobación final conjunta y acotada de baseline/sesión/reportes/ausencias sin ceder antes del retorno, y cancelación comprobada tras las lecturas. Diez regresiones nuevas, 85 de coordinación y **629 tests aprobados** (569 runtime/configuración, 31 archive/cierre y 29 del colector); build, lint, mocks, specs y mapas aprobados. No se activa ejecución v2 ni assisted; 3.5/3.6 parciales y backlog 10/41. [Cierre](AIC-02-TASK-3.6-PREPARATION-AUDIT.md).

Actualización de procedencia (2026-12-02): preparación con scope y report_provenance en los cuatro consumidores; reportes requeridos ligados a Planning run/sesión/rol, ciclo comprobado al consumir, feedback opcional obsoleto excluido con trazabilidad. El contraste del artefacto con runs persistidos y la evidencia viva siguen pendientes. **655 tests aprobados** (595 runtime/configuración, 31 archive/cierre, 29 colector); 26 regresiones nuevas, 111 de coordinación. Build, lint, mocks, specs y mapas aprobados en macOS/Node 22. [Contrato y evidencia](CONSUMER-REPORT-PROVENANCE.md) · [Prioridades por capas y próxima unidad](LAYERED-IMPLEMENTATION-ROADMAP.md). 3.5/3.6 parciales; backlog 10/41, assisted y archive v2 bloqueados.

Cierre de auditoría de procedencia (2026-12-02): AP-01/AP-02/AP-03 corregidos. Captura/revalidación usan lectura acotada por descriptor; Planning comprueba cancelación alrededor de lecturas. El colector registra solo dos casos FIFO explícitamente no aplicables en Windows, rechazando otras omisiones. Los consumidores tienen seis pruebas independientes de ciclo y exclusión de feedback Validation. **676 tests aprobados** en macOS/Node 22 (608 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas. [Cierre y evidencia](AIC-02-TASK-3.6-PROVENANCE-AUDIT.md). Linux/Windows siguen pendientes; backlog 10/41. Próximo bloque: contrastar reportes con runs y artefactos persistidos.

Vinculación persistida (2026-12-02): `sealConsumerReport` registra explícitamente un run consumidor SUCCEEDED y su reporte v2, preserva una copia por run y publica un recibo con hashes sin sobrescribir. La preparación exige run/recibo/copia compatibles en todo reporte reutilizado y los incluye en el guard final; retorna report_bindings. **720 tests aprobados** (652 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 36 pruebas nuevas del almacén y ocho de integración; 124 de coordinación. [Contrato, límites y evidencia](CONSUMER-REPORT-BINDINGS.md). Próxima unidad: perfiles concretos y vigencia entre fases; ejecución/publicación opt-in aún pendiente. 3.5/3.6 parciales, 10/41; archive v2 y assisted bloqueados.

Verificación por consumidor (2026-12-03): `verifyPlanningConsumer` prepara inputs v2 sellados, asigna fase por rol y repite todos los checks de los pasos seleccionados y sus dependencias en una sesión nueva. Incluye controles/reportes/run/recibo/copia en el manifiesto y comprueba cambios o cancelación alrededor de callbacks e historial. No fusiona aprobados históricos ni habilita gates. **740 tests aprobados** (672 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 20 regresiones nuevas; 139 de coordinación y 36 de fases. [Contrato, límites y evidencia](CONSUMER-VERIFICATION.md). Sigue concretar perfiles del proyecto e integrar ejecución/publicación opt-in; 3.5/3.6 parciales, backlog 10/41, assisted y archive v2 bloqueados.

Auditoría de verificación (2026-12-03): CV-01/CV-02/CV-03 corregidos: guard inmediato/final incluye fuentes exclusivas del perfil, logs con lectura acotada y rechazo de FIFO sin bloqueo, mapa rol/fase inmutable. **744 tests aprobados** (676 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. Cuatro regresiones nuevas; política Windows con tres excepciones FIFO explícitas, sin acreditar Windows/Linux. [Hallazgos y evidencia actual](AIC-02-TASK-3.6-VERIFICATION-AUDIT.md). 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Perfiles por archivo (2026-12-04): verifyPlanningConsumer admite `{ref, sha256}` además del perfil inline. Carga acotada, pin externo del host, validación de esquema/plan/herramientas y archivo en el manifiesto/guard hasta el retorno; profile_binding trazable, sin autorizar comandos por JSON ni habilitar gates. **773 tests aprobados** (705 runtime/configuración, 31 archive/cierre, 37 colector), 29 nuevos, build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, catálogo del proyecto y evidencia](PROJECT-VERIFICATION-PROFILES.md). Sigue integrar ejecución/publicación opt-in con perfiles revisados por criterio. 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Cierre PF-01/PF-02/PF-03 (2026-12-04): guard síncrono revalida ruta/descriptor y metadatos al terminar la lectura; captura de herramientas incluye claves propias no enumerables y excluye heredadas. Documentación distingue carga de perfil de lectura y verificación con escrituras. **783 tests aprobados** (715 runtime/configuración, 31 archive/cierre, 37 colector), diez nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](AIC-02-TASK-3.6-PROFILE-AUDIT.md#cierre-de-pf-01pf-02pf-03). 3.5/3.6 parciales, backlog 10/41; assisted/archive v2 bloqueados.

Publicación con staging (2026-12-04, inicio de capa 3): `publishConsumerReport` exige selección activa y productor ya SUCCEEDED, prepara copia/recibo/reporte temporal, revalida inputs y reemplaza el reporte operativo como commit. Fallos previos preservan el destino; fallas de limpieza posteriores retornan published=true y cleanup_pending=true. No ejecuta agentes ni checks de perfil y no administra estados del run. **813 tests aprobados** (745 runtime/configuración, 31 archive/cierre, 37 colector), 30 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, límites, próxima unidad y evidencia](CONSUMER-REPORT-PUBLICATION.md). Sigue integrar el ciclo de ejecución opt-in y las mutaciones permitidas; 3.5/3.6 parciales, backlog 10/41, assisted/archive v2 bloqueados.

Cierre PUB-01/PUB-02 (2026-12-04): publish/seal validan el payload por rol y establecen una barrera persistente de archive antes de publicar el recibo. Gobernanza y resolución de aprobaciones bloquean autoridad anterior; chequeo final síncrono antes de permitir. La barrera se conserva tras fallos posteriores, replan y sobrescritura legacy, sin liberación automática. Lectura de vínculos y consumidores v2 rechazan reportes estructuralmente inválidos. **834 tests aprobados** (766 runtime/configuración, 31 archive/cierre, 37 colector), 21 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](AIC-02-TASK-3.6-PUBLICATION-AUDIT.md#cierre-de-pub-01pub-02). Sigue pendiente el ciclo de ejecución opt-in; 3.5/3.6 parciales y backlog 10/41.

Ejecución de lectura (2026-12-06): `executePlanningConsumer` admite Validation/Delivery con contexto/perfil capturados, ciclo validado, permisos restringidos y run exclusivo RUNNING antes de invocar. Revalida resultado, fuentes y specs; repite checks con prerrequisitos, liga su historial al productor y publica con sello/barrera. Fallos previos al commit llevan a FAILED si la persistencia sigue disponible; cancelación/deadline descartan salidas tardías. SUCCEEDED y checks históricos no autorizan cierre. **861 tests aprobados** (793 runtime/configuración, 31 archive/cierre, 37 colector), 27 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, límites y evidencia](CONSUMER-READONLY-EXECUTION.md). Sigue el contrato de mutaciones y ejecución de Implementation/Critic; 3.5/3.6 parciales y backlog 10/41.

Auditoría de ejecución (2026-12-06): EXEC-01/EXEC-02/EXEC-03 corregidos. El preflight comprueba historial, límite combinado y alias de specs antes del run; se controla la ausencia del directorio y Validation usa los bytes capturados de specs/tareas. **867 pruebas del colector y 43 del validador/CLI aprobadas**, seis regresiones de ejecución y tres de compatibilidad nuevas. [Hallazgos y evidencia](AIC-02-TASK-3.6-EXECUTION-AUDIT.md). Sin cierre adicional de tareas ni cambio de gates.
