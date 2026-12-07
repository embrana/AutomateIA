<p align="center">
  <a href="https://github.com/embrana/AutomateIA">
    <picture>
      <source srcset="assets/openspec_bg.png">
      <img src="assets/openspec_bg.png" alt="OpenSpec logo">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/embrana/AutomateIA/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/embrana/AutomateIA/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="https://www.npmjs.com/package/@fission-ai/openspec"><img alt="npm version" src="https://img.shields.io/npm/v/@fission-ai/openspec?style=flat-square" /></a>
  <a href="./LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square" /></a>
  <a href="https://discord.gg/YctCnvvshC"><img alt="Discord" src="https://img.shields.io/discord/1411657095639601154?style=flat-square&logo=discord&logoColor=white&label=Discord&suffix=%20online" /></a>
</p>

<details>
<summary><strong>The most loved spec framework.</strong></summary>

[![Stars](https://img.shields.io/github/stars/embrana/AutomateIA?style=flat-square&label=Stars)](https://github.com/embrana/AutomateIA/stargazers)
[![Downloads](https://img.shields.io/npm/dm/@fission-ai/openspec?style=flat-square&label=Downloads/mo)](https://www.npmjs.com/package/@fission-ai/openspec)
[![Contributors](https://img.shields.io/github/contributors/embrana/AutomateIA?style=flat-square&label=Contributors)](https://github.com/embrana/AutomateIA/graphs/contributors)

</details>
<p></p>

> [!IMPORTANT]
> This repository is a modified OpenSpec framework fork. It extends the upstream workflow with the `osj` Jira/Tempo runtime, OPSX session governance, agentic delivery orchestration, and local operations monitoring surfaces.

**Documentación del fork:** [índice del runtime agéntico](#documentación-del-runtime-agéntico) · [agentes y backends](#runtime-agentes) · [diagramas Mermaid/UML/BPMN](#runtime-flujo) · [pruebas](#runtime-pruebas) · [backlog](#runtime-backlog)

Our philosophy:

```text
→ fluid not rigid
→ iterative not waterfall
→ easy not complex
→ built for brownfield not just greenfield
→ scalable from personal projects to enterprises
```

> [!TIP]
> **New workflow now available!** We've rebuilt OpenSpec with a new artifact-guided workflow.
>
> Run `/opsx:propose "your idea"` to get started. In Codex-style tools this usually appears as `/opsx-propose`. → [Learn more here](docs/opsx.md)

<p align="center">
  Follow <a href="https://x.com/0xTab">@0xTab on X</a> for updates · Join the <a href="https://discord.gg/YctCnvvshC">OpenSpec Discord</a> for help and questions.
</p>

<!-- TODO: Add GIF demo of /opsx:propose → /opsx:archive workflow -->

## See it in action

```text
You: /opsx:propose add-dark-mode
AI:  Created openspec/changes/add-dark-mode/
     ✓ proposal.md — why we're doing this, what's changing
     ✓ specs/       — requirements and scenarios
     ✓ design.md    — technical approach
     ✓ tasks.md     — implementation checklist
     Ready for implementation!

You: /opsx:apply
AI:  Implementing tasks...
     ✓ 1.1 Add theme context provider
     ✓ 1.2 Create toggle component
     ✓ 2.1 Add CSS variables
     ✓ 2.2 Wire up localStorage
     All tasks complete!

You: /opsx:archive
AI:  Archived to openspec/changes/archive/2025-01-23-add-dark-mode/
     Specs updated. Ready for the next feature.
```

<details>
<summary><strong>OpenSpec Dashboard</strong></summary>

<p align="center">
  <img src="assets/openspec_dashboard.png" alt="OpenSpec dashboard preview" width="90%">
</p>

</details>

## Quick Start

**Requires Node.js 20.19.0 or higher.**

Install OpenSpec globally:

```bash
npm install -g @fission-ai/openspec@latest
```

Then navigate to your project directory and initialize:

```bash
cd your-project
openspec init
```

Now tell your AI: `/opsx:propose <what-you-want-to-build>`

If you're using the Jira/Tempo workflow in this fork and already have an active `osj` session, `/opsx:explore` and `/opsx:propose` now reuse the imported Jira ticket context and enforce native timer block tracking through `osj opsx ...` helpers.

If you want the expanded workflow (`/opsx:new`, `/opsx:continue`, `/opsx:ff`, `/opsx:verify`, `/opsx:sync`, `/opsx:bulk-archive`, `/opsx:onboard`), select it with `openspec config profile` and apply with `openspec update`.

> [!NOTE]
> Not sure if your tool is supported? [View the full list](docs/supported-tools.md) – we support 25+ tools and growing.
>
> Also works with pnpm, yarn, bun, and nix. [See installation options](docs/installation.md).

## Jira / Tempo Worklog Tracking

This fork installs a separate CLI named `osj` so it can live alongside the official `openspec` package without one overwriting the other. The older `openspec-jira` alias still works for backward compatibility, but `osj` is the recommended command.

OpenSpec can:

- import Jira ticket context,
- create OpenSpec change artifacts from Jira,
- track local work time,
- split work into granular time blocks,
- and create Jira Cloud worklogs when you close the session.

Tempo Timesheets reflects those Jira worklogs inside the Jira/Tempo UI because the integration writes to Jira's native worklog API.

### Install And Configure

Install this fork:

```bash
npm install -g git+ssh://git@github.com/embrana/AutomateIA.git
```

Or from a local clone:

```bash
npm install
npm run build
npm install -g .
```

Configure Jira once per developer machine:

```bash
osj config set jira.base_url https://your-company.atlassian.net
osj config set jira.email dev@example.com
osj config set jira.api_token YOUR_ATLASSIAN_API_TOKEN
osj config set jira.default_project PROJ
osj config set worklog.rounding minute
osj config set worklog.min_seconds 60
osj config show
```

Useful helpers:

```bash
osj --help
osj hlp
osj hlp --short
osj hlp --demo
osj tickets
```

Required Jira permissions:

```text
Browse Projects
Work on Issues
Add comments
```

`Add comments` is only needed to write the OpenSpec archive summary back to the Jira ticket. If it is missing, the worklog can still be created.

### OPSX-Aware Jira Sessions

When an `osj` session is active, the OPSX workflows are no longer prompt-only. OpenSpec now exposes native helpers that the generated `/opsx:explore` and `/opsx:propose` prompts can call:

```bash
osj opsx track explore --json
osj opsx track propose discovery --json
osj opsx create-change <change-name>
osj opsx track propose generation
osj opsx track propose review
```

These helpers add three important guarantees:

- imported Jira ticket context becomes the primary context for OPSX exploration/proposal work;
- timer blocks switch natively between `human_agent_interaction / spec` and `ai_autonomous / spec`;
- change creation becomes session-aware and attaches the created change back to the active `osj` session.

### Flow Map

```mermaid
flowchart TD
    A["Start"] --> B["osj tickets or osj purpose --pick --import-ticket"]
    A --> C["osj purpose --jira PROJ-123 --import-ticket"]
    A --> D["osj purpose --jira PROJ-123 --import-ticket --create-change"]
    B --> E["Active timer session"]
    C --> E
    D --> F["Active timer + change artifacts"]
    E --> G["osj opsx create-change CHANGE_NAME"]
    E --> H["Work without change"]
    G --> F
    F --> I["Implement / update tasks / validate"]
    H --> J["osj archive --comment ..."]
    I --> K["osj timer report or osj archive <change> --dry-run"]
    K --> L["osj archive <change> --yes --comment ..."]
    J --> M["Jira worklog created"]
    L --> N{"Archive allowed?"}
    N -->|"Yes"| O["Change archived + Jira worklogs created"]
    N -->|"No"| P["Change remains open + Jira worklogs still created"]
```

### Flow 1: Start A Session Without Creating A Change

Use this when the change already exists, or when you want to track time first and decide later whether you need OpenSpec artifacts.

```mermaid
flowchart LR
    A["osj purpose --pick --import-ticket"] --> B["Choose assigned Jira ticket"]
    B --> C["Create active timer session"]
    C --> D["Store Jira context in .openspec/session.json"]
    D --> E["Work on the ticket"]
    E --> F["osj archive --comment '...'"]
    F --> G["Create Jira worklog(s)"]
    G --> H["Close session"]
```

Equivalent known-ticket command:

```bash
osj purpose --jira PROJ-123 --import-ticket
```

With `--import-ticket`, OpenSpec stores this in the active session:

```text
key
summary
status
assignee
description_text
url
```

### Flow 2: Start A Session And Create The Change Immediately

Use this when you already know you want the full OpenSpec flow from the start.

```mermaid
flowchart LR
    A["osj purpose --jira PROJ-123 --import-ticket --create-change"] --> B["Validate Jira ticket"]
    B --> C["Start timer session"]
    C --> D["Generate proposal.md, tasks.md, jira-ticket.md, spec.md"]
    D --> E["Work on implementation"]
    E --> F["osj validate <change-name> --type change"]
    F --> G["osj archive <change-name> --yes --comment '...'"]
```

Artifacts created:

```text
openspec/changes/<change-name>/proposal.md
openspec/changes/<change-name>/tasks.md
openspec/changes/<change-name>/jira-ticket.md
openspec/changes/<change-name>/specs/<change-name>/spec.md
```

### Flow 3: Start The Session First, Then Create The Change With OPSX Governance

This is the flow for: "I chose the ticket, I started working, and now I want OpenSpec artifacts."

```mermaid
flowchart LR
    A["osj purpose --pick --import-ticket"] --> B["Active timer session"]
    B --> C["Work a bit"]
    C --> D["osj opsx track propose discovery --json"]
    D --> E["Switch to human_agent_interaction / spec"]
    E --> F["osj opsx create-change CHANGE_NAME"]
    F --> G["Reuse Jira ticket from active session"]
    G --> H["Switch to ai_autonomous / spec during change generation"]
    H --> I["Attach created change to active session"]
    I --> J["osj opsx track propose review"]
    J --> K["Return to human_agent_interaction / spec for review"]
```

Low-level/manual fallbacks still exist when you do not want the native OPSX helper:

```bash
osj new change --from-session
```

You can also still create artifacts from a specific issue key without using the active session:

```bash
osj new change --from-ticket PROJ-123
```

### Flow 4: Preview Before Closing

Use this when you want to see exactly what Jira worklogs OpenSpec is about to create.

```mermaid
flowchart LR
    A["Active timer session"] --> B["osj timer report"]
    A --> C["osj archive <change-name> --dry-run --comment '...'"]
    B --> D["Preview grouped Jira worklogs"]
    C --> D
    D --> E["No OpenSpec files changed"]
    D --> F["No Jira worklogs or comments created"]
```

Useful commands:

```bash
osj timer status
osj timer status --blocks
osj timer report
osj archive <change-name> --dry-run --comment "Implementation session"
```

### Flow 5: Archive Outcomes

There are two important archive outcomes now:

1. the change can be archived successfully;
2. the change can be blocked, but the developer time is still written to Jira.

```mermaid
flowchart TD
    A["osj archive <change-name> --yes --comment '...'"] --> B["Check tasks.md and validation rules"]
    B --> C{"Archive allowed?"}
    C -->|"Yes"| D["Apply specs and archive change"]
    D --> E["Create Jira worklog(s)"]
    D --> F["Add Jira summary comment"]
    C -->|"No"| G["Keep change open"]
    G --> H["Create Jira worklog(s) for elapsed developer time"]
    G --> I["Add Jira comment explaining why archive was blocked"]
```

Important rule:

```text
Incomplete tasks in tasks.md block the OpenSpec archive.
They do not block Jira worklog creation.
```

That means a developer can still log real time spent, even when the OpenSpec change is not ready to close.

### Flow 6: Granular Time Blocks

This workflow supports granular worklog segmentation for the same Jira ticket. OPSX now participates in that segmentation too.

```mermaid
flowchart LR
    A["Active Jira session"] --> B["human / implementation"]
    B --> C["osj opsx track explore --json"]
    C --> D["human_agent_interaction / spec"]
    D --> E["osj opsx track propose generation"]
    E --> F["ai_autonomous / spec"]
    F --> G["osj timer bugfix --description 'Fix validation errors'"]
    G --> H["human / bugfix"]
    H --> I["osj archive ..."]
    I --> J["Create one Jira worklog per grouped block"]
```

Commands for block control:

```bash
osj opsx track explore --json
osj opsx track propose discovery --json
osj opsx track propose generation
osj opsx track propose review
osj timer pause
osj timer resume
osj timer switch --mode human --kind bugfix --description "Fix validation errors"
osj timer bugfix --description "Fix OpenSpec validation errors"
osj timer start --jira PROJ-123 --description "Manual IDE work"
osj timer cancel
```

### Command Map

Use this as the shortest command guide:

```text
Find a ticket:
  osj tickets

Start timer from a picked ticket:
  osj purpose --pick --import-ticket

Start timer and create artifacts:
  osj purpose --pick --import-ticket --create-change
  osj purpose --jira PROJ-123 --import-ticket --create-change

Create artifacts later from the active session with native OPSX tracking:
  osj opsx track propose discovery --json
  osj opsx create-change <change-name>
  osj opsx track propose generation
  osj opsx track propose review

Low-level/manual fallback:
  osj new change --from-session

Preview worklogs:
  osj ticket show
  osj timer report
  osj archive <change-name> --dry-run --comment "Implementation session"

Archive successfully:
  osj archive <change-name> --yes --comment "Implementation session"

Close only the timer session, no change archive:
  osj archive --comment "Implementation session"

Retry failed sync:
  osj archive --retry
```

### Where Data Is Stored

OpenSpec stores:

```text
.openspec/session.json
  active timer session

.openspec/sessions/
  closed local timer metadata

openspec/changes/<change-name>/
  change artifacts before archive

openspec/changes/archive/
  archived OpenSpec changes
```

Jira credentials are stored in the user's global OpenSpec config, normally:

```text
~/.config/openspec/config.json
```

Avoid committing API tokens to a project repository.

### Structured Jira Descriptions

When the Jira description contains structured SDD sections such as:

```text
## Acceptance Criteria
## Business Rules
## Domain / Data / Integration Contracts
## UX / Error States
## Out of Scope
```

OpenSpec uses those sections to create a richer delta spec. Acceptance criteria headings like `### CA-1 — ...` become OpenSpec scenarios.

### Sandbox Demo

To run a local sandbox version without real Jira credentials:

```bash
npm run demo:jira
```

The generated demo workspace is written to `demo-output/jira-happy-path/` so you can inspect the created OpenSpec change, archived specs, session metadata, and mock Jira worklog payload.

The values `https://your-company.atlassian.net`, `dev@example.com`, `YOUR_ATLASSIAN_API_TOKEN`, and `PROJ-123` are examples for the real Jira flow. Replace them with real Jira values, or use `npm run demo:jira` for the sandbox path.

See the full terminal reference in [CLI](docs/cli.md) and the full walkthrough in [Jira / Tempo Happy Path Demo](docs/demo-jira-tempo-happy-path.md).

## Documentación del runtime agéntico

Estado documentado: **2026-12-02**. Esta sección reúne el flujo de desarrollo, los diez agentes, sus conexiones a IA, los contratos, los controles y los diagramas del código implementado. El objetivo de la iniciativa AIC es conectar progresivamente todos los agentes a una capa común de IA; hoy conviven cuatro integraciones legacy y el piloto Planning opt-in.

### Índice de documentación

1. [Alcance y fuentes de verdad](#runtime-alcance)
2. [SDLC para agregar funcionalidades](#runtime-sdlc)
3. [Arquitectura y responsabilidades](#runtime-arquitectura)
4. [Catálogo de agentes y backends](#runtime-agentes)
5. [Flujo completo en Mermaid](#runtime-flujo)
6. [Mapa UML del runtime](#runtime-uml)
7. [Mapa UML de la capa IA](#runtime-uml-ia)
8. [Planning: modos y proceso equivalente a BPMN](#runtime-planning)
9. [Secuencia de ejecución shadow](#runtime-secuencia)
10. [Contratos, identidad y outcomes](#runtime-contratos)
11. [Persistencia y disponibilidad del plan](#runtime-persistencia)
12. [Aprobaciones, recuperación y cierre](#runtime-gates)
13. [Configuración y operación](#runtime-operacion)
14. [Pruebas y evidencia de coherencia](#runtime-pruebas)
15. [Backlog, prioridades y pendientes](#runtime-backlog)
16. [Mapas editables y mantenimiento documental](#runtime-mantenimiento)
17. [Progreso por paso y verificaciones](#runtime-progreso)
18. [Entrada dual de consumidores v1/v2](#runtime-consumidores-v2)
19. [Preparación de entradas desde Orchestrator](#runtime-preparacion-consumidores)
20. [Prioridad por capas y procedencia de reportes](#runtime-prioridad-capas)
21. [Auditoría y plan de pruebas por impacto](#runtime-auditoria-pruebas)
22. [Vinculación persistida de reportes y runs](#runtime-reportes-persistidos)
23. [Verificación de consumidores y vigencia entre fases](#runtime-verificacion-consumidores)
24. [Perfiles del proyecto por archivo y hash](#runtime-perfiles-proyecto)
25. [Publicación de reportes con selección activa](#runtime-publicacion-reportes)
26. [Ejecución opt-in de Validation y Delivery](#runtime-ejecucion-consumidores)

<a id="runtime-alcance"></a>

### 1. Alcance y fuentes de verdad

OpenSpec aporta el flujo de especificaciones y artifacts `proposal.md`, `design.md`, `specs/` y `tasks.md`. Este fork incorpora el runtime Jira/Tempo, el gobierno de sesiones OPSX, los agentes de delivery y el monitoreo local. La ruta sin configuración AI conserva el comportamiento anterior de cada agente; no significa que los cuatro agentes ya conectados a backends dejen de usar IA.

| Pregunta | Fuente de verdad |
| --- | --- |
| ¿Qué problema y alcance cubre la expansión? | [Propuesta AIC](openspec/changes/add-shared-ai-agent-capabilities/proposal.md) |
| ¿Qué comportamiento se requiere? | [Ejecución común](openspec/changes/add-shared-ai-agent-capabilities/specs/shared-agent-ai-execution/spec.md), [etapas asistidas](openspec/changes/add-shared-ai-agent-capabilities/specs/ai-assisted-agent-stages/spec.md), [evaluación y promoción](openspec/changes/add-shared-ai-agent-capabilities/specs/agent-ai-evaluation-rollout/spec.md) |
| ¿Cuál es la arquitectura objetivo? | [Diseño técnico](openspec/changes/add-shared-ai-agent-capabilities/design.md) |
| ¿Qué está implementado? | Código, [estado actual](docs/agentic-runtime/CURRENT-IMPLEMENTATION.md) y [evidencia del piloto](docs/agentic-runtime/AI-PILOT-IMPLEMENTATION.md) |
| ¿Qué falta y en qué orden? | [Backlog](docs/agentic-runtime/IMPLEMENTATION-BACKLOG.md#ai-capabilities-expansion-aic) y [tareas](openspec/changes/add-shared-ai-agent-capabilities/tasks.md) |
| ¿Cómo se comprobó la coherencia? | [Trazabilidad, correcciones y límites](docs/agentic-runtime/RUNTIME-FLOW-COHERENCE.md) |

Los documentos históricos de arquitectura contienen componentes propuestos. Su presencia no acredita implementación: para interfaces exactas prevalecen [Agent.ts](src/agents/base/Agent.ts), los tipos de cada rol y sus pruebas. Las checkboxes de AIC se mantienen únicamente en `tasks.md`.

<a id="runtime-sdlc"></a>

### 2. SDLC para agregar funcionalidades

| Paso | Trabajo | Entregable y verificación |
| --- | --- | --- |
| 1. Explorar | Entender necesidad, contexto, límites y dudas; reutilizar ticket importado cuando hay sesión Jira | Problema y alcance verificables |
| 2. Proponer | Crear un change OpenSpec | `proposal.md`: por qué, qué cambia, capabilities e impacto |
| 3. Especificar y diseñar | Definir requisitos SHALL y escenarios, contratos y decisiones técnicas | `specs/<capability>/spec.md` y `design.md`; ambos dependen de la propuesta y pueden avanzar en paralelo |
| 4. Descomponer | Convertir requisitos y diseño en tareas con dependencias | `tasks.md` numerado; tarea ligada a evidencia de aceptación |
| 5. Implementar | Ejecutar cambios acotados; mantener código, specs y diseño coherentes | Código y pruebas; marcar tareas solo después de verificar |
| 6. Verificar | Validar specs y ejecutar build/tests adecuados | Conformidad documental y evidencia de software registradas por separado |
| 7. Cerrar | Revisar decisión de delivery, aprobaciones y preview; ejecutar archive explícitamente | Specs integradas, cambio archivado y sincronizaciones según opciones |

OPSX permite iterar: si la implementación revela una restricción nueva, actualizar requisitos/diseño antes de considerar cerrada la tarea. En el flujo Jira, `osj purpose`, `osj opsx track` y `osj opsx create-change` conectan ticket, sesión y artifacts. El [plan SDLC de AIC](docs/agentic-runtime/AI-CAPABILITIES-PLAN.md) detalla dependencias y Definition of Done.

<a id="runtime-arquitectura"></a>

### 3. Arquitectura y responsabilidades

Usamos **orquestación centralizada de agentes especializados**, con transiciones deterministas, artifacts persistidos y checkpoints humanos. Los agentes recomiendan acciones; `AgentOrchestrator` gobierna su ejecución. No existe delegación libre entre agentes ni autorización concedida por el modelo.

| Componente | Responsabilidad implementada |
| --- | --- |
| `AgentOrchestrator` | Resolver entradas, ejecutar agentes, controlar secuencia/ciclos, validar resultados y coordinar persistencia |
| `ContextResolver`, `SessionManager`, `StateEngine` | Recuperar contexto activo y administrar transiciones de sesión/ticket/cambio |
| `ArtifactManager`, `RuntimeStore` | Persistir reportes, estados, runs y artifacts dentro del workspace |
| `ApprovalManager` | Crear y resolver checkpoints; controlar vigencia en el cierre |
| `AgentBackendRegistry` | Resolver backend configurado e invocar su adapter |
| `AgentAiService` | Frontera común opt-in: configuración, contrato, contexto, invocación, validación, selección y diagnóstico |
| `AiDeadline` | Plazo absoluto y cancelación de operaciones asíncronas dentro del servicio |
| `AiAgentResult` | Adaptar resultado IA a envelope de agente y comprobar coherencia con el run activo |

El servicio nuevo se aplica hoy a Planning. Las cuatro integraciones anteriores siguen usando directamente el registro y conservan sus reglas legacy hasta su migración.

<a id="runtime-agentes"></a>

### 4. Catálogo de agentes y backends

| Agente | Función | Conexión IA actual | Salida principal |
| --- | --- | --- | --- |
| `ContextAgent` | Normalizar el ticket y sus criterios | Ninguna; determinista | Contexto normalizado |
| `ProjectEvidenceResolverAgent` | Recuperar evidencia técnica del repositorio | Ninguna; determinista | Evidencia y restricciones |
| `RootSpecAuthorAgent` | Preparar especificación raíz | Legacy opcional; ruta explícita, sin default backend | Borrador Root Spec |
| `RootSpecCriticAgent` | Revisar Root Spec y clasificar bloqueos | Legacy opcional; ruta explícita, sin default backend | Revisión y hash de la especificación revisada |
| `SpecAgent` | Crear artifacts del cambio OpenSpec | Ninguna; determinista | Artifacts y resumen del cambio |
| `PlanningAgent` | Construir plan de ejecución | Legacy determinista o servicio común D/S opt-in | Plan legacy canónico y comparación v2 en shadow |
| `ImplementationAgent` | Implementar o inspeccionar cambios según backend y política | Legacy opcional; admite default backend | Reporte de implementación |
| `CriticAgent` | Revisar cambios y alcance | Legacy opcional; admite default backend | Hallazgos y veredicto |
| `ValidationAgent` | Ejecutar validación disponible y clasificar resultado | Ninguna; determinista | Reporte de validación |
| `DeliveryAgent` | Preparar resumen y decisión de cierre | Ninguna; determinista | Resumen, borrador de comentario y decisión de archive |

El registro implementa `openai_compatible`, `anthropic_native`, `gemini_native`, `command` y `manual`. Planning opt-in admite solo API compatible con OpenAI y manual. `command` ejecuta un runner configurado; no implica control de una aplicación desktop. `manual` prepara un pedido para trasladar a una herramienta: no importa respuestas ni automatiza el escritorio. Detalles de configuración y rutas: [AGENT-BACKENDS](docs/agentic-runtime/AGENT-BACKENDS.md).

<a id="runtime-flujo"></a>

### 5. Flujo completo en Mermaid

Las pausas del diagrama terminan la ejecución actual. Resolver un checkpoint y relanzar requiere una acción explícita. `orchestrateUntil` también se detiene al alcanzar la etapa solicitada, sus límites o un resultado distinto de `SUCCEEDED`; los bucles no son ilimitados. Errores de permisos, entradas o persistencia pueden detener cualquier etapa.

<!-- runtime-map:sdlc:start -->
```mermaid
flowchart TD
  SDLC_start(["Sesión activa"])
  SDLC_context["ContextAgent"]
  SDLC_evidence["ProjectEvidenceResolverAgent"]
  SDLC_author["RootSpecAuthorAgent"]
  SDLC_rootcritic["RootSpecCriticAgent"]
  SDLC_rootgate{"Revisión raíz"}
  SDLC_human(["Pausa humana"])
  SDLC_spec["SpecAgent"]
  SDLC_planning["PlanningAgent: ver proceso AI"]
  SDLC_plangate{"Salida y acción"}
  SDLC_blocked(["Detenido / bloqueado"])
  SDLC_implementation["ImplementationAgent"]
  SDLC_implgate{"Continuación"}
  SDLC_critic["CriticAgent"]
  SDLC_criticgate{"Revisión código"}
  SDLC_validation["ValidationAgent"]
  SDLC_validationgate{"Clasificación"}
  SDLC_recovery(["Pausa: recovery"])
  SDLC_delivery["DeliveryAgent"]
  SDLC_decision{"Cierre habilitado"}
  SDLC_approval["Resolver aprobación de archive si corresponde"]
  SDLC_approved{"Aprobación vigente"}
  SDLC_archivecmd["Ejecutar comando archive explícito"]
  SDLC_archivegate["Verificar estado, decisión y planning_run_id vigentes"]
  SDLC_archiveok{"Gate de archive"}
  SDLC_archive["Archive y cierre según opciones"]
  SDLC_end(["Cerrado"])
  SDLC_start --> SDLC_context
  SDLC_context --> SDLC_evidence
  SDLC_evidence --> SDLC_author
  SDLC_author --> SDLC_rootcritic
  SDLC_rootcritic --> SDLC_rootgate
  SDLC_rootgate -->|"APPROVED"| SDLC_spec
  SDLC_rootgate -->|"Aclaración de negocio"| SDLC_human
  SDLC_rootgate -->|"Cambios técnicos"| SDLC_evidence
  SDLC_spec --> SDLC_planning
  SDLC_planning --> SDLC_plangate
  SDLC_plangate -->|"SUCCEEDED y RUN_IMPLEMENTATION"| SDLC_implementation
  SDLC_plangate -->|"REQUEST_HUMAN_APPROVAL"| SDLC_human
  SDLC_plangate -->|"Sin salida / rechazo / cancelación / error"| SDLC_blocked
  SDLC_implementation --> SDLC_implgate
  SDLC_implgate -->|"SUCCEEDED y RUN_CRITIC"| SDLC_critic
  SDLC_implgate -->|"Revisión humana"| SDLC_human
  SDLC_implgate -->|"No continúa"| SDLC_blocked
  SDLC_critic --> SDLC_criticgate
  SDLC_criticgate -->|"APPROVED"| SDLC_validation
  SDLC_criticgate -->|"Cambios reparables"| SDLC_implementation
  SDLC_criticgate -->|"Excede alcance"| SDLC_human
  SDLC_validation --> SDLC_validationgate
  SDLC_validationgate -->|"PASSED"| SDLC_delivery
  SDLC_validationgate -->|"Fallo reparable"| SDLC_implementation
  SDLC_validationgate -->|"Ambigüedad / decisión humana"| SDLC_human
  SDLC_validationgate -->|"Entorno / no recuperable"| SDLC_recovery
  SDLC_delivery --> SDLC_decision
  SDLC_decision -->|"Requiere aprobación"| SDLC_approval
  SDLC_decision -->|"Permitido por política"| SDLC_archivecmd
  SDLC_decision -->|"No elegible"| SDLC_blocked
  SDLC_approval --> SDLC_approved
  SDLC_approved -->|"Aprobada y vigente"| SDLC_archivecmd
  SDLC_approved -->|"Rechazada / pendiente / obsoleta"| SDLC_blocked
  SDLC_archivecmd --> SDLC_archivegate
  SDLC_archivegate --> SDLC_archiveok
  SDLC_archiveok -->|"Válido"| SDLC_archive
  SDLC_archiveok -->|"Inválido"| SDLC_blocked
  SDLC_archive --> SDLC_end
```
<!-- runtime-map:sdlc:end -->

<a id="runtime-uml"></a>

### 6. Mapa UML del runtime

El inventario de diez agentes se agrupa mediante la interfaz `Agent`. Las relaciones muestran dependencias del código; no agregan componentes futuros.

<!-- runtime-map:uml-runtime:start -->
```mermaid
classDiagram
  direction TB
  class AgentOrchestrator {
    runAgent()
    orchestrateUntil()
  }
  class Agent {
    <<interface>>
    canRun()
    run()
  }
  class PlanningAgent {
    usesAiExecution()
    getAiExecutionMode()
    run()
  }
  class ArtifactManager {
    writeAiDiagnostics()
    writePlanningAiState()
  }
  class RuntimeStore
  class ApprovalManager
  class SessionManager
  class StateEngine
  class ContextResolver
  AgentOrchestrator --> Agent : ejecuta
  Agent <|.. PlanningAgent
  AgentOrchestrator --> ArtifactManager : persiste
  AgentOrchestrator --> ApprovalManager : checkpoints
  AgentOrchestrator --> ContextResolver : contexto activo
  ContextResolver --> SessionManager
  SessionManager --> StateEngine
  SessionManager --> RuntimeStore
  ArtifactManager --> RuntimeStore
  ApprovalManager --> RuntimeStore
  ApprovalManager --> StateEngine
```
<!-- runtime-map:uml-runtime:end -->

<a id="runtime-uml-ia"></a>

### 7. Mapa UML de la capa IA

`AiExecutionRequest` es un descriptor serializable; `AiResult` es una unión de tipos. El servicio emite resultados v2. Los adapters nativos y command existen en el registro legacy, pero quedan fuera de este piloto.

<!-- runtime-map:uml-ai:start -->
```mermaid
classDiagram
  direction TB
  class PlanningAgent
  class AgentAiService {
    execute()
    getExecutionMode()
    sanitizeForPersistence()
  }
  class AiPromotionVerifier {
    register()
    verify()
  }
  class AiPromotionStore {
    readDecision()
    readEvidence()
    revoke()
  }
  class AiDeadline {
    run()
    check()
    dispose()
  }
  class AgentBackendRegistry {
    resolveForAgent()
    invoke()
  }
  class AgentBackend {
    <<interface>>
    invoke()
  }
  class OpenAICompatibleAgentBackend
  class ManualAgentBackend
  class AiExecutionRequest {
    <<type>>
    schema_version = 1
  }
  class AiResult {
    <<union>>
    selected_source
    effective_output
    candidate_output
  }
  PlanningAgent --> AgentAiService : opt-in
  AgentAiService --> AiPromotionVerifier : assisted API
  AiPromotionVerifier --> AiPromotionStore : evidencia y vigencia
  AgentAiService --> AiDeadline : plazo del servicio
  AgentAiService --> AgentBackendRegistry : resuelve e invoca
  AgentAiService ..> AiExecutionRequest : valida y registra
  AgentAiService ..> AiResult : emite v2
  AgentBackendRegistry --> AgentBackend
  AgentBackend <|.. OpenAICompatibleAgentBackend
  AgentBackend <|.. ManualAgentBackend
```
<!-- runtime-map:uml-ai:end -->

<a id="runtime-planning"></a>

### 8. Planning: modos y proceso equivalente a BPMN

| Configuración | Comportamiento | Plan consumido por Implementation |
| --- | --- | --- |
| Sin `agents.execution.planning` | Conserva ruta legacy | Baseline legacy |
| `deterministic` | Valida entradas y baseline sin invocar modelo | Baseline legacy |
| `shadow` | Compara candidato IA con baseline; persiste diagnóstico aislado | Baseline legacy |
| `assisted` | Rechazado con `mode_not_ready` | No se habilita plan nuevo |

El candidato `ExecutionPlan v2` contiene criterios/pasos con ids, dependencias, referencias de tareas, checks, evidencia, destinos justificados, riesgos y preguntas. Se comprueban ciclos, referencias y cobertura. El candidato sigue siendo diagnóstico: el flujo automático entrega el baseline legacy. Los cuatro consumidores admiten además una [entrada v2 explícita](docs/agentic-runtime/CONSUMER-PLAN-V2.md), con identidad compartida y cierre bloqueado hasta integrar evidencia viva.

Este flowchart Mermaid representa el proceso del [BPMN 2.0 editable](docs/agentic-runtime/runtime-implemented.bpmn); Mermaid no genera BPMN nativo. El modelo BPMN es descriptivo (`isExecutable=false`), con dos procesos y coordenadas de diagramación.

<!-- runtime-map:planning:start -->
```mermaid
flowchart TD
  Planning_start(["Run Planning"])
  Planning_config{"Opt-in"}
  Planning_legacy["Construir y persistir legacy; recuperar marcador previo"]
  Planning_guard["ai-state=false; revocar elegibilidad de archive"]
  Planning_prepare["Preparar entradas Planning"]
  Planning_service["AgentAiService: request, revisión, snapshot y baseline"]
  Planning_mode{"Modo habilitado"}
  Planning_invalid["Resultado sin salida: rechazo / fallo / cancelación / plazo"]
  Planning_backend{"Backend shadow"}
  Planning_manual["Exportar pedido manual sanitizado"]
  Planning_api["Invocar API: un intento"]
  Planning_candidate["Validar candidato API"]
  Planning_revalidate["Revalidar baseline dentro del plazo"]
  Planning_valid{"Baseline vigente y plazo disponible"}
  Planning_select["Seleccionar baseline; candidato solo diagnóstico"]
  Planning_envelope["Validar v2, identidad activa y modo"]
  Planning_envelopeok{"Envelope válido"}
  Planning_output{"Salida efectiva"}
  Planning_diagnostics["Persistir diagnóstico; conservar bloqueo y solicitar intervención si aplica"]
  Planning_stopped(["Detenido / intervención"])
  Planning_failed(["Run FAILED; marcador bloqueado"])
  Planning_persist["Persistir diagnósticos inmutables, plan legacy y estado"]
  Planning_continue(["Gates de dominio: continuar o pedir aprobación"])
  Planning_start --> Planning_config
  Planning_config -->|"Sin configuración"| Planning_legacy
  Planning_legacy -->|"Ruta legacy / recuperación del marcador"| Planning_continue
  Planning_config -->|"Configuración presente"| Planning_guard
  Planning_guard --> Planning_prepare
  Planning_prepare --> Planning_service
  Planning_service -->|"Preflight y baseline válidos; modo admitido"| Planning_mode
  Planning_service -->|"Precondición / configuración / modo / plazo"| Planning_invalid
  Planning_mode -->|"Deterministic"| Planning_select
  Planning_mode -->|"Shadow"| Planning_backend
  Planning_backend -->|"Manual"| Planning_manual
  Planning_backend -->|"API compatible"| Planning_api
  Planning_backend -->|"No configurado"| Planning_revalidate
  Planning_manual -->|"prepared"| Planning_revalidate
  Planning_api -->|"Respuesta / error"| Planning_candidate
  Planning_api -->|"Cancelación / plazo agotado"| Planning_invalid
  Planning_candidate -->|"Válido / inválido / error recuperable"| Planning_revalidate
  Planning_candidate -->|"Cancelación / plazo agotado"| Planning_invalid
  Planning_revalidate --> Planning_valid
  Planning_revalidate -->|"Cancelación / plazo agotado"| Planning_invalid
  Planning_valid -->|"Sí"| Planning_select
  Planning_valid -->|"No"| Planning_invalid
  Planning_select --> Planning_envelope
  Planning_envelope --> Planning_envelopeok
  Planning_envelopeok -->|"Válido"| Planning_output
  Planning_invalid -->|"Validar resultado terminal"| Planning_envelope
  Planning_output -->|"Sí"| Planning_persist
  Planning_output -->|"No"| Planning_diagnostics
  Planning_diagnostics --> Planning_stopped
  Planning_envelopeok -->|"Identidad / v1 / modo / matriz inválidos"| Planning_failed
  Planning_persist -->|"Éxito"| Planning_continue
  Planning_persist -->|"Error de escritura"| Planning_failed
```
<!-- runtime-map:planning:end -->

<a id="runtime-secuencia"></a>

### 9. Secuencia de ejecución shadow

<!-- runtime-map:sequence:start -->
```mermaid
sequenceDiagram
  participant O as Orchestrator
  participant P as PlanningAgent
  participant S as AgentAiService
  participant B as Backend
  participant A as ArtifactManager
  O->>A: ai-state=false y run activo
  Note over O,A: Revocar elegibilidad previa de archive
  O->>P: run con envelope activo
  P->>P: Preparar plan legacy y entradas
  P->>S: execute con preflight y contrato v2
  S->>S: Plazo absoluto, revisión, snapshot y baseline
  alt API disponible y preflight válido
    S->>B: Invocar una vez con señal de aborto
    B-->>S: Respuesta o error
    S->>S: Validar candidato y revalidar baseline
  else Manual
    S->>B: Preparar pedido
    B-->>S: prepared
    S->>S: Revalidar baseline
  else Error de preflight
    S->>S: Resultado sin salida
  end
  Note over S,B: Expiración o cancelación impide seleccionar salida tardía
  S-->>P: AiResult v2
  P-->>O: Envelope adaptado
  O->>O: Validar v2, identidad activa, modo y acción
  alt Envelope inválido
    O->>A: Run FAILED, conservar bloqueo
  else Envelope válido
    O->>A: Diagnósticos inmutables
    alt SUCCEEDED con salida efectiva
      O->>A: Plan legacy y marcador true
      Note over O,A: Continúan aplicando los gates humanos y de cierre
    else Sin salida o escalado
      O->>A: Mantener bloqueo y checkpoint si corresponde
    end
  end
```
<!-- runtime-map:sequence:end -->

El plazo comienza al entrar en `AgentAiService.execute`. Cubre preflight, promoción, snapshot, baseline, invocación, validación y recuperación. No incluye ranking/preparación previa de Planning ni persistencia posterior. Se aborta la señal HTTP y se deja de esperar operaciones asíncronas al vencer; JavaScript síncrono que bloquee el event loop no puede interrumpirse con ese mecanismo.

<a id="runtime-contratos"></a>

### 10. Contratos, identidad y outcomes

El contrato separa `candidate_output`, `effective_output` y `selected_source`. El request serializable v1 registra agente/run/ticket/sesión/ciclo/cambio/workspace, backend/modelo, versiones, snapshot, refs, modo, política de error, constraints y presupuesto. No contiene callbacks, señales ni prompts. Un rechazo de configuración/solicitud inválida puede registrar `request=null`.

Toda emisión y escritura nueva exige metadata de resultado **v2**. La lectura histórica v1 es explícita mediante `createAiResultReaderSchema`. Antes de persistir, el orquestador contrasta la identidad con el envelope activo y comprueba modo, salida, estado y acción; `ArtifactManager` vuelve a validar el destino de escritura.

| Outcome | Significado | Regla de continuación del piloto |
| --- | --- | --- |
| `not_invoked` | Ejecución deterministic local válida | Baseline, sujeto a gates |
| `executed_valid` | Candidato validado | En shadow continúa el baseline; candidato aislado |
| `prepared` | Pedido manual preparado | En shadow conserva baseline revalidado; no simula respuesta |
| `unavailable` | Backend no configurado | En shadow conserva baseline válido |
| `invalid_output` | Respuesta inválida por contrato/evidencia | Baseline solo si se revalida dentro del plazo |
| `failed` | Fallo de precondición, baseline o backend | Preflight fallido: sin salida. Error recuperable posterior: baseline revalidado si corresponde |
| `timed_out` | Timeout de transporte o plazo absoluto | Solo un timeout temprano del transporte admite recuperación dentro del plazo restante |
| `budget_exceeded` | Presupuesto agotado o tope monetario no garantizable | Sin salida efectiva ni fallback |
| `rejected` | Configuración, modo, contexto o solicitud no admitidos | `REJECTED` y `STOP`, sin salida |
| `cancelled` | Cancelación | `SKIPPED` y `STOP`, sin salida ni fallback |

Un resultado sin salida que requiere intervención se adapta a `ESCALATED` con `REQUEST_HUMAN_APPROVAL`. El contrato también permite un reporte de dominio escalado, pero nunca con continuación automática. Un veredicto de dominio `FAILED` no se convierte en aprobado porque la invocación haya tenido éxito. Planning persiste el plan canónico únicamente con envelope `SUCCEEDED` y salida válida.

<a id="runtime-persistencia"></a>

### 11. Persistencia y disponibilidad del plan

Dentro del runtime del cambio, cada ejecución AI tiene un directorio `agent-runs/<run_id>/` inmutable:

| Artifact | Contenido |
| --- | --- |
| `ai-invocation.json` | Metadata v2, request serializable, outcome, fase, uso/costo, diagnóstico y evidencia validada |
| `ai-comparison.json` | Comparación y disponibilidad de baseline/candidato/salida |
| `ai-candidate.json` | Solo existe cuando hay candidato validado |
| `ai-input-manifest.json` | Criterios, revisión y referencias/hashes de entrada |
| `ai-manual-request.json` | Solo para prepared: prompts y contexto sanitizados; `automatic_import=false` |
| `manifest.json` | Lista explícita de archivos; se escribe al final |

Las credenciales conocidas se redactan también en manifests y pedidos manuales; un candidato que las refleje se invalida. Las rutas y symlinks deben quedar dentro del workspace. El plan canónico sigue en `planning/execution-plan.json` y el marcador se reemplaza atómicamente en `planning/ai-state.json`.

<!-- runtime-map:state:start -->
```mermaid
stateDiagram-v2
  [*] --> Legacy: Nunca optó por AI
  Legacy --> Bloqueado: Inicia run opt-in
  Legacy --> Legacy: Replan legacy
  Disponible --> Bloqueado: Replan opt-in o recuperación
  Bloqueado --> Bloqueado: Error o resultado sin salida
  Bloqueado --> Disponible: Plan persistido y SUCCEEDED
  Disponible --> Disponible: Consumo sujeto a políticas
```
<!-- runtime-map:state:end -->

Los estados del diagrama son conceptuales: `Disponible` significa `has_effective_output=true`, no “aprobado” ni “archive permitido”. Un run opt-in o la recuperación de uno anterior bloquea primero el plan. Los flujos legacy que nunca usaron AI no crean ese marcador. Estados ilegibles bloquean el consumo.

<a id="runtime-gates"></a>

### 12. Aprobaciones, recuperación y cierre

- RootSpecCritic puede devolver a Evidence/Author por cambios técnicos o pedir aclaración humana de negocio.
- Planning opt-in exige revisión APPROVED/ACCEPTABLE del mismo hash de Root Spec y la revalida después de invocar. Una revisión histórica sin hash requiere una nueva revisión.
- Riesgo alto o ambigüedades pueden pedir aprobación aun con un baseline disponible.
- Un replan bloqueado impide ejecutar Implementation, Critic, Validation y Delivery con el plan anterior.
- Critic devuelve cambios reparables a Implementation. Validation distingue fallo reparable, decisión humana y recuperación de entorno/no recuperable. `OPEN_RECOVERY_FLOW` detiene la cadena; no hay un agente automático de recuperación implícito.
- Delivery prepara decisión y borrador. No publica en Jira ni ejecuta archive por sí mismo.
- Un replan revoca elegibilidad de archive. Decisiones/checkpoints de cierre se vinculan a `planning_run_id`; una aprobación anterior no autoriza un run nuevo. Archive revisa disponibilidad, decisión vigente y aprobación cuando corresponda.

Políticas y detalles: [AUTONOMY-POLICY](docs/agentic-runtime/AUTONOMY-POLICY.md), [estado actual](docs/agentic-runtime/CURRENT-IMPLEMENTATION.md) y [coherencia verificada](docs/agentic-runtime/RUNTIME-FLOW-COHERENCE.md).

<a id="runtime-operacion"></a>

### 13. Configuración y operación

El fragmento siguiente es un ejemplo para incorporar en la configuración global; no reemplaza el resto de los valores. Modelo/URL son placeholders y la clave se toma de una variable de entorno. Configurar shadow con un proveedor real habilita llamadas reales: las pruebas de esta entrega usan mocks.

```json
{
  "agents": {
    "routing": { "planning": "planning-api" },
    "backends": {
      "planning-api": {
        "mode": "openai_compatible",
        "base_url": "https://gateway.example.invalid",
        "model": "MODELO_DEL_PILOTO",
        "api_key_env": "PLANNING_API_KEY"
      }
    },
    "execution": {
      "planning": {
        "mode": "shadow",
        "timeout_ms": 60000,
        "max_attempts": 1,
        "max_context_bytes": 65536,
        "cost_policy": {
          "kind": "allow_unmeasured",
          "reason": "REEMPLAZAR por la decisión de costo del piloto"
        }
      }
    }
  }
}
```

`max_context_bytes` tiene máximo de 1.048.576 bytes y se aplica tanto a preparación como a prompts finales con schema/snapshot. Un exceso se rechaza sin truncar silenciosamente. El piloto admite un intento por invocación. Los costos pueden ser measured, estimated o unavailable; requieren tarifa/procedencia o supuestos explícitos. Un tope monetario estricto bloquea la llamada cuando no puede garantizarse previamente.

La [operación de promociones](docs/agentic-runtime/AI-PROMOTIONS.md) agrega `osj agent promotion schema`, `identity`, `evidence`, `register`, `show`, `verify` y `revoke`. No requiere sesión Jira ni modifica modos. El host puede referenciar `promotion_id` en la política; Planning sigue bloqueando assisted incluso con decisión válida. El servicio verifica autorización antes y después de invocar y registra ID/huella en metadata v2. Assisted sin backend rechaza sin fallback. La huella de backend usa el algoritmo 2 de headers efectivos y los reportes checks v1 se contrastan con el resumen; decisiones con huella anterior requieren revisión compatible, sin migración automática.

Con sesión/cambio activo, entradas y revisión vigente:

```bash
osj runtime status
osj runtime explain
osj agent run planning
osj orchestrate --until delivery
```

`orchestrate` puede ejecutar etapas y backends según configuración; no es un comando de inspección. El [piloto](docs/agentic-runtime/AI-PILOT-IMPLEMENTATION.md) documenta tarifas, límites y artifacts. El monitoreo local se describe en [OPERATIONS-MONITORING-BACKLOG](docs/agentic-runtime/OPERATIONS-MONITORING-BACKLOG.md); los diagramas no requieren iniciar un servidor.

<a id="runtime-pruebas"></a>

### 14. Pruebas y evidencia de coherencia

Validación local de referencia (2026-12-06): **867 tests aprobados** (799 runtime/configuración, 31 archive/cierre y 37 del colector de evidencia), build TypeScript, lint de módulos modificados y validación estricta del change. El harness integrado verificó 12 baselines y 36 candidatos mock, sin llamadas a modelos reales ni promoción. La matriz CI para macOS/Linux/Windows usa un comando común y conserva reportes por plataforma. [Evidencia actual de 867 pruebas](docs/agentic-runtime/CONSUMER-READONLY-EXECUTION.md#implementación-y-evidencia) y [pendientes de plataforma de 2.7](docs/agentic-runtime/AIC-01-TASK-2.7-VERIFICATION.md): Linux/Windows siguen sin ejecución acreditada.

| Corrección de auditoría | Evidencia |
| --- | --- |
| Recuperación y callbacks asíncronos sujetos al plazo del servicio | [agent-ai-service.test.ts](test/core/runtime/agent-ai-service.test.ts) |
| Identidad comparada con el run activo y destino de artifacts | [planning-ai-runtime.test.ts](test/core/runtime/planning-ai-runtime.test.ts), [ai-artifacts.test.ts](test/core/runtime/ai-artifacts.test.ts) |
| v1 solo para lectura; escrituras nuevas v2 | [ai-contracts.test.ts](test/core/runtime/ai-contracts.test.ts) y pruebas de integración |
| Fallo de preflight sin salida efectiva | Matriz de contratos y servicio |
| ESCALATED limitado a intervención humana | Adaptador y validador de envelopes |
| Decisiones persistentes, evidencia, revocación y CLI sin activar modos | [ai-promotion.test.ts](test/core/runtime/ai-promotion.test.ts), [servicio](test/core/runtime/ai-promotion-service.test.ts), [CLI](test/core/runtime/ai-promotion-cli.test.ts) |
| Fallback sin autorización, huellas HTTP y checks contradictorios corregidos | [Auditoría cerrada](docs/agentic-runtime/AIC-01-TASK-2.3-AUDIT.md); 32 regresiones adicionales |

Reproducir los checks principales desde la raíz del repositorio:

```bash
node build.js
npx vitest run test/core/runtime test/core/global-config.test.ts test/core/archive.test.ts test/cli/archive-routing.test.ts test/core/timer-archive-comment.test.ts test/scripts/agent-ai-verification.test.ts
node scripts/evaluate-agent-ai.mjs --runtime-shadow --include-reserved
node bin/openspec.js validate add-shared-ai-agent-capabilities --strict
python3 scripts/generate-runtime-coherence.py --check
```

Para ejecutar el conjunto y conservar evidencia comparable: `node scripts/verify-agent-ai.mjs --output "DIRECTORIO_NUEVO"`. El resultado registra plataforma, versiones, huella de fuentes y resultados de tests; rechaza omisiones inesperadas, registra los casos no aplicables declarados y nunca acredita otras plataformas por inferencia.

`validate` comprueba las specs; no acredita tests de aplicación ejecutados. `ValidationAgent` tampoco es un ejecutor universal de tests/build. Los diagramas y la trazabilidad corroboran los escenarios comprobados, sin constituir una prueba formal de todo el sistema.

<a id="runtime-backlog"></a>

### 15. Backlog, prioridades y pendientes

Tarea 2.3 implementada: [registro y verificación persistente de promociones](docs/agentic-runtime/AI-PROMOTIONS.md), con decisiones inmutables, evidencia por hash, vigencia y revocación antes/después de invocar. [Plan y cierre](docs/agentic-runtime/AIC-01-TASK-2.3-IMPLEMENTATION-PLAN.md). La tarea 2.7 está en curso: [colector, CLI nativa y evidencia macOS](docs/agentic-runtime/AIC-01-TASK-2.7-VERIFICATION.md) entregados; faltan ejecuciones nativas de Linux/Windows.

La iniciativa conserva **10/41 tareas completadas y ninguna epic cerrada**. El servicio y la conexión técnica de Planning no equivalen a evaluación real ni habilitación assisted.

| Orden | Epic / hito | Siguiente resultado necesario |
| --- | --- | --- |
| 1 | AIC-00 y AIC-01 | Aprobar corpus/protocolo del piloto y comprobar CI multiplataforma; registro persistente entregado |
| 2 | AIC-02a | Evaluar Planning con modelo real y rúbrica, latencia/costo y tres repeticiones por fixture |
| 3 | AIC-02b | Adaptar progreso y consumidores a planes v2 antes de permitir assisted |
| 4 | AIC-08 | Migrar las cuatro integraciones legacy y comprobar capacidades de runners |
| 5 | AIC-03 | Context con fuentes y evaluación propia |
| 6 | AIC-04 | Análisis de evidencia técnica con referencias verificables |
| 7 | AIC-05 | Specs y trazabilidad asistidas con persistencia controlada |
| 8 | AIC-06 | Importar verificaciones confiables y añadir diagnóstico IA |
| 9 | AIC-07 | Resúmenes/borradores de delivery y permisos de cierre auditados |

La tabla conserva el orden original de epics. La prioridad inmediata de implementación se rige por la [hoja de ruta por capas](docs/agentic-runtime/LAYERED-IMPLEMENTATION-ROADMAP.md), actualizada al 2026-12-06: perfiles, publicación y ejecución opt-in de Validation/Delivery disponibles; Implementation/Critic requieren su contrato de mutaciones. La relación de dependencias está en el [plan](docs/agentic-runtime/AI-CAPABILITIES-PLAN.md) y las [tareas](openspec/changes/add-shared-ai-agent-capabilities/tasks.md). El [protocolo del piloto](test/fixtures/agent-ai/planning/protocol.json) conserva decisiones pendientes y promoción deshabilitada. La evaluación real debe fijar responsable, backend/modelo y umbrales antes de evaluar resultados.

<a id="runtime-mantenimiento"></a>

### 16. Mapas editables y mantenimiento documental

| Recurso | Formato / propósito |
| --- | --- |
| [Flujos completos](docs/agentic-runtime/RUNTIME-FLOWS.md) | Mermaid renderizado dentro de Markdown |
| [SDLC](docs/agentic-runtime/runtime-sdlc.mmd) y [Planning](docs/agentic-runtime/runtime-planning.mmd) | Código Mermaid independiente |
| [UML y trazabilidad](docs/agentic-runtime/RUNTIME-FLOW-COHERENCE.md) | Clases, secuencia, estados y evidencia |
| [runtime-implemented.bpmn](docs/agentic-runtime/runtime-implemented.bpmn) | BPMN 2.0 descriptivo editable, dos procesos |
| [Vista SDLC](docs/agentic-runtime/runtime-sdlc.svg) y [vista Planning](docs/agentic-runtime/runtime-planning.svg) | SVG para ver o compartir |
| [Generador](scripts/generate-runtime-coherence.py) | Modelo común y comprobación de sincronización |

Mermaid, BPMN y SVG de los procesos salen del mismo modelo mantenido en el generador. Los bloques UML se mantienen en `RUNTIME-FLOW-COHERENCE.md`. Los bloques delimitados `runtime-map` de este README se sincronizan con esas fuentes:

```bash
python3 scripts/generate-runtime-coherence.py
python3 scripts/generate-runtime-coherence.py --check
```

El check verifica XML, unicidad de IDs, referencias, ramas, accesibilidad, caminos terminales y archivos/bloques generados. No sustituye validación contra el XSD oficial ni ejecución en un motor BPMN. Si cambia routing, contratos o gates, actualizar modelo y documentación, regenerar los diagramas y ejecutar las pruebas relevantes. No cambiar únicamente el dibujo ni marcar tareas completas por haberlas documentado.


<a id="runtime-progreso"></a>

### 17. Progreso por paso y verificaciones (AIC-02 / 3.5)

[Plan estructurado](docs/agentic-runtime/AIC-02-TASK-3.5-IMPLEMENTATION-PLAN.md) · [Contratos, estados, procedencia y evidencia](docs/agentic-runtime/PLAN-PROGRESS-VERIFICATION.md). Núcleo aislado entregado: progreso v2 por ids, VerificationReport v1, adaptadores de herramientas existentes, invalidación y lectura legacy_unverified. La integración operativa con consumidores sigue pendiente; Planning conserva deterministic/shadow. Historial inmutable y CLI `osj agent progress list/show` disponibles, siempre como evidencia histórica sin confianza vigente. 59 pruebas del núcleo, 30 de persistencia/CLI, 214 de coordinación, 63 de vinculación/publicación persistida, 37 de perfiles por fase, 23 del cargador de perfiles y 27 de consumidores, 867 aprobadas en total; backlog 10/41. La API explícita `AgentOrchestrator.verifyPlanningProgress` selecciona el baseline v2 vigente, ejecuta checks del host y persiste historial ligado al run. [Contrato y flujo de verificación](docs/agentic-runtime/PLANNING-PROGRESS-ORCHESTRATION.md). La API `verifyPlanningPhase` compila perfiles del host con asignaciones explícitas de fase/check/herramienta e inputs. [Políticas por fase](docs/agentic-runtime/PHASE-VERIFICATION.md). La API [verifyPlanningConsumer](docs/agentic-runtime/CONSUMER-VERIFICATION.md) repite prerrequisitos y controla inputs sellados. Carga de perfiles del proyecto y publicación explícita entregadas; asignaciones por criterio, conexión automática con fases y migración operativa pendientes.

## Docs

→ **[Runtime agéntico](#documentación-del-runtime-agéntico)**: arquitectura, agentes, contratos, diagramas, operación y evidencia<br>
→ **[Getting Started](docs/getting-started.md)**: first steps<br>
→ **[Workflows](docs/workflows.md)**: combos and patterns<br>
→ **[Commands](docs/commands.md)**: slash commands & skills<br>
→ **[CLI](docs/cli.md)**: terminal reference<br>
→ **[Jira / Tempo Happy Path Demo](docs/demo-jira-tempo-happy-path.md)**: end-to-end demo flow<br>
→ **[Supported Tools](docs/supported-tools.md)**: tool integrations & install paths<br>
→ **[Concepts](docs/concepts.md)**: how it all fits<br>
→ **[Multi-Language](docs/multi-language.md)**: multi-language support<br>
→ **[Customization](docs/customization.md)**: make it yours


## Why OpenSpec?

AI coding assistants are powerful but unpredictable when requirements live only in chat history. OpenSpec adds a lightweight spec layer so you agree on what to build before any code is written.

- **Agree before you build** — human and AI align on specs before code gets written
- **Stay organized** — each change gets its own folder with proposal, specs, design, and tasks
- **Work fluidly** — update any artifact anytime, no rigid phase gates
- **Use your tools** — works with 20+ AI assistants via slash commands

### How we compare

**vs. [Spec Kit](https://github.com/github/spec-kit)** (GitHub) — Thorough but heavyweight. Rigid phase gates, lots of Markdown, Python setup. OpenSpec is lighter and lets you iterate freely.

**vs. [Kiro](https://kiro.dev)** (AWS) — Powerful but you're locked into their IDE and limited to Claude models. OpenSpec works with the tools you already use.

**vs. nothing** — AI coding without specs means vague prompts and unpredictable results. OpenSpec brings predictability without the ceremony.

## Updating OpenSpec

**Upgrade the package**

```bash
npm install -g @fission-ai/openspec@latest
```

**Refresh agent instructions**

Run this inside each project to regenerate AI guidance and ensure the latest slash commands are active:

```bash
openspec update
```

## Usage Notes

**Model selection**: OpenSpec works best with high-reasoning models. We recommend Opus 4.5 and GPT 5.2 for both planning and implementation.

**Context hygiene**: OpenSpec benefits from a clean context window. Clear your context before starting implementation and maintain good context hygiene throughout your session.

## Contributing

**Small fixes** — Bug fixes, typo corrections, and minor improvements can be submitted directly as PRs.

**Larger changes** — For new features, significant refactors, or architectural changes, please submit an OpenSpec change proposal first so we can align on intent and goals before implementation begins.

When writing proposals, keep the OpenSpec philosophy in mind: we serve a wide variety of users across different coding agents, models, and use cases. Changes should work well for everyone.

**AI-generated code is welcome** — as long as it's been tested and verified. PRs containing AI-generated code should mention the coding agent and model used (e.g., "Generated with Claude Code using claude-opus-4-5-20251101").

### Development

- Install dependencies: `pnpm install`
- Build: `pnpm run build`
- Test: `pnpm test`
- Develop CLI locally: `pnpm run dev` or `pnpm run dev:cli`
- Conventional commits (one-line): `type(scope): subject`

## Other

<details>
<summary><strong>Telemetry</strong></summary>

OpenSpec collects anonymous usage stats.

We collect only command names and version to understand usage patterns. No arguments, paths, content, or PII. Automatically disabled in CI.

**Opt-out:** `export OPENSPEC_TELEMETRY=0` or `export DO_NOT_TRACK=1`

</details>

<details>
<summary><strong>Maintainers & Advisors</strong></summary>

See [MAINTAINERS.md](MAINTAINERS.md) for the list of core maintainers and advisors who help guide the project.

</details>



## License

MIT

<a id="runtime-consumidores-v2"></a>

### 18. Entrada dual de consumidores v1/v2

Entrega histórica de consumidores (2026-12-01, anterior a las secciones 19–20): entradas duales v1/v2 explícitas en Implementation, Critic, Validation y Delivery; identidad semántica común y rechazo de reportes incompatibles antes de ejecutar. V2 permanece unverified y bloquea archive incluso ante checkboxes completos o claims de éxito. 27 regresiones de consumidores (19 iniciales y ocho de auditoría); **596 tests locales aprobados** (536 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. El flujo automático sigue usando v1; selección/entrada desde Orchestrator, evidencia viva y vigencia entre fases pendientes. 3.5/3.6 parciales, 3.7 y 2.7 abiertas; backlog **10/41**.

[Contrato completo, matriz por agente, flujo Mermaid y próximos pasos](docs/agentic-runtime/CONSUMER-PLAN-V2.md). La marca `plan_verification` vincula el contenido del plan y declara únicamente `unverified`: no es evidencia viva ni autorización de cierre. Los mapas UML/BPMN del flujo automático conservan sus transiciones v1.

A36-C01/A36-C02 corregidos: entradas capturadas antes de validar y esperar; estrategia de tests y archivos conservados en ambos prompts v2. [Auditoría y evidencia de cierre](docs/agentic-runtime/AIC-02-TASK-3.6-CONSUMER-AUDIT.md).

<a id="runtime-preparacion-consumidores"></a>

### 19. Preparación de entradas desde Orchestrator

Registro histórico de preparación (2026-12-01, corrección del 2026-12-02 anterior al contrato de procedencia de la sección 20): `AgentOrchestrator.preparePlanningConsumerInput` selecciona el baseline v2 vigente y ensambla entradas duales con reportes locales compatibles. Selección compartida con la verificación, control de lecturas y cancelación, sin ejecutar agentes ni escribir estado. 33 regresiones (23 iniciales y diez de auditoría), 85 de coordinación y **629 tests aprobados** (569 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. `runAgent`/`orchestrateUntil` conservan v1; procedencia de reportes por run, ejecución opt-in y evidencia viva siguen pendientes. 3.5/3.6 parciales; backlog 10/41.

[Contrato, matriz de reportes, flujo y límites de vigencia](docs/agentic-runtime/PLANNING-CONSUMER-INPUT.md). La identidad del plan en un reporte no demuestra de qué ejecución provino; esta preparación no reemplaza los recibos vivos ni autoriza cierre.

Corrección de preparación (2026-12-02): A36-I01/A36-I02 cerrados con comprobación final conjunta y acotada de baseline/sesión/reportes/ausencias sin ceder antes del retorno, y cancelación comprobada tras las lecturas. Diez regresiones nuevas, 85 de coordinación y **629 tests aprobados** (569 runtime/configuración, 31 archive/cierre y 29 del colector); build, lint, mocks, specs y mapas aprobados. No se activa ejecución v2 ni assisted; 3.5/3.6 parciales y backlog 10/41. [Auditoría y evidencia](docs/agentic-runtime/AIC-02-TASK-3.6-PREPARATION-AUDIT.md).

<a id="runtime-prioridad-capas"></a>

### 20. Prioridad por capas y procedencia de reportes

Orden vigente: **procedencia → verificación/vigencia → ejecución opt-in → compatibilidad/evaluación/promoción → migración y nuevas capacidades**. Protocolo del piloto y plataformas avanzan en paralelo. El mínimo de verificación precede a la ejecución operativa; no depende de terminar todo el diagnóstico IA de Validation. [Plan completo, tareas y dependencias](docs/agentic-runtime/LAYERED-IMPLEMENTATION-ROADMAP.md).

Primera unidad implementada: `consumer_scope` y `report_provenance` en Implementation, Critic, Validation y Delivery. Reportes requeridos de otro Planning run/sesión se rechazan aunque coincida el hash del plan; el ciclo se comprueba al consumir. El feedback opcional de otra planificación/sesión se excluye con una razón y conserva su archivo. [Contrato completo y evidencia](docs/agentic-runtime/CONSUMER-REPORT-PROVENANCE.md).

Verificación: **655 tests aprobados**, 26 nuevos, sin fallos ni omisiones; build, lint, mocks, specs y mapas aprobados en macOS/Node 22. Falta acreditar Linux/Windows y Node 20. Ese siguiente paso histórico se entregó en las secciones 22 y 23; la prioridad actual está en la hoja de ruta por capas. Se mantiene `unverified`, archive v2 bloqueado y rutas automáticas v1. Backlog **10/41**; 3.5/3.6 siguen parciales.

<a id="runtime-auditoria-pruebas"></a>

### 21. Auditoría y plan de pruebas por impacto

[Auditoría del 2026-12-02 cerrada](docs/agentic-runtime/AIC-02-TASK-3.6-PROVENANCE-AUDIT.md): AP-01/AP-02/AP-03 corregidos con lectura acotada por descriptor, casos no aplicables declarados para Windows y pruebas de ciclo independientes por reporte. **676 tests aprobados** en macOS/Node 22, sin fallos ni omisiones; build, lint, mocks, specs y mapas aprobados. La evidencia original de 295/655 se conserva como histórica. Windows/Linux aún necesitan ejecución nativa.

[Plan de pruebas](docs/agentic-runtime/TEST-PLAN-BY-LAYER.md), actualizado tras la sección 26: 264 para iterar sobre contrato/perfil, 459 para procedencia persistida, 492 incluyendo cierre y 588 para verificación por fases; suite completa de 867 en hitos. No se eliminaron pruebas. El colector acepta solo las tres omisiones POSIX declaradas en Windows y conserva su razón; el workflow CI no cambió. El vínculo persistido se entrega en la sección 22 y la verificación explícita en la 23; la carga de perfiles se entrega en la sección 24 y la publicación en la 25 y la ejecución opt-in de Validation/Delivery en la 26. Siguen Implementation/Critic con su contrato de mutaciones. Backlog 10/41 y assisted bloqueado.

<a id="runtime-reportes-persistidos"></a>

### 22. Vinculación persistida de reportes y runs

`sealConsumerReport` comprueba un run productor SUCCEEDED, conserva una copia exacta del reporte y publica un recibo que vincula sus hashes e identidades. La preparación v2 exige esa vinculación en los reportes que reutiliza y vuelve a comprobar run, recibo y copia antes de retornar. Un reinicio conserva el historial; replan, archivos faltantes o alteraciones invalidan su reutilización.

[Contrato, operación, límites y evidencia](docs/agentic-runtime/CONSUMER-REPORT-BINDINGS.md). Se mantiene `unverified`: el sellado es una observación persistida del host, no evidencia viva ni autenticación del modelo. La publicación integrada con ejecución sigue pendiente; runAgent/orchestrateUntil conservan v1 y archive v2 permanece bloqueado.

**720 tests aprobados**, 44 nuevos, sin fallos ni omisiones en macOS/Node 22; build, lint, mocks, specs y mapas aprobados. Windows/Linux siguen pendientes. Continuidad: la sección 23 implementa verificación explícita y repetición entre fases. Las secciones 24 y 25 añaden carga de perfiles y publicación explícita; sigue el ciclo de ejecución opt-in. Backlog 10/41; 3.5/3.6 parciales.

<a id="runtime-verificacion-consumidores"></a>

### 23. Verificación de consumidores y vigencia entre fases

`AgentOrchestrator.verifyPlanningConsumer` conecta los inputs preparados y reportes sellados con un perfil revisado del host. Asigna la fase por rol, repite los checks del paso y sus dependencias en una sesión nueva, y comprueba la vigencia de reportes, registros, recibos y copias alrededor de cada herramienta y del historial. No reutiliza aprobados históricos. `verifyPlanningPhase` conserva su ejecución limitada a la fase.

[API, responsabilidades por consumidor, manifiestos, política y evidencia](docs/agentic-runtime/CONSUMER-VERIFICATION.md). El resultado incluye fase, estrategia y checks ejecutados; sigue siendo historial sin autoridad vigente para archive. La sección 24 añade carga de perfiles y la 25 publicación explícita; siguen las asignaciones revisadas por criterio y el ciclo de ejecución opt-in.

**744 tests aprobados**, 24 nuevos (20 iniciales y cuatro de auditoría), sin fallos ni omisiones en macOS/Node 22; build, lint, mocks, specs y mapas aprobados. Windows/Linux y Node 20 pendientes. Backlog **10/41**, 3.5/3.6 parciales; assisted y archive v2 bloqueados.

CV-01/CV-02/CV-03 corregidos: el guard incluye fuentes exclusivas del perfil hasta el retorno, la lectura de logs rechaza FIFO sin bloqueo y el mapa rol/fase es inmutable. [Auditoría y evidencia de cierre](docs/agentic-runtime/AIC-02-TASK-3.6-VERIFICATION-AUDIT.md).

<a id="runtime-perfiles-proyecto"></a>

### 24. Perfiles del proyecto por archivo y hash

`verifyPlanningConsumer` admite `profile: {ref, sha256}` además del perfil inline. El host selecciona el hash revisado; el cargador valida ruta, bytes, esquema y plan, y agrega el archivo al manifiesto y los guards. La respuesta identifica el perfil mediante profile_binding. El JSON solo referencia herramientas previamente registradas; no ejecuta comandos por sí solo.

[Uso, catálogo concreto de checks OpenSpec, manifiestos y evidencia](docs/agentic-runtime/PROJECT-VERIFICATION-PROFILES.md). Se probaron los cuatro roles y herramientas reales en fixtures. Cada plan necesita asignaciones revisadas; no se instala una política universal. La sección 25 incorpora publicación explícita y la 26 ejecución de Validation/Delivery; sigue el contrato de mutaciones de Implementation/Critic.

**783 tests aprobados**, 39 nuevos (29 iniciales y diez de auditoría); build, lint, mocks, specs y mapas en macOS/Node 22. Linux/Windows y Node 20 pendientes. Backlog **10/41**, 3.5/3.6 parciales; assisted y archive v2 bloqueados.

PF-01/PF-02/PF-03 corregidos: guard final rechaza reemplazos y cambios de enlace durante lectura, conserva herramientas propias no enumerables y aclara las escrituras de la verificación. [Cierre y evidencia](docs/agentic-runtime/AIC-02-TASK-3.6-PROFILE-AUDIT.md#cierre-de-pf-01pf-02pf-03).

<a id="runtime-publicacion-reportes"></a>

### 25. Publicación de reportes con selección activa

`AgentOrchestrator.publishConsumerReport` publica un resultado v2 ya observado de Implementation, Critic, Validation o Delivery. Exige un productor persistido SUCCEEDED y una selección vigente; prepara copias independientes y recibo, revalida las entradas y reemplaza el reporte operativo como punto de commit. Un fallo anterior conserva el destino; la limpieza posterior no revoca una publicación exitosa.

[API, archivos, flujo Mermaid, fallos, límites y evidencia](docs/agentic-runtime/CONSUMER-REPORT-PUBLICATION.md). Es el primer incremento de la capa 3: no invoca agentes ni ejecuta checks de un perfil, y el recibo permanece recorded_unverified. La sección 26 integra contexto/perfil y ciclo de vida de Validation/Delivery; sigue definir mutaciones permitidas para Implementation/Critic. runAgent/orchestrateUntil conservan v1.

**834 tests aprobados**, 51 nuevos desde el incremento de publicación (27 del almacén y 24 de integración, incluidos los cierres PUB-01/PUB-02); build, lint, mocks, specs y mapas aprobados en macOS/Node 22. Linux/Windows y Node 20 pendientes. Backlog **10/41**, 3.5/3.6 parciales; assisted y archive v2 bloqueados.

PUB-01/PUB-02 corregidos: publicación y sellado validan la estructura del reporte y establecen una barrera persistente de archive antes del recibo. El control real de cierre rechaza autorizaciones anteriores y vuelve a comprobar la barrera antes de devolver permiso. La barrera permanece ante replan, sobrescritura legacy o fallos posteriores a crearla; todavía no hay una operación para liberarla. [Auditoría y evidencia](docs/agentic-runtime/AIC-02-TASK-3.6-PUBLICATION-AUDIT.md#cierre-de-pub-01pub-02).

<a id="runtime-ejecucion-consumidores"></a>

### 26. Ejecución opt-in de Validation y Delivery

`executePlanningConsumer` ejecuta estos dos agentes con contexto capturado y permisos de lectura, registra RUNNING antes de invocar y contrasta el resultado con el plan/ciclo/productor. Después repite los checks del perfil y sus prerrequisitos, registra SUCCEEDED y publica con sello y barrera de archive. Fallos o cambios de fuentes posteriores a RUNNING llevan a FAILED si la persistencia sigue disponible; una cancelación posterior al commit no revoca un reporte ya publicado.

[API, estados, fuentes, cancelación, límites y flujo Mermaid](docs/agentic-runtime/CONSUMER-READONLY-EXECUTION.md). Los checks fallidos pueden conservarse como diagnóstico; no constituyen aprobación ni evalúan el nuevo output en memoria. Validation v2 conserva plan_v2_verification fallido y validation_result=FAILED aunque pasen los checks del perfil; SUCCEEDED solo describe la ejecución del productor. No se ejecutan acciones de cierre, Jira ni modelos por esta API. Las herramientas siguen siendo funciones confiables del host. Implementation/Critic permanecen rechazados hasta definir sus mutaciones y permisos; las rutas automáticas conservan v1.

**867 tests aprobados**, 33 nuevos desde la entrega anterior (27 iniciales y seis de auditoría); build, lint, mocks, specs y mapas aprobados en macOS/Node 22. Linux/Windows y Node 20 pendientes. Backlog **10/41**; 3.5/3.6 parciales, assisted y archive v2 bloqueados.

EXEC-01/EXEC-02/EXEC-03 corregidos: preflight completo antes de crear el run, ausencia de directorios protegida frente a enlaces rotos y validación sobre bytes capturados de specs/tareas. También pasaron **43 pruebas de validador/CLI** fuera del colector, incluidas tres nuevas. [Auditoría y evidencia](docs/agentic-runtime/AIC-02-TASK-3.6-EXECUTION-AUDIT.md).
