# Tareas de implementación — capacidades IA

Estado: implementación inicial en curso (2026-11-15). Evidencia y límites: [entrega inicial](../../../docs/agentic-runtime/AI-PILOT-IMPLEMENTATION.md). Fuente funcional: specs/; arquitectura: design.md. AIC son ids del backlog local, no claves Jira. Orden vigente por capas: procedencia → verificación/vigencia → ejecución opt-in → compatibilidad/evaluación/promoción → migración AIC-08 → capacidades AIC-03/04/05 → diagnóstico AIC-06 y cierre AIC-07. [Detalle y paralelos](../../../docs/agentic-runtime/LAYERED-IMPLEMENTATION-ROADMAP.md). Los hitos 02a/02b pertenecen a AIC-02.

## 1. AIC-00 — Corpus, baseline y protocolo

Dependencias: ninguna. Requisitos: F14–F17.

- [ ] 1.1 Seleccionar y sanear 12 fixtures funcionales autorizadas: 8 de calibración y 4 reservadas; congelar fuentes/snapshots y criterios críticos.
- [x] 1.2 Registrar baseline local versionado y rúbrica 0–2 con ejemplos por dimensión; separar suite técnica de robustez.
- [x] 1.3 Preparar harness con candidatos grabados/mock y registro de repeticiones; no afirmar evaluación real de Planning todavía.
- [ ] 1.4 Fijar responsable, backend/modelo piloto, tolerancias de calidad, latencia y política de costo antes de observar candidatos; definir decisión de promoción verificable.

Avance: 12 fixtures sintéticas (8+4), baseline congelado y 36 repeticiones mock verificadas. 1.1 queda abierta para la aprobación del corpus del piloto real; 1.4 mantiene valores sin definir y promoción deshabilitada. La preparación técnica con mocks puede avanzar sin ejecutar un modelo real.

## 2. AIC-01 — Servicio mínimo para el piloto API

Dependencias: AIC-00. Requisitos: F01–F06, F15–F17.

- [x] 2.1 Definir schemas versionados de solicitud/resultado, matriz modo/outcome/source y salidas nullables; adaptar envelopes, persistencia y transiciones sin romper lectura histórica.
- [x] 2.2 Implementar AgentAiService inyectable sobre AgentBackendRegistry con un adaptador API existente y mock elegibles; mantener rutas legacy por defecto y no habilitar command en la ruta nueva.
- [x] 2.3 Implementar preflight de permisos, capacidades, presupuesto y promoción; resolver manual prepared sin simular respuesta y postflight de schema/evidencia/gates.
- [x] 2.4 Implementar timeout, cancelación API y máximo de intentos (uno por defecto); probar cada outcome, fallback elegible y cancelación sin continuación.
- [x] 2.5 Implementar contexto con snapshot, evidence_refs y proposed_targets separados; comprobar ancestro, contención, symlinks, revalidación y manifest explícito de artifacts.
- [x] 2.6 Registrar metadatos sanitizados y costo measured/estimated/unavailable; probar tokens en errores, ausencia de usage y bloqueo por política monetaria.
- [ ] 2.7 Ejecutar build y regresión de flujos/envelopes afectados, lectura histórica y verificación Windows/Linux/macOS de rutas con espacios; documentar checks omitidos sin declarar soporte comprobado.

Avance de 2.7: comando portable, reporte por plataforma/huella de fuentes, prueba CLI en proceso nativo y matriz CI con artifacts implementados. macOS: 398 tests aprobados sin omisiones, build, harness, specs y mapas. Linux/Windows pendientes; no se acredita la matriz remota. [Evidencia y criterio de cierre](../../../docs/agentic-runtime/AIC-01-TASK-2.7-VERIFICATION.md). Continúa abierta; 10/41 completas.

Entrega 2.3 verificada el 2026-11-19: [plan y cierre](../../../docs/agentic-runtime/AIC-01-TASK-2.3-IMPLEMENTATION-PLAN.md), [contratos y operación](../../../docs/agentic-runtime/AI-PROMOTIONS.md). P23-1 a P23-6 implementados: registro/verificador persistente, identidad canónica, evidencia por hash, vigencia/revocación y CLI sin activar modos. 367 tests locales aprobados, build, lint de fuentes, harness offline (36 repeticiones), specs estrictas y coherencia de mapas. Estado actual: **10/41 completas**; 2.7 y 3.8 siguen pendientes.

