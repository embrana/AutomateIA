# AIC-02 / 3.5 — Progreso y evidencia por paso

Estado revisado al 2026-12-07: [ejecución de Validation/Delivery y evidencia vigente](CONSUMER-READONLY-EXECUTION.md). Las notas de entregas anteriores conservan sus conteos y pendientes históricos; la prioridad actual es el contrato de mutaciones de Implementation/Critic.


Inicio: 2026-11-20. Preparación técnica independiente de la evaluación de un modelo real; no cierra AIC-01/2.7 ni habilita Planning assisted.

Estado vigente al 2026-11-22: núcleo, persistencia/CLI, API explícita de verificación del orquestador y contrato/compilador de perfiles por fase implementados. La selección explícita de revisión activa ya está resuelta. Siguen pendientes los disparadores automáticos de fase y los consumidores operativos v2; 3.5/3.6 parciales, backlog 10/41. Las entregas siguientes conservan la cronología y los resultados de cada etapa.

## Alcance de esta entrega

1. Definir VerificationReport v1 y PlanProgress v2 con identidad de plan, revisión, digest semántico, snapshot y paso.
2. Registrar resultados exclusivamente desde adaptadores permitidos por el host. Separar resultados de comandos de checks documentales; JSON de un modelo y hashes solos no acreditan ejecución.
3. Calcular pending/in_progress/verified/blocked usando todos los completion_checks y dependencias. Las propuestas de avance nunca pueden declarar verified.
4. Invalidar progreso ante cambio de plan/revisión/snapshot; conservar el registro anterior para auditoría. Mostrar progreso histórico v1 como legacy_unverified.
5. Probar ids arbitrarios, 1/3/8 pasos, dependencias, procedencia, errores, alteración de logs y revisiones. Ejecutar un comando local real en una fixture y adaptar ValidationRunner existente.
6. Actualizar documentación/backlog con límites y evidencia.

## Frontera de confianza

El host configura productores y su asociación a checks; el plan no elige comandos ni productores. El adaptador consume funciones de herramientas existentes: no incorpora un ejecutor universal ni ejecuta comandos provenientes del LLM. Una sesión de verificación mantiene recibos locales de las ejecuciones que observó, revalida snapshot y logs y vincula cada resultado al plan/paso/check. Un reporte serializado es evidencia de auditoría, no una credencial reutilizable automáticamente al reiniciar; sin recibo vivo queda unverified y requiere nueva ejecución. La importación durable desde otros productores es alcance posterior de AIC-06.

El snapshot usa un manifiesto explícito configurado por el host y hashes de sus archivos; no afirma capturar todo el repositorio ni archivos agregados fuera de ese manifiesto. En la integración futura, los checks deben declarar todos los inputs relevantes antes de usar estos resultados para gates.

## Criterios de cierre

El núcleo, los adaptadores mínimos y la persistencia/consulta CLI están implementados. 3.5 se conserva parcial hasta conectar emisión automática y lectura operativa del progreso con los consumidores de 3.6. El flujo actual sigue usando planes v1 y Planning deterministic/shadow. No se modifican gates de archive, decisiones de promoción ni configuración de agentes.

## Entrega inicial verificada — 2026-11-20

Núcleo y adaptadores mínimos implementados el 2026-11-20. Se agregaron 32 regresiones; verificación completa: 430 tests, build, lint de los módulos nuevos, harnesses mock, specs y mapas aprobados. Recibos/logs se vinculan al plan y los intentos nuevos invalidan el aprobado anterior. El progreso se invalida conservadoramente en su totalidad ante cambios de identidad/snapshot. [Contratos, operación y evidencia](PLAN-PROGRESS-VERIFICATION.md).

Pendientes en esa entrega inicial: persistencia/lectura operativa por los consumidores (3.5 restante), migración de los cinco consumidores (3.6), regresión integral 3.7 y gate 3.8. La persistencia histórica se resolvió en la entrega siguiente; el consumo operativo continúa pendiente. No se marcó 3.5 completa por esta entrega aislada; 10/41 se conservó.

Corrección de auditoría 2026-11-20: A35-01–A35-04 cerrados con revalidación final de evidencia, VerificationPolicy v1 obligatoria, IDs canónicos y límite del log sanitizado. 26 regresiones adicionales; 456 tests aprobados. [Cierre](AIC-02-TASK-3.5-AUDIT.md). El alcance de integración pendiente y el estado 10/41 se conservan.

