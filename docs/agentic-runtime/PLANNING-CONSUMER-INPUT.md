# Preparación de entradas v2 desde Orchestrator

Estado revisado al 2026-12-07: [ejecución de Validation/Delivery y evidencia vigente](CONSUMER-READONLY-EXECUTION.md). Las notas de entregas anteriores conservan sus conteos y pendientes históricos; la prioridad actual es el contrato de mutaciones de Implementation/Critic.


Entrega del 2026-12-01, continuación parcial de AIC-02/3.6. `AgentOrchestrator.preparePlanningConsumerInput` prepara entradas duales para Implementation, Critic, Validation y Delivery a partir de artefactos locales. El host ya no necesita elegir y ensamblar manualmente el baseline y los reportes. La API es explícita y de solo lectura; `runAgent` y `orchestrateUntil` conservan su ruta v1.

## Contrato

```ts
const prepared = await orchestrator.preparePlanningConsumerInput({
  agent: 'implementation_agent',
  selection: {
    ticket_key, change_name, planning_run_id,
    plan_id, revision, plan_sha256,
  },
  signal, // opcional
});
// prepared.agent, prepared.selection, prepared.input, prepared.excluded_feedback, prepared.report_bindings
```

`agent` admite únicamente los cuatro consumidores. Los seis campos de selection son obligatorios; corresponden al contrato de [selección de progreso](PLANNING-PROGRESS-ORCHESTRATION.md). La API captura agente/selección antes de la primera espera y propaga la señal de cancelación. El tipo de `prepared.input` corresponde al agente solicitado.

La preparación devuelve una copia de contexto normalizado, plan legacy, plan v2, consumer_scope y reportes aplicables. No llama a `Agent.run`, no devuelve un envelope de ejecución, no persiste reportes, no crea historial de progreso ni modifica configuración, ciclos, aprobaciones o gates. Tampoco hidrata Jira ni ejecuta productores de verificación/backends.

## Selección compartida

`PlanningProgressCoordinator.select` contiene las comprobaciones compartidas con `verifyPlanningProgress` y `verifyPlanningPhase`:

- Sesión activa leída desde el workspace del orquestador, con comparación física de raíces y correspondencia de ticket/change; no depende del cwd global.
- Run Planning `SUCCEEDED`, estado con salida efectiva y metadata de invocación coherente con run/sesión/ciclo/workspace.
- Origen seleccionado `deterministic` en modo deterministic o shadow. El candidato shadow no se adopta.
- Coincidencia de plan_id, revision y hash del baseline con selection; Root Spec y revisión aprobada vigentes, criterios y task IDs compatibles con el manifiesto.
- Concordancia del baseline con el plan legacy en objetivo, riesgo, rollback y pasos. También valida los campos de hints legacy y el contexto normalizado que se devolverán.

Las comprobaciones de vigencia se repiten después de leer los reportes. Los controles no bloquean el filesystem: la preparación constata una selección y lecturas compatibles durante la llamada, sin prometer atomicidad frente a procesos externos.

## Reportes por consumidor

| Agente | Reportes leídos | Si faltan |
| --- | --- | --- |
| Implementation | Critic y Validation anteriores | Son opcionales; no se inventan ni migran |
| Critic | Implementation | Error |
| Validation | Implementation y Critic | Error |
| Delivery | Implementation, Critic y Validation | Error |

Los reportes presentes y el archivo de sesión local se capturan con contención de rutas, comprobación de archivo regular y un límite agregado de 4 MiB. La selección de Planning tiene un límite independiente de 4 MiB. La API comprueba JSON, la marca `plan_verification` y `report_provenance` contra el plan y scope seleccionados, incluyendo hash semántico y estado `unverified`; valida además la estructura requerida del payload por rol mediante ConsumerReportSchema. Esa validación no certifica la verdad de las afirmaciones de dominio. Los consumidores conservan sus controles propios.