Registro histórico de avance (2026-11-16, anterior a la entrega 2.3): 2.1 completada para el servicio común y su consumidor piloto. Solicitud serializable v1 y registro de invocación/resultado v2 validan identidad, versiones, fase, permisos, presupuesto, modo/outcome/source y salidas nullables. Tipos discriminados y adaptador común evitan éxito sin salida y preservan veredictos de dominio; el orquestador y la persistencia rechazan envelopes inconsistentes. Registros v1 siguen legibles sin inferirles modos. 2.3 entrega el pedido manual sanitizado pero requiere un verificador persistente de promociones. 2.7 tiene build, lint y 285 tests locales aprobados (254 runtime/configuración y 31 archive/cierre), pero Windows/Linux no ejecutados; la matriz CI está agregada. Planning permite shadow opt-in y conserva legacy sin configuración. Assisted permanece bloqueado en Planning; su selección interna en el servicio se prueba únicamente con autorización sintética del host. La auditoría revalidó 2.5/2.6: presupuesto configurable coherente y protección del manifiesto de entrada.

## 3. AIC-02 — Planning shadow, progreso v2 y assisted

Dependencias: AIC-01. Requisitos: F02–F06, F07, F14–F19.

Hito 02a: comparación y evaluación; el candidato no se entrega a Implementation.

- [x] 3.1 Crear adaptador determinista de criterios/ids y entrada con Root Spec/review del mismo hash, evidencia y snapshot; probar ids duplicados, reordenamiento y revisión obsoleta sin depender de Context asistido.
- [x] 3.2 Definir ExecutionPlan v2 y prompt: plan/revisión, pasos/ids, dependencias sin ciclos, task_refs, completion_checks, evidence_refs, proposed_targets, riesgos y rollback.
- [ ] 3.3 Conectar Planning shadow preservando salida baseline; evaluar candidato con tres repeticiones por fixture y suite técnica separada.
- [ ] 3.4 Registrar rúbrica justificada, cobertura, correcciones, fallos, latencia y política de costo; decidir si es elegible para 02b o queda en shadow sin bloquear trabajo documental posterior.

Avance 02a: Planning conectado al orquestador en shadow, plan canónico v1 preservado y diagnósticos v2 persistidos. Se verificaron 36 repeticiones mock (tres por fixture), sin llamadas reales. 3.3 queda parcial hasta evaluar candidatos de un modelo real; 3.4 sigue pendiente. Una revisión obsoleta o un replan sin salida efectiva bloquea el consumo del plan anterior.

Correcciones verificadas el 2026-11-16: 3.2 exige justification en proposed_targets (prompt/contrato v2.1). Archive y sus aprobaciones comprueban planning_run_id y no reutilizan decisiones previas después de un replan, aun al recuperar legacy. En esa fecha, con 2.1 había 9 tareas completas de 41; no se cierran tareas de evaluación real ni de consumidores v2 por estas entregas.

Hito 02b: consumidores compatibles antes de usar planes de IA en implementación.

- [ ] 3.5 Versionar progreso por plan/revisión/step_id con pending/in_progress/verified/blocked y evidencia; introducir VerificationReport v1 y un adaptador mínimo de resultados de comandos existentes para completion_checks, conservando v1 como legacy_unverified e invalidando pasos afectados por revisiones.
- [ ] 3.6 Adaptar Orchestrator, Implementation, Critic, Validation y Delivery a ids arbitrarios; eliminar inferencia de cumplimiento por P1/P2/P3, diff o presencia de tests en la ruta v2.
- [ ] 3.7 Probar planes de 1, 3 y 8 pasos, dependencias inválidas, revisión y evidencia ausente/obsoleta/fabricada; verificar paths Windows/Linux/macOS y que tasks.md completo no habilita archive sin checks v2. Mantener shadow hasta compatibilidad de todos los consumidores.
- [ ] 3.8 Registrar decisión revisada y comprobar gate de promoción por versiones, rollback explícito y regresión de consumidores afectados antes de habilitar Planning assisted.

