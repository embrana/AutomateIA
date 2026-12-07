# Implementation Backlog

See also: [ARCHITECTURE](./ARCHITECTURE.md), [STATE-MACHINES](./STATE-MACHINES.md), [AGENT-CONTRACTS](./AGENT-CONTRACTS.md), [AGENT-BACKENDS](./AGENT-BACKENDS.md), [AUTONOMY-POLICY](./AUTONOMY-POLICY.md), [CURRENT-IMPLEMENTATION](./CURRENT-IMPLEMENTATION.md), [AGENTIC-FLOW](./AGENTIC-FLOW.md), [ROOT-SPEC-RUNTIME-DESIGN](./ROOT-SPEC-RUNTIME-DESIGN.md), [OPERATIONS-MONITORING-BACKLOG](./OPERATIONS-MONITORING-BACKLOG.md), [CRITIC-SMOKE-TEST-BACKLOG](./CRITIC-SMOKE-TEST-BACKLOG.md)

## Goal

This backlog turns the architecture into a phased implementation plan for Codex. Each phase should end with observable runtime behavior, persisted artifacts, and tests.

## Cross-Phase Rules

1. Do not break existing `osj purpose`, `osj timer`, `osj archive`, or `osj validate` flows.
2. Prefer adapters and projections over big-bang rewrites.
3. Persist every new runtime decision under `.openspec/runtime/`.
4. Ship CLI observability before full automation.
5. Keep each phase independently testable and reversible.

## UX Follow-Ups

- `osj orchestrate --until <stage>` should print an explicit no-op summary when the runtime is already beyond the requested stage.
- The no-op output should include:
  - current ticket/session/change state
  - why no agent was executed
  - the next actionable command, for example `osj orchestrate --until implementation` or `osj approval show`
- `osj orchestrate --until <stage>` should also print an explicit terminal summary when a rerun ends in escalation, approval gating, or any other non-success stop condition.
- That terminal summary should include:
  - the last agent that ran
  - whether the cycle ended in `FAILED_ESCALATED`, `FAILED_RETRYABLE`, or another gated state
  - the primary reason, for example diff budget exceeded, critic findings remain, or `tasks.md` is incomplete
  - the approval id when one was created
  - the next actionable command, for example `osj approval show`, `osj approval accept <id>`, or `osj orchestrate --until delivery`
- `osj orchestrate --until <stage>` should print in-progress feedback while long-running agents are executing, especially `implementation_agent`.
- The in-progress feedback should include:
  - the active agent name
  - whether the runtime is waiting on a backend, applying workspace edits, or running validation commands
  - elapsed time since the agent started
  - a short heartbeat message so the terminal never looks frozen during a long run
- When available, the in-progress status should also surface bounded execution details such as:
  - backend name and mode
  - current phase, for example `reasoning`, `editing files`, or `running tests`
  - the current cycle id
- `osj runtime status` and `osj runtime explain` should stay aligned with that guidance so developers are never left with an empty terminal and no explanation.
- `osj runtime explain` should distinguish policy-budget escalations from generic cycle failures.
- When an implementation or critic cycle is cut off by diff/file-count policy, the explanation should include:
  - the measured value, for example `estimated diff size 1032`
  - the configured limit, for example `limit 800`
  - the agent that raised the escalation
  - the evidence artifact that contains the detailed assessment, for example `implementation/change-report.json` or `review/critic-report.json`
  - the recommended next action, for example `osj approval show`, `osj approval accept <id>`, or a narrower rerun after reducing scope
- The same policy-budget explanation should appear consistently in:
  - `osj runtime explain`
  - approval reasons
  - critic and validation summaries
  - future terminal summaries emitted by `osj orchestrate`
- The generated `/opsx-explore` and `/opsx-propose` prompts should continue calling the native `osj opsx ...` helpers so session-aware tracking and Jira-ticket reuse stay centralized in the CLI/runtime layer.
- The `osj opsx ...` helpers should keep producing enough structured output for prompt-based tools to explain:
  - current session state
  - imported Jira ticket context
  - whether tracking was actually applied
  - whether session-aware change creation is allowed
- The autonomous diff/file-count budget should be configurable per environment or per run so larger but still valid features do not always require manual overrides.
- At minimum, the runtime should support one of these paths:
  - global config for `max_diff_lines_without_human_review` and related thresholds
  - per-profile policy levels such as `strict`, `standard`, and `large_feature`
  - explicit CLI override for a single run, with the chosen budget persisted in runtime artifacts for traceability
- `osj runtime explain` and approval artifacts should surface the active policy profile or configured budget so developers understand why a feature was gated.
- Codex should continue exposing more `osj` flows directly in the IDE, but they should keep landing as thin wrappers over the CLI:
  - `/osj-timer-switch`
  - `/osj-orchestrate-*`
  - `/osj-approval-accept`
  - `/osj-approval-reject`
  - `/osj-archive`