Un reporte legacy o v2 sin procedencia presente se rechaza: no se descarta silenciosamente ni se le agrega una marca v2. Los archivos opcionales que estaban ausentes se vuelven a comprobar; si aparecen durante la preparación, la llamada falla con `planning_consumer_reports_changed`. También se revalidan los hashes de los reportes capturados y la selección de Planning. Tras la última espera, `PlanningInputGuard` comprueba conjuntamente baseline, sesión, reportes y ausencias sin ceder al event loop antes del retorno. Sus lecturas sincrónicas verifican contención, archivo regular, tamaño capturado y hash, y se acotan al máximo de 4 MiB por snapshot; el buffer admite un solo byte adicional para detectar crecimiento. En POSIX abre con O_NONBLOCK/O_NOFOLLOW y verifica el descriptor para rechazar FIFO sin esperar. Un cambio detectado exige preparar nuevamente. Desde la corrección AP-01, la captura y cada revalidación asíncrona usan AiContextFile: tipo/identidad por descriptor, límite de bytes, contención y apertura POSIX no bloqueante. La cancelación se comprueba alrededor de las lecturas por descriptor y al comienzo/final del cierre sincrónico; una señal abortada produce `planning_progress_cancelled`. Este cierre no bloquea cambios de otros procesos ni otorga vigencia durable.

## Flujo

```mermaid
flowchart TD
    H["Host: agente y selección explícita"] --> P{"Baseline vigente y revisado"}
    P -->|"No"| X["Rechazar preparación"]
    P -->|"Sí"| R["Capturar reportes requeridos y opcionales"]
    R --> V{"Identidad y lecturas compatibles"}
    V -->|"No"| X
    V -->|"Sí"| I["Devolver selección y entrada dual"]
```

Este diagrama representa preparación de datos. No agrega una transición automática al SDLC ni cambia los mapas UML/BPMN operativos.

## Límites de vigencia y siguientes tareas

La entrada incorpora `consumer_scope` y los agentes emiten `report_provenance`; se comprueban workspace, ticket, change, sesión, Planning run y productor esperado. Los reportes requeridos de un run anterior se rechazan aunque el contenido del plan no cambie. El feedback opcional válido de otro Planning run/sesión se excluye con `excluded_feedback`, conservando su archivo y controles de lectura. Otro workspace/ticket/change, rol o metadata interna incoherente produce error. El ciclo de los reportes requeridos se compara al ejecutar el consumidor, no durante la preparación, que desconoce su futuro envelope. [Contrato completo](CONSUMER-REPORT-PROVENANCE.md).

La metadata aislada no acredita la ejecución. Para los reportes reutilizados, la preparación valida primero su estructura por rol y exige el [sellado persistido](CONSUMER-REPORT-BINDINGS.md): registro SUCCEEDED, identidad y hashes coincidentes entre run, recibo, copia inmutable y reporte operativo. Los runs/recibos/copias se capturan juntos con un límite agregado independiente de 4 MiB y se incorporan al guard final. Tampoco devuelve un recibo vivo ni autorización durable de ejecución. Si el host demora el consumo o cambia el workspace, deberá volver a preparar; la publicación ya revalida y la API de [ejecución de Validation/Delivery](CONSUMER-READONLY-EXECUTION.md) mantiene estos controles durante su ciclo. Implementation/Critic requieren todavía un contrato de mutaciones y su integración de ejecución.
El estado v2 sigue siendo `unverified`. `VerificationSession`, la verificación por fases y la preparación de inputs son APIs distintas: preparar no ejecuta checks, no fusiona aprobados históricos y no permite archive. Los consumidores directos mantienen los [bloqueos y contratos duales](CONSUMER-PLAN-V2.md).

Orden actualizado en la [hoja de ruta por capas](LAYERED-IMPLEMENTATION-ROADMAP.md):

1. Contraste persistido implementado; conservarlo como requisito de preparación y probarlo ante cambios de contratos.
2. Verificación entre fases y carga de perfiles entregadas; revisar asignaciones concretas de herramientas y fuentes para cada plan.
3. Ejecución opt-in de Validation/Delivery entregada; integrar Implementation/Critic tras definir mutaciones y permisos, conservando compatibilidad legacy.
4. Completar compatibilidad, evaluación real y promoción; plataformas y protocolo avanzan en paralelo.

