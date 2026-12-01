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

Cada llamada crea una sesión nueva. Solo los checks ejecutados en esa llamada tienen evidencia viva; los omitidos quedan pendientes o bloqueados por dependencias. previousRecordId conserva trazabilidad e invalidación, pero no fusiona aprobados entre fases. Por ejemplo, ejecutar implementation y luego validation puede dejar los pasos de validation bloqueados si dependen de checks que no se repitieron en esa sesión. Esta API sirve para observación histórica por fase; la agregación con vigencia comprobada y las decisiones operativas son trabajo posterior.

## Evidencia y continuidad

29 pruebas del compilador de perfiles y cuatro integraciones nuevas: selección por fase sin heredar aprobados, rechazo de run reemplazado, invalidación por cambio de fuentes y ejecución de ValidationRunner/comando Node reales en fixtures. Las pruebas del coordinador pasan de 47 a 51. Sin Jira ni modelos reales.

- [Implementación del perfil](../../src/core/runtime/planning/PhaseVerification.ts).
- [API del orquestador](../../src/core/runtime/orchestration/AgentOrchestrator.ts).
- [Pruebas de perfiles](../../test/core/runtime/phase-verification.test.ts).
- [Integraciones](../../test/core/runtime/planning-progress-coordinator.test.ts).

Siguiente bloque: definir perfiles concretos y sus manifiestos para los consumidores, migrar sus entradas/lecturas v2 y resolver la vigencia de evidencia entre fases antes de conectar disparadores automáticos. El flujo automático sigue suministrando v1; las [entradas duales explícitas](CONSUMER-PLAN-V2.md) están disponibles desde el 2026-12-01, sin evidencia viva conectada. Planning assisted sigue bloqueado. 3.5/3.6 parciales; backlog 10/41. Linux/Windows y Node 20 siguen sin evidencia de ejecución.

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