- Several companion prompts already exist, including `/osj-purpose-start`, `/osj-ticket-show`, `/osj-runtime-status`, `/osj-runtime-explain`, `/osj-timer-report`, `/osj-timer-cancel`, and `/osj-archive-retry`.
- Those `/osj-*` wrappers should keep `osj` as the real backend so timer, worklog, approval, archive, and OPSX session-governance logic stays centralized in the CLI instead of being reimplemented in prompt text.

## Status Snapshot

Current repository status after the first seven runtime PRs:

- Phase 1 is implemented.
- Phase 2 is implemented.
- Phase 3 is implemented as a bounded `ImplementationAgent` adapter with pluggable backend routing and runtime-controlled local workspace execution.
- Phase 4 is partially implemented through current `CriticAgent`, `ValidationAgent`, cycle persistence, and failure classification.
- Phase 5 is partially implemented through `DeliveryAgent`, approvals, and archive governance.
- OPSX session-aware CLI helpers are implemented as a governance bridge between chat workflows and runtime state.
- Phase 6 remains future work.

## Root Spec Discovery Loop — implementation present

Status: implementation present in current branch; historical acceptance checklist not fully audited.

The three discovery agents and orchestration hooks are present. This corrects the historical "proposed" label; it does not certify every acceptance condition. See CURRENT-IMPLEMENTATION.md for current behavior and the AIC initiative below for the next stage.

Reference: [ROOT-SPEC-RUNTIME-DESIGN](./ROOT-SPEC-RUNTIME-DESIGN.md)

### Outcome

Introduce a root `spec.md` generation and review loop between imported ticket context and derived OpenSpec artifacts.

### Scope

- add `ProjectEvidenceResolverAgent`
- add `RootSpecAuthorAgent`
- add `RootSpecCriticAgent`
- add discovery runtime artifacts under `.openspec/runtime/tickets/<ticket>/discovery/`
- refactor the current spec stage into artifact expansion from an approved root spec
- integrate the loop into `opsx` and `osj orchestrate`

### Done when

- the runtime can produce one business-facing root `spec.md`
- technical TBDs can be resolved from repo evidence where safe
- business TBDs are surfaced explicitly for human clarification
- planning starts from approved root spec artifacts rather than directly from raw Jira text

## Phase 1. Runtime Formalization

Status: shipped

### Outcome

Make the runtime visible without introducing autonomous code edits yet.

### Scope

- add runtime entities: ticket, session, change, cycle, agent run
- implement state machine enums and transition validation
- persist runtime state under `.openspec/runtime/`
- create local event bus and event store
- expose runtime inspection in the CLI

### Suggested landing areas

- `src/core/runtime/session/SessionManager.ts`
- `src/core/runtime/state/StateEngine.ts`
- `src/core/runtime/state/*.ts` for machine definitions
- `src/core/runtime/events/EventBus.ts`
- `src/core/runtime/events/EventStore.ts`
- `src/storage/fs/RuntimeStore.ts`
- `src/cli/index.ts` for `osj runtime status`

### Stories

- Create `TicketRuntime`, `SessionRuntime`, `ChangeRuntime`, `ExecutionCycle`, and `AgentRun` schemas
- Implement deterministic transition guards
- Project the current `TimerSession` into `SessionRuntime`
- Add `osj runtime status`
- Add `osj runtime explain` for blocked/escalated sessions

### Done when

- starting a session creates runtime state and event artifacts
- `osj runtime status` can explain ticket, session, and change state
- existing timer flows still work

## Phase 2. Non-Destructive Agents

Status: shipped

### Outcome

Introduce context, spec, and planning agents that produce durable artifacts without touching product code.

### Scope

- implement `ContextAgent`
- implement `SpecAgent`
- implement `PlanningAgent`
- generate normalized context and execution plan artifacts
- add direct CLI entry points for those agents

### Suggested landing areas

- `src/agents/base/`
- `src/agents/context/ContextAgent.ts`
- `src/agents/spec/SpecAgent.ts`
- `src/agents/planning/PlanningAgent.ts`
- `src/core/runtime/context/ContextResolver.ts`
- `src/core/runtime/artifacts/ArtifactManager.ts`
- `src/cli/index.ts` for `osj agent run context|spec|planning`

### Stories

- Build the shared agent envelope
- Persist `normalized-context.json` and `context-summary.md`
- Generate or update OpenSpec artifacts from normalized context
- Persist `execution-plan.json` and `execution-plan.md`
- Add `osj orchestrate --until planning`

### Done when

- a session can produce context, change artifacts, and plan artifacts without human file wrangling
- plans and ambiguities are inspectable from the filesystem and CLI

## Phase 3. Implementation Agent Adapter

Status: shipped

### Outcome

Introduce controlled code editing under policy constraints.

### Scope

- implement `ImplementationAgent` adapter
- integrate with Codex as the code-editing backend
- enforce capability constraints and file/diff budgets
- persist implementation reports and changed-file summaries

### Suggested landing areas

- `src/agents/implementation/ImplementationAgent.ts`
- `src/core/runtime/orchestration/AgentOrchestrator.ts`
- `src/core/runtime/orchestration/AutonomyPolicy.ts`
- `src/core/runtime/orchestration/RuntimeCoordinator.ts`
- `src/core/runtime/orchestration/RetryPolicy.ts`

