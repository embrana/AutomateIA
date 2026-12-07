# Ejecución opt-in de Validation y Delivery

Entrega del 2026-12-06, AIC-02/3.5–3.6, capa 3. `AgentOrchestrator.executePlanningConsumer` conecta la preparación v2, el ciclo del productor, la verificación por perfil y la publicación con sello. Admite Validation y Delivery, cuyos agentes incorporados no editan el workspace. Implementation y Critic requieren primero un contrato de mutaciones y permisos; la API rechaza esos roles.

## Uso del host

```ts
const result = await orchestrator.executePlanningConsumer({
  agent: 'validation_agent', // también delivery_agent
  selection,
  context, // AgentContext del host para este rol y el ciclo de sus reportes requeridos
  profile: { ref: 'verification/project-profile.json', sha256: reviewedHash },
  tools,
  timeoutMs: 60000,
  signal,
});
// status, run_id, run_ref, output, verification, publication
```

También admite un perfil inline y previousRecordId para enlazar historial sin reutilizar sus aprobados. Si se proporciona, su UUID y existencia dentro del ticket/change se comprueban durante preflight. El perfil debe cubrir exactamente los checks del plan y asignar una fase al rol. Los métodos de las herramientas, la selección, el perfil y el contexto se capturan antes de la primera espera. El contexto copiado excluye signal y SessionManager del caller; se construye un SessionManager nuevo que estos agentes no usan para escribir.

El contexto debe identificar el mismo workspace físico, ticket, change, sesión y rol. Su TimerSession debe coincidir con la sesión local capturada, y su ciclo con los reportes requeridos. El run_id del envelope se reemplaza por un UUID nuevo. Se fuerza L0_OBSERVE: edición de código/specs, Jira y archive quedan deshabilitados; canRunValidation solo es true para Validation.

La API usa los agentes incorporados y no hidrata Jira, selecciona backends ni ejecuta acciones de cierre. Las herramientas del perfil siguen siendo callbacks confiables registrados por el host: los flags del envelope no son un sandbox para esas funciones ni para otros procesos. El host debe declarar los archivos que sus checks necesitan y registrar herramientas apropiadas para esta fase de lectura.

## Orden de ejecución

| Paso | Comportamiento |
| --- | --- |
| Preflight | Selecciona el baseline vigente, prepara reportes sellados, valida contexto/ciclo y compila perfil/herramientas |
| Manifiesto | Captura los inputs declarados, controles y bindings; Validation agrega sus specs y la pertenencia de sus directorios; el conjunto completo debe caber en 4 MiB antes de RUNNING |
| RUNNING | Crea un registro exclusivo con UUID antes de invocar al agente |
| Agente | Ejecuta Validation o Delivery con inputs y contexto capturados |
| Resultado | Revalida fuentes y comprueba envelope, estructura, scope, ciclo y productor |
| Verificación | Repite checks de la fase y sus prerrequisitos en una sesión nueva, con guards antes/después de callbacks |
| SUCCEEDED | Persiste el productor con output_ref y referencia al historial observado |
| Publicación | Prepara sello/copias, revalida, establece la barrera de archive y reemplaza el reporte operativo |

El perfil no puede referenciar el reporte operativo anterior de este mismo rol; se rechaza también un alias existente del mismo inode, incluidas las specs agregadas automáticamente. Este control ocurre sobre el manifiesto final antes de crear RUNNING. Los checks trabajan sobre fuentes y reportes upstream, **no sobre el nuevo output que todavía está en memoria**. Ese output se valida estructuralmente y por identidad; esta entrega no implementa una evaluación semántica de su contenido mediante los checks.

```mermaid
flowchart TD
    P["Preflight y fuentes"] --> R["Run RUNNING"]
    R --> A["Agente y verificación"]
    A -->|"Error o cancelación"| F["Run FAILED"]
    A -->|"Resultado consistente"| S["Run SUCCEEDED"]
    S --> B{"Publicación con barrera"}
    B -->|"Fallo previo al commit"| F
    B -->|"Commit"| O["Reporte publicado unverified"]
```

Un error de preflight no crea un run. Una vez registrado RUNNING, el error expone ConsumerExecutionError con run_id, run_ref y cause; se intenta persistir FAILED. Si la persistencia también falla, cause incluye ambos errores y no se afirma que el estado terminal haya quedado escrito. La operación nunca sobrescribe silenciosamente un run cuya identidad/contenido cambió externamente.

## Fuentes y vigencia

Se reutiliza la captura de [verificación de consumidores](CONSUMER-VERIFICATION.md). Además, Validation captura `openspec/changes/<change>/specs/<capability>/spec.md`, las ausencias de spec.md, la ausencia del propio directorio specs y su listado de entradas. Un enlace roto no cuenta como ausencia. Un cambio de contenido, aparición/desaparición o cambio de tipo de directorio invalida la ejecución en el siguiente guard. Máximo: 256 entradas del directorio specs y 4 MiB agregados de specs; el manifiesto completo que usa VerificationSession también conserva su límite de 4 MiB.

No se captura todo el workspace. Los archivos adicionales usados por herramientas deben figurar en los perfiles del host. Los guards no son un bloqueo multiproceso. Esta API entrega los bytes capturados al validador de delta specs y al contador de tareas, sin reabrirlos dentro del agente; una lista capturada vacía no habilita fallback al disco. Las llamadas legacy sin captura conservan sus lectores. Se contrasta la vigencia de las fuentes antes/después. Los agentes de esta API no están autorizados a editar esas fuentes; la futura ejecución de Implementation/Critic necesita reglas diferentes para sus propias ediciones.

