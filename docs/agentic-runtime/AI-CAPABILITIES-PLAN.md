# Plan SDLC — expansión de capacidades de IA

Fecha de propuesta: 2026-11-13. Actualización: 2026-11-15. Estado: AIC-00/AIC-01 en curso e integración técnica de Planning shadow (AIC-02a) disponible opt-in; decisiones y evaluación del piloto real pendientes. Ver [avance y evidencia](AI-PILOT-IMPLEMENTATION.md).
Change: [add-shared-ai-agent-capabilities](../../openspec/changes/add-shared-ai-agent-capabilities/proposal.md).
Backlog principal: [IMPLEMENTATION-BACKLOG](IMPLEMENTATION-BACKLOG.md).

## 1. Objetivo y límites

Habilitar backends configurables para los diez agentes, comenzando por servicio mínimo API y Planning shadow. Adaptar seguimiento/consumidores antes de Planning assisted; migrar las cuatro integraciones después del piloto. Mantener workflow central, políticas deterministas y control humano. La etapa documental está completada y la implementación inicial comenzó localmente; el estado efectivo se documenta en AI-PILOT-IMPLEMENTATION.md.

## 2. SDLC real del proyecto

| Etapa | Fuente / mecanismo actual | Entregable y criterio |
| --- | --- | --- |
| Explorar | docs/opsx.md; /opsx explore según herramienta | Problema, alcance y dudas |
| Proponer | schemas/spec-driven/schema.yaml | proposal.md: Why, cambios, capabilities, impacto |
| Especificar y diseñar | Ambas dependen de proposal; config.yaml añade reglas | specs/<capability>/spec.md con SHALL y escenarios; design.md con decisiones |
| Descomponer | tasks depende de specs y design | tasks.md con checkboxes numerados |
| Implementar | OPSX apply lee tasks; cambios pequeños verificables | Código, pruebas y tareas marcadas solo con evidencia |
| Verificar | validate comprueba specs; build y tests verifican software | Separar conformidad documental de corrección de producto |
| Cerrar | archive integra specs y archiva change; fork gobierna Jira/timer cuando hay sesión | Solo después de implementación/verificación; revisar preview y permisos |

OPSX es iterativo: se pueden corregir specs/diseño durante implementación manteniendo coherencia. La dependencia real permite specs y design en paralelo tras proposal; no impone specs → design.

En el fork, osj purpose/timer start + opsx track/create-change conectan Jira, timer y discovery. Es opcional para esta preparación documental: no hay ticket asignado ni sesión creada por este cambio. Antes de desarrollo gobernado vincular ticket real si se elige ese flujo; nunca inventar claves ni registrar tiempo retrospectivo.

La CI observada (.github/workflows/ci.yml) prueba PR/merge_group hacia main en Ubuntu y ejecuta matriz Linux/macOS/Windows en push a main. Una rama de feature sin PR hacia main no garantiza esos checks. Agregar verificación Windows previa cuando se implementen rutas/procesos; no asumirla ejecutada.

## 3. Punto de partida anterior al piloto y brechas

Estado previo a AIC: cuatro agentes invocaban backend y seis eran deterministas. Actualización 2026-11-17: Planning ya incorpora la ruta opt-in deterministic/shadow descrita en [la entrega](AI-PILOT-IMPLEMENTATION.md); quedan cinco agentes sin conexión IA. La lista siguiente conserva el diagnóstico de partida y las brechas de consumidores todavía vigentes.

- Cuatro agentes ya invocaban backend: RootSpecAuthor, RootSpecCritic, Implementation y Critic.
- Los seis restantes tenían lógica determinista antes del piloto; declarar routing por sí solo no implica una llamada real.
- Planning tiene tres pasos genéricos y Implementation usa heurísticas ligadas a P1/P2/P3; los planes dinámicos requieren adaptar todos sus consumidores y evidencia de progreso. Context infiere criterios de bloques no estructurados.
- ValidationRunner ejecuta validateChangeDeltaSpecs; tests/build deben verificarse por separado.
- Delivery usa worklog_allowed=true; auditar decisión y consumidores antes de ampliar autonomía.
- AGENT-CONTRACTS contiene ejemplos históricos: src/agents/base/Agent.ts y tipos reales prevalecen.
- El rótulo histórico proposed de Root Spec ya fue corregido en el backlog: los agentes y hooks existen. Esto no acredita cierre de todos sus criterios históricos.
- ARCHITECTURE mezcla intención y actualidad; no tomar TelemetryManager/event bus descritos como evidencia de implementación.