### Stories

- Build implementation run adapter with explicit constraints
- Store `change-report.json`
- Surface changed files, completed tasks, and remaining tasks
- Add `osj agent run implementation`
- Add `osj orchestrate --until implementation`

### Done when

- the runtime can execute one bounded implementation run and persist its report
- policy can reject runs that exceed allowed scope

### Current landing

- `ImplementationAgent` currently inspects the active workspace diff and writes `implementation/change-report.json`
- provider-agnostic backend routing is implemented through:
  - `manual`
  - `openai_compatible`
  - `command`
  - `anthropic_native`
  - `gemini_native`
- backend prompt/request/response artifacts are persisted when a backend is configured
- runtime-controlled local workspace execution is implemented through backend-returned `workspace_actions`
- focused verification commands can be executed locally through the runtime allowlist
- autonomy policy limits are enforced for file count, diff size, and high-risk paths
- actual local code editing is now available either through a privileged `command` backend or through runtime-applied `workspace_actions`

## Phase 4. Critic And Validation Loop

Status: partially shipped

### Outcome

Add the quality loop that decides whether work continues, retries, or escalates.

### Scope

- implement `CriticAgent`
- implement `ValidationAgent`
- classify failures
- create retry and escalation policies
- wrap existing validators and test runners

### Suggested landing areas

- `src/agents/critic/CriticAgent.ts`
- `src/agents/validation/ValidationAgent.ts`
- `src/core/runtime/validation/ValidationRunner.ts`
- `src/core/runtime/validation/ValidationClassifier.ts`
- `src/core/runtime/orchestration/EscalationPolicy.ts`

### Stories

- Persist critic reports and validation artifacts
- Add failure classification enum handling
- Create new execution cycles on retry
- Add `osj agent run critic`
- Add `osj agent run validation`
- Add `osj orchestrate --until validation`

### Done when

- a failed validation creates either a retry cycle or an approval request
- runtime explains exactly why it retried or stopped

### Current landing

- critic and validation artifacts are persisted
- failure classification is implemented
- execution cycles are persisted and advanced through implementation, critic, and validation
- approval requests are now first-class runtime artifacts, but retry/escalation intelligence can still mature further

## Phase 5. Delivery And Governed Closure

Status: partially shipped

### Outcome

Complete the end-to-end cell with delivery artifacts and governed archive decisions.

### Scope

- implement `DeliveryAgent`
- prepare closure summary and Jira comment draft
- separate `archive_allowed` from `worklog_allowed`
- wire approvals into archive flow
- preserve `sync_pending` semantics

### Suggested landing areas

- `src/agents/delivery/DeliveryAgent.ts`
- `src/core/runtime/orchestration/ArchiveDecision.ts`
- `src/integrations/jira/JiraWorklogSync.ts`
- `src/integrations/jira/JiraCommentWriter.ts`
- `src/cli/index.ts` for approvals and orchestration auto mode

### Stories

- Persist `closure-summary.json`
- Add `osj agent run delivery`
- Add `osj approval show|accept|reject`
- Add `osj orchestrate --auto`
- Ensure archive can be blocked while worklog evidence remains intact

### Done when

- validated work can produce a delivery summary and approval request
- archive decisions are inspectable and recoverable
- Jira sync failures preserve runtime closure evidence

### Current landing

- `DeliveryAgent` persists closure summary and archive decision artifacts
- approval artifacts and CLI commands are implemented
- `osj archive` now obeys runtime archive governance for runtime-managed changes
- worklog allowance is modeled separately from archive allowance in delivery artifacts
- outbound Jira comment publication remains a later integration step

## Phase 6. Observability And Learning

See the dedicated monitoring roadmap in [OPERATIONS-MONITORING-BACKLOG](./OPERATIONS-MONITORING-BACKLOG.md). The priority order there intentionally favors dashboard visualization over deeper telemetry infrastructure.

### Outcome

Turn runtime history into operational analytics and autonomy feedback.

### Scope

- metrics per agent, cycle, and session
- autonomy score inputs
- rework and stability analytics
- export or reporting hooks for future planning

### Suggested landing areas

- `src/core/runtime/telemetry/TelemetryManager.ts`
- `src/core/runtime/telemetry/MetricsCollector.ts`
- `src/core/runtime/telemetry/AutonomyScore.ts`
- future dashboards or report commands

### Stories

- persist time spent per block and cycle
- persist retry counts and failure classifications
- calculate first-pass autonomy score inputs
- expose `osj runtime graph` and richer `status` views

### Done when

- the runtime can explain how a ticket was delivered, not just whether it was delivered

## Recommended Command Rollout

Ship commands in this order:

1. `osj runtime status`
2. `osj runtime explain`
3. `osj agent run context`
4. `osj agent run spec`
5. `osj agent run planning`
6. `osj agent run implementation`
7. `osj agent run critic`
8. `osj agent run validation`
9. `osj agent run delivery`
10. `osj approval show|accept|reject`
11. `osj orchestrate --from-session`
12. `osj orchestrate --until <stage>`
13. `osj orchestrate --auto`

