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

Pendiente, en el [orden por capas](LAYERED-IMPLEMENTATION-ROADMAP.md): con el contraste persistido implementado, perfiles/productores y vigencia entre fases, luego ejecución opt-in y puntos operativos de verificación para los consumidores v2. Completar compatibilidad, evaluación real y promoción; plataformas y protocolo avanzan en paralelo. No se cierran 3.5 ni 3.6; backlog 10/41.

## Evidencia de entrega

47 pruebas de coordinación (28 iniciales y 19 de corrección); **533 tests aprobados**, sin omisiones, en macOS arm64 / Node 22.14.0. Build, lint de los módulos modificados, ambos harnesses mock, specs estrictas y comprobación de diagramas aprobados. Linux/Windows y Node 20 de CI pendientes.

- [Reporte completo](evidence/aic-02-3.6/macos-2026-11-21-corrected/verification.json).
- [Pruebas individuales](evidence/aic-02-3.6/macos-2026-11-21-corrected/tests.json).
- [Huella de fuentes](evidence/aic-02-3.6/macos-2026-11-21-corrected/source-inputs.json).

Ampliación posterior del 2026-11-22: `verifyPlanningPhase` compila perfiles revisados del host y delega los controles de vigencia a esta API. [Contrato por fase y evidencia actual de 566 tests](PHASE-VERIFICATION.md). El reporte de 533 tests anterior corresponde a la entrega del 2026-11-21.

