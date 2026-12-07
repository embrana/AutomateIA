# Progreso v2 y reportes de verificación

Base técnica entregada el 2026-11-20, ampliada el 2026-11-21 con una API explícita del orquestador que coordina verificaciones y persistencia. Corresponde a AIC-02 / 3.5 y la primera integración de 3.6. El flujo automático sigue entregando planes v1; desde el 2026-12-01 los cuatro agentes posteriores a Planning aceptan una [entrada v2 explícita](CONSUMER-PLAN-V2.md), aún sin consumo de evidencia viva. No habilita Planning assisted ni sustituye los gates actuales de archive. [Plan y pendientes](AIC-02-TASK-3.5-IMPLEMENTATION-PLAN.md).

Desde el 2026-11-22 también está disponible `verifyPlanningPhase`, con perfiles revisados que asignan checks, herramientas e inputs a una fase explícita. [Contrato, límites y siguiente bloque](PHASE-VERIFICATION.md).

## Componentes implementados

| Componente | Responsabilidad |
| --- | --- |
| [progress-contracts.ts](../../src/core/runtime/planning/progress-contracts.ts) | VerificationPolicy v1, VerificationReport v1, PlanProgress v2, validación estructural del plan y lectura histórica como legacy_unverified. |
| [VerificationSession.ts](../../src/core/runtime/validation/VerificationSession.ts) | Productores autorizados por el host, observación de ejecuciones, recibos vivos, snapshot y logs verificables; adaptadores mínimos de comandos y ValidationRunner. |
| [PlanProgress.ts](../../src/core/runtime/planning/PlanProgress.ts) | Cálculo determinista por paso/check/dependencias, revalidación, invalidación y trazabilidad de la revisión anterior. |
| [PlanProgressStore.ts](../../src/core/runtime/planning/PlanProgressStore.ts) | Persistencia de evaluaciones, registros inmutables y consulta histórica acotada por workspace/ticket/change. |
| [agent-progress.ts](../../src/commands/agent-progress.ts) | CLI de solo lectura list/show, sin publicación ni activación. |
| [PlanningProgressCoordinator.ts](../../src/core/runtime/planning/PlanningProgressCoordinator.ts) | Implementa verifyPlanningProgress del orquestador: selección explícita del baseline vigente, ejecución de productores del host y persistencia ligada al run. |
| [PhaseVerification.ts](../../src/core/runtime/planning/PhaseVerification.ts) | Compilación de perfiles revisados y selección por fase; 31 regresiones propias y cinco integraciones adicionales. |
| [plan-progress.test.ts](../../test/core/runtime/plan-progress.test.ts) | 58 regresiones del núcleo, incluido un comando local real y adaptación del ValidationRunner existente. |
| [plan-progress-store.test.ts](../../test/core/runtime/plan-progress-store.test.ts) | 30 regresiones locales de persistencia/CLI, incluidas mutaciones concurrentes, archivos no regulares y fallos de publicación/limpieza. |
| [planning-progress-coordinator.test.ts](../../test/core/runtime/planning-progress-coordinator.test.ts) | 124 regresiones de integración con el orquestador, incluida una ejecución Node real y rechazo de candidatos shadow. |

Relaciones del núcleo disponible; este diagrama no representa una integración operativa ya activada:

```mermaid
flowchart TD
    H["Productores del host"] --> S["VerificationSession"]
    O["Política obligatoria del host"] --> S
    P["Plan v2 y snapshot"] --> S
    P --> G["Cálculo de progreso"]
    S --> R["Reportes y logs"]
    S -->|"Recibo vigente"| G
    R -->|"Checks y evidencia"| G
    G --> E["Estados por paso"]
    G --> D["Historial inmutable"]
    D --> Q["CLI list y show"]
```

## Contratos e identidad

