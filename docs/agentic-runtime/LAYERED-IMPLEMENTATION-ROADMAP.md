# Prioridad de implementación por capas lógicas

Revisión del 2026-12-06. Este orden sustituye la secuencia lineal de epics como guía inmediata; conserva sus IDs, alcance y 41 tareas. Estado: **10 completas, 31 abiertas**. Las entregas parciales no cierran 3.5/3.6.

## Orden y condiciones de salida

| Prioridad | Capa y tareas existentes | Resultado requerido antes de depender de ella |
| --- | --- | --- |
| 1 | Contratos y procedencia: 3.6; regresiones de 3.7 | Scope workspace/ticket/change/sesión/Planning, identidad del productor y plan. Replan invalida reportes aunque no cambie el hash. Contraste de productor/artefacto implementado mediante sellado explícito y verificación en preparación; publicación bajo selección activa y ejecución de Validation/Delivery entregadas; roles que editan pendientes en capa 3. |
| 2 | Verificación y vigencia: 3.5 y mínimo necesario de 8.1 | Perfiles revisados por consumidor, herramientas autorizadas, inputs/logs y evidencia viva. API explícita con repetición de pasos/dependencias y guard de inputs sellados entregada; carga de perfiles por archivo/hash entregada; asignaciones por criterio revisadas por el host antes de integrar ejecución. Nunca sumar aprobados históricos como evidencia vigente. |
| 3 | Ejecución opt-in: resto de 3.6 | Revalidación antes de invocar y antes de publicar, reportes ligados a runs persistidos, cancelación, fallos y gates. Mantener compatibilidad v1. Si se habilitan command/direct_edit, completar primero las capacidades y permisos pertinentes de 4.3/4.4. |
| 4 | Compatibilidad, evaluación y promoción: 3.7, 2.7, 1.1, 1.4, 3.3, 3.4, 3.8 | Reinicios/replan, evidencia de plataformas y piloto real con corpus y tolerancias aprobados antes de evaluar. Promoción revisada antes de assisted. |
| 5 | Migrar integraciones existentes: 4.1–4.5 | RootSpecAuthor/Critic e Implementation/Critic usan el servicio común con contratos y capacidades comprobados; evaluación por rol. Los consumidores v2 dependen de las capas anteriores. |
| 6 | Nuevas capacidades: 5.1–5.3 → 6.1–6.3 → 7.1–7.3 | Context con fuentes explícitas/inferidas; Evidence con referencias verificables; Spec con propuestas trazables y persistencia controlada. |
| 7 | Diagnóstico y cierre: resto de 8.1, 8.2–8.3 → 9.1–9.5 | Validation analiza ejecuciones reales sin reemplazarlas; Delivery aplica permisos, idempotencia y gates. Revisar 9.1 antes de habilitar cualquier acción nueva de Delivery. |

La capa 2 toma el contrato/adaptador mínimo de AIC-02b; no exige terminar toda AIC-06 ni su diagnóstico IA. La prioridad no fuerza a esperar una promoción exitosa de Planning para desarrollar agentes independientes: una evaluación negativa mantiene Planning en shadow. La migración AIC-08 conserva su requisito de evaluar 02a; no se habilitan efectos de producción por una prueba offline.

## Trabajo paralelo

- 1.1/1.4: aprobar corpus real, responsable, backend/modelo y tolerancias antes de mirar candidatos. Los fixtures sintéticos actuales no cierran esos puntos.
- 2.7/3.7: ejecutar la matriz de plataformas y la regresión de compatibilidad a medida que cambian las fuentes. macOS no acredita Linux/Windows ni Node 20.
- 4.3/4.4: definir/verificar capacidades de command/direct_edit si se pretende usarlas. El piloto API no depende de habilitar esos backends.
- Documentación y pruebas acompañan cada capa; no quedan para el cierre global.

## Entrega actual y próxima unidad

Implementado el contrato de [procedencia de reportes](CONSUMER-REPORT-PROVENANCE.md): preparación con scope, metadata emitida por cuatro consumidores, rechazo de reportes requeridos incompatibles, control de ciclo al consumir y exclusión trazable del feedback de otro Planning run/sesión. Sigue siendo metadata de consistencia del host, no prueba autenticada de ejecución.

**Unidad entregada:** [sellado y contraste de reportes con runs persistidos](CONSUMER-REPORT-BINDINGS.md), incluyendo identidad, estado SUCCEEDED, hashes, copia por run, replan y reinicio. Es un registro observado por el host; no autentica el origen ni sustituye evidencia viva.