## Testing Strategy By Phase

| Phase | Minimum test coverage |
| --- | --- |
| 1 | runtime state transitions, store persistence, CLI status output |
| 2 | context/spec/plan artifact generation and deterministic paths |
| 3 | policy guards, implementation report persistence, changed-file limits |
| 4 | retry logic, failure classification, escalation creation |
| 5 | archive readiness decisions, Jira sync recovery, approval flows |
| 6 | telemetry aggregation and autonomy score input correctness |

## First Concrete Milestone

If implementation time is tight, the first milestone should be:

```text
runtime-aware multi-agent loop
```

With these minimum visible features:

- runtime state formalized
- context pack generation
- planning artifact generation
- implementation run adapter
- critic report
- validation result
- archive-readiness decision

That milestone is the first point where `osj` clearly behaves like an agentic delivery runtime rather than only a timer-enhanced CLI.

## AI capabilities expansion (AIC)

Estado: en curso; documentación corregida el 2026-11-13, integración técnica de Planning shadow (AIC-02a) el 2026-11-15 y contratos comunes (2.1) completos el 2026-11-16. Estado actualizado al 2026-12-01: hay 10 tareas completadas de 41; ninguna epic completa se declara entregada. Ver [evidencia y límites](AI-PILOT-IMPLEMENTATION.md); las tareas terminadas están marcadas en tasks.md. La evaluación real y la integración automática de consumidores v2 siguen pendientes; las entradas duales explícitas ya están implementadas.

Fuentes: [plan SDLC](AI-CAPABILITIES-PLAN.md), [revisión y correcciones](AI-CAPABILITIES-REVIEW.md), [proposal](../../openspec/changes/add-shared-ai-agent-capabilities/proposal.md), [diseño](../../openspec/changes/add-shared-ai-agent-capabilities/design.md) y [tareas](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md).

Prioridad: runtime central, servicio mínimo y piloto Planning antes de migrar las cuatro integraciones existentes. Prioridad vigente por capas: procedencia → verificación/vigencia → ejecución opt-in → compatibilidad/evaluación/promoción → migración AIC-08 → AIC-03/04/05 → diagnóstico AIC-06 y cierre AIC-07. El mínimo de verificación de AIC-02b se implementa antes de la ejecución operativa; no espera a toda AIC-06. [Dependencias, paralelos y siguiente unidad](LAYERED-IMPLEMENTATION-ROADMAP.md). AIC-08 es una nueva epic local; no se renumeran las anteriores. 02a/02b son hitos de AIC-02. Dependencias técnicas y prioridad se distinguen abajo: una evaluación desfavorable de Planning no bloquea trabajo independiente.

Correcciones de auditoría (2026-11-16): cierre y aprobaciones ligados al run de Planning, redacción de credenciales en manifests, presupuesto configurable de contexto, destinos justificados y pedido manual sanitizado exportable. Tareas 2.6 y 3.2 revalidadas. Entrega posterior 2.1: solicitud serializable, resultado versionado, matriz de estados y adaptador de envelopes; 9/41 completas. Evidencia local: 254 tests de runtime/configuración y 31 de archive/cierre. Evaluación real, promoción y CI multiplataforma siguen pendientes.

Revalidación 2026-11-17: corregidos plazo de recuperación, identidad activa, escritura v2 exclusiva, matriz preflight y escalación humana. Tareas 2.1/2.4 revalidadas, sin ampliar las 9/41 completas. Evidencia: 285 tests locales; [Mermaid, UML y BPMN](RUNTIME-FLOW-COHERENCE.md).

Fxx significa AIC-Fxx de las tres specs. Las checkboxes y su estado se mantienen solo en tasks.md.

### AIC-00: Corpus, baseline y protocolo

Prioridad: P0. Dependencias: ninguna. Requisitos: F14–F17.

Criterio de aceptación: Corpus 8+4, baseline y protocolo congelados antes de observar candidatos; harness con mocks no implica evaluación real.

Tareas: sección 1 de [tasks.md](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md). Entregar evidencia de pruebas/evaluación; la documentación no completa implementación.

### AIC-01: Servicio mínimo para el piloto API

Entrega 2026-11-19: tarea 2.3 implementada ([plan y cierre](AIC-01-TASK-2.3-IMPLEMENTATION-PLAN.md), [operación](AI-PROMOTIONS.md)). Registro/verificador persistente y CLI, con 367 tests locales aprobados. Estado actual: **10/41 completas**. Planning conserva D/S; ninguna promoción real ni epic cerrada. Bloque técnico en curso: 2.7. Comando de verificación, CLI nativa, matriz ampliada y evidencia macOS entregados; Linux/Windows pendientes. [Detalle](AIC-01-TASK-2.7-VERIFICATION.md). Protocolo y evaluación real siguen pendientes.

