# Políticas de verificación por fase

Entrega del 2026-11-22, AIC-02 / 3.5–3.6, iniciada el 2026-11-21. Implementados el contrato de perfiles revisados del host, su compilación a VerificationPolicy y la API explícita `AgentOrchestrator.verifyPlanningPhase`. Esta entrega prepara la asignación de checks a fases. Los perfiles concretos de cada proyecto deben ser definidos y revisados por el host; no se instalan políticas universales ni disparadores automáticos.

## Responsabilidades por fase

| Fase admitida | Propósito de las herramientas que configure el host |
| --- | --- |
| implementation | Comprobar los cambios y artefactos producidos en implementación. |
| critic | Ejecutar comprobaciones técnicas de revisión contra las fuentes declaradas. |
| validation | Ejecutar validación documental y pruebas del producto como checks distintos. |
| delivery | Comprobar evidencia y documentación de entrega; este perfil no concede permiso de publicación ni archive. |

El orquestador coordina estas cuatro fases. La tabla describe responsabilidades para configurar perfiles; no afirma que los cuatro agentes ya consuman progreso v2. No se deduce una fase del orden de los pasos, de su título ni de ids como P1/P2/P3. Tampoco se convierte el resultado previo de un agente en un recibo vivo de verificación.

## Contrato y controles

`verifyPlanningPhase` recibe `selection`, `plan`, `profile`, `phase`, `tools` y, opcionalmente, `previousRecordId` y `signal`. La selección conserva todos los campos de [verifyPlanningProgress](PLANNING-PROGRESS-ORCHESTRATION.md). El plan suministrado sirve para comprobar el perfil; el coordinador sigue exigiendo que corresponda al baseline determinista v2 del run vigente antes de ejecutar herramientas.

El perfil contiene `schema_version=1`, `profile_id`, `plan_id`, `plan_revision`, `plan_sha256` y `bindings`. Cada binding declara:

| Campo | Regla |
| --- | --- |
| phase | implementation, critic, validation o delivery. |
| step_id / check_id | Identidad exacta del paso y su completion_check. |
| kind | artifact o test. Los checks manuales no tienen adaptador en esta entrega. |
| tool_id | Clave propia del registro de herramientas del host. |
| producer / command_or_check_id | Identidad esperada del productor y de la operación, contrastada con la herramienta registrada. |
| input_refs | Lista no vacía de archivos relativos al workspace, con separador `/`, sin rutas absolutas ni segmentos de navegación. |

El perfil debe cubrir todos los completion_checks exactamente una vez, incluso los de otras fases. No puede omitir checks, inventar otros ni cambiar su paso/tipo. Se exige una herramienta compatible para cada binding. La fase solicitada debe tener al menos un check asignado; el orden de ejecución es el de los bindings de esa fase. La adecuación semántica de una herramienta al criterio sigue siendo responsabilidad de la revisión humana del perfil.

`preparePhaseVerification` valida y captura los datos y callbacks de forma síncrona, sin ejecutar herramientas. Produce una política con todos los checks obligatorios y un checkIds limitado a la fase solicitada. La revisión de política es el hash del perfil completo y de la fase: cambiar asignaciones, manifiesto o fase cambia esa identidad. La política no se deriva del catálogo de herramientas ni se genera desde una respuesta del modelo. Un hash identifica la configuración; no prueba su aprobación humana.

El manifiesto efectivo es la unión de input_refs de todos los bindings, más los archivos de control agregados por el coordinador. Todos deben existir y pertenecer al workspace; se conserva el límite agregado de 4 MiB. El host debe incluir fuentes, especificaciones, configuración y dependencias relevantes. No se descubren archivos nuevos automáticamente ni se garantiza cobertura del repositorio completo.

## Herramientas y resultado

El registro tools utiliza VerificationProducer. Los adaptadores existentes `commandResultAdapter` y `openSpecValidationAdapter` conectan respectivamente comandos del host y ValidationRunner. El segundo solo comprueba delta specs: nunca satisface un check de tipo test. No se introduce un ejecutor de comandos ni se interpretan comandos presentes en el plan. El host fija cwd, timeout y cancelación de sus callbacks.