VerificationPolicy v1 es obligatoria al crear la sesión y se entrega mediante `policy`, separada de `checks` (catálogo de productores). Incluye policy_id, revision, plan_id, plan_revision, plan_sha256 y required_checks con step_id/check_id/kind/producer/command_or_check_id. La aprueba el host: no se deriva automáticamente del candidato IA. Debe contener al menos un check y no admite ids duplicados. Antes de ejecutar se rechazan omisiones, cambios de tipo y productores incompatibles. Un productor del catálogo ausente del plan no se vuelve obligatorio por estar registrado; todo completion_check incluido en el plan sí exige evidencia.

Los IDs comparten RuntimeIdentifierSchema: se rechazan espacios periféricos, sin recortes silenciosos. Se conservan espacios internos y Unicode. El plan, sus referencias, política, productores, reportes y progreso usan la misma regla antes de calcular hashes o ejecutar herramientas. El lector legacy v1 no reescribe sus identidades históricas.

VerificationReport v1 registra run_id, workspace_snapshot_id, producer, producer_type, command_or_check_id, started_at/finished_at, status, exit_code nullable y log_refs con SHA-256. policy_sha256 vincula la política aprobada. Su scope agrega plan_id, revision, plan_sha256, step_id y completion_check_id. La identidad semántica del plan evita reutilizar evidencia cuando cambia el contenido sin cambiar la etiqueta revision.

PlanProgress v2 conserva esa identidad, policy_sha256, snapshot, timestamp y pasos con status, verification_run_ids, evidence_refs y reasons. Cuando cambia el plan/revisión/snapshot o la política, supersedes referencia la identidad anterior e invalidated_step_ids enumera todos los pasos anteriores. Es una invalidación conservadora: todavía no se preservan aprobados entre revisiones mediante mapping semántico. El registro previo no se modifica. Reportes v1 y progreso v2 históricos sin policy_sha256 se leen con null como identidad no vinculada; no adquieren confianza por ese valor y requieren nueva evidencia. No hay migración automática de IDs no canónicos.

La validación de este núcleo comprueba estructura, ids, dependencias y cobertura declarada del plan. La aceptación de Root Spec, criterios y task_refs contra su manifest autorizado sigue siendo responsabilidad del host y del contrato Planning existente; el núcleo no reemplaza esa revisión.

## Estados por paso

| Situación | Estado |
| --- | --- |
| Faltan checks y no hay una dependencia bloqueante | pending |
| El host informa trabajo activo, faltan checks y las dependencias están verificadas | in_progress |
| Todos los checks están aprobados, sus recibos/logs/snapshot son vigentes y las dependencias están verificadas | verified |
| Check fallido, omitido o unverified; dependencia no verificada; snapshot obsoleto o evidencia cambiada durante el cálculo | blocked |

El avance sugerido solo permite indicar ids en inProgress. Ni un reporte previo con status verified, ni un diff, ni un archivo de tests, ni tasks.md completo sustituyen evidencia. Los planes de 1, 3 y 8 pasos se procesan por ids y dependencias, sin inferencias P1/P2/P3.

## Procedencia y adaptadores

El host crea una sesión con un plan validado, un manifiesto explícito de archivos de entrada, una política obligatoria revisada y un mapa check_id → productor permitido. El plan no selecciona comandos. commandResultAdapter envuelve una función de ejecución ya controlada por el host y obtiene passed solamente con exit_code=0; una excepción produce failed. No introduce un ejecutor universal: límites de ejecución, cancelación y captura del output corresponden a la herramienta invocada.

openSpecValidationAdapter adapta RuntimeValidationExecution del ValidationRunner existente como openspec_validate de tipo artifact. No satisface checks de tipo test ni representa build o tests de producto. Los checks manuales no tienen un productor automático en esta entrega y permanecen pendientes hasta implementar su flujo explícito.

