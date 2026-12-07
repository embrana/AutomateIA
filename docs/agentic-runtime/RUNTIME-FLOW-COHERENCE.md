# Coherencia del runtime: Mermaid, UML y BPMN

Verificado localmente: **2026-11-19**. Este documento describe el código presente en el workspace y las correcciones de la última auditoría. Es una arquitectura de **orquestación centralizada de agentes especializados**, con transiciones deterministas, estado y artifacts persistidos, políticas de autonomía y checkpoints humanos. No hay delegación libre entre agentes: `AgentOrchestrator` decide qué ejecutar mediante estados, gates y `recommended_next_action`.

## Abrir los mapas

- [Flujo completo Mermaid: SDLC y Planning AI](RUNTIME-FLOWS.md).
- [BPMN 2.0 editable, con dos procesos y coordenadas de diagramación](runtime-implemented.bpmn).
- [Vista BPMN del SDLC](runtime-sdlc.svg) y [vista BPMN de Planning](runtime-planning.svg).
- Fuentes Mermaid: [SDLC](runtime-sdlc.mmd), [Planning](runtime-planning.mmd).
- Los mapas UML de clases, secuencia y estados están incluidos debajo.

Los dos flujos Mermaid y las dos vistas SVG se generan desde el mismo modelo que el XML BPMN, para evitar que sus ramas diverjan. El generador también sincroniza los seis diagramas del [README](../../README.md#documentación-del-runtime-agéntico), tomando los bloques UML de este documento. El XML es descriptivo (`isExecutable=false`): no instala ni presupone un motor BPMN. Abrirlo en un modelador BPMN permite inspeccionar y editar sus procesos; las modificaciones permanentes deben hacerse en el [generador](../../scripts/generate-runtime-coherence.py) y regenerarse.

## Cinco correcciones verificadas

| Hallazgo | Comportamiento corregido | Evidencia permanente |
| --- | --- | --- |
| Recuperación fuera del timeout | Un plazo absoluto del servicio cubre preflight, promoción, snapshot, baseline, invocación, validación y recuperación. Agotarlo o cancelar devuelve salida null; se aborta la señal del backend. | [agent-ai-service.test.ts](../../test/core/runtime/agent-ai-service.test.ts): recuperación colgada con timeout, presupuesto y cancelación; callbacks previos colgados; timeout de transporte recuperable |
| Identidad válida internamente pero ajena al run activo | Antes de persistir se comparan agente/run/ticket/sesión/ciclo/cambio/workspace y modo esperado con el envelope activo. ArtifactManager vuelve a comprobar el destino. | [planning-ai-runtime.test.ts](../../test/core/runtime/planning-ai-runtime.test.ts): identidades adulteradas, modo y ausencia de diagnósticos; [ai-artifacts.test.ts](../../test/core/runtime/ai-artifacts.test.ts): destinos ajenos |
| Resultado v1 aceptado como ejecución nueva | El validador de emisión/persistencia exige v2. La lectura histórica usa explícitamente `createAiResultReaderSchema`; no inventa contexto faltante. | [ai-contracts.test.ts](../../test/core/runtime/ai-contracts.test.ts), integración Planning y artifacts |
| Fallo de preflight con baseline efectivo | Los errores de preflight no seleccionan salida. `not_invoked` y `unavailable` son resultados locales permitidos con baseline validado, no excepciones para un preflight fallido. | Matriz de [ai-contracts.test.ts](../../test/core/runtime/ai-contracts.test.ts) |
| ESCALATED podía continuar automáticamente | Puede conservar un reporte de dominio, pero su única acción válida es `REQUEST_HUMAN_APPROVAL`. El adaptador y el validador aplican la misma regla. | Adaptación y rechazo de escalación con `RUN_IMPLEMENTATION_AGENT` en [ai-contracts.test.ts](../../test/core/runtime/ai-contracts.test.ts) |

La escalación con reporte es capacidad del contrato común. Planning actualmente persiste su plan canónico solo cuando el envelope es `SUCCEEDED`; permitir un reporte escalado en el contrato no habilita automáticamente su consumo.

## Flujo y gates globales

El [Mermaid completo](RUNTIME-FLOWS.md) representa los diez agentes y los retornos realmente implementados. Se interpreta con estas reglas del [orquestador](../../src/core/runtime/orchestration/AgentOrchestrator.ts):

1. Una sesión/ticket activo y los artifacts de entrada determinan la siguiente etapa. El ingreso mediante `purpose --import` y los helpers OPSX alimenta ese estado; no constituye otro agente IA.
2. Los checkpoints pendientes pueden impedir `orchestrateUntil`. Cada ejecución verifica `canRun`, permisos y estado. Cualquier error o estado distinto de `SUCCEEDED` detiene la cadena.
3. `orchestrateUntil` se detiene al alcanzar la etapa solicitada, si no existe siguiente agente, o al alcanzar el límite de pasos. Los bucles dibujados no son ciclos ilimitados ni garantizan que una sola llamada llegue al cierre.
4. RootSpecCritic: aprobado → Spec; aclaración de negocio → humano; los otros cambios → Evidence → Author → nueva revisión.
5. Planning exige revisión raíz aceptada con hash vigente en la ruta opt-in. Riesgo alto o ambigüedades requieren intervención aunque exista un baseline válido.
6. Critic: aprobado → Validation; cambios reparables → Implementation; exceso de alcance que requiere aprobación → humano. Validation: PASSED → Delivery; fallo reparable → Implementation; ambigüedad/decisión humana → pausa; entorno/no recuperable → `OPEN_RECOVERY_FLOW`. Esta última acción detiene la orquestación: no se inventa un agente de recuperación automático.
7. Delivery prepara resumen y decisión. No publica por sí mismo en Jira ni ejecuta archive. El comando de archive es explícito y aplica sus opciones, controles de vigencia y aprobaciones.
8. Un replan opt-in o la recuperación de uno anterior coloca `has_effective_output=false` y revoca elegibilidad de archive antes de ejecutar. Mientras esté bloqueado, Implementation, Critic, Validation y Delivery no pueden consumir el plan anterior. Una nueva disponibilidad de Planning tampoco reactiva decisiones antiguas de cierre.

Los nodos terminales “pausa” representan el fin de esa ejecución/orquestación. Resolver un checkpoint y relanzar es una acción explícita posterior; no se dibuja como reanudación autónoma. Los errores comunes de lectura/escritura o permisos detienen cualquier etapa, aunque no se repita una flecha de error en cada nodo del SDLC.

## Conexiones efectivas a IA

| Agente | Ruta actual | Conexión de backend | Papel de su resultado |
| --- | --- | --- | --- |
| ContextAgent | Determinista | Ninguna | Contexto normalizado |
| ProjectEvidenceResolverAgent | Determinista | Ninguna | Evidencia del repositorio |
| RootSpecAuthorAgent | Legacy con backend opcional | Registro; requiere ruta explícita, sin default backend | Borrador raíz combinado con reglas locales |
| RootSpecCriticAgent | Legacy con backend opcional | Registro; requiere ruta explícita, sin default backend | Revisión con hallazgos y control local |
| SpecAgent | Determinista | Ninguna | Artifacts del cambio OpenSpec |
| PlanningAgent | Legacy determinista; nueva ruta D/S opt-in | Servicio común → API compatible con OpenAI o manual | Baseline canónico; candidato v2 aislado en shadow |
| ImplementationAgent | Legacy con backend opcional | Registro; permite default backend | Propuesta/edición según transporte y controles existentes |
| CriticAgent | Legacy con backend opcional | Registro; permite default backend | Revisión de implementación y hallazgos |
| ValidationAgent | Determinista | Ninguna | Clasificación y reporte de validación actual |
| DeliveryAgent | Determinista | Ninguna | Resumen y decisión de cierre |

El [registro](../../src/core/runtime/agent-backends/BackendRegistry.ts) tiene adapters `openai_compatible`, `anthropic_native`, `gemini_native`, `command` y `manual`. La ruta nueva del piloto admite solo los dos transportes indicados para Planning; disponer de un adapter no significa que todos los agentes lo consuman. `command` ejecuta un runner configurado; no equivale a integración nativa con una aplicación desktop. `manual` exporta un pedido sanitizado para trasladarlo a una herramienta, sin importación automática de su respuesta ni control del escritorio.

## UML: clases del runtime

Las relaciones expresan dependencias del código, no una migración ya terminada. Se agrupan los diez agentes mediante la interfaz real `Agent`; su inventario está en la tabla anterior.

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

## UML: subsistema IA y adapters

`AiExecutionRequest` es el descriptor serializable v1. `AiResult` es una unión discriminada por `selected_source`; las ejecuciones nuevas requieren metadata v2. `AiAgentResultEnvelope` es otra unión de TypeScript, no una clase instanciada. `AiAgentResult.ts` contiene las funciones que la construyen y validan.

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

Los tres adapters restantes existen en el registro legacy y están excluidos del servicio piloto; se omiten de este segundo diagrama para no insinuar que Planning los admite.

## UML: secuencia de Planning shadow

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

La secuencia resume los casos principales; deterministic y backend no configurado están detallados en el flujo Mermaid/BPMN. Ningún diagnóstico válido de fallo se confunde con un envelope adulterado: el primero se registra; el segundo se rechaza antes de escribir el plan o sus diagnósticos.

## UML: disponibilidad del plan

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

Estos son estados conceptuales del marcador de Planning, no nuevos valores del enum de tickets. `Disponible` corresponde a `has_effective_output=true`; no significa “aprobado por humano” ni “archive permitido”. Un replan legacy después de usar AI también atraviesa el bloqueo de recuperación. Los estados ilegibles se tratan como bloqueo.

## Matriz operativa del piloto

| Situación | Outcome / selección | Persistencia y continuación |
| --- | --- | --- |
| Sin `agents.execution.planning` | Ruta legacy, sin AiResult | Plan legacy; respeta riesgo y ambigüedades |
| Deterministic válido | not_invoked / deterministic | Plan legacy y diagnóstico v2 |
| Shadow con candidato válido | executed_valid / deterministic | Candidato v2 aislado; Implementation recibe baseline legacy |
| Shadow manual | prepared / deterministic | Pedido sanitizado; no se simula invocación ni importación |
| Shadow sin backend | unavailable / deterministic | Solo después de validar/revalidar baseline |
| Error o timeout de transporte recuperable dentro del plazo | failed, invalid_output o timed_out / deterministic | Baseline revalidado antes del vencimiento |
| Preflight fallido | failed o rejected / null | No plan nuevo; bloqueo y acción terminal/humana |
| Plazo absoluto o presupuesto agotado | timed_out o budget_exceeded / null | No recuperación posterior al plazo |
| Cancelación | cancelled / null | SKIPPED y STOP; sin fallback |
| Assisted en Planning | rejected / null | mode_not_ready; no invoca |
| Identidad/v1/matriz adulterada | Excepción del validador | Run FAILED; no persiste plan ni diagnósticos falsos |

El servicio genérico usa un verificador persistente por defecto; los tests de assisted crean evidencia sintética en workspaces temporales. Esto no lo habilita en Planning. `ESCALATED` con reporte y la selección `deterministic_fallback` son capacidades del contrato, no nuevas rutas productivas del piloto.

## Trazabilidad y alcance de la confirmación

| Control | Código principal | Pruebas |
| --- | --- | --- |
| Orden, loops, pausas y checkpoint | [AgentOrchestrator](../../src/core/runtime/orchestration/AgentOrchestrator.ts) | agent-orchestrator, orchestrate-summary, orchestrate-live-feedback |
| Plazo común y aborto | [AiDeadline](../../src/core/runtime/agent-backends/AiDeadline.ts), [AgentAiService](../../src/core/runtime/agent-backends/AgentAiService.ts) | agent-ai-service, ai-api-cancellation |
| Matriz, versiones y envelope | [ai-contracts](../../src/core/runtime/agent-backends/ai-contracts.ts), [AiAgentResult](../../src/core/runtime/agent-backends/AiAgentResult.ts) | ai-contracts, planning-ai-runtime |
| Candidato aislado, hashes, destinos y revisión | [PlanningAiContract](../../src/agents/planning/PlanningAiContract.ts), [PlanningAgent](../../src/agents/planning/PlanningAgent.ts) | planning-ai-contract, ai-context, planning-ai-runtime |
| Destino, inmutabilidad y redacción | [ArtifactManager](../../src/core/runtime/artifacts/ArtifactManager.ts) | ai-artifacts, planning-ai-runtime |
| Cierre y aprobación vigentes | [ApprovalManager](../../src/core/runtime/approvals/ApprovalManager.ts), [ArchiveCommand](../../src/core/archive.ts) | planning-ai-runtime, archive, archive-routing, timer-archive-comment |

Validación local: **569 tests aprobados** (509 runtime/configuración + 31 archive/cierre + 29 del colector), build TypeScript y lint de los módulos cambiados. El harness integrado cubre 36 invocaciones mock sobre 12 casos; no hubo llamadas a modelos reales. El generador verifica estructura XML, unicidad de IDs, referencias, ramas, accesibilidad de nodos, caminos terminales y equivalencia de los archivos generados. No se validó el XML contra el XSD oficial ni se ejecutó en un motor BPMN.

Los diagramas son una reconstrucción revisada contra código y pruebas, no una prueba formal de todo comportamiento. El plazo nuevo comienza al entrar en `AgentAiService.execute`: no cubre el ranking de archivos ni la preparación que Planning hace antes de llamarlo, ni la persistencia posterior. Las operaciones asíncronas se abandonan al vencer; callbacks cooperativos reciben controles indirectos, y la llamada HTTP recibe AbortSignal. No se puede interrumpir código JavaScript síncrono que bloquee el event loop.

El registro/verificador persistente y su CLI cierran 2.3: **10/41 tareas completadas** y ninguna epic cerrada. Siguen pendientes la evaluación con modelo real, adaptar consumidores a planes v2 y comprobar Windows/Linux. [Flujo Mermaid, contratos y límites de promoción](AI-PROMOTIONS.md). SDLC y Planning conservan su topología: el gate de modo sigue rechazando assisted antes de consultar una promoción; por eso no se agrega una ruta assisted habilitada al BPMN.

## Regenerar y comprobar

```sh
python3 scripts/generate-runtime-coherence.py
python3 scripts/generate-runtime-coherence.py --check
node build.js
npx vitest run test/core/runtime test/core/global-config.test.ts test/core/archive.test.ts test/cli/archive-routing.test.ts test/core/timer-archive-comment.test.ts
node scripts/evaluate-agent-ai.mjs --runtime-shadow --include-reserved
node bin/openspec.js validate add-shared-ai-agent-capabilities --strict
```

El modelo está mantenido en código Python; no se extrae automáticamente de TypeScript. Si cambia el routing, los gates o el contrato, revisar la trazabilidad, actualizar nodos/ramas y volver a generar Mermaid/BPMN/SVG antes de considerar coherentes los mapas.

Auditoría 2.3 cerrada: selección assisted siempre sujeta a autorización, huellas HTTP con normalización compartida (algoritmo 2) y checks v1 vinculados/contrastados con cada ensayo. Las 32 nuevas regresiones elevan el total a 367. [Detalle del cierre](AIC-01-TASK-2.3-AUDIT.md). El flujo operativo de Planning permanece D/S; su BPMN no incorpora una ruta assisted habilitada.

Avance 2.7: verificación nativa macOS con CLI en rutas con espacios/Unicode, reporte de tests sin omisiones y huella de inputs estable. [Evidencia y alcance](AIC-01-TASK-2.7-VERIFICATION.md). Linux/Windows continúan pendientes; la topología operativa y el estado 10/41 se conservan.

Entrega aislada 3.5 (2026-11-20): contratos/cálculo de progreso y verificación por paso disponibles como módulos internos; todavía no se conectan al flujo operativo dibujado. [Relaciones del núcleo y evidencia](PLAN-PROGRESS-VERIFICATION.md). Por eso los diagramas operativos conservan sus transiciones y gates v1; migración de consumidores pendiente.

Persistencia 3.5 (2026-11-20): PlanProgressStore y comandos list/show disponibles como API del host y consulta histórica; no hay nueva transición operativa en el orquestador. Los diagramas de flujo existentes conservan sus gates. [Historial y límites](PLAN-PROGRESS-VERIFICATION.md).

Verificación coordinada (2026-11-21): [flujo Mermaid complementario y contrato](PLANNING-PROGRESS-ORCHESTRATION.md) para la API explícita verifyPlanningProgress del orquestador. No es una transición automática del SDLC ni consume candidatos IA; los procesos BPMN y gates existentes conservan su topología. 51 regresiones de coordinación cubren identidad activa, fuentes, productores, cancelación y reemplazo de selección.

Perfiles por fase (2026-11-22): [verifyPlanningPhase](PHASE-VERIFICATION.md) compila política, selección de checks y manifiesto antes de delegar al coordinador. La selección es explícita del host; no introduce transiciones automáticas ni modifica BPMN/gates. Evidencia actual: 566 tests locales aprobados.

Entrega inicial de consumidores (2026-12-01, anterior a la corrección A36-C01/A36-C02): entradas duales v1/v2 explícitas en Implementation, Critic, Validation y Delivery; identidad semántica común y rechazo de reportes incompatibles antes de ejecutar. V2 permanece unverified y bloquea archive incluso ante checkboxes completos o claims de éxito. 19 regresiones nuevas; **588 tests locales aprobados** (528 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. El flujo automático sigue usando v1; selección/entrada desde Orchestrator, evidencia viva y vigencia entre fases pendientes. 3.5/3.6 parciales, 3.7 y 2.7 abiertas; backlog **10/41**. [Contrato, flujo y siguiente bloque](CONSUMER-PLAN-V2.md).

Corrección de consumidores (2026-12-01): A36-C01/A36-C02 cerrados; copia propia de la entrada antes de validar y esperar, y hints v1 explícitos en los prompts v2 de Implementation/Critic. Ocho regresiones nuevas, 27 de consumidores y **596 tests locales aprobados** (536 runtime/configuración, 31 archive/cierre y 29 del colector). Build, lint, harnesses mock, specs y mapas aprobados. Integración automática/evidencia viva pendientes; 3.5/3.6 parciales y backlog 10/41. [Cierre de auditoría](AIC-02-TASK-3.6-CONSUMER-AUDIT.md).

Registro histórico de preparación (2026-12-01, anterior al contrato de procedencia): `AgentOrchestrator.preparePlanningConsumerInput` selecciona el baseline v2 vigente y ensambla entradas duales con reportes locales compatibles. Selección compartida con la verificación, control de lecturas y cancelación, sin ejecutar agentes ni escribir estado. 23 regresiones nuevas, 75 de coordinación y **619 tests aprobados** (559 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. `runAgent`/`orchestrateUntil` conservan v1; procedencia de reportes por run, ejecución opt-in y evidencia viva siguen pendientes. 3.5/3.6 parciales; backlog 10/41. [Contrato y siguientes pasos](PLANNING-CONSUMER-INPUT.md).

Corrección de preparación (2026-12-02): A36-I01/A36-I02 cerrados con comprobación final conjunta y acotada de baseline/sesión/reportes/ausencias sin ceder antes del retorno, y cancelación comprobada tras las lecturas. Diez regresiones nuevas, 85 de coordinación y **629 tests aprobados** (569 runtime/configuración, 31 archive/cierre y 29 del colector); build, lint, mocks, specs y mapas aprobados. No se activa ejecución v2 ni assisted; 3.5/3.6 parciales y backlog 10/41. [Cierre](AIC-02-TASK-3.6-PREPARATION-AUDIT.md).

Cierre PUB-01/PUB-02 (2026-12-04): publish/seal validan el payload por rol y establecen una barrera persistente de archive antes de publicar el recibo. Gobernanza y resolución de aprobaciones bloquean autoridad anterior; chequeo final síncrono antes de permitir. La barrera se conserva tras fallos posteriores, replan y sobrescritura legacy, sin liberación automática. Lectura de vínculos y consumidores v2 rechazan reportes estructuralmente inválidos. **834 tests aprobados** (766 runtime/configuración, 31 archive/cierre, 37 colector), 21 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](AIC-02-TASK-3.6-PUBLICATION-AUDIT.md#cierre-de-pub-01pub-02). Sigue pendiente el ciclo de ejecución opt-in; 3.5/3.6 parciales y backlog 10/41.

Ejecución de lectura (2026-12-06): `executePlanningConsumer` admite Validation/Delivery con contexto/perfil capturados, ciclo validado, permisos restringidos y run exclusivo RUNNING antes de invocar. Revalida resultado, fuentes y specs; repite checks con prerrequisitos, liga su historial al productor y publica con sello/barrera. Fallos previos al commit llevan a FAILED si la persistencia sigue disponible; cancelación/deadline descartan salidas tardías. SUCCEEDED y checks históricos no autorizan cierre. **861 tests aprobados** (793 runtime/configuración, 31 archive/cierre, 37 colector), 27 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, límites y evidencia](CONSUMER-READONLY-EXECUTION.md). Sigue el contrato de mutaciones y ejecución de Implementation/Critic; 3.5/3.6 parciales y backlog 10/41.

Auditoría de ejecución (2026-12-06): EXEC-01/EXEC-02/EXEC-03 corregidos. El preflight comprueba historial, límite combinado y alias de specs antes del run; se controla la ausencia del directorio y Validation usa los bytes capturados de specs/tareas. **867 pruebas del colector y 43 del validador/CLI aprobadas**, seis regresiones de ejecución y tres de compatibilidad nuevas. [Hallazgos y evidencia](AIC-02-TASK-3.6-EXECUTION-AUDIT.md). Sin cierre adicional de tareas ni cambio de gates.
