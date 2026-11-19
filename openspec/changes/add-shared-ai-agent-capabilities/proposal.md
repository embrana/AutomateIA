## Why

Al iniciar esta propuesta, seis de los diez agentes del runtime no invocaban backends de IA. Los cuatro conectados contenían lógica específica de invocación y tratamiento de respuestas. Ampliar esa lógica agente por agente sin contratos y evaluaciones comunes aumentaría inconsistencias y dificultaría medir mejoras. Planning ya dispone de la primera integración shadow opt-in; el resto del alcance sigue en curso.

Esta iniciativa habilita IA progresivamente, empezando por PlanningAgent, con decisiones de ejecución y gates controlados por el runtime.

## What Changes

- Introducir un servicio común sobre AgentBackendRegistry para contratos, políticas de ejecución, errores, evidencia y observabilidad.
- Incorporar modos de comportamiento por agente: deterministic, shadow y assisted; independientes del transporte API, command o manual.
- Preparar corpus/baseline antes del piloto y ejecutar comparación cuando exista candidato; registrar una decisión de promoción verificada en preflight.
- Adaptar seguimiento de tareas a planes versionados con ids arbitrarios antes de Planning assisted.
- Importar reportes verificables de tests/build para diagnóstico, sin afirmar que el ValidationRunner actual los ejecuta.
- Migrar las cuatro integraciones después del piloto Planning. Conservar legacy por defecto y lectura histórica; al optar por la ruta nueva, endurecer explícitamente errores de revisión y permisos.
- Conectar los seis agentes restantes en este orden: Planning, Context, ProjectEvidenceResolver, Spec, Validation y Delivery.
- Añadir diagnóstico asistido a validación y redacción a delivery sin delegar gates, worklogs ni aprobaciones al modelo.
- Documentar SDLC, epics, tareas y trazabilidad.

## Capabilities

### New Capabilities

- `shared-agent-ai-execution`: servicio común, configuración, contratos, fallos, evidencia y límites.
- `ai-assisted-agent-stages`: comportamiento funcional específico de los diez agentes y aislamiento de decisiones.
- `agent-ai-evaluation-rollout`: evaluación, observabilidad, promoción y reversión progresivas.

### Modified Capabilities

Ninguna delta MODIFIED en este change. Estas capacidades amplían el runtime sin redefinir requisitos existentes de CLI. La implementación deberá revisar las specs vigentes si descubre cambios de comportamiento adicionales.

## Impact

Áreas previstas: src/agents/, src/core/runtime/agent-backends/, src/core/runtime/orchestration/, src/core/runtime/validation/, configuración global, RuntimeStore, ArtifactManager, pruebas y documentación.

No se introduce un servicio desplegado, base vectorial, event bus, framework multiagente ni integración gráfica desktop. API y CLI se reutilizan; manual no implica llamada automática. No se publican repositorios ni se crean tickets externos.

Estado: AIC-00/AIC-01 en curso e integración técnica AIC-02a disponible en Planning shadow opt-in. Evaluación real, promoción y consumidores v2 pendientes. Ver [entrega y límites](../../../docs/agentic-runtime/AI-PILOT-IMPLEMENTATION.md). Sin ticket Jira asignado. El backlog local usa identificadores AIC, no claves Jira.

Ver [plan SDLC](../../../docs/agentic-runtime/AI-CAPABILITIES-PLAN.md), [diseño](design.md) y [tareas](tasks.md).