Prioridad: P0. Dependencias: AIC-00. Requisitos: F01–F06, F15–F17.

Criterio de aceptación: Servicio común con un adaptador API y mock, matriz de resultados, preflight/postflight y rutas portables comprobados; cuatro agentes existentes conservan legacy.

Tareas: sección 2 de [tasks.md](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md). Entregar evidencia de pruebas/evaluación; la documentación no completa implementación.

### AIC-02: Planning shadow, progreso v2 y assisted

Entrega parcial 3.5 (2026-11-20): contratos y cálculo de progreso por paso, productores permitidos y recibos vivos, con 32 pruebas nuevas (430 locales en total). Falta conectar persistencia/lectura con consumidores. [Plan de implementación](AIC-02-TASK-3.5-IMPLEMENTATION-PLAN.md) y [contratos/evidencia](PLAN-PROGRESS-VERIFICATION.md). Se mantiene 10/41.

Prioridad: P1. Dependencias: AIC-01. Requisitos: F02–F06, F07, F14–F19.

Criterio de aceptación: 02a: entradas con ids y Root Spec vigente, candidato evaluado sin consumo por Implementation. 02b: Orchestrator/Implementation/Critic/Validation/Delivery compatibles con planes y progreso v2, evidencia por paso con contrato/adaptador mínimo de reportes, gates v2 y promoción revisada antes de assisted.

Tareas: sección 3 de [tasks.md](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md). Entregar evidencia de pruebas/evaluación; la documentación no completa implementación.

### AIC-08: Migrar las cuatro integraciones existentes

Prioridad: P1. Dependencias: AIC-02a evaluada; 02b si se consumen planes v2; prioridad posterior al piloto. Requisitos: F01–F06, F13, F15–F18.

Criterio de aceptación: Resolución de backends y lectura histórica compatibles; nuevas rutas con errores explícitos, críticos sin aprobación por fallo, runners elegibles comprobados en Windows/Linux/macOS y evaluación por rol.

Tareas: sección 4 de [tasks.md](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md). Entregar evidencia de pruebas/evaluación; la documentación no completa implementación.

### AIC-03: ContextAgent con fuentes

Prioridad: P1. Dependencias: técnicas: AIC-01 y adaptador de ids de AIC-02a; prioridad posterior a AIC-08. Requisitos: F02, F08, F14–F18.

Criterio de aceptación: Extracción con fuentes e ids sin convertir inferencias en requisitos confirmados; evaluación y decisión propia de promoción, sin depender de que Planning sea promovido.

Tareas: sección 5 de [tasks.md](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md). Entregar evidencia de pruebas/evaluación; la documentación no completa implementación.

### AIC-04: Evidencia técnica asistida

Prioridad: P1. Dependencias: AIC-03. Requisitos: F02, F06, F09, F14–F17.

Criterio de aceptación: Recuperación acotada, referencias y snapshots verificados, destinos nuevos separados y evaluación antes de assisted.

Tareas: sección 6 de [tasks.md](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md). Entregar evidencia de pruebas/evaluación; la documentación no completa implementación.

### AIC-05: SpecAgent y trazabilidad

Prioridad: P2. Dependencias: AIC-04. Requisitos: F02–F03, F06, F10, F14–F17.

Criterio de aceptación: Propuestas válidas y trazables, persistencia única de salida seleccionada y cambios ajenos preservados; evaluación y gate propio.

Tareas: sección 7 de [tasks.md](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md). Entregar evidencia de pruebas/evaluación; la documentación no completa implementación.

### AIC-06: Importación de verificaciones y diagnóstico

Prioridad: P2. Dependencias: técnicas: AIC-01 y contrato/adaptador de evidencias AIC-02b; prioridad posterior a AIC-05. Requisitos: F05–F06, F11, F14–F17, F19.

Criterio de aceptación: Reportes de herramientas permitidas vinculados al snapshot; ausentes/obsoletos/fabricados no satisfacen gates. Diagnóstico separado de resultados; sin ejecutor universal.

Tareas: sección 8 de [tasks.md](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md). Entregar evidencia de pruebas/evaluación; la documentación no completa implementación.

### AIC-07: Delivery asistido y cierre documental

Prioridad: P2. Dependencias: AIC-06; contrato AIC-02b para resúmenes v2; cierre global depende de todas las epics. Requisitos: F05, F12, F14–F19.

Criterio de aceptación: Borradores sustentados, permisos auditados, evaluación por rol y documentación de diez agentes según modos admitidos. Cierre global solo con evidencia de todas las entregas.

Tareas: sección 9 de [tasks.md](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md). Entregar evidencia de pruebas/evaluación; la documentación no completa implementación.

### Reglas de entrega de esta iniciativa