Avance técnico 3.5 (2026-11-20): núcleo aislado de PlanProgress v2 y VerificationReport v1, recibos vivos por productor permitido, adaptadores mínimos de comandos/ValidationRunner, invalidación de revisión/snapshot e histórico legacy_unverified. 32 regresiones nuevas; 430 tests locales aprobados. Persistencia/lectura operativa y consumidores siguen pendientes; 3.5 parcial, 3.6 sin iniciar y 10/41 completas. [Plan](../../../docs/agentic-runtime/AIC-02-TASK-3.5-IMPLEMENTATION-PLAN.md) y [contratos/evidencia](../../../docs/agentic-runtime/PLAN-PROGRESS-VERIFICATION.md).

## 4. AIC-08 — Migrar las cuatro integraciones existentes

Dependencias: AIC-02a evaluada; 02b antes de consumir planes v2 en assisted. Se agenda después del piloto. Requisitos: F01–F06, F13, F15–F18.

- [ ] 4.1 Migrar RootSpecAuthor/RootSpecCritic conservando resolución explícita y legacy por defecto; probar borrador fallback visible y error de crítico sin aprobación en ruta nueva.
- [ ] 4.2 Migrar Implementation/Critic conservando default_backend; probar modos permitidos, ausencia de fallback tras error y reconciliación de efectos inciertos.
- [ ] 4.3 Verificar capacidades reales de command/direct_edit antes de invocar; mantener inelegibles runners no comprobados y rechazar Implementation shadow.
- [ ] 4.4 Probar procesos, cancelación de árbol, rutas/espacios, permisos y timeouts en Windows/Linux/macOS; no depender solo de hints en el prompt.
- [ ] 4.5 Evaluar por rol con protocolo y fixtures apropiadas, registrar promociones independientes y notas de activación/rollback; verificar lectura histórica y regresión timer/OPSX/approvals/archive afectada.

## 5. AIC-03 — ContextAgent con fuentes

Dependencias técnicas: AIC-01 y adaptador de ids de AIC-02a; prioridad posterior a AIC-08. Requisitos: F02, F08, F14–F18.

- [ ] 5.1 Definir schema/prompt de explicit/inferred/proposed/unconfirmed con ids y fragmentos fuente compatibles con el adaptador del piloto.
- [ ] 5.2 Integrar enriquecimiento de parser SDD/texto libre con baseline y mapping de revisiones; preservar ruta legacy por defecto.
- [ ] 5.3 Evaluar omisiones, contradicciones e inyección multilingüe, propagación al plan y rollback; registrar decisión antes de assisted.

## 6. AIC-04 — Evidencia técnica asistida

Dependencias: AIC-03. Requisitos: F02, F06, F09, F14–F17.

- [ ] 6.1 Separar recuperación determinista y análisis IA; registrar selección/truncamiento de candidatos.
- [ ] 6.2 Verificar referencias, fragmentos y revisión/hash; rechazar evidencia inexistente, obsoleta o fuera de alcance sin rechazar destinos create legítimos.
- [ ] 6.3 Evaluar contratos ausentes, evidencia insuficiente y snapshot modificado; verificar rutas en Windows/macOS/Linux y registrar promoción por rol.

## 7. AIC-05 — SpecAgent y trazabilidad

Dependencias: AIC-04. Requisitos: F02–F03, F06, F10, F14–F17.

- [ ] 7.1 Definir propuesta por artifact y tabla requisito→escenario→tarea con lista explícita de destinos.
- [ ] 7.2 Separar cálculo y persistencia, integrar diff/validación y escribir una vez la salida seleccionada; preservar cambios ajenos también en shadow.
- [ ] 7.3 Probar reglas nuevas, escenarios faltantes, reejecución, destinos concurrentes y Windows/macOS/Linux; ejecutar OpenSpec y evaluación antes de promoción.

## 8. AIC-06 — Importación de verificaciones y diagnóstico

Dependencias técnicas: AIC-01 y contrato/adaptador de evidencias AIC-02b; prioridad posterior a AIC-05. Requisitos: F05–F06, F11, F14–F17, F19.

- [ ] 8.1 Ampliar VerificationReport v1 y el adaptador mínimo de AIC-02b con importación/agregación desde productores permitidos de herramientas existentes, con snapshot, procedencia, checks requeridos y log_refs; documentar que no crea un ejecutor universal.
- [ ] 8.2 Integrar diagnóstico IA con resultados deterministas separados; no sustituir exit codes ni convertir validación documental en tests ejecutados.
- [ ] 8.3 Probar reporte ausente/obsoleto/fabricado, intento de override PASSED, fallo de entorno y backend; verificar paths en Windows/macOS/Linux, importación real y gate de promoción.