Registro histórico de preparación (2026-12-01, anterior al contrato de procedencia): `AgentOrchestrator.preparePlanningConsumerInput` selecciona el baseline v2 vigente y ensambla entradas duales con reportes locales compatibles. Selección compartida con la verificación, control de lecturas y cancelación, sin ejecutar agentes ni escribir estado. 23 regresiones nuevas, 75 de coordinación y **619 tests aprobados** (559 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. `runAgent`/`orchestrateUntil` conservan v1; procedencia de reportes por run, ejecución opt-in y evidencia viva siguen pendientes. 3.5/3.6 parciales; backlog 10/41. [Contrato y siguientes pasos](PLANNING-CONSUMER-INPUT.md).

Actualización de procedencia (2026-12-02): preparación con scope y report_provenance en los cuatro consumidores; reportes requeridos ligados a Planning run/sesión/rol, ciclo comprobado al consumir, feedback opcional obsoleto excluido con trazabilidad. El contraste del artefacto con runs persistidos y la evidencia viva siguen pendientes. **655 tests aprobados** (595 runtime/configuración, 31 archive/cierre, 29 colector); 26 regresiones nuevas, 111 de coordinación. Build, lint, mocks, specs y mapas aprobados en macOS/Node 22. [Contrato y evidencia](CONSUMER-REPORT-PROVENANCE.md) · [Prioridades por capas y próxima unidad](LAYERED-IMPLEMENTATION-ROADMAP.md). 3.5/3.6 parciales; backlog 10/41, assisted y archive v2 bloqueados.

Cierre de auditoría de procedencia (2026-12-02): AP-01/AP-02/AP-03 corregidos. Captura/revalidación usan lectura acotada por descriptor; Planning comprueba cancelación alrededor de lecturas. El colector registra solo dos casos FIFO explícitamente no aplicables en Windows, rechazando otras omisiones. Los consumidores tienen seis pruebas independientes de ciclo y exclusión de feedback Validation. **676 tests aprobados** en macOS/Node 22 (608 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas. [Cierre y evidencia](AIC-02-TASK-3.6-PROVENANCE-AUDIT.md). Linux/Windows siguen pendientes; backlog 10/41. Próximo bloque: contrastar reportes con runs y artefactos persistidos.

Vinculación persistida (2026-12-02): `sealConsumerReport` registra explícitamente un run consumidor SUCCEEDED y su reporte v2, preserva una copia por run y publica un recibo con hashes sin sobrescribir. La preparación exige run/recibo/copia compatibles en todo reporte reutilizado y los incluye en el guard final; retorna report_bindings. **720 tests aprobados** (652 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 36 pruebas nuevas del almacén y ocho de integración; 124 de coordinación. [Contrato, límites y evidencia](CONSUMER-REPORT-BINDINGS.md). Próxima unidad: perfiles concretos y vigencia entre fases; ejecución/publicación opt-in aún pendiente. 3.5/3.6 parciales, 10/41; archive v2 y assisted bloqueados.

Verificación por consumidor (2026-12-03): `verifyPlanningConsumer` prepara inputs v2 sellados, asigna fase por rol y repite todos los checks de los pasos seleccionados y sus dependencias en una sesión nueva. Incluye controles/reportes/run/recibo/copia en el manifiesto y comprueba cambios o cancelación alrededor de callbacks e historial. No fusiona aprobados históricos ni habilita gates. **740 tests aprobados** (672 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 20 regresiones nuevas; 139 de coordinación y 36 de fases. [Contrato, límites y evidencia](CONSUMER-VERIFICATION.md). Sigue concretar perfiles del proyecto e integrar ejecución/publicación opt-in; 3.5/3.6 parciales, backlog 10/41, assisted y archive v2 bloqueados.

Auditoría de verificación (2026-12-03): CV-01/CV-02/CV-03 corregidos: guard inmediato/final incluye fuentes exclusivas del perfil, logs con lectura acotada y rechazo de FIFO sin bloqueo, mapa rol/fase inmutable. **744 tests aprobados** (676 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. Cuatro regresiones nuevas; política Windows con tres excepciones FIFO explícitas, sin acreditar Windows/Linux. [Hallazgos y evidencia actual](AIC-02-TASK-3.6-VERIFICATION-AUDIT.md). 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Perfiles por archivo (2026-12-04): verifyPlanningConsumer admite `{ref, sha256}` además del perfil inline. Carga acotada, pin externo del host, validación de esquema/plan/herramientas y archivo en el manifiesto/guard hasta el retorno; profile_binding trazable, sin autorizar comandos por JSON ni habilitar gates. **773 tests aprobados** (705 runtime/configuración, 31 archive/cierre, 37 colector), 29 nuevos, build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, catálogo del proyecto y evidencia](PROJECT-VERIFICATION-PROFILES.md). Sigue integrar ejecución/publicación opt-in con perfiles revisados por criterio. 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Cierre PF-01/PF-02/PF-03 (2026-12-04): guard síncrono revalida ruta/descriptor y metadatos al terminar la lectura; captura de herramientas incluye claves propias no enumerables y excluye heredadas. Documentación distingue carga de perfil de lectura y verificación con escrituras. **783 tests aprobados** (715 runtime/configuración, 31 archive/cierre, 37 colector), diez nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](AIC-02-TASK-3.6-PROFILE-AUDIT.md#cierre-de-pf-01pf-02pf-03). 3.5/3.6 parciales, backlog 10/41; assisted/archive v2 bloqueados.

Publicación con staging (2026-12-04, inicio de capa 3): `publishConsumerReport` exige selección activa y productor ya SUCCEEDED, prepara copia/recibo/reporte temporal, revalida inputs y reemplaza el reporte operativo como commit. Fallos previos preservan el destino; fallas de limpieza posteriores retornan published=true y cleanup_pending=true. No ejecuta agentes ni checks de perfil y no administra estados del run. **813 tests aprobados** (745 runtime/configuración, 31 archive/cierre, 37 colector), 30 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, límites, próxima unidad y evidencia](CONSUMER-REPORT-PUBLICATION.md). Sigue integrar el ciclo de ejecución opt-in y las mutaciones permitidas; 3.5/3.6 parciales, backlog 10/41, assisted/archive v2 bloqueados.

Cierre PUB-01/PUB-02 (2026-12-04): publish/seal validan el payload por rol y establecen una barrera persistente de archive antes de publicar el recibo. Gobernanza y resolución de aprobaciones bloquean autoridad anterior; chequeo final síncrono antes de permitir. La barrera se conserva tras fallos posteriores, replan y sobrescritura legacy, sin liberación automática. Lectura de vínculos y consumidores v2 rechazan reportes estructuralmente inválidos. **834 tests aprobados** (766 runtime/configuración, 31 archive/cierre, 37 colector), 21 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](AIC-02-TASK-3.6-PUBLICATION-AUDIT.md#cierre-de-pub-01pub-02). Sigue pendiente el ciclo de ejecución opt-in; 3.5/3.6 parciales y backlog 10/41.

Ejecución de lectura (2026-12-06): `executePlanningConsumer` admite Validation/Delivery con contexto/perfil capturados, ciclo validado, permisos restringidos y run exclusivo RUNNING antes de invocar. Revalida resultado, fuentes y specs; repite checks con prerrequisitos, liga su historial al productor y publica con sello/barrera. Fallos previos al commit llevan a FAILED si la persistencia sigue disponible; cancelación/deadline descartan salidas tardías. SUCCEEDED y checks históricos no autorizan cierre. **861 tests aprobados** (793 runtime/configuración, 31 archive/cierre, 37 colector), 27 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, límites y evidencia](CONSUMER-READONLY-EXECUTION.md). Sigue el contrato de mutaciones y ejecución de Implementation/Critic; 3.5/3.6 parciales y backlog 10/41.

Auditoría de ejecución (2026-12-06): EXEC-01/EXEC-02/EXEC-03 corregidos. El preflight comprueba historial, límite combinado y alias de specs antes del run; se controla la ausencia del directorio y Validation usa los bytes capturados de specs/tareas. **867 pruebas del colector y 43 del validador/CLI aprobadas**, seis regresiones de ejecución y tres de compatibilidad nuevas. [Hallazgos y evidencia](AIC-02-TASK-3.6-EXECUTION-AUDIT.md). Sin cierre adicional de tareas ni cambio de gates.