## 4. Plan de trabajo documental

| Paso | Trabajo | Salida | Gate |
| --- | --- | --- | --- |
| DOC-1 | Inspeccionar schema, configuración, runtime y backlog | Diagnóstico SDLC de este archivo | Fuentes identificadas |
| DOC-2 | Delimitar iniciativa y capacidades | proposal.md | Alcance y exclusiones claros |
| DOC-3 | Escribir requisitos observables | Tres delta specs funcionales | Cada requisito con escenario |
| DOC-4 | Diseñar contratos, ejecución y migración | design.md | Separar actual/propuesto y permisos |
| DOC-5 | Descomponer en epics y tareas | Backlog AIC y tasks.md | Dependencias y aceptación trazables |
| DOC-6 | Enlazar documentos existentes y validar | Índices y reporte local de validación | Specs válidas; links íntegros |
| DOC-7 | Revisión funcional y técnica antes del código | Decisiones de piloto y umbrales | Sin implementación implícita por documentación |

DOC-1 a DOC-6 fueron el alcance de la entrega documental. La revisión semántica y su plan de correcciones están en [AI-CAPABILITIES-REVIEW](AI-CAPABILITIES-REVIEW.md). DOC-7 mantiene pendientes las decisiones del piloto real; el avance de implementación AIC se registra en tasks.md. La existencia de todos los artifacts no acredita que toda la iniciativa esté implementada.

## 5. Fuentes de verdad y trazabilidad