## Entrega de persistencia y consulta CLI — 2026-11-20

PlanProgressStore implementado con publicación inmutable, evaluación viva obligatoria, identidad de workspace/ticket/change/plan, previous_record_id y consultas históricas siempre unverified. Comandos `osj agent progress list/show` disponibles. 16 pruebas nuevas, 472 locales aprobadas; build, lint, harnesses, specs y mapas aprobados. [Operación y evidencia](PLAN-PROGRESS-VERIFICATION.md).

Pendientes al cerrar esta etapa del 2026-11-20: orquestador como productor automático de registros, selección explícita de revisión activa y lectores en Implementation/Critic/Validation/Delivery. La entrega del 2026-11-21 resolvió la selección explícita y la persistencia coordinada mediante la API del host; siguen pendientes los disparadores automáticos de fase y los lectores operativos. El estado de entonces era 3.5 parcial y 3.6 pendiente; el vigente es 3.5/3.6 parciales, con backlog 10/41. Se mantienen los controles de procedencia al reiniciar; el historial no otorga autorización.

Corrección posterior de persistencia (2026-11-20): A35-P01–A35-P03 cerrados con captura de parámetros antes de esperas, rechazo no bloqueante de FIFO y cleanup_pending separado del resultado de publicación. 14 regresiones nuevas; 486 tests locales aprobados. [Cierre y evidencia](AIC-02-TASK-3.5-PERSISTENCE-AUDIT.md). En esa etapa se proyectaba la integración automática; el primer avance fue la API explícita descrita abajo. Los disparadores automáticos siguen pendientes.

## Integración explícita con el orquestador — 2026-11-21

Implementado `AgentOrchestrator.verifyPlanningProgress`: selección explícita de ticket/change/run y plan/revisión/digest, comprobación de baseline/fuentes, sesión nueva, ejecución de productores autorizados y persistencia automática dentro de la llamada. planning_run_id queda en el historial; candidatos shadow y registros previos no son autoridad. 28 regresiones nuevas, 514 locales aprobadas. [Contrato funcional, arquitectura y evidencia](PLANNING-PROGRESS-ORCHESTRATION.md).

La API no se dispara automáticamente por runAgent/orchestrateUntil. Orden actualizado al 2026-12-07:

1. Contrato, compilador de políticas/manifiestos por fase y adaptación a herramientas existentes entregados el 2026-11-22. La verificación entre fases y carga de perfiles por archivo/hash están entregadas; cada plan requiere asignaciones concretas revisadas, sin inferirlas automáticamente.
2. Entradas duales explícitas implementadas en los cuatro agentes posteriores a Planning (2026-12-01). La preparación explícita desde Orchestrator ya selecciona el baseline vigente. La procedencia, el sellado y la publicación están implementados; también la ejecución opt-in de Validation/Delivery. Faltan el contrato de mutaciones y ejecución de Implementation/Critic y conectar evidencia viva con decisiones operativas, preservando compatibilidad legacy.
3. Conectar puntos de verificación automáticos y aplicar controles de vigencia antes de decisiones operativas.
4. Probar reinicios, replanificaciones y ausencia/alteración de evidencia; verificar plataformas (3.7).
5. Evaluar el modelo y resolver el gate 3.8 antes de activar assisted.

3.5 y 3.6 quedan parciales; 2.7 sigue abierta y backlog 10/41. No se marca compatibilidad operativa completa por esta API preparatoria.

Corrección de integración (2026-11-21): A36-01–A36-03 cerrados; sesión leída desde el workspace explícito, raíces canónicas y comprobaciones compartidas de identidad request/metadatos. 19 regresiones nuevas, 533 tests locales aprobados. [Auditoría y evidencia](AIC-02-TASK-3.6-ORCHESTRATION-AUDIT.md). La conexión automática y migración operativa permanecen como siguiente bloque; 3.5/3.6 parciales, 10/41.