- Mantener las rutas legacy por defecto, incluyendo las llamadas/fallbacks de los cuatro conectados; deterministic explícito siempre significa baseline local sin IA.
- Promover por agente y versiones mediante registro revisado comprobado en preflight; no basta un toggle de configuración.
- Aplicar matriz de modos/fallback de design D3: Implementation no admite shadow; críticos e Implementation no aceptan fallback tras fallo assisted.
- Separar piloto shadow de consumo de planes v2; progreso verified exige evidencia por paso y revisión.
- Conservar outcomes de error aunque exista baseline válido y distinguir preparación manual de ejecución.
- La respuesta IA no modifica permisos, aprueba gates ni publica por sí sola.
- Si se divide el change, trasladar deltas con supersesión explícita; no duplicar requisitos archivables.
- Coordinar métricas con OPERATIONS-MONITORING-BACKLOG; no crear un segundo backlog de estados.

Corrección 2026-11-20 de 2.7: A27-01–A27-04 cerrados localmente con 20 regresiones nuevas, 398 tests aprobados y evidencia v2. Se conserva 10/41; Linux/Windows pendientes. [Auditoría y cierre](AIC-01-TASK-2.7-AUDIT.md).

Corrección 2026-11-20 de 3.5: A35-01–A35-04 cerrados localmente; 26 regresiones adicionales, 456 tests aprobados. Política obligatoria del host, revalidación de evidencia, IDs compartidos y límite posterior a sanitización. [Auditoría y cierre](AIC-02-TASK-3.5-AUDIT.md). La tarea sigue parcial por integración; 10/41.

Entrega 2026-11-20 de persistencia 3.5: PlanProgressStore, historial inmutable y CLI list/show implementados. 16 pruebas nuevas, 472 locales aprobadas. Falta emisión automática por orquestador y consumidores; 3.5 parcial y 10/41. [Operación y evidencia](PLAN-PROGRESS-VERIFICATION.md).

Auditoría de persistencia 3.5 cerrada (2026-11-20): A35-P01–A35-P03 corregidos, con 14 regresiones adicionales y 486 tests locales aprobados. [Detalle y evidencia](AIC-02-TASK-3.5-PERSISTENCE-AUDIT.md). Se mantiene la integración pendiente, 3.5 parcial y 10/41.

Integración 3.5/3.6 (2026-11-21): API explícita del orquestador para seleccionar baseline vigente, ejecutar checks del host y persistir progreso ligado a planning_run_id. 28 regresiones nuevas; 514 locales aprobadas. 3.5 y 3.6 parciales: falta conectar fases automáticas y adaptar consumidores v2. Backlog 10/41. [Contrato y pendientes](PLANNING-PROGRESS-ORCHESTRATION.md).

Auditoría de integración 3.5/3.6 cerrada (2026-11-21): A36-01–A36-03 corregidos y cubiertos por 19 regresiones nuevas; 533 tests locales aprobados. [Cierre](AIC-02-TASK-3.6-ORCHESTRATION-AUDIT.md). No se cierran tareas ni epics por estas correcciones: 3.5/3.6 parciales, backlog 10/41.

Entrega por fases (2026-11-22): PhaseVerificationProfile v1 y `AgentOrchestrator.verifyPlanningPhase` implementados. Cobertura exacta de checks, manifiestos explícitos y herramientas contrastadas antes de ejecutar la fase seleccionada; sin heredar aprobados entre sesiones. 33 regresiones nuevas y 566 tests locales aprobados. [Contrato y evidencia](PHASE-VERIFICATION.md). Perfiles concretos por consumidor, entradas operativas v2 y disparadores automáticos pendientes; 3.5/3.6 parciales, backlog 10/41.