| Información | Fuente |
| --- | --- |
| Por qué y alcance | [proposal](../../openspec/changes/add-shared-ai-agent-capabilities/proposal.md) |
| Qué debe hacer el producto | [shared execution](../../openspec/changes/add-shared-ai-agent-capabilities/specs/shared-agent-ai-execution/spec.md), [stages](../../openspec/changes/add-shared-ai-agent-capabilities/specs/ai-assisted-agent-stages/spec.md), [evaluation](../../openspec/changes/add-shared-ai-agent-capabilities/specs/agent-ai-evaluation-rollout/spec.md) |
| Cómo implementarlo | [design](../../openspec/changes/add-shared-ai-agent-capabilities/design.md) |
| Prioridad, dependencias y aceptación | [backlog existente](IMPLEMENTATION-BACKLOG.md#ai-capabilities-expansion-aic) |
| Progreso de implementación | [tasks](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md) |
| Comportamiento ya entregado | [CURRENT-IMPLEMENTATION](CURRENT-IMPLEMENTATION.md) y código |

Las checkboxes viven solo en tasks.md para evitar estados duplicados. AIC es un identificador local estable. Mantener referencias AIC → requisito → tarea → prueba → artifact de verificación en cada entrega.

## 6. Orden de entregas

| Entrega | Epic / hito | Dependencia técnica | Resultado verificable |
| --- | --- | --- | --- |
| Preparación | AIC-00 | Ninguna | Corpus 8+4, baseline y protocolo; sin afirmar comparación real |
| Servicio mínimo | AIC-01 | AIC-00 | Un adaptador API + mock, contratos y preflight/postflight |
| Comparación | AIC-02a | AIC-01 | Entradas con ids/Root Spec vigente, Planning shadow y evaluación |
| Consumo seguro | AIC-02b | AIC-02a y evaluación favorable para promover | Progreso v2, adaptador mínimo de verificación y consumidores compatibles; gate de assisted |
| Integraciones existentes | AIC-08 | AIC-02a evaluada; 02b para consumir v2 | Cuatro agentes migrables, errores explícitos y runners comprobados |
| Comprensión | AIC-03 | AIC-01 y adaptador de ids AIC-02a | Context con fuentes y evaluación propia |
| Evidencia | AIC-04 | AIC-03 | Recuperación + análisis con referencias |
| Artifacts | AIC-05 | AIC-04 | Specs derivadas y persistencia única |
| Verificación | AIC-06 | AIC-01 y contrato/adaptador AIC-02b | Importación de reportes confiables y diagnóstico sin alterar gates |
| Cierre | AIC-07 | AIC-06; 02b para resúmenes v2 | Borradores y permisos auditados; cierre global depende de todas |

La tabla indica prioridad recomendada. AIC-03 se agenda después de AIC-08 y AIC-06 después de AIC-05, aunque esas no son dependencias técnicas estrictas. Si Planning no supera evaluación, permanece en shadow y se puede avanzar trabajo independiente. No asignar horas sin descomponer código.

AIC-00 prepara el protocolo y harness con mocks; AIC-02a evalúa candidatos reales con tres repeticiones por fixture. La promoción registra agente/backend/modelo/prompt/schema/corpus/protocolo y se verifica en preflight. Costo desconocido no equivale a cero: un tope monetario estricto bloquea si no puede comprobarse; una política que acepte costo no medible debe declararlo y limitar tiempo/invocaciones sin prometer gasto máximo.

Si se divide en changes menores antes de implementar, mover explícitamente los requisitos/tareas de cada entrega a su change y dejar enlaces de supersesión en esta iniciativa; no duplicar deltas que puedan archivarse dos veces. Mientras tanto este es un único change abierto, con entregas internas. No archivar parcialmente ni marcar todo done por completar Planning.

## 7. Verificación y Definition of Done

Documentación: validación estricta del change, enlaces relativos resolubles, todas las capabilities declaradas tienen spec, requisitos con escenarios, tareas pendientes y archivos previos preservados.

Implementación por epic: unit/contract tests con backends falsos; integración de estado/artifacts; build y regresión de los contratos/flujos afectados. AIC-01 verifica API y filesystem en Windows/Linux/macOS; AIC-08 agrega migración de cuatro integraciones, restricciones de runners y procesos/cancelación multiplataforma antes de habilitar command. No exigir toda esa migración antes de Planning shadow. Smoke real opt-in con configuración autorizada y sin secretos en artifacts. Test omitido o bloqueado se informa como tal.

Para promover: reporte de evaluación y límites definidos según design D9, registro vigente verificado en preflight y consumidores compatibles. Para cerrar la iniciativa: diez agentes cubiertos por contratos/routing y modos admitidos según D3 (Implementation solo D/A), evaluación de cada entrega, pendientes críticos resueltos, docs actualizadas y decisión de archive revisada. No usar un PASSED de OpenSpec como sustituto de build/tests.

## 8. Actualización documental durante desarrollo

Al entregar cada epic: actualizar CURRENT-IMPLEMENTATION con evidencia, AGENT-CONTRACTS con interfaces finales, AGENT-BACKENDS con configuración soportada, AUTONOMY-POLICY con controles reales y OPERATIONS-MONITORING-BACKLOG con métricas disponibles. La arquitectura propuesta se mantiene como historial hasta reconciliarla con la implementada.


## 9. Plan de corrección de esta revisión

1. Corregir arquitectura/contratos: legacy vs modos nuevos, baselines por rol, estados nullables, preflight/postflight y límites.
2. Corregir requisitos funcionales: inputs de Planning, progreso versionado, evidencia vs destinos, reportes de verificación y promoción.
3. Reordenar entregas: separar AIC-02a/02b y mover migraciones a AIC-08 manteniendo ids del backlog.
4. Sincronizar propuesta, diseño, tres specs, tareas, backlog y este plan; mantener trazabilidad por hallazgo.
5. Validar OpenSpec, enlaces, ids, estados de tareas y diff; registrar resultados sin confundirlos con pruebas del runtime.

El [registro de revisión](AI-CAPABILITIES-REVIEW.md) identifica las correcciones documentales y la implementación futura que cada una exige. No se marcan tareas AIC completas por corregir esta especificación.

