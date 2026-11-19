# Revisión y plan de corrección — capacidades IA

Fecha: 2026-11-13. Alcance: corregir la especificación propuesta y su backlog; no implementar runtime.
Estado al 2026-11-13: correcciones documentales aplicadas y verificadas; todas las tareas de implementación estaban pendientes. Para el avance posterior ver [entrega inicial del 2026-11-15](AI-PILOT-IMPLEMENTATION.md) y tasks.md. Las cifras de esta revisión corresponden al cierre documental original.

## Plan ejecutado

1. Contrastar afirmaciones con el runtime y el SDLC actual.
2. Corregir contratos y decisiones en design.md, separando legacy de la ruta nueva.
3. Traducir cada corrección a requisitos y escenarios funcionales.
4. Reordenar backlog y tareas con hitos y dependencias explícitas.
5. Comprobar coherencia, enlaces, ids y validación estricta; registrar límites de la revisión.

Fuentes: [propuesta](../../openspec/changes/add-shared-ai-agent-capabilities/proposal.md), [diseño](../../openspec/changes/add-shared-ai-agent-capabilities/design.md), [plan SDLC](AI-CAPABILITIES-PLAN.md), [backlog](IMPLEMENTATION-BACKLOG.md#ai-capabilities-expansion-aic) y [tareas](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md).

## Hallazgos y correcciones trazables

Todos los hallazgos siguientes están corregidos en documentación; su comportamiento futuro requiere implementar las tareas indicadas.

| ID | Incongruencia / evidencia | Corrección de la especificación | Requisitos | Tareas |
| --- | --- | --- | --- | --- |
| R01 | Planes dinámicos frente a P1/P2/P3 y tasks.md usados para inferir cumplimiento en ImplementationAgent | ExecutionPlan v2, ids/revisión, completion_checks y evidencia; adaptar Orchestrator, Implementation, Critic, Validation y Delivery antes de assisted | F07, F18–F19; D6.2 | 3.1–3.8 |
| R02 | Prometer compatibilidad absoluta y a la vez prohibir aprobaciones tras errores contradice fallbacks legacy | Legacy por defecto conserva comportamiento; opt-in nuevo endurece errores; críticos no aprueban ante fallo IA y Author fallback queda como borrador | F01, F04, F13; D3–D4 | 2.1, 4.1–4.2 |
| R03 | deterministic/shadow ambiguos para cuatro agentes ya conectados; candidate_unavailable fuera del enum y salida ausente sin representación | Baseline sin IA por rol; matriz modos/outcomes/source/null y mapeo a envelopes; cancelar no continúa; manual prepared no ejecuta ni reanuda automáticamente | F01, F03–F04, F13; D3–D4 | 2.1–2.4, 4.1–4.2 |
| R04 | El primer piloto exigía migrar cuatro agentes y CLI completo antes de Planning | AIC-01 mínimo API/mock; AIC-02a shadow; 02b consumidores; nueva AIC-08 para migraciones y runners | F13, F17; Migration Plan | 2.2, 3.1–3.8, 4.1–4.5 |
| R05 | AIC-00 comparaba un candidato que todavía no existía | AIC-00 corpus/baseline/protocolo y harness mock; comparación real y tres repeticiones en AIC-02a | F14; D9 | 1.1–1.4, 3.3–3.4 |
| R06 | Costo obligatorio para promover, aunque ciertos backends no reportan usage/costo | measured/estimated/unavailable, procedencia y política explícita; tope monetario bloquea si no se puede comprobar; tiempo/intentos no equivalen a dinero | F05, F15–F16; D9 | 1.4, 2.6, 3.4 |
| R07 | Planning requería Root Spec/ids no presentes en su entrada actual y parecía depender de Context futuro | Adaptador determinista de criterios/ids; Root Spec y aprobación ligados al mismo hash/revisión; sin dependencia de Context asistido | F07; D6.2 | 3.1, 5.1 |
| R08 | Origen de resultados de tests indefinido; ValidationRunner solo valida delta specs | VerificationReport con productor permitido, snapshot y logs; adaptador mínimo en 02b, ampliación/diagnóstico en 06; ningún ejecutor universal implícito | F11, F19; D7.1 | 3.5, 3.7, 8.1–8.3 |
| R09 | Controles mostrados después de invocar; direct_edit podía producir efectos antes de evaluar permisos | Preflight antes de ejecución y postflight antes de consumo; runners sin restricciones comprobadas quedan inelegibles | F03, F05, F17; D5, Architecture | 2.3, 4.3–4.4 |
| R10 | El plan mantenía como actual un rótulo Root Spec proposed ya corregido | Diagnóstico histórico identificado y encabezado del backlog actualizado; implementación presente no acredita todo el checklist histórico | Estado documental | Sin tarea de código |
| R11 | Verificar que toda ruta exista rechazaría archivos nuevos legítimos | evidence_refs existentes separados de proposed_targets create/modify/delete; ancestro, contención y revalidación antes de escribir | F02, F06; D6.1 | 2.5, 3.2, 6.2, 7.2–7.3 |
| R12 | Rúbrica sin anclas, reservado reutilizable y promoción no exigida por el runtime | Anclas 0/1/2, criterios críticos previos, renovar reservado tras tuning; decisión vinculada a versiones y comprobada en preflight | F14–F15; D9 | 1.1–1.4, 2.3, 3.4, 3.8 |
| R13 | Prioridad de agentes confundida con dependencias y disponibilidad de todos los modos | Separar orden recomendado de dependencias técnicas; Planning no promovido no bloquea trabajo independiente; Implementation solo D/A | F13, F17; D3, Migration Plan | 3.4, 4.3, 5.1, 9.4 |
| R14 | Validar planes/progreso sin adaptar Validation permitiría archive por checkboxes; esperar AIC-06 crearía una dependencia oculta | Agregar Validation a consumidores v2 y contrato/adaptador mínimo de verificación en AIC-02b; archive exige checks obligatorios, no solo tasks.md completo | F18–F19; D6.2–D7.1 | 3.5–3.7, 8.1 |

## Evidencia de código consultada

- [ImplementationAgent](../../src/agents/implementation/ImplementationAgent.ts): construcción de tasksCompleted con P1/P2/P3 y checkboxes.
- [AgentOrchestrator](../../src/core/runtime/orchestration/AgentOrchestrator.ts): entrada de Planning basada en NormalizedContext y lectura/render de ExecutionPlan.
- [CriticAgent](../../src/agents/critic/CriticAgent.ts) y [RootSpecAuthorAgent](../../src/agents/root-spec/RootSpecAuthorAgent.ts): comportamiento actual de review/fallback.
- [ValidationAgent](../../src/agents/validation/ValidationAgent.ts) y [ValidationRunner](../../src/core/runtime/validation/ValidationRunner.ts): checks actuales y alcance documental.
- [Agent](../../src/agents/base/Agent.ts): envelope, estados y límites actuales.
- [schema spec-driven](../../schemas/spec-driven/schema.yaml): dependencias entre propuesta, specs, diseño y tareas.

## Decisiones todavía pendientes de implementación

El responsable de revisión, corpus autorizado, backend/modelo piloto y límites de calidad/latencia/costo deben resolverse en AIC-00 antes de observar candidatos. No son contradicciones que puedan cerrarse inventando valores. La elegibilidad de cada runner command/direct_edit requiere evidencia en AIC-08. Los diez agentes deben evaluarse por rol; no todos necesitan o admiten el mismo modo.

Esta revisión no cambia código, configura backends, ejecuta modelos, crea tickets, inicia sesiones ni publica. Tampoco certifica que el comportamiento legacy cumpla las restricciones nuevas.

## Verificación de esta corrección

- OpenSpec: `node bin/openspec.js validate add-shared-ai-agent-capabilities --type change --strict --no-interactive` → válido.
- Revisión estructural local: 9 documentos, 54 enlaces relativos resueltos, 19 requisitos únicos y 69 escenarios con WHEN/THEN; sin errores.
- Backlog/tareas: 9 epics en el mismo orden, mapeos de requisitos y secciones coincidentes; 41 tareas de implementación pendientes, ninguna marcada completa.
- `git diff --check` → sin errores. Los documentos nuevos también se revisaron por whitespace y estructura, porque los archivos sin seguimiento no entran en ese diff.
- Revisión semántica: matriz de modos/resultados, límites legacy, dependencias y trazabilidad R01–R14 alineadas entre diseño, specs, backlog y plan.

No se ejecutaron build ni tests del producto: esta entrega modifica documentación. Las pruebas del runtime y sus evaluaciones reales corresponden a las tareas futuras. La validación estructural no demuestra que la arquitectura propuesta ya esté implementada.
