# Entrada dual v1/v2 de los consumidores

Estado revisado al 2026-12-07: [ejecución de Validation/Delivery y evidencia vigente](CONSUMER-READONLY-EXECUTION.md). Las notas de entregas anteriores conservan sus conteos y pendientes históricos; la prioridad actual es el contrato de mutaciones de Implementation/Critic.


Entrega del 2026-12-01, avance parcial de AIC-02/3.6 y regresión local de 3.7. Implementation, Critic, Validation y Delivery aceptan una entrada v2 explícita. El flujo automático de AgentOrchestrator continúa suministrando el baseline v1: esta entrega prepara los consumidores, pero todavía no conecta su decisión operativa con VerificationSession.

## Contrato de entrada

`ConsumerPlanInput` requiere `execution_plan` v1 y permite `execution_plan_v2`. El primero conserva hints operativos de archivos y estrategia de tests. El segundo declara identidad, criterios, dependencias y checks. `prepareConsumerPlan` captura una copia propia de toda la entrada, incluidos planes, reportes y contexto normalizado, antes de validar identidad y antes de la primera espera, valida estructura/ciclos/referencias/cobertura v2 y exige coincidencia de objetivo, riesgo, rollback y secuencia de pasos (id, título y owner). Una discrepancia produce `consumer_plan_baseline_mismatch`.

La validación estructural no acredita que el plan sea el baseline vigente ni que sus criterios/tareas hayan sido autorizados. El host debe resolver esa selección contra Planning/Root Spec antes de llamar a los agentes. Puede delegar la preparación en la [API explícita de Orchestrator](PLANNING-CONSUMER-INPUT.md), sin obtener autorización durable de ejecución. No se adoptan candidatos shadow ni se habilita assisted.

## Reportes y límites de confianza

Los cuatro reportes agregan `plan_verification` solo para entradas v2:

| Campo | Valor o significado |
| --- | --- |
| schema_version | `2` |
| plan_id | Identidad del plan |
| revision | Revisión declarada, SHA-256 |
| plan_sha256 | Hash semántico del plan completo |
| status | Solo `unverified` |

La marca vincula reportes al contenido del plan. No es un VerificationReport, un recibo vivo, una firma ni autorización de cierre; tampoco vincula por sí sola ticket, sesión, workspace o run. El mismo plan puede tener esa misma marca en ejecuciones diferentes. Persistirla no establece vigencia.

`assertConsumerReportPlan` rechaza metadatos faltantes, versiones mezcladas, cambios de identidad/revisión/contenido y estados fabricados como `verified`, antes de invocar herramientas o backends. Implementation aplica el control al feedback previo opcional; los otros agentes lo aplican a todos sus reportes de entrada. Un llamador v1 debe continuar usando reportes v1. Las mutaciones posteriores del llamador no cambian la copia utilizada para prompts, findings, clasificación o recomendaciones. Esto aísla los datos de entrada; no congela el filesystem, las herramientas ni el contexto de ejecución del host.

Desde el 2026-12-02, las entradas preparadas incluyen `consumer_scope` y los cuatro agentes agregan `report_provenance`. Esta metadata separada vincula plan, workspace/ticket/change/sesión, Planning run y productor; los reportes requeridos también deben coincidir en ciclo al consumirlos. [Contrato, exclusión de feedback antiguo y límites](CONSUMER-REPORT-PROVENANCE.md). No es una prueba de ejecución persistida ni una autorización de cierre.

## Comportamiento por agente

| Agente | Entrada v2 | Límite operativo |
| --- | --- | --- |
| Implementation | Envía el plan completo y una sección de hints v1 (estrategia de tests y archivos), conservando los IDs arbitrarios | `tasks_completed=[]`; todos los pasos quedan en `tasks_remaining`, aunque haya checkboxes completos, cambios, archivos de tests o claims del backend |
| Critic | Recibe el plan completo y los mismos hints v1; exige identidad del reporte de implementación | No infiere falta de cobertura por ausencia de archivos de tests nuevos; `APPROVED` no verifica checks |
| Validation | Ejecuta el ValidationRunner existente y agrega el check fallido `plan_v2_verification` | No habilita archive; el fallo retryable pasa a `REQUIRES_HUMAN_DECISION` para evitar un bucle de implementación por una integración ausente |
| Delivery | Contrasta los tres reportes previos y describe cambios de archivos como observaciones | `archive_ready=false` y `archive_allowed=false`, incluso ante un reporte que afirme `PASSED`; no presenta tasks_completed como pasos verificados |