## Persistencia y resultados

El run se guarda en `agent-runs/<uuid>.json` dentro del ticket/change. Las transiciones usan archivos temporales y reemplazo completo; la creación inicial no sobrescribe un registro existente. Se compara el contenido del run antes de cada transición. Pueden quedar temporales de diagnóstico si falla su limpieza; no vuelven exitosa una transición fallida.

Además de los campos del runtime, el registro identifica planning_run_id, profile_binding (null para perfil inline) y verification_ref cuando hay historial. SUCCEEDED agrega output_ref. Si falla la publicación antes del commit, la API intenta reemplazar ese estado por FAILED, sin output_ref, y conserva la referencia al historial si ya existía. Un recibo huérfano no convierte ese run FAILED en consumible.

SUCCEEDED describe la ejecución del productor. El ValidationAgent incorporado agrega siempre el check fallido plan_v2_verification para entradas v2: su validation_result es FAILED y archive_eligible es false, incluso cuando las specs, tareas y checks del perfil pasan. Los checks del perfil se ejecutan después y no reescriben ese output. El resultado del agente y los checks fallidos son diagnósticos publicables en esta fase de lectura. El retorno contiene el historial, los checks ejecutados y el resultado de publicación, siempre sin autoridad vigente para cierre. No se ejecutan automáticamente recommended_next_action, aprobaciones, comentarios ni worklogs.

## Cancelación y límite de tiempo

El plazo absoluto empieza al recibir la llamada. Por defecto son 60 segundos, configurables entre 1 y 300000 ms. Una señal del caller o el vencimiento aborta la selección; se vuelve a comprobar antes de invocar, entre etapas y antes de publicar. La API deja de esperar un agente o una herramienta que ignore la señal y rechaza su salida tardía.

No fuerza la terminación del callback ni revierte sus efectos. Un callback ya iniciado puede finalizar en segundo plano; la verificación puede dejar diagnósticos históricos, pero no se inicia el siguiente check ni se publica su resultado como output efectivo de esta ejecución. El plazo limita la aceptación de resultados, no garantiza preempción de código síncrono o del filesystem.

El commit lo controla ConsumerReportStore. No se compite con la cancelación durante la limpieza posterior al rename: si el reporte ya fue reemplazado, se devuelve SUCCEEDED y published=true, con cleanup_pending cuando corresponda. La barrera de archive permanece.

## Alcance y siguiente unidad

`runAgent` y `orchestrateUntil` conservan v1. La API explícita nueva no modifica automáticamente estados de ticket/change ni ciclos globales, y no libera la barrera de archive. Assisted continúa bloqueado. Backlog **10/41**, tareas 3.5/3.6 parciales.

Próxima unidad: contrato y ejecución de Implementation/Critic con separación explícita entre controles que deben permanecer invariables y archivos que el agente puede modificar. Incluye capacidades/permisos de command/direct_edit cuando se habiliten, verificación posterior de los nuevos bytes y enlace con este ciclo de publicación. La promoción y el cierre v2 continúan siendo trabajo separado.

## Implementación y evidencia

- [Ciclo de ejecución](../../src/core/runtime/planning/ConsumerExecution.ts).
- [Captura de specs de Validation](../../src/core/runtime/planning/ConsumerValidationInputs.ts).
- [Preparación compartida de verificación](../../src/core/runtime/planning/ConsumerVerification.ts).
- [Regresiones de coordinación](../../test/core/runtime/planning-progress-coordinator.test.ts).

**867 tests aprobados**, 33 nuevos desde publicación (27 iniciales y seis de auditoría): 799 runtime/configuración, 31 archive/cierre y 37 del colector, sin fallos ni omisiones. Hay 214 pruebas de coordinación. Build, lint de los cinco módulos productivos modificados en la auditoría, mocks, specs estrictas y mapas aprobados en macOS arm64 / Node 22.14.0. Linux/Windows y Node 20 siguen sin ejecución acreditada. Las pruebas cubren los dos roles y ambos formatos de perfil, ciclo/contexto, captura de valores, permisos, RUNNING antes de invocar, fallos de agentes/envelopes/estructura, replan, cambios de fuentes/specs, cancelación/deadline, respuestas tardías, persistencia y publicación fallida y cancelación posterior al commit.


- [Reporte de cierre](evidence/aic-02-3.6/macos-2026-12-06-execution-corrected/verification.json).
- [Resultados individuales](evidence/aic-02-3.6/macos-2026-12-06-execution-corrected/tests.json).
- [Manifiesto de fuentes](evidence/aic-02-3.6/macos-2026-12-06-execution-corrected/source-inputs.json).
- [Lint](evidence/aic-02-3.6/macos-2026-12-06-execution-corrected/lint.txt).

El reporte conserva task=AIC-01/2.7 por utilizar el colector común. Es la regresión seleccionada del runtime IA, no toda la suite del repositorio. Los tickets y herramientas de las fixtures usan respuestas locales/mock; no se evaluaron modelos reales ni se publicó en servicios externos.

[Auditoría EXEC-01/EXEC-02/EXEC-03](AIC-02-TASK-3.6-EXECUTION-AUDIT.md): seis casos reproducidos antes del fix y aprobados después. Además pasaron 43 pruebas del validador/CLI, incluidas tres nuevas, fuera del colector.