Corrección de herramientas por fase (2026-11-22): captura explícita de run y vinculación al receptor original para conservar métodos de clase y estado privado; tres regresiones adicionales, 569 tests locales aprobados. [Cierre y límites](PHASE-VERIFICATION.md#corrección-de-métodos-del-host--2026-11-22). Sin cierre de tareas: 3.5/3.6 parciales y backlog 10/41.

Entrega inicial de consumidores (2026-12-01, anterior a la corrección A36-C01/A36-C02): entradas duales v1/v2 explícitas en Implementation, Critic, Validation y Delivery; identidad semántica común y rechazo de reportes incompatibles antes de ejecutar. V2 permanece unverified y bloquea archive incluso ante checkboxes completos o claims de éxito. 19 regresiones nuevas; **588 tests locales aprobados** (528 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. El flujo automático sigue usando v1; selección/entrada desde Orchestrator, evidencia viva y vigencia entre fases pendientes. 3.5/3.6 parciales, 3.7 y 2.7 abiertas; backlog **10/41**. [Contrato, flujo y siguiente bloque](CONSUMER-PLAN-V2.md).

Corrección de consumidores (2026-12-01): A36-C01/A36-C02 cerrados; copia propia de la entrada antes de validar y esperar, y hints v1 explícitos en los prompts v2 de Implementation/Critic. Ocho regresiones nuevas, 27 de consumidores y **596 tests locales aprobados** (536 runtime/configuración, 31 archive/cierre y 29 del colector). Build, lint, harnesses mock, specs y mapas aprobados. Integración automática/evidencia viva pendientes; 3.5/3.6 parciales y backlog 10/41. [Cierre de auditoría](AIC-02-TASK-3.6-CONSUMER-AUDIT.md).

Registro histórico de preparación (2026-12-01, anterior al contrato de procedencia): `AgentOrchestrator.preparePlanningConsumerInput` selecciona el baseline v2 vigente y ensambla entradas duales con reportes locales compatibles. Selección compartida con la verificación, control de lecturas y cancelación, sin ejecutar agentes ni escribir estado. 23 regresiones nuevas, 75 de coordinación y **619 tests aprobados** (559 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. `runAgent`/`orchestrateUntil` conservan v1; procedencia de reportes por run, ejecución opt-in y evidencia viva siguen pendientes. 3.5/3.6 parciales; backlog 10/41. [Contrato y siguientes pasos](PLANNING-CONSUMER-INPUT.md).

Corrección de preparación (2026-12-02): A36-I01/A36-I02 cerrados con comprobación final conjunta y acotada de baseline/sesión/reportes/ausencias sin ceder antes del retorno, y cancelación comprobada tras las lecturas. Diez regresiones nuevas, 85 de coordinación y **629 tests aprobados** (569 runtime/configuración, 31 archive/cierre y 29 del colector); build, lint, mocks, specs y mapas aprobados. No se activa ejecución v2 ni assisted; 3.5/3.6 parciales y backlog 10/41. [Cierre](AIC-02-TASK-3.6-PREPARATION-AUDIT.md).

Actualización de procedencia (2026-12-02): preparación con scope y report_provenance en los cuatro consumidores; reportes requeridos ligados a Planning run/sesión/rol, ciclo comprobado al consumir, feedback opcional obsoleto excluido con trazabilidad. El contraste del artefacto con runs persistidos y la evidencia viva siguen pendientes. **655 tests aprobados** (595 runtime/configuración, 31 archive/cierre, 29 colector); 26 regresiones nuevas, 111 de coordinación. Build, lint, mocks, specs y mapas aprobados en macOS/Node 22. [Contrato y evidencia](CONSUMER-REPORT-PROVENANCE.md) · [Prioridades por capas y próxima unidad](LAYERED-IMPLEMENTATION-ROADMAP.md). 3.5/3.6 parciales; backlog 10/41, assisted y archive v2 bloqueados.

Registro inicial de auditoría del 2026-12-02, previo al cierre de abajo: [AP-01/AP-02/AP-03](AIC-02-TASK-3.6-PROVENANCE-AUDIT.md), asociados a 3.6/3.7 y 2.7. Corregir el lector compartido y completar los casos independientes de ciclo antes del siguiente incremento de procedencia; resolver la política Windows antes del cierre de plataformas. [Plan de pruebas por capas](TEST-PLAN-BY-LAYER.md). Sin nuevas tareas principales ni cambio del 10/41.

Cierre de auditoría de procedencia (2026-12-02): AP-01/AP-02/AP-03 corregidos. Captura/revalidación usan lectura acotada por descriptor; Planning comprueba cancelación alrededor de lecturas. El colector registra solo dos casos FIFO explícitamente no aplicables en Windows, rechazando otras omisiones. Los consumidores tienen seis pruebas independientes de ciclo y exclusión de feedback Validation. **676 tests aprobados** en macOS/Node 22 (608 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas. [Cierre y evidencia](AIC-02-TASK-3.6-PROVENANCE-AUDIT.md). Linux/Windows siguen pendientes; backlog 10/41. Próximo bloque: contrastar reportes con runs y artefactos persistidos.

Vinculación persistida (2026-12-02): `sealConsumerReport` registra explícitamente un run consumidor SUCCEEDED y su reporte v2, preserva una copia por run y publica un recibo con hashes sin sobrescribir. La preparación exige run/recibo/copia compatibles en todo reporte reutilizado y los incluye en el guard final; retorna report_bindings. **720 tests aprobados** (652 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 36 pruebas nuevas del almacén y ocho de integración; 124 de coordinación. [Contrato, límites y evidencia](CONSUMER-REPORT-BINDINGS.md). Próxima unidad: perfiles concretos y vigencia entre fases; ejecución/publicación opt-in aún pendiente. 3.5/3.6 parciales, 10/41; archive v2 y assisted bloqueados.

Verificación por consumidor (2026-12-03): `verifyPlanningConsumer` prepara inputs v2 sellados, asigna fase por rol y repite todos los checks de los pasos seleccionados y sus dependencias en una sesión nueva. Incluye controles/reportes/run/recibo/copia en el manifiesto y comprueba cambios o cancelación alrededor de callbacks e historial. No fusiona aprobados históricos ni habilita gates. **740 tests aprobados** (672 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 20 regresiones nuevas; 139 de coordinación y 36 de fases. [Contrato, límites y evidencia](CONSUMER-VERIFICATION.md). Sigue concretar perfiles del proyecto e integrar ejecución/publicación opt-in; 3.5/3.6 parciales, backlog 10/41, assisted y archive v2 bloqueados.

Auditoría de verificación (2026-12-03): CV-01/CV-02/CV-03 corregidos: guard inmediato/final incluye fuentes exclusivas del perfil, logs con lectura acotada y rechazo de FIFO sin bloqueo, mapa rol/fase inmutable. **744 tests aprobados** (676 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. Cuatro regresiones nuevas; política Windows con tres excepciones FIFO explícitas, sin acreditar Windows/Linux. [Hallazgos y evidencia actual](AIC-02-TASK-3.6-VERIFICATION-AUDIT.md). 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Perfiles por archivo (2026-12-04): verifyPlanningConsumer admite `{ref, sha256}` además del perfil inline. Carga acotada, pin externo del host, validación de esquema/plan/herramientas y archivo en el manifiesto/guard hasta el retorno; profile_binding trazable, sin autorizar comandos por JSON ni habilitar gates. **773 tests aprobados** (705 runtime/configuración, 31 archive/cierre, 37 colector), 29 nuevos, build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, catálogo del proyecto y evidencia](PROJECT-VERIFICATION-PROFILES.md). Sigue integrar ejecución/publicación opt-in con perfiles revisados por criterio. 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Auditoría posterior de perfiles (2026-12-04): [PF-01/PF-02/PF-03 corregidos](AIC-02-TASK-3.6-PROFILE-AUDIT.md). Se reprodujeron aceptación de un perfil reemplazado durante el último guard y pérdida de herramientas propias no enumerables; además, documentación de solo lectura imprecisa. Corrección verificada con 783 pruebas; se retoma el siguiente incremento opt-in. Backlog 10/41 sin cierre de tareas principales.

Cierre PF-01/PF-02/PF-03 (2026-12-04): guard síncrono revalida ruta/descriptor y metadatos al terminar la lectura; captura de herramientas incluye claves propias no enumerables y excluye heredadas. Documentación distingue carga de perfil de lectura y verificación con escrituras. **783 tests aprobados** (715 runtime/configuración, 31 archive/cierre, 37 colector), diez nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](AIC-02-TASK-3.6-PROFILE-AUDIT.md#cierre-de-pf-01pf-02pf-03). 3.5/3.6 parciales, backlog 10/41; assisted/archive v2 bloqueados.

Publicación con staging (2026-12-04, inicio de capa 3): `publishConsumerReport` exige selección activa y productor ya SUCCEEDED, prepara copia/recibo/reporte temporal, revalida inputs y reemplaza el reporte operativo como commit. Fallos previos preservan el destino; fallas de limpieza posteriores retornan published=true y cleanup_pending=true. No ejecuta agentes ni checks de perfil y no administra estados del run. **813 tests aprobados** (745 runtime/configuración, 31 archive/cierre, 37 colector), 30 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, límites, próxima unidad y evidencia](CONSUMER-REPORT-PUBLICATION.md). Sigue integrar el ciclo de ejecución opt-in y las mutaciones permitidas; 3.5/3.6 parciales, backlog 10/41, assisted/archive v2 bloqueados.

Cierre PUB-01/PUB-02 (2026-12-04): publish/seal validan el payload por rol y establecen una barrera persistente de archive antes de publicar el recibo. Gobernanza y resolución de aprobaciones bloquean autoridad anterior; chequeo final síncrono antes de permitir. La barrera se conserva tras fallos posteriores, replan y sobrescritura legacy, sin liberación automática. Lectura de vínculos y consumidores v2 rechazan reportes estructuralmente inválidos. **834 tests aprobados** (766 runtime/configuración, 31 archive/cierre, 37 colector), 21 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](AIC-02-TASK-3.6-PUBLICATION-AUDIT.md#cierre-de-pub-01pub-02). Sigue pendiente el ciclo de ejecución opt-in; 3.5/3.6 parciales y backlog 10/41.

Ejecución de lectura (2026-12-06): `executePlanningConsumer` admite Validation/Delivery con contexto/perfil capturados, ciclo validado, permisos restringidos y run exclusivo RUNNING antes de invocar. Revalida resultado, fuentes y specs; repite checks con prerrequisitos, liga su historial al productor y publica con sello/barrera. Fallos previos al commit llevan a FAILED si la persistencia sigue disponible; cancelación/deadline descartan salidas tardías. SUCCEEDED y checks históricos no autorizan cierre. **861 tests aprobados** (793 runtime/configuración, 31 archive/cierre, 37 colector), 27 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, límites y evidencia](CONSUMER-READONLY-EXECUTION.md). Sigue el contrato de mutaciones y ejecución de Implementation/Critic; 3.5/3.6 parciales y backlog 10/41.

Auditoría de ejecución (2026-12-06): EXEC-01/EXEC-02/EXEC-03 corregidos. El preflight comprueba historial, límite combinado y alias de specs antes del run; se controla la ausencia del directorio y Validation usa los bytes capturados de specs/tareas. **867 pruebas del colector y 43 del validador/CLI aprobadas**, seis regresiones de ejecución y tres de compatibilidad nuevas. [Hallazgos y evidencia](AIC-02-TASK-3.6-EXECUTION-AUDIT.md). Sin cierre adicional de tareas ni cambio de gates.