La derivación a intervención humana comunica una limitación del flujo; una aprobación humana no convierte la marca en evidencia ni levanta este bloqueo v2. Las clasificaciones de entorno/ambigüedad conservan sus rutas existentes. `worklog_allowed` conserva su comportamiento actual, pendiente de la tarea 9.1 de AIC-07; no debe interpretarse como autorización de archive.

Los llamadores v1 conservan sus heurísticas, prompts y política de cierre, sin agregar `plan_verification`. Esa compatibilidad no verifica checks v2.

## Flujo de la entrada explícita

```mermaid
flowchart TD
    H["Host: par de planes explícito"] --> V{"Estructura e identidad compatibles"}
    V -->|"No"| E["Rechazo antes de ejecutar"]
    V -->|"Sí"| I["Implementation: observaciones"]
    I --> C["Critic: revisión sin verificar checks"]
    C --> R{"Reportes del mismo plan"}
    R -->|"No"| E
    R -->|"Sí"| A["Validation: verificación viva pendiente"]
    A --> D["Delivery: archive bloqueado"]
```

Cada consumidor valida su entrada; el diagrama agrupa esos controles para facilitar la lectura. El flujo automático y sus mapas UML/BPMN mantienen la ruta v1. Este diagrama documenta el contrato de llamadas explícitas del host. El ciclo de ejecución disponible en Orchestrator para Validation/Delivery se describe por separado en [ejecución de lectura](CONSUMER-READONLY-EXECUTION.md).

## Evidencia

Verificación local: **596 tests aprobados**, sin fallos ni omisiones (536 runtime/configuración, 31 archive/cierre y 29 del colector); build, lint de los cinco módulos modificados, harnesses mock, specs estrictas y coherencia de mapas aprobados. macOS arm64 / Node 22.14.0; no acredita Linux/Windows ni Node 20. El reporte conserva task=AIC-01/2.7 por usar el colector común. El diagrama complementario de esta página también pasó el parser de gramática de Mermaid 11.16.0; esa comprobación no incluye renderizado visual en navegador.

27 regresiones de consumidores (19 iniciales y ocho de auditoría) en [consumer-plan.test.ts](../../test/core/runtime/consumer-plan.test.ts): planes de 1/3/8 pasos, cadena real de consumidores en fixtures locales con ValidationRunner, cambios de archivos y backend simulado; identidad de reportes, dependencias inválidas, copia de planes, bloqueo ante claims y compatibilidad legacy. Las ocho regresiones de auditoría verifican mutaciones durante esperas de Implementation, Critic y Validation, y conservación de hints en ambos prompts, tanto v1 como v2. No hay llamadas a Jira ni modelos reales durante esas cadenas; el ticket inicial usa una respuesta mock.

- [Reporte completo](evidence/aic-02-3.6/macos-2026-12-01-consumers-corrected/verification.json).
- [Resultados individuales](evidence/aic-02-3.6/macos-2026-12-01-consumers-corrected/tests.json).
- [Fuentes y hashes](evidence/aic-02-3.6/macos-2026-12-01-consumers-corrected/source-inputs.json).
- [Contrato compartido](../../src/core/runtime/planning/ConsumerPlan.ts).

## Siguiente bloque

Aplicar el [orden por capas](LAYERED-IMPLEMENTATION-ROADMAP.md): el contraste persistido, la verificación entre fases, la carga de perfiles, la publicación y la [ejecución opt-in de Validation/Delivery](CONSUMER-READONLY-EXECUTION.md) ya están implementados. Continúa el contrato de mutaciones y ejecución de Implementation/Critic, seguido de compatibilidad/evaluación/promoción. Protocolo y plataformas avanzan en paralelo. La metadata de scope ya está implementada; la preparación exige además el [vínculo persistido](CONSUMER-REPORT-BINDINGS.md), que no convierte el reporte en evidencia viva.

Backlog **10/41**: 3.5/3.6 parciales; 3.7 y 2.7 siguen abiertas. Esta entrega no acredita compatibilidad operativa completa.

Auditoría A36-C01/A36-C02 cerrada el 2026-12-01: [reproducciones originales, correcciones y evidencia](AIC-02-TASK-3.6-CONSUMER-AUDIT.md).