Entrega por fases (2026-11-22): PhaseVerificationProfile v1 y `AgentOrchestrator.verifyPlanningPhase` implementados. Cobertura exacta de checks, manifiestos explícitos y herramientas contrastadas antes de ejecutar la fase seleccionada; sin heredar aprobados entre sesiones. 33 regresiones nuevas y 566 tests locales aprobados. [Contrato y evidencia](PHASE-VERIFICATION.md). Perfiles concretos por consumidor, entradas operativas v2 y disparadores automáticos pendientes; 3.5/3.6 parciales, backlog 10/41.

Corrección de herramientas por fase (2026-11-22): captura explícita de run y vinculación al receptor original para conservar métodos de clase y estado privado; tres regresiones adicionales, 569 tests locales aprobados. [Cierre y límites](PHASE-VERIFICATION.md#corrección-de-métodos-del-host--2026-11-22). Sin cierre de tareas: 3.5/3.6 parciales y backlog 10/41.

Entrega inicial de consumidores (2026-12-01, anterior a la corrección A36-C01/A36-C02): entradas duales v1/v2 explícitas en Implementation, Critic, Validation y Delivery; identidad semántica común y rechazo de reportes incompatibles antes de ejecutar. V2 permanece unverified y bloquea archive incluso ante checkboxes completos o claims de éxito. 19 regresiones nuevas; **588 tests locales aprobados** (528 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. El flujo automático sigue usando v1; selección/entrada desde Orchestrator, evidencia viva y vigencia entre fases pendientes. 3.5/3.6 parciales, 3.7 y 2.7 abiertas; backlog **10/41**. [Contrato, flujo y siguiente bloque](CONSUMER-PLAN-V2.md).

Corrección de consumidores (2026-12-01): A36-C01/A36-C02 cerrados; copia propia de la entrada antes de validar y esperar, y hints v1 explícitos en los prompts v2 de Implementation/Critic. Ocho regresiones nuevas, 27 de consumidores y **596 tests locales aprobados** (536 runtime/configuración, 31 archive/cierre y 29 del colector). Build, lint, harnesses mock, specs y mapas aprobados. Integración automática/evidencia viva pendientes; 3.5/3.6 parciales y backlog 10/41. [Cierre de auditoría](AIC-02-TASK-3.6-CONSUMER-AUDIT.md).

Registro histórico de preparación (2026-12-01, anterior al contrato de procedencia): `AgentOrchestrator.preparePlanningConsumerInput` selecciona el baseline v2 vigente y ensambla entradas duales con reportes locales compatibles. Selección compartida con la verificación, control de lecturas y cancelación, sin ejecutar agentes ni escribir estado. 23 regresiones nuevas, 75 de coordinación y **619 tests aprobados** (559 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. `runAgent`/`orchestrateUntil` conservan v1; procedencia de reportes por run, ejecución opt-in y evidencia viva siguen pendientes. 3.5/3.6 parciales; backlog 10/41. [Contrato y siguientes pasos](PLANNING-CONSUMER-INPUT.md).

Corrección de preparación (2026-12-02): A36-I01/A36-I02 cerrados con comprobación final conjunta y acotada de baseline/sesión/reportes/ausencias sin ceder antes del retorno, y cancelación comprobada tras las lecturas. Diez regresiones nuevas, 85 de coordinación y **629 tests aprobados** (569 runtime/configuración, 31 archive/cierre y 29 del colector); build, lint, mocks, specs y mapas aprobados. No se activa ejecución v2 ni assisted; 3.5/3.6 parciales y backlog 10/41. [Cierre](AIC-02-TASK-3.6-PREPARATION-AUDIT.md).

Actualización de procedencia (2026-12-02): preparación con scope y report_provenance en los cuatro consumidores; reportes requeridos ligados a Planning run/sesión/rol, ciclo comprobado al consumir, feedback opcional obsoleto excluido con trazabilidad. El contraste del artefacto con runs persistidos y la evidencia viva siguen pendientes. **655 tests aprobados** (595 runtime/configuración, 31 archive/cierre, 29 colector); 26 regresiones nuevas, 111 de coordinación. Build, lint, mocks, specs y mapas aprobados en macOS/Node 22. [Contrato y evidencia](CONSUMER-REPORT-PROVENANCE.md) · [Prioridades por capas y próxima unidad](LAYERED-IMPLEMENTATION-ROADMAP.md). 3.5/3.6 parciales; backlog 10/41, assisted y archive v2 bloqueados.
