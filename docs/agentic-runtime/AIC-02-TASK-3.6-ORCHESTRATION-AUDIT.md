# Auditoría de la verificación coordinada — AIC-02 / 3.5–3.6

Fecha: **2026-11-21, America/Montevideo**. Estado actualizado: **A36-01–A36-03 corregidos y verificados localmente**. Los apartados originales conservan los hallazgos y reproducciones anteriores a la corrección; sus referencias de líneas corresponden a esa versión. No se activaron agentes. Los hallazgos de auditorías anteriores permanecen cerrados; esta revisión corresponde a la integración nueva del orquestador.

## A36-01 — La sesión activa puede provenir de otro workspace

Prioridad: **P2**, corregir primero antes de automatizar verificaciones por fase.

Ubicación: [AgentOrchestrator.ts](../../src/core/runtime/orchestration/AgentOrchestrator.ts), líneas 210–214; [PlanningProgressCoordinator.ts](../../src/core/runtime/planning/PlanningProgressCoordinator.ts), líneas 44–48. Dependencia: ContextResolver.resolveActive y SessionManager.getCurrentRuntimeSnapshot usan el almacenamiento de sesión/runtime con el directorio de trabajo del proceso por defecto.

La nueva API lee artefactos y escribe historial en el projectRoot del orquestador, pero resuelve la sesión activa con process.cwd(). El callback solo entrega ticketKey/changeName: el coordinador no puede comprobar de qué workspace salió esa sesión. Si dos proyectos tienen el mismo ticket/change, esa coincidencia pasa el control.

Reproducción sin reemplazar métodos del runtime: crear dos workspaces A y B con sesiones y Planning reales en fixtures aisladas, mismo ticket/change; conservar el orquestador de A, eliminar su sesión activa y mantener cwd en B. Invocar la API de A. **Se ejecutan tres productores y se publica en A un registro con tres estados históricos verified**, aunque A no tiene sesión activa y la sesión consultada pertenece a B.

Contradice la vinculación de la operación con el contexto activo del proyecto. Puede ejecutar checks cuando el workspace destino no tiene una sesión válida; no prueba autorización indebida de archive, pues la lectura conserva current_status=unverified. Los tests existentes siempre alinean cwd y projectRoot, por lo que no detectan esta mezcla.

Corrección propuesta: resolver sesión y runtime con un projectRoot explícito y verificar también la identidad canónica del workspace activo. Propagar esa raíz a los accesos de almacenamiento necesarios; no solucionar el problema cambiando globalmente process.cwd() durante una operación asíncrona. Cubrir dos proyectos con iguales ids, ausencia de sesión local y cambio de contexto durante checks.

## A36-02 — Una ruta alternativa válida se confunde con otro workspace

Prioridad: **P2**.

Ubicación: [PlanningProgressCoordinator.ts](../../src/core/runtime/planning/PlanningProgressCoordinator.ts), línea 80.

El snapshot usa fs.realpath para obtener la raíz física, mientras que el coordinador compara contra path.resolve de invocation.request.workspace_root. path.resolve solo normaliza la ruta; no resuelve enlaces simbólicos. Dos rutas al mismo directorio terminan comparándose como identidades diferentes.

Reproducción: crear un workspace real y un symlink alias, construir AgentOrchestrator con el alias y ejecutar el flujo normal hasta Planning. Planning termina **SUCCEEDED** y persiste sus diagnósticos. verifyPlanningProgress rechaza luego esa misma ejecución con **planning_progress_invocation_mismatch**, sin ejecutar checks; fs.realpath confirma que ambas rutas son el mismo directorio. No se alteró la invocación para obtener este resultado.

La incompatibilidad está entre el formato de ruta que emite Planning y el que acepta su nuevo consumidor. Un caso equivalente puede ocurrir con alias de directorios temporales de macOS; la reproducción usa un symlink controlado y no depende de esa particularidad del sistema.

Corrección propuesta: comparar raíces usando la misma canonización física en emisión/lectura, manteniendo el rechazo a workspaces realmente distintos. Agregar regresiones con raíz real, alias, espacios/Unicode y los casos nativos pertinentes de Windows; no reemplazar realpath por comparaciones débiles de sufijos o nombres.

## A36-03 — Se acepta una invocación que contradice el contrato de identidad AI

Prioridad: **P2**.

Ubicación: [PlanningProgressCoordinator.ts](../../src/core/runtime/planning/PlanningProgressCoordinator.ts), líneas 74–81; comparar con las comprobaciones request/result de [ai-contracts.ts](../../src/core/runtime/agent-backends/ai-contracts.ts).

La API parsea AiInvocationMetadataSchema y luego compara solo una parte de la identidad. Comprueba invocation.run_id contra la selección, pero no comprueba request.run_id contra invocation.run_id. El schema de metadatos valida estructura; no aplica los refinamientos cruzados del contrato completo de resultado AI.

Reproducción: después de un Planning determinista válido, modificar **únicamente request.run_id** en ai-invocation.json. Reconstruir el resultado con el baseline y candidate_output=null hace que createAiResultSchema lo rechace por identidad incoherente. Sin embargo, verifyPlanningProgress acepta los mismos metadatos, ejecuta los tres productores y registra los pasos como verified históricos.

