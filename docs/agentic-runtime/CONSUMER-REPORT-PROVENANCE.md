# Procedencia de reportes de consumidores

Estado revisado al 2026-12-07: [ejecución de Validation/Delivery y evidencia vigente](CONSUMER-READONLY-EXECUTION.md). Las notas de entregas anteriores conservan sus conteos y pendientes históricos; la prioridad actual es el contrato de mutaciones de Implementation/Critic.


Entrega del 2026-12-02, parte de AIC-02/3.6 y regresiones de 3.7. Primera unidad del [orden por capas](LAYERED-IMPLEMENTATION-ROADMAP.md). No cierra esas tareas ni cambia el backlog de 10/41.

## Contrato implementado

La preparación explícita agrega `consumer_scope` a la entrada v2. Implementation, Critic, Validation y Delivery comprueban el scope contra el contexto del host antes de su primera espera y emiten `report_provenance`. `plan_verification` conserva exclusivamente el estado `unverified`.

| Campo | Origen y comprobación |
| --- | --- |
| schema_version | `1`, schema estricto |
| workspace_root | Raíz física absoluta seleccionada; coincide con projectRoot y envelope |
| ticket_key, change_name | Selección vigente; coincide con ticket/envelope y change del runtime |
| session_id | Sesión local capturada; coincide con envelope y sesión del runtime |
| planning_run_id | Run Planning seleccionado; un replan cambia esta identidad aunque el plan sea idéntico |
| producer_agent, producer_run_id, cycle_id | Rol esperado y envelope del host; el rol debe coincidir con el consumidor/productor esperado |
| plan_id, revision, plan_sha256 | Plan v2 capturado; hash semántico y coincidencia con plan_verification |

`consumer_scope` contiene los seis primeros campos hasta planning_run_id; el reporte agrega los campos del productor y del plan. Requiere v2. Los llamadores directos sin scope conservan v1 o v2 sin vinculación; no pueden consumir un reporte con procedencia sin proporcionar su scope. Los reportes legacy o v2 sin procedencia no se convierten automáticamente en reportes vinculados.

## Reportes requeridos y feedback opcional

La preparación exige plan, scope y rol coincidentes en reportes requeridos: Implementation para Critic; Implementation/Critic para Validation; los tres para Delivery. Un reporte de otro Planning run se rechaza aunque comparta hash. La preparación no conoce el ciclo de una futura ejecución: **cada consumidor exige además el mismo ciclo del envelope al consumir sus reportes requeridos**.

Implementation admite feedback opcional de Critic/Validation de otro ciclo dentro del mismo scope. No se acredita el orden temporal de esos ciclos. Durante la preparación, feedback bien formado de otro Planning run o sesión se omite de la entrada y se devuelve en `excluded_feedback` con ref, producer_run_id y razón `different_planning_run` o `different_session`. Si cambian ambos, prevalece la razón de Planning. El archivo queda intacto y participa en el control final de lecturas.

Una raíz, ticket, change, rol o identidad interna de plan incompatibles producen error incluso en feedback antiguo; no se ocultan como obsolescencia. Tampoco se ignora metadata ausente o inválida. Los reportes del Planning run/sesión vigentes deben coincidir con el plan seleccionado. Una llamada directa al agente no aplica exclusión: exige que el llamador entregue feedback compatible.

## Límites

La metadata prueba consistencia entre campos que aporta el host; **no autentica el JSON ni acredita por sí sola que producer_run_id exista o haya terminado**. Ese contraste ya está implementado en la preparación del orquestador mediante [sellado persistido](CONSUMER-REPORT-BINDINGS.md); la metadata sola y las llamadas directas al agente no lo acreditan. La preparación no ejecuta, persiste ni otorga vigencia durable. La publicación ya revalida, y la [ejecución de Validation/Delivery](CONSUMER-READONLY-EXECUTION.md) agrega controles al invocar y publicar. Siguen pendientes la ejecución de Implementation/Critic con contrato de mutaciones y el uso de evidencia viva para decisiones operativas. Los gates v2 continúan bloqueados, incluyendo archive. Las rutas automáticas runAgent/orchestrateUntil siguen en v1.

## Implementación y verificación

- [Contrato y comparaciones](../../src/core/runtime/planning/ConsumerReportProvenance.ts).
- [Preparación y exclusiones](../../src/core/runtime/planning/PlanningConsumerInput.ts).
- [Regresiones de integración](../../test/core/runtime/planning-progress-coordinator.test.ts).

Verificación local: **655 tests aprobados**, sin fallos ni omisiones (595 runtime/configuración, 31 archive/cierre y 29 del colector); build, lint de siete módulos, harnesses mock, specs estrictas y mapas aprobados. Hay 111 pruebas de coordinación, incluidas 26 nuevas de procedencia, más 27 de consumidores. macOS arm64 / Node 22.14.0; Linux/Windows y Node 20 siguen pendientes. El reporte conserva task=AIC-01/2.7 por utilizar el colector común. No se ejecutan modelos ni servicios Jira reales; las llamadas de ticket son mock.

- [Reporte completo](evidence/aic-02-3.6/macos-2026-12-02-provenance/verification.json).
- [Resultados individuales](evidence/aic-02-3.6/macos-2026-12-02-provenance/tests.json).
- [Fuentes verificadas](evidence/aic-02-3.6/macos-2026-12-02-provenance/source-inputs.json).

Auditoría posterior del 2026-12-02: [AP-01/AP-02/AP-03 corregidos](AIC-02-TASK-3.6-PROVENANCE-AUDIT.md), con **676 tests aprobados** (608 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas. Hay 116 pruebas de coordinación y 24 de contexto. Los reportes anteriores de 655 se conservan como históricos. [Evidencia vigente](evidence/aic-02-3.6/macos-2026-12-02-provenance-corrected/verification.json) · [Frecuencia y alcance de pruebas](TEST-PLAN-BY-LAYER.md).

Vinculación persistida (2026-12-02): `sealConsumerReport` registra explícitamente un run consumidor SUCCEEDED y su reporte v2, preserva una copia por run y publica un recibo con hashes sin sobrescribir. La preparación exige run/recibo/copia compatibles en todo reporte reutilizado y los incluye en el guard final; retorna report_bindings. **720 tests aprobados** (652 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 36 pruebas nuevas del almacén y ocho de integración; 124 de coordinación. [Contrato, límites y evidencia](CONSUMER-REPORT-BINDINGS.md). Próxima unidad: perfiles concretos y vigencia entre fases; ejecución/publicación opt-in aún pendiente. 3.5/3.6 parciales, 10/41; archive v2 y assisted bloqueados.