**Nueva unidad entregada (capa 2):** [verificación explícita por consumidor](CONSUMER-VERIFICATION.md), con perfil completo del host, fase por rol, repetición de prerrequisitos y guard de inputs/reportes sellados antes/después de herramientas e historial. Cada llamada crea una sesión nueva; no reutiliza aprobados históricos.

**Unidad entregada (capa 2):** [perfiles del proyecto por archivo y hash](PROJECT-VERIFICATION-PROFILES.md), carga acotada, identidad fijada por el host y archivo dentro del manifiesto/guard. Catálogo de operaciones OpenSpec y pruebas con herramientas reales en fixtures; no se instala un perfil universal ni se aprueba automáticamente una asignación semántica.

**Unidad entregada (inicio de capa 3):** [publicación de reportes con selección activa](CONSUMER-REPORT-PUBLICATION.md). Requiere un run ya SUCCEEDED, prepara copias/recibo y revalida antes de reemplazar el reporte operativo. El reemplazo es el commit; fallos previos conservan el destino. PUB-01/PUB-02 agregan estructura por rol y barrera persistente de archive, incluso tras replan o fallos posteriores a establecerla. No invoca agentes, no ejecuta perfiles ni administra estados del run.

**Unidad entregada (capa 3, 2026-12-06):** [ejecución opt-in de Validation/Delivery](CONSUMER-READONLY-EXECUTION.md), contexto capturado, permisos de lectura, RUNNING/FAILED/SUCCEEDED, checks por perfil después del agente, vigencia de specs, rechazo de salida tardía y publicación con barrera. El historial no autoriza cierre; los checks de esta unidad no evalúan el nuevo output en memoria.

**Próxima unidad:** definir el contrato de mutaciones de Implementation/Critic e integrar esos roles. Separar controles invariables de archivos que pueden editar, capturar/verificar los bytes resultantes y vincular la publicación al ciclo de ejecución. command/direct_edit exige antes las capacidades/permisos pertinentes. Cada plan sigue necesitando asignaciones revisadas por criterio.

No se activa assisted, no se habilita archive v2 y no se migra automáticamente runAgent/orchestrateUntil. [Backlog](IMPLEMENTATION-BACKLOG.md) · [Tareas](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md).

```mermaid
flowchart TD
    C["Contratos y procedencia"] --> V["Verificación y vigencia"]
    V --> E["Ejecución opt-in y publicación"]
    E --> G["Gate de promoción"]
    P["Protocolo, evaluación y plataformas"] --> G
    G --> M["Adopción operativa v2"]
    C --> R["Desarrollo aislado de otros roles"]
    R --> M
```

La flecha hacia adopción indica los requisitos de habilitación v2; no bloquea el desarrollo aislado ni las evaluaciones de otros roles.

## Revisión previa al siguiente bloque

La [auditoría de procedencia](AIC-02-TASK-3.6-PROVENANCE-AUDIT.md) AP-01/AP-02/AP-03 quedó corregida: lector acotado, política explícita para casos POSIX no aplicables en Windows y ciclos probados por reporte. 676 tests aprobados en macOS; validación nativa Windows/Linux pendiente. El vínculo con registros y la verificación explícita por consumidor están implementados; el cierre actual acredita 867 pruebas tras corregir CV-01/CV-02/CV-03 y PF-01/PF-02/PF-03 e incorporar publicación con staging y ejecución de lectura; conserva la frontera operativa descrita arriba. [Plan de pruebas por impacto](TEST-PLAN-BY-LAYER.md): perfiles locales de 264/459/492; el trabajo de verificación usa 588, suite completa en hitos y cambios compartidos. Sin cambio del 10/41.

[Auditoría de verificación cerrada](AIC-02-TASK-3.6-VERIFICATION-AUDIT.md): guard del manifiesto completo, lectura acotada de logs y fase por rol inmutable. No cambia el orden de capas ni cierra tareas operativas.

Auditoría posterior de perfiles (2026-12-04): [PF-01/PF-02/PF-03 corregidos](AIC-02-TASK-3.6-PROFILE-AUDIT.md). Se reprodujeron aceptación de un perfil reemplazado durante el último guard y pérdida de herramientas propias no enumerables; además, documentación de solo lectura imprecisa. Corrección verificada con 783 pruebas; se retoma el siguiente incremento opt-in. Backlog 10/41 sin cierre de tareas principales.

Auditoría de ejecución: [EXEC-01/EXEC-02/EXEC-03 cerrados](AIC-02-TASK-3.6-EXECUTION-AUDIT.md), con 867 pruebas del colector y 43 adicionales del validador/CLI. Se mantiene como próxima unidad el contrato de mutaciones; esta corrección no agrega permisos ni promueve Planning.
