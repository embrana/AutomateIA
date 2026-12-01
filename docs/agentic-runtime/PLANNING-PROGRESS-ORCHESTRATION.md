# Verificación de progreso coordinada por el orquestador

Entrega: 2026-11-21. Amplía AIC-02 / 3.5 e inicia la integración del orquestador de 3.6. El host puede ejecutar checks permitidos contra una selección explícita de Planning y obtener automáticamente un registro histórico ligado a ese run. El flujo automático continúa suministrando v1 (las entradas duales explícitas posteriores se documentan en [CONSUMER-PLAN-V2](CONSUMER-PLAN-V2.md)); esta API no adopta candidatos shadow ni habilita Planning assisted.

Revisión posterior del 2026-11-21: [A36-01–A36-03 corregidos y verificados](AIC-02-TASK-3.6-ORCHESTRATION-AUDIT.md), con sesión ligada al workspace explícito, canonización física de rutas y validación compartida de identidad entre request/metadatos.

## Alcance funcional

`AgentOrchestrator.verifyPlanningProgress(request)` es una API explícita del host. No es un nuevo comando de usuario ni se dispara automáticamente después de cada runAgent/orchestrateUntil. Dentro de esa invocación coordina selección, verificación y persistencia: el llamador ya no necesita construir y manejar VerificationSession, recolectar reportes y llamar al store por separado.

Solo acepta el baseline determinista v2 de un run Planning vigente, completado con SUCCEEDED, en modo deterministic o shadow, con salida efectiva. El plan v1 canónico debe seguir correspondiendo a ese baseline. No acepta un plan arbitrario en el request, no selecciona ai-candidate.json y no elige implícitamente el último historial por fecha. Planning legacy sin diagnósticos v2 requiere un run nuevo con configuración deterministic/shadow antes de usar esta API; el flujo legacy normal continúa disponible.

## Contrato del host

| Campo | Significado |
| --- | --- |
| selection | ticket_key, change_name, planning_run_id, plan_id, revision y plan_sha256 esperados. Todos obligatorios. |
| policy | VerificationPolicy revisada por el host, ligada al digest del baseline y a checks/productores. No se deriva del candidato. |
| inputRefs | Manifiesto no vacío de inputs relevantes para los checks. El coordinador agrega sus propios archivos de control. El host debe cubrir código, configuración y dependencias pertinentes. |
| checks | Productores permitidos con callbacks del host. No se ejecutan comandos propuestos por texto del modelo. |
| checkIds | Subconjunto explícito opcional; por defecto todos los completion_checks. Vacío permite registrar el estado sin ejecutar checks, sin recuperar aprobados históricos. Duplicados, desconocidos o productores incompatibles se rechazan antes de ejecutar. |
| previousRecordId | Referencia histórica opcional dentro del mismo ticket/change. Se valida antes de ejecutar productores y se preserva sin sobrescribir. |
| signal | Cancelación cooperativa entre controles/checks. Para interrumpir un comando en curso el callback debe implementar su propia cancelación y timeout. |

La selección, política, inputs, lista de checks, referencia anterior y funciones de productores se capturan antes del primer await. La sesión activa se consulta al inicio, entre checks y antes/después de persistir; debe seguir en el ticket/change seleccionado. Los callbacks del host siguen siendo código confiable: el coordinador no los sandboxea ni establece por sí solo sus límites de ejecución.

La sesión se lee desde el workspace explícito del orquestador, aunque process.cwd() apunte a otro proyecto. Su cwd y la raíz de la invocación deben resolver al mismo directorio físico que la operación; se admiten aliases válidos mediante symlink/junction. La raíz de invocación debe ser absoluta y existir. Este control no cambia cwd, no hidrata Jira ni sincroniza archivos de estado. El host debe indicar el cwd correcto en sus comandos: sus callbacks no reciben un cambio global de directorio implícito.

## Controles y evidencia

Se leen con snapshot acotado los archivos de estado Planning, run terminado, invocación AI, comparación baseline, manifest, plan v1, contexto normalizado, Root Spec/review y tasks.md. Se comprueban identidad de invocación/run/workspace, selección determinista, hashes de Root Spec/review, criterios vigentes, ids de tareas y correspondencia de los pasos del baseline con el plan canónico. Cambiar checkboxes en tasks.md antes de empezar no otorga aprobados; cambiar ids de tareas requiere replanificar. Alterar esos archivos durante la verificación invalida el snapshot y detiene la operación.