Solo los resultados que la sesión observó generan recibos. Los reportes y logs se guardan con UUID y creación exclusiva en `.openspec/runtime/verification/`, tras verificar contención. Los logs admiten como máximo 4 MiB tanto antes como después de sanitizar. Si los marcadores de redacción amplían el contenido por encima del límite, se rechaza antes de escribir log o reporte, sin truncar y sin reutilizar el aprobado del intento anterior. Se revalida el snapshot antes/después de ejecutar y al consumir el resultado; los logs deben existir, conservar hash y permanecer dentro del workspace.

Una copia JSON del reporte puede consumirse en su sesión original si coincide con el recibo. Una sesión nueva/reinicio no recupera confianza desde ese JSON: lo clasifica unverified y requiere reejecutar. La importación durable entre productores sigue pendiente para AIC-06. Los hashes controlan integridad; no son firmas ni protegen frente a código malicioso del propio host.

Al terminar el cálculo se relee el conjunto completo de inputs y logs, comprobando contención y hashes sin ceder entre checks al event loop. Un cambio detectado bloquea todos los pasos, incluidos dependientes ya recorridos. Esta comprobación no bloquea el filesystem ni garantiza inmutabilidad frente a otro proceso; al aplicar un gate hay que volver a evaluar el progreso. Un JSON guardado o un resultado viejo no constituyen una autorización durable.

Cada intento nuevo invalida inmediatamente el aprobado anterior del mismo check, incluso mientras está en curso. Si una ejecución nueva comienza durante el cálculo de progreso, el resultado queda blocked para recalcularlo con evidencia estable.

El snapshot cubre solamente los archivos declarados por el host, con un límite agregado de 4 MiB. No detecta archivos nuevos fuera de ese manifiesto ni cambios del entorno o dependencias no declaradas. La integración con consumidores deberá definir todos los inputs relevantes de cada verificación antes de utilizarla para gates.

## Secuencia de uso por el host

1. Validar el plan contra Root Spec, criterios y tareas autorizados.
2. Crear VerificationSession con workspaceRoot, plan, inputRefs, policy revisada y checks registrados por el host.
3. Ejecutar session.run(stepId, checkId); conservar su reporte y referencias de log.
4. Llamar evaluatePlanProgress con plan, session, reports indexados por check id y previous opcional.
5. Persistir mediante PlanProgressStore.record y consultar el historial con la CLI. No inferir autorización de archive desde el historial.

El host puede delegar selección, sesión, ejecución y persistencia a `AgentOrchestrator.verifyPlanningProgress` con una selección explícita del baseline v2 vigente, política revisada e inputs/productores permitidos. [Contrato y flujo completo](PLANNING-PROGRESS-ORCHESTRATION.md). Esta API no se dispara sola después de runAgent/orchestrateUntil; la conexión automática con fases y lectores operativos sigue pendiente.

## Persistencia y consulta del historial

PlanProgressStore.record recibe ticketKey, changeName, plan, una VerificationSession viva, reports y previousRecordId opcional. Vuelve a calcular el progreso; no acepta un objeto de progreso como autoridad. Verifica que la sesión pertenezca al workspace destino. El host sigue siendo responsable de asociar plan/ticket/change con el contexto autorizado del orquestador.

Antes del primer await captura los identificadores, previousRecordId y la referencia de sesión, y copia plan, reports e inProgress. Cambiar el objeto del llamador durante una operación pendiente no cambia el scope, la sesión comprobada, la evidencia ni la revisión anterior de esa operación. La sesión conserva sus controles vivos de vigencia; no se clonan ni recuperan sus recibos.

Cada evaluación se guarda en `.openspec/runtime/tickets/<ticket>/changes/<change>/planning/progress/<uuid>.json` con plan, progreso, timestamps y previous_record_id. Usa escritura temporal, sync y publicación mediante hard link sin reemplazar destinos. El directorio exige soporte de hard links; si falta, falla sin hacer fallback a sobrescritura. Los registros previos nunca se modifican por esta API. Esto es inmutabilidad de la operación, no un bloqueo contra modificaciones externas del filesystem.