El compilador captura explícitamente los metadatos y la función run, incluida su definición en un prototipo o como propiedad no enumerable. Vincula esa función al objeto original para conservar this y los campos privados de clase a través de las copias del coordinador/sesión. Reemplazar run después de compilar no cambia el callback capturado. El estado interno del productor sigue siendo mutable y confiable del host; no se clona ni congela la instancia.

El resultado es el mismo registro histórico que devuelve verifyPlanningProgress, con planning_run_id y verification_run_ids. El historial conserva la huella de la política en policy_sha256; no almacena el perfil completo ni un campo de fase independiente. El host debe conservar el perfil revisado para interpretar esa huella.

Cada llamada crea una sesión nueva. Solo los checks ejecutados en esa llamada tienen evidencia viva; los omitidos quedan pendientes o bloqueados por dependencias. previousRecordId conserva trazabilidad e invalidación, pero no fusiona aprobados entre fases. Por ejemplo, ejecutar implementation y luego validation puede dejar los pasos de validation bloqueados si dependen de checks que no se repitieron en esa sesión. Esta API sirve para observación histórica por fase. Desde el 2026-12-03, la API separada [verifyPlanningConsumer](CONSUMER-VERIFICATION.md) repite también prerrequisitos en una sesión nueva; las decisiones operativas siguen pendientes.

## Evidencia y continuidad

29 pruebas del compilador de perfiles y cuatro integraciones nuevas: selección por fase sin heredar aprobados, rechazo de run reemplazado, invalidación por cambio de fuentes y ejecución de ValidationRunner/comando Node reales en fixtures. Las pruebas del coordinador pasan de 47 a 51. Sin Jira ni modelos reales.

- [Implementación del perfil](../../src/core/runtime/planning/PhaseVerification.ts).
- [API del orquestador](../../src/core/runtime/orchestration/AgentOrchestrator.ts).
- [Pruebas de perfiles](../../test/core/runtime/phase-verification.test.ts).
- [Integraciones](../../test/core/runtime/planning-progress-coordinator.test.ts).

Continuidad actual (2026-12-03): las entradas duales, el sellado y la verificación explícita de consumidores están entregados. Sigue concretar perfiles/manifiestos del proyecto e integrar ejecución/publicación opt-in. El flujo automático sigue suministrando v1; las [entradas duales explícitas](CONSUMER-PLAN-V2.md) no habilitan gates por sí solas. Planning assisted sigue bloqueado. 3.5/3.6 parciales; backlog 10/41. Linux/Windows y Node 20 siguen sin evidencia de ejecución.