3.5/3.6 permanecen parciales; backlog **10/41**. No se declara migración operativa completa.

## Implementación y evidencia

- [Preparación de inputs](../../src/core/runtime/planning/PlanningConsumerInput.ts).
- [Control final acotado](../../src/core/runtime/planning/PlanningInputGuard.ts).
- [Selección compartida](../../src/core/runtime/planning/PlanningProgressCoordinator.ts).
- [API pública del orquestador](../../src/core/runtime/orchestration/AgentOrchestrator.ts).
- [Regresiones de coordinación](../../test/core/runtime/planning-progress-coordinator.test.ts).

Evidencia histórica de preparación, anterior a la ampliación de procedencia: 23 pruebas nuevas en la entrega inicial. Tras la auditoría hay 85 pruebas de coordinación, con diez regresiones adicionales de cierre. La cobertura inicial incluye: preparación sin escrituras ni hidratación, cadena de cuatro agentes con artefactos locales, reportes requeridos/legacy, identidad de selección, replan con el mismo hash, captura antes de esperas, cwd ajeno, cambios de reportes/estado y cancelación, aparición de feedback opcional, agente inválido y compatibilidad de runAgent v1. Las pruebas existentes de candidato shadow y fuentes alteradas también verifican el rechazo por esta API. Todo con fixtures locales, sin Jira/modelos reales.

Verificación completa: **629 tests aprobados**, sin fallos ni omisiones (569 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint de los tres módulos modificados, harnesses mock, specs estrictas y mapas. macOS arm64 / Node 22.14.0; Linux/Windows y Node 20 siguen sin evidencia de ejecución. El reporte usa task=AIC-01/2.7 por el colector común.

- [Reporte completo](evidence/aic-02-3.6/macos-2026-12-02-preparation-corrected/verification.json).
- [Pruebas individuales](evidence/aic-02-3.6/macos-2026-12-02-preparation-corrected/tests.json).
- [Fuentes verificadas](evidence/aic-02-3.6/macos-2026-12-02-preparation-corrected/source-inputs.json).

Corrección del 2026-12-02: diez regresiones adicionales cubren cambios tardíos de reporte, baseline, sesión y feedback opcional; cancelación tardía en preparación/selección compartida; reemplazo por directorio, archivo sobredimensionado, enlace externo y FIFO. [Auditoría cerrada y evidencia](AIC-02-TASK-3.6-PREPARATION-AUDIT.md). El caso FIFO es POSIX y se omite en Windows; no hubo omisiones en macOS.

Actualización del 2026-12-02: [procedencia de reportes y evidencia vigente](CONSUMER-REPORT-PROVENANCE.md).

Cierre posterior AP-01/AP-02/AP-03: **676 pruebas aprobadas**, incluyendo protección durante lecturas previas al guard final, casos de ciclo independientes y política de tests no aplicables. [Corrección y evidencia](AIC-02-TASK-3.6-PROVENANCE-AUDIT.md#cierre-de-ap-01ap-02ap-03--2026-12-02).

Vinculación persistida (2026-12-02): `sealConsumerReport` registra explícitamente un run consumidor SUCCEEDED y su reporte v2, preserva una copia por run y publica un recibo con hashes sin sobrescribir. La preparación exige run/recibo/copia compatibles en todo reporte reutilizado y los incluye en el guard final; retorna report_bindings. **720 tests aprobados** (652 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 36 pruebas nuevas del almacén y ocho de integración; 124 de coordinación. [Contrato, límites y evidencia](CONSUMER-REPORT-BINDINGS.md). Próxima unidad: perfiles concretos y vigencia entre fases; ejecución/publicación opt-in aún pendiente. 3.5/3.6 parciales, 10/41; archive v2 y assisted bloqueados.