La API coordinada agrega planning_run_id para trazar el run seleccionado; list/show lo exponen cuando está presente. El campo es opcional para conservar lectura de registros anteriores y de la API básica. No otorga confianza por sí mismo.

El resultado de escritura contiene record_id, path, classification=recorded_unverified y cleanup_pending. Si la publicación tuvo éxito pero no se pudo eliminar el temporal, retorna el identificador publicado con cleanup_pending=true; el host puede gestionar la limpieza de `path + '.tmp'` sin repetir la evaluación por ese motivo. Normalmente cleanup_pending=false. Un fallo anterior a publicar conserva su error original aunque también falle la limpieza; el listado ignora temporales. No se implementa un recolector automático de temporales.

Lecturas y escrituras aplican contención, validación de componentes de ruta, límite de 4 MiB e identidad de workspace/ticket/change/plan/steps. Un archivo de historial con identidad incoherente hace fallar la consulta; no se presenta como historial vacío. Datos sensibles detectados se rechazan antes de persistir para no alterar silenciosamente un plan ligado a hashes. Los registros no están firmados: controles estructurales y hashes no prueban autoría frente a un escritor local.

La lectura comprueba tipo/tamaño antes de abrir y nuevamente sobre el descriptor; compara dispositivo e inode para detectar reemplazos entre ambas comprobaciones y revalida contención. En POSIX utiliza O_NONBLOCK para que un FIFO sustituido después del stat tampoco bloquee la apertura. En Windows usa apertura normal de solo lectura con comprobaciones de tipo e identidad; las pruebas POSIX de FIFO no se registran allí. Estas comprobaciones no constituyen un lock frente a escritores externos.

La consulta muestra `classification=recorded_unverified`, `requires_reverification=true`, `recorded_status` y `current_status=unverified`. Esto aplica incluso al consultar desde el proceso que lo guardó. Los estados previos son observaciones históricas y no habilitan gates. `previous_record_id` conserva una cadena explícita dentro del mismo ticket/change; evaluaciones concurrentes generan registros distintos, sin elegir implícitamente una única revisión activa.

```bash
osj agent progress list AI-7 progress-history
osj agent progress show AI-7 progress-history UUID_DEL_REGISTRO
```

La CLI devuelve JSON, no requiere sesión Jira ni invoca backends. No ofrece register/import/approve: la escritura corresponde al host con sesión viva. El comando falla con exit code 1 ante rutas/identidades inválidas. El historial vacío devuelve una lista vacía sin crear directorios.

La emisión coordinada está disponible mediante la API explícita del orquestador. Dispararla automáticamente en las fases y presentar/consumir el progreso en los agentes operativos sigue pendiente. Los comandos permiten consultar registros escritos por cualquiera de las APIs del host; no generan historial de ejecuciones legacy por inferencia.

## Evidencia y siguiente paso

La verificación local en macOS aprobó **720 tests**: 652 runtime/configuración, 31 archive/cierre y 37 del colector. Incluye 58 regresiones del núcleo, 30 de persistencia/CLI, 124 de coordinación, 31 de perfiles por fase y 27 de consumidores. Build, lint de los módulos de implementación modificados, harnesses mock, validación estricta y coherencia Mermaid/UML/BPMN aprobados. No se ejecutaron modelos reales.

- [Reporte completo](evidence/aic-02-3.6/macos-2026-12-02-consumer-bindings/verification.json).
- [Resultados individuales](evidence/aic-02-3.6/macos-2026-12-02-consumer-bindings/tests.json).
- [Fuentes y hashes](evidence/aic-02-3.6/macos-2026-12-02-consumer-bindings/source-inputs.json).

La evidencia conserva task=AIC-01/2.7 porque usa el colector común de regresión; incluye el nuevo módulo y sus tests en la huella y resultados. No acredita cierre de ninguna tarea adicional. Linux/Windows y el Node 20 de CI no fueron ejecutados.