AiInvocationIdentitySchema comparte con createAiResultSchema la igualdad cruzada de agent_name, run_id, backend_name, model, prompt_version, output_schema_version y context_snapshot_id. Un desacuerdo se rechaza antes de ejecutar productores. El lector valida identidad a partir de metadatos; no reconstruye outputs ni handoffs y conserva compatibilidad con baselines manuales prepared válidos. Los contratos completos siguen validándose durante emisión/persistencia de Planning.

Cada invocación crea una sesión nueva; únicamente sus ejecuciones generan recibos. Se ejecutan los checks seleccionados en el orden solicitado, o en el orden de declaración si se omite checkIds; el cálculo final aplica las dependencias del plan. Un comando fallido produce evidencia failed y progreso blocked, no un error de transporte fingido. Los checks omitidos siguen sin evidencia. El límite agregado del snapshot de verificación es de 4 MiB, incluyendo controles e inputs adicionales.

El resultado contiene record_id, path, classification=recorded_unverified, cleanup_pending, planning_run_id y verification_run_ids. El historial incorpora planning_run_id como campo opcional compatible con registros anteriores, visible en list/show. Es trazabilidad de origen, no una firma ni autorización de archive.

Un cambio de selección detectado antes de publicar impide crear el registro; pueden quedar logs/reportes de checks ya ejecutados como evidencia histórica. Si el cambio ocurre después de la publicación y lo detecta la comprobación final, la llamada falla y el registro inmutable puede quedar en el historial. No existe una transacción que bloquee otros procesos: ningún registro publicado se usa como puntero activo ni credencial. Al aplicar futuros gates deberá verificarse de nuevo la vigencia de la evidencia.

```mermaid
flowchart TD
  H["Solicitud explícita del host"] --> S["Selección vigente y política"]
  S --> V{"Identidades y fuentes válidas"}
  V -->|"No"| X["Rechazar sin ejecutar checks"]
  V -->|"Sí"| C["Sesión nueva y checks autorizados"]
  C --> G{"Selección y snapshot vigentes"}
  G -->|"No"| E["Detener y conservar evidencia emitida"]
  G -->|"Sí"| P["Calcular y publicar historial"]
  P --> R{"Revalidación final satisfactoria"}
  R -->|"Sí"| OK["Devolver referencia histórica"]
  R -->|"No"| ERR["Devolver error y conservar registro histórico"]
```

Este flujo complementa los diagramas SDLC existentes: no agrega una transición automática ni modifica los gates de ejecución/cierre.

## Implementación y siguiente bloque

- [API del orquestador](../../src/core/runtime/orchestration/AgentOrchestrator.ts), método verifyPlanningProgress.
- [Coordinador](../../src/core/runtime/planning/PlanningProgressCoordinator.ts), selección y control de verificaciones.
- [Persistencia](../../src/core/runtime/planning/PlanProgressStore.ts), lectura compatible de planning_run_id.
- [Pruebas de integración](../../test/core/runtime/planning-progress-coordinator.test.ts), orquestación real en fixtures con Jira/AI simulados y un comando Node local real.

Pendiente: conectar puntos automáticos de verificación en las fases operativas, definir políticas/productores de cada consumidor y migrar Implementation/Critic/Validation/Delivery a planes v2 y progreso por ids. Luego completar regresión de plataformas, evaluación real y gate de promoción. No se cierran 3.5 ni 3.6; backlog 10/41.

## Evidencia de entrega

47 pruebas de coordinación (28 iniciales y 19 de corrección); **533 tests aprobados**, sin omisiones, en macOS arm64 / Node 22.14.0. Build, lint de los módulos modificados, ambos harnesses mock, specs estrictas y comprobación de diagramas aprobados. Linux/Windows y Node 20 de CI pendientes.

- [Reporte completo](evidence/aic-02-3.6/macos-2026-11-21-corrected/verification.json).
- [Pruebas individuales](evidence/aic-02-3.6/macos-2026-11-21-corrected/tests.json).
- [Huella de fuentes](evidence/aic-02-3.6/macos-2026-11-21-corrected/source-inputs.json).

Ampliación posterior del 2026-11-22: `verifyPlanningPhase` compila perfiles revisados del host y delega los controles de vigencia a esta API. [Contrato por fase y evidencia actual de 566 tests](PHASE-VERIFICATION.md). El reporte de 533 tests anterior corresponde a la entrega del 2026-11-21.