Verificación completa del 2026-11-22: **566 tests aprobados**, sin omisiones (506 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint de fuentes modificadas, harnesses mock, specs estrictas y mapas. Entorno macOS arm64 / Node 22.14.0; esta evidencia no acredita otras plataformas.

- [Reporte completo](evidence/aic-02-3.6/macos-2026-11-22-phases/verification.json).
- [Pruebas individuales](evidence/aic-02-3.6/macos-2026-11-22-phases/tests.json).
- [Huella de fuentes](evidence/aic-02-3.6/macos-2026-11-22-phases/source-inputs.json).

El reporte conserva task=AIC-01/2.7 porque utiliza el colector común; no implica cierre de esa tarea.

## Corrección de métodos del host — 2026-11-22

La auditoría detectó que la copia mediante spread perdía los métodos de clase, aunque la validación inicial aceptaba run. Se corrigió mediante captura explícita y vinculación al receptor original. Tres regresiones adicionales prueban prototipo/getters/campos privados, método no enumerable y ejecución completa con sustitución posterior del callback. La suite queda en 31 pruebas de perfiles y 52 del coordinador.

Verificación posterior: **569 tests aprobados**, sin omisiones (509 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint del módulo modificado, harnesses mock, specs y mapas. Mismo entorno macOS arm64 / Node 22.14.0; Linux/Windows y Node 20 siguen pendientes. La corrección se limita a la captura de herramientas en verifyPlanningPhase; no amplía el contrato de las APIs de nivel inferior usadas directamente.

- [Reporte de cierre](evidence/aic-02-3.6/macos-2026-11-22-phases-corrected/verification.json).
- [Resultados individuales](evidence/aic-02-3.6/macos-2026-11-22-phases-corrected/tests.json).
- [Fuentes verificadas](evidence/aic-02-3.6/macos-2026-11-22-phases-corrected/source-inputs.json).

Registro histórico de preparación (2026-12-01, anterior al contrato de procedencia): `AgentOrchestrator.preparePlanningConsumerInput` selecciona el baseline v2 vigente y ensambla entradas duales con reportes locales compatibles. Selección compartida con la verificación, control de lecturas y cancelación, sin ejecutar agentes ni escribir estado. 23 regresiones nuevas, 75 de coordinación y **619 tests aprobados** (559 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. `runAgent`/`orchestrateUntil` conservan v1; procedencia de reportes por run, ejecución opt-in y evidencia viva siguen pendientes. 3.5/3.6 parciales; backlog 10/41. [Contrato y siguientes pasos](PLANNING-CONSUMER-INPUT.md).

Actualización de procedencia (2026-12-02): preparación con scope y report_provenance en los cuatro consumidores; reportes requeridos ligados a Planning run/sesión/rol, ciclo comprobado al consumir, feedback opcional obsoleto excluido con trazabilidad. El contraste del artefacto con runs persistidos y la evidencia viva siguen pendientes. **655 tests aprobados** (595 runtime/configuración, 31 archive/cierre, 29 colector); 26 regresiones nuevas, 111 de coordinación. Build, lint, mocks, specs y mapas aprobados en macOS/Node 22. [Contrato y evidencia](CONSUMER-REPORT-PROVENANCE.md) · [Prioridades por capas y próxima unidad](LAYERED-IMPLEMENTATION-ROADMAP.md). 3.5/3.6 parciales; backlog 10/41, assisted y archive v2 bloqueados.

Verificación por consumidor (2026-12-03): `verifyPlanningConsumer` prepara inputs v2 sellados, asigna fase por rol y repite todos los checks de los pasos seleccionados y sus dependencias en una sesión nueva. Incluye controles/reportes/run/recibo/copia en el manifiesto y comprueba cambios o cancelación alrededor de callbacks e historial. No fusiona aprobados históricos ni habilita gates. **740 tests aprobados** (672 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 20 regresiones nuevas; 139 de coordinación y 36 de fases. [Contrato, límites y evidencia](CONSUMER-VERIFICATION.md). Sigue concretar perfiles del proyecto e integrar ejecución/publicación opt-in; 3.5/3.6 parciales, backlog 10/41, assisted y archive v2 bloqueados.

Auditoría de verificación (2026-12-03): CV-01/CV-02/CV-03 corregidos: guard inmediato/final incluye fuentes exclusivas del perfil, logs con lectura acotada y rechazo de FIFO sin bloqueo, mapa rol/fase inmutable. **744 tests aprobados** (676 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. Cuatro regresiones nuevas; política Windows con tres excepciones FIFO explícitas, sin acreditar Windows/Linux. [Hallazgos y evidencia actual](AIC-02-TASK-3.6-VERIFICATION-AUDIT.md). 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Perfiles por archivo (2026-12-04): verifyPlanningConsumer admite `{ref, sha256}` además del perfil inline. Carga acotada, pin externo del host, validación de esquema/plan/herramientas y archivo en el manifiesto/guard hasta el retorno; profile_binding trazable, sin autorizar comandos por JSON ni habilitar gates. **773 tests aprobados** (705 runtime/configuración, 31 archive/cierre, 37 colector), 29 nuevos, build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, catálogo del proyecto y evidencia](PROJECT-VERIFICATION-PROFILES.md). Sigue integrar ejecución/publicación opt-in con perfiles revisados por criterio. 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.