Siguiente bloque según la [prioridad por capas](LAYERED-IMPLEMENTATION-ROADMAP.md): con el contraste persistido entregado, continuar perfiles/manifiestos concretos y vigencia entre fases, después ejecución opt-in con controles antes de invocar/publicar. La preparación de entradas duales y su metadata ya están implementadas; falta consumo operativo de evidencia viva. Evaluación real, revisión de promoción y plataformas siguen pendientes. Backlog **10/41**; 3.5/3.6 parciales, 2.7 abierta.

## Cierre de auditoría

A35-01–A35-04 corregidos y verificados localmente el 2026-11-20. [Hallazgos originales y evidencia de cierre](AIC-02-TASK-3.5-AUDIT.md). La tarea 3.5 sigue parcial por la integración operativa pendiente, no por estos hallazgos.

Los tres hallazgos posteriores de persistencia/CLI A35-P01–A35-P03 también están corregidos y verificados localmente: captura de identidad antes de esperas, rechazo de FIFO sin bloqueo y resultado de publicación separado de la limpieza. [Auditoría, reproducciones originales y cierre](AIC-02-TASK-3.5-PERSISTENCE-AUDIT.md). Continúa pendiente la integración operativa.

A36-01–A36-03 de la integración del orquestador también están corregidos: sesión del workspace explícito, comparación física de rutas y validación compartida de identidad AI. 19 regresiones adicionales. [Cierre y evidencia](AIC-02-TASK-3.6-ORCHESTRATION-AUDIT.md).