Esto es aceptación de un artefacto internamente contradictorio, no una afirmación de autenticidad criptográfica: los archivos locales no están firmados. La ausencia de firmas no impide ni sustituye la validación de consistencia prometida. No demuestra ejecución de un candidato shadow ni habilitación de gates.

Corrección propuesta: compartir comprobaciones de identidad entre el contrato de resultado y el lector/coordinador, incluyendo run, agente, versiones, prompt y snapshot donde correspondan. Mantener coherencia de la selección y los metadatos sin reconstruir incorrectamente casos como prepared, cuyo contrato exige información adicional. Agregar regresiones que alteren un campo por vez y aseguren rechazo antes de ejecutar productores.

## Evidencia anterior a la corrección

- [Resultados de las tres reproducciones](evidence/aic-02-3.6/audit-2026-11-21/probes.json).
- [Script reproducible](evidence/aic-02-3.6/audit-2026-11-21/reproduce.mjs): ejecutar desde la raíz tras `node build.js`. Usa workspaces temporales y los elimina al terminar; reemplaza fetch por respuestas de fixture, sin Jira ni modelos reales. Sus aserciones documentan los fallos actuales, no el resultado esperado después de corregirlos.
- Build aprobado. Se ejecutaron de nuevo **116 tests**: 58 del núcleo, 30 de persistencia/CLI y 28 del coordinador; todos aprobados. No cubren las tres situaciones nuevas.
- Huella de fuentes: `a391adb9467fb186eec6e98b1b40e3ef0f374eea4421cb105204e188dd72abbb`, 357 archivos, algoritmo sha256-lf-fixture-bytes-v2. Coincide con la [entrega de 514 tests](evidence/aic-02-3.5/macos-2026-11-21-orchestrator/verification.json); la suite completa no se repitió en esta revisión.

La comprobación se hizo en macOS arm64 / Node 22.14.0. Linux/Windows continúan pendientes. No se modificó código de implementación. Los registros publicados siguen siendo recorded_unverified; la conexión automática con fases y los consumidores v2 son pendientes explícitos, no hallazgos adicionales. Se mantiene 3.5/3.6 parcial y backlog 10/41. Orden propuesto de corrección: **A36-01 → A36-02 → A36-03**, con regresiones antes de continuar la automatización.

## Cierre — 2026-11-21

| Hallazgo | Corrección implementada | Regresiones nuevas |
| --- | --- | --- |
| A36-01 | verifyPlanningProgress lee la sesión con raíz explícita, comprueba su cwd canónico y entrega workspaceRoot al coordinador. No usa ContextResolver para este control ni cambia cwd, hidrata Jira o sincroniza runtime. | 6 casos: sesión local ausente aunque exista otra equivalente, cwd extranjero con sesión local válida, sesión copiada con cwd ajeno, eliminación/cambio de scope durante checks y ausencia de Jira embebido sin hidratación ni escrituras de estado. |
| A36-02 | Raíz física capturada para la operación; fs.realpath compara tanto la sesión como la raíz registrada en la invocación. Paths de invocación deben ser absolutos y existir. | 5 casos: alias del orquestador con sesión real o alias; raíces de invocación ajena, inexistente o relativa rechazadas. Fixtures con espacios/Unicode; symlink en POSIX/junction en Windows. |
| A36-03 | AiInvocationIdentitySchema aplica la misma función de comprobación cruzada que createAiResultSchema, sin reconstruir outputs ni handoffs faltantes. | 8 casos: alteraciones individuales de agente/run/backend/modelo/prompt/versión de salida/snapshot rechazadas antes de productores, más un baseline shadow manual prepared válido. |

Se agregaron **19 regresiones**: 47 pruebas del coordinador y **533 tests aprobados** en la verificación completa, sin omisiones. Build, lint de los tres módulos modificados, harnesses mock, specs estrictas y comprobación de diagramas aprobados. Entorno: macOS arm64 / Node 22.14.0. Linux/Windows y Node 20 de CI no fueron ejecutados; las fixtures portables no equivalen a evidencia de esas plataformas.

- [Reporte posterior a la corrección](evidence/aic-02-3.6/macos-2026-11-21-corrected/verification.json).
- [Resultados individuales](evidence/aic-02-3.6/macos-2026-11-21-corrected/tests.json).
- [Huella de fuentes](evidence/aic-02-3.6/macos-2026-11-21-corrected/source-inputs.json).

El script original documenta el comportamiento defectuoso y sus aserciones ya no son aceptación del código corregido; las regresiones actuales están en planning-progress-coordinator.test.ts. La corrección del workspace se aplica a verifyPlanningProgress, sin cambiar los flujos legacy de runAgent. La validación compartida controla identidad entre request/metadatos: no convierte hashes en firmas ni reconstruye la matriz completa de outputs desde metadatos incompletos. El historial continúa recorded_unverified, sin activación de assisted ni cambio de gates; 3.5/3.6 parciales y backlog 10/41.