## 9. AIC-07 — Delivery asistido y cierre documental

Dependencias: AIC-06 y contrato de progreso de AIC-02b para resúmenes v2. El cierre global depende de todas las epics. Requisitos: F05, F12, F14–F19.

- [ ] 9.1 Auditar worklog_allowed=true y consumidores de cierre; definir reglas explícitas y pruebas de permisos.
- [ ] 9.2 Conectar borradores con evidencia de cambios, progreso, verificaciones y riesgos; impedir publicación implícita.
- [ ] 9.3 Probar archive bloqueado, aprobación pendiente, test solo recomendado y fallback visible; verificar idempotencia y evaluación antes de promoción.
- [ ] 9.4 Actualizar contratos, backends, autonomía, estado actual y monitoring con evidencia entregada y limitaciones por rol; no afirmar shadow de Implementation.
- [ ] 9.5 Verificar cierre de todas las epics y regresiones afectadas; preparar decisión de archive sin ejecutarlo automáticamente.



Revalidación 2026-11-17: tareas 2.1 y 2.4 conservan completado tras corregir los cinco hallazgos posteriores: deadline común incluidas recuperación/preflight, identidad ligada al envelope activo, escrituras exclusivamente v2, rechazo de salida tras fallo de preflight y ESCALATED limitado a intervención humana. 19 regresiones nuevas. Mapas Mermaid/UML/BPMN: [coherencia implementada](../../../docs/agentic-runtime/RUNTIME-FLOW-COHERENCE.md). Total en esa fecha: 9/41; actualizado a 10/41 por 2.3 el 2026-11-19.

Corrección de auditoría 2.3: A23-01/A23-02/A23-03 cerrados con 32 regresiones adicionales (367 tests aprobados). Autorización obligatoria para toda salida assisted, normalización de headers compartida con fingerprint 2 y reporte checks v1 vinculado y contrastado. [Evidencia de cierre](../../../docs/agentic-runtime/AIC-01-TASK-2.3-AUDIT.md). Se conserva **10/41**; no cambia el estado de 2.7 ni 3.8.

Corrección de auditoría 3.5 (2026-11-20): A35-01–A35-04 cerrados con 26 regresiones adicionales, 456 tests aprobados y contratos/criterios actualizados. [Evidencia de cierre](../../../docs/agentic-runtime/AIC-02-TASK-3.5-AUDIT.md). Persistencia/lectura operativa y consumidores pendientes: 3.5 parcial, 10/41.

Avance de persistencia 3.5 (2026-11-20): API del host para registros inmutables recalculados con sesión viva, previous_record_id y CLI `agent progress list/show` implementados; consulta histórica siempre recorded_unverified. 16 pruebas nuevas, 472 locales aprobadas. Emisión automática y cinco consumidores pendientes; 3.5 parcial y 10/41. [Detalle](../../../docs/agentic-runtime/PLAN-PROGRESS-VERIFICATION.md).

Corrección de persistencia 3.5 (2026-11-20): A35-P01–A35-P03 cerrados; 14 regresiones nuevas, 486 locales aprobadas. Captura de parámetros/sesión antes de esperas, lectura sin bloqueo ante FIFO y resultado de publicación independiente de limpieza. [Cierre y evidencia](../../../docs/agentic-runtime/AIC-02-TASK-3.5-PERSISTENCE-AUDIT.md). Integración automática pendiente, 3.5 parcial y 10/41.

Avance 3.5/3.6 (2026-11-21): `AgentOrchestrator.verifyPlanningProgress` selecciona explícitamente el baseline v2 del run vigente, ejecuta checks autorizados con sesión nueva y persiste historial ligado a planning_run_id. 28 regresiones nuevas, 514 locales aprobadas. API del host, sin disparadores automáticos de fase ni consumo operativo v2; 3.5 y 3.6 parciales y 10/41. [Contrato, flujo y evidencia](../../../docs/agentic-runtime/PLANNING-PROGRESS-ORCHESTRATION.md).