Registro histórico de preparación (2026-12-01, anterior al contrato de procedencia): `AgentOrchestrator.preparePlanningConsumerInput` selecciona el baseline v2 vigente y ensambla entradas duales con reportes locales compatibles. Selección compartida con la verificación, control de lecturas y cancelación, sin ejecutar agentes ni escribir estado. 23 regresiones nuevas, 75 de coordinación y **619 tests aprobados** (559 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. `runAgent`/`orchestrateUntil` conservan v1; procedencia de reportes por run, ejecución opt-in y evidencia viva siguen pendientes. 3.5/3.6 parciales; backlog 10/41. [Contrato y siguientes pasos](PLANNING-CONSUMER-INPUT.md).

Corrección de preparación (2026-12-02): A36-I01/A36-I02 cerrados con comprobación final conjunta y acotada de baseline/sesión/reportes/ausencias sin ceder antes del retorno, y cancelación comprobada tras las lecturas. Diez regresiones nuevas, 85 de coordinación y **629 tests aprobados** (569 runtime/configuración, 31 archive/cierre y 29 del colector); build, lint, mocks, specs y mapas aprobados. No se activa ejecución v2 ni assisted; 3.5/3.6 parciales y backlog 10/41. [Cierre](AIC-02-TASK-3.6-PREPARATION-AUDIT.md).

Actualización de procedencia (2026-12-02): preparación con scope y report_provenance en los cuatro consumidores; reportes requeridos ligados a Planning run/sesión/rol, ciclo comprobado al consumir, feedback opcional obsoleto excluido con trazabilidad. El contraste del artefacto con runs persistidos y la evidencia viva siguen pendientes. **655 tests aprobados** (595 runtime/configuración, 31 archive/cierre, 29 colector); 26 regresiones nuevas, 111 de coordinación. Build, lint, mocks, specs y mapas aprobados en macOS/Node 22. [Contrato y evidencia](CONSUMER-REPORT-PROVENANCE.md) · [Prioridades por capas y próxima unidad](LAYERED-IMPLEMENTATION-ROADMAP.md). 3.5/3.6 parciales; backlog 10/41, assisted y archive v2 bloqueados.

Cierre de auditoría de procedencia (2026-12-02): AP-01/AP-02/AP-03 corregidos. Captura/revalidación usan lectura acotada por descriptor; Planning comprueba cancelación alrededor de lecturas. El colector registra solo dos casos FIFO explícitamente no aplicables en Windows, rechazando otras omisiones. Los consumidores tienen seis pruebas independientes de ciclo y exclusión de feedback Validation. **676 tests aprobados** en macOS/Node 22 (608 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas. [Cierre y evidencia](AIC-02-TASK-3.6-PROVENANCE-AUDIT.md). Linux/Windows siguen pendientes; backlog 10/41. Próximo bloque: contrastar reportes con runs y artefactos persistidos.

Vinculación persistida (2026-12-02): `sealConsumerReport` registra explícitamente un run consumidor SUCCEEDED y su reporte v2, preserva una copia por run y publica un recibo con hashes sin sobrescribir. La preparación exige run/recibo/copia compatibles en todo reporte reutilizado y los incluye en el guard final; retorna report_bindings. **720 tests aprobados** (652 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 36 pruebas nuevas del almacén y ocho de integración; 124 de coordinación. [Contrato, límites y evidencia](CONSUMER-REPORT-BINDINGS.md). Próxima unidad: perfiles concretos y vigencia entre fases; ejecución/publicación opt-in aún pendiente. 3.5/3.6 parciales, 10/41; archive v2 y assisted bloqueados.

Verificación por consumidor (2026-12-03): `verifyPlanningConsumer` prepara inputs v2 sellados, asigna fase por rol y repite todos los checks de los pasos seleccionados y sus dependencias en una sesión nueva. Incluye controles/reportes/run/recibo/copia en el manifiesto y comprueba cambios o cancelación alrededor de callbacks e historial. No fusiona aprobados históricos ni habilita gates. **740 tests aprobados** (672 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 20 regresiones nuevas; 139 de coordinación y 36 de fases. [Contrato, límites y evidencia](CONSUMER-VERIFICATION.md). Sigue concretar perfiles del proyecto e integrar ejecución/publicación opt-in; 3.5/3.6 parciales, backlog 10/41, assisted y archive v2 bloqueados.

Auditoría de verificación (2026-12-03): CV-01/CV-02/CV-03 corregidos: guard inmediato/final incluye fuentes exclusivas del perfil, logs con lectura acotada y rechazo de FIFO sin bloqueo, mapa rol/fase inmutable. **744 tests aprobados** (676 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. Cuatro regresiones nuevas; política Windows con tres excepciones FIFO explícitas, sin acreditar Windows/Linux. [Hallazgos y evidencia actual](AIC-02-TASK-3.6-VERIFICATION-AUDIT.md). 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Perfiles por archivo (2026-12-04): verifyPlanningConsumer admite `{ref, sha256}` además del perfil inline. Carga acotada, pin externo del host, validación de esquema/plan/herramientas y archivo en el manifiesto/guard hasta el retorno; profile_binding trazable, sin autorizar comandos por JSON ni habilitar gates. **773 tests aprobados** (705 runtime/configuración, 31 archive/cierre, 37 colector), 29 nuevos, build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, catálogo del proyecto y evidencia](PROJECT-VERIFICATION-PROFILES.md). Sigue integrar ejecución/publicación opt-in con perfiles revisados por criterio. 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Cierre PF-01/PF-02/PF-03 (2026-12-04): guard síncrono revalida ruta/descriptor y metadatos al terminar la lectura; captura de herramientas incluye claves propias no enumerables y excluye heredadas. Documentación distingue carga de perfil de lectura y verificación con escrituras. **783 tests aprobados** (715 runtime/configuración, 31 archive/cierre, 37 colector), diez nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](AIC-02-TASK-3.6-PROFILE-AUDIT.md#cierre-de-pf-01pf-02pf-03). 3.5/3.6 parciales, backlog 10/41; assisted/archive v2 bloqueados.