Corrección de integración 3.5/3.6 (2026-11-21): A36-01–A36-03 cerrados con sesión/workspace explícitos, rutas físicas e identidad compartida request/metadatos. 19 regresiones nuevas; 533 locales aprobadas. [Cierre y evidencia](../../../docs/agentic-runtime/AIC-02-TASK-3.6-ORCHESTRATION-AUDIT.md). 3.5/3.6 parciales y 10/41.

Entrega por fases (2026-11-22): PhaseVerificationProfile v1 y `AgentOrchestrator.verifyPlanningPhase` implementados. Cobertura exacta de checks, manifiestos explícitos y herramientas contrastadas antes de ejecutar la fase seleccionada; sin heredar aprobados entre sesiones. 33 regresiones nuevas y 566 tests locales aprobados. [Contrato y evidencia](../../../docs/agentic-runtime/PHASE-VERIFICATION.md). Perfiles concretos por consumidor, entradas operativas v2 y disparadores automáticos pendientes; 3.5/3.6 parciales, backlog 10/41.

Corrección de herramientas por fase (2026-11-22): captura explícita de run y vinculación al receptor original para conservar métodos de clase y estado privado; tres regresiones adicionales, 569 tests locales aprobados. [Cierre y límites](../../../docs/agentic-runtime/PHASE-VERIFICATION.md#corrección-de-métodos-del-host--2026-11-22). Sin cierre de tareas: 3.5/3.6 parciales y backlog 10/41.

Entrega inicial de consumidores (2026-12-01, anterior a la corrección A36-C01/A36-C02): entradas duales v1/v2 explícitas en Implementation, Critic, Validation y Delivery; identidad semántica común y rechazo de reportes incompatibles antes de ejecutar. V2 permanece unverified y bloquea archive incluso ante checkboxes completos o claims de éxito. 19 regresiones nuevas; **588 tests locales aprobados** (528 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. El flujo automático sigue usando v1; selección/entrada desde Orchestrator, evidencia viva y vigencia entre fases pendientes. 3.5/3.6 parciales, 3.7 y 2.7 abiertas; backlog **10/41**. [Contrato y arquitectura de la entrada dual](../../../docs/agentic-runtime/CONSUMER-PLAN-V2.md).

Corrección de consumidores (2026-12-01): A36-C01/A36-C02 cerrados; copia propia de la entrada antes de validar y esperar, y hints v1 explícitos en los prompts v2 de Implementation/Critic. Ocho regresiones nuevas, 27 de consumidores y **596 tests locales aprobados** (536 runtime/configuración, 31 archive/cierre y 29 del colector). Build, lint, harnesses mock, specs y mapas aprobados. Integración automática/evidencia viva pendientes; 3.5/3.6 parciales y backlog 10/41. [Cierre de auditoría](../../../docs/agentic-runtime/AIC-02-TASK-3.6-CONSUMER-AUDIT.md).

Registro histórico de preparación (2026-12-01, anterior al contrato de procedencia): `AgentOrchestrator.preparePlanningConsumerInput` selecciona el baseline v2 vigente y ensambla entradas duales con reportes locales compatibles. Selección compartida con la verificación, control de lecturas y cancelación, sin ejecutar agentes ni escribir estado. 23 regresiones nuevas, 75 de coordinación y **619 tests aprobados** (559 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. `runAgent`/`orchestrateUntil` conservan v1; procedencia de reportes por run, ejecución opt-in y evidencia viva siguen pendientes. 3.5/3.6 parciales; backlog 10/41. [Contrato y siguientes pasos](../../../docs/agentic-runtime/PLANNING-CONSUMER-INPUT.md).

Corrección de preparación (2026-12-02): A36-I01/A36-I02 cerrados con comprobación final conjunta y acotada de baseline/sesión/reportes/ausencias sin ceder antes del retorno, y cancelación comprobada tras las lecturas. Diez regresiones nuevas, 85 de coordinación y **629 tests aprobados** (569 runtime/configuración, 31 archive/cierre y 29 del colector); build, lint, mocks, specs y mapas aprobados. No se activa ejecución v2 ni assisted; 3.5/3.6 parciales y backlog 10/41. [Cierre](../../../docs/agentic-runtime/AIC-02-TASK-3.6-PREPARATION-AUDIT.md).

Actualización de procedencia (2026-12-02): preparación con scope y report_provenance en los cuatro consumidores; reportes requeridos ligados a Planning run/sesión/rol, ciclo comprobado al consumir, feedback opcional obsoleto excluido con trazabilidad. El contraste del artefacto con runs persistidos y la evidencia viva siguen pendientes. **655 tests aprobados** (595 runtime/configuración, 31 archive/cierre, 29 colector); 26 regresiones nuevas, 111 de coordinación. Build, lint, mocks, specs y mapas aprobados en macOS/Node 22. [Contrato y evidencia](../../../docs/agentic-runtime/CONSUMER-REPORT-PROVENANCE.md) · [Prioridades por capas y próxima unidad](../../../docs/agentic-runtime/LAYERED-IMPLEMENTATION-ROADMAP.md). 3.5/3.6 parciales; backlog 10/41, assisted y archive v2 bloqueados.

Cierre de auditoría de procedencia (2026-12-02): AP-01/AP-02/AP-03 corregidos. Captura/revalidación usan lectura acotada por descriptor; Planning comprueba cancelación alrededor de lecturas. El colector registra solo dos casos FIFO explícitamente no aplicables en Windows, rechazando otras omisiones. Los consumidores tienen seis pruebas independientes de ciclo y exclusión de feedback Validation. **676 tests aprobados** en macOS/Node 22 (608 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas. [Cierre y evidencia](../../../docs/agentic-runtime/AIC-02-TASK-3.6-PROVENANCE-AUDIT.md). Linux/Windows siguen pendientes; backlog 10/41. Próximo bloque: contrastar reportes con runs y artefactos persistidos.

Vinculación persistida (2026-12-02): `sealConsumerReport` registra explícitamente un run consumidor SUCCEEDED y su reporte v2, preserva una copia por run y publica un recibo con hashes sin sobrescribir. La preparación exige run/recibo/copia compatibles en todo reporte reutilizado y los incluye en el guard final; retorna report_bindings. **720 tests aprobados** (652 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 36 pruebas nuevas del almacén y ocho de integración; 124 de coordinación. [Contrato, límites y evidencia](../../../docs/agentic-runtime/CONSUMER-REPORT-BINDINGS.md). Próxima unidad: perfiles concretos y vigencia entre fases; ejecución/publicación opt-in aún pendiente. 3.5/3.6 parciales, 10/41; archive v2 y assisted bloqueados.

Verificación por consumidor (2026-12-03): `verifyPlanningConsumer` prepara inputs v2 sellados, asigna fase por rol y repite todos los checks de los pasos seleccionados y sus dependencias en una sesión nueva. Incluye controles/reportes/run/recibo/copia en el manifiesto y comprueba cambios o cancelación alrededor de callbacks e historial. No fusiona aprobados históricos ni habilita gates. **740 tests aprobados** (672 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 20 regresiones nuevas; 139 de coordinación y 36 de fases. [Contrato, límites y evidencia](../../../docs/agentic-runtime/CONSUMER-VERIFICATION.md). Sigue concretar perfiles del proyecto e integrar ejecución/publicación opt-in; 3.5/3.6 parciales, backlog 10/41, assisted y archive v2 bloqueados.

Auditoría de verificación (2026-12-03): CV-01/CV-02/CV-03 corregidos: guard inmediato/final incluye fuentes exclusivas del perfil, logs con lectura acotada y rechazo de FIFO sin bloqueo, mapa rol/fase inmutable. **744 tests aprobados** (676 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. Cuatro regresiones nuevas; política Windows con tres excepciones FIFO explícitas, sin acreditar Windows/Linux. [Hallazgos y evidencia actual](../../../docs/agentic-runtime/AIC-02-TASK-3.6-VERIFICATION-AUDIT.md). 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Perfiles por archivo (2026-12-04): verifyPlanningConsumer admite `{ref, sha256}` además del perfil inline. Carga acotada, pin externo del host, validación de esquema/plan/herramientas y archivo en el manifiesto/guard hasta el retorno; profile_binding trazable, sin autorizar comandos por JSON ni habilitar gates. **773 tests aprobados** (705 runtime/configuración, 31 archive/cierre, 37 colector), 29 nuevos, build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, catálogo del proyecto y evidencia](../../../docs/agentic-runtime/PROJECT-VERIFICATION-PROFILES.md). Sigue integrar ejecución/publicación opt-in con perfiles revisados por criterio. 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Auditoría de perfiles (2026-12-04): [PF-01/PF-02/PF-03 corregidos](../../../docs/agentic-runtime/AIC-02-TASK-3.6-PROFILE-AUDIT.md), asociados a 3.5/3.6 y su regresión 3.7. Reproducciones convertidas en regresiones permanentes: guard final, registro de herramientas y documentación corregidos, con 783 tests aprobados; backlog 10/41.

Cierre PF-01/PF-02/PF-03 (2026-12-04): guard síncrono revalida ruta/descriptor y metadatos al terminar la lectura; captura de herramientas incluye claves propias no enumerables y excluye heredadas. Documentación distingue carga de perfil de lectura y verificación con escrituras. **783 tests aprobados** (715 runtime/configuración, 31 archive/cierre, 37 colector), diez nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](../../../docs/agentic-runtime/AIC-02-TASK-3.6-PROFILE-AUDIT.md#cierre-de-pf-01pf-02pf-03). 3.5/3.6 parciales, backlog 10/41; assisted/archive v2 bloqueados.

Publicación con staging (2026-12-04, inicio de capa 3): `publishConsumerReport` exige selección activa y productor ya SUCCEEDED, prepara copia/recibo/reporte temporal, revalida inputs y reemplaza el reporte operativo como commit. Fallos previos preservan el destino; fallas de limpieza posteriores retornan published=true y cleanup_pending=true. No ejecuta agentes ni checks de perfil y no administra estados del run. **813 tests aprobados** (745 runtime/configuración, 31 archive/cierre, 37 colector), 30 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, límites, próxima unidad y evidencia](../../../docs/agentic-runtime/CONSUMER-REPORT-PUBLICATION.md). Sigue integrar el ciclo de ejecución opt-in y las mutaciones permitidas; 3.5/3.6 parciales, backlog 10/41, assisted/archive v2 bloqueados.

Cierre PUB-01/PUB-02 (2026-12-04): publish/seal validan el payload por rol y establecen una barrera persistente de archive antes de publicar el recibo. Gobernanza y resolución de aprobaciones bloquean autoridad anterior; chequeo final síncrono antes de permitir. La barrera se conserva tras fallos posteriores, replan y sobrescritura legacy, sin liberación automática. Lectura de vínculos y consumidores v2 rechazan reportes estructuralmente inválidos. **834 tests aprobados** (766 runtime/configuración, 31 archive/cierre, 37 colector), 21 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](../../../docs/agentic-runtime/AIC-02-TASK-3.6-PUBLICATION-AUDIT.md#cierre-de-pub-01pub-02). Sigue pendiente el ciclo de ejecución opt-in; 3.5/3.6 parciales y backlog 10/41.

Ejecución de lectura (2026-12-06): `executePlanningConsumer` admite Validation/Delivery con contexto/perfil capturados, ciclo validado, permisos restringidos y run exclusivo RUNNING antes de invocar. Revalida resultado, fuentes y specs; repite checks con prerrequisitos, liga su historial al productor y publica con sello/barrera. Fallos previos al commit llevan a FAILED si la persistencia sigue disponible; cancelación/deadline descartan salidas tardías. SUCCEEDED y checks históricos no autorizan cierre. **861 tests aprobados** (793 runtime/configuración, 31 archive/cierre, 37 colector), 27 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, límites y evidencia](../../../docs/agentic-runtime/CONSUMER-READONLY-EXECUTION.md). Sigue el contrato de mutaciones y ejecución de Implementation/Critic; 3.5/3.6 parciales y backlog 10/41.

Auditoría de ejecución (2026-12-06): EXEC-01/EXEC-02/EXEC-03 corregidos. El preflight comprueba historial, límite combinado y alias de specs antes del run; se controla la ausencia del directorio y Validation usa los bytes capturados de specs/tareas. **867 pruebas del colector y 43 del validador/CLI aprobadas**, seis regresiones de ejecución y tres de compatibilidad nuevas. [Hallazgos y evidencia](../../../docs/agentic-runtime/AIC-02-TASK-3.6-EXECUTION-AUDIT.md). Sin cierre adicional de tareas ni cambio de gates.
