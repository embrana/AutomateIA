# Auditoría de ejecución de consumidores — EXEC-01/EXEC-02/EXEC-03

Revisión del 2026-12-06 sobre la ejecución explícita de Validation/Delivery. Los tres grupos de hallazgos están corregidos y verificados localmente. No se modifica el alcance de los roles, la autoridad de cierre ni el estado 10/41 del backlog.

## Hallazgos y correcciones

| ID | Contradicción observada | Corrección | Regresión |
| --- | --- | --- | --- |
| EXEC-01 | El contrato prometía rechazar durante preflight, pero un previousRecordId inválido/inexistente o un manifiesto combinado excesivo llegaba a invocar el agente. La comprobación de alias omitía las specs agregadas después. | Validar el historial y capturar el manifiesto completo bajo 4 MiB; comprobar aliases sobre todas las fuentes, incluidas specs automáticas, antes de crear RUNNING. La verificación posterior conserva sus propios controles. | Cuatro casos: UUID inválido, historial inexistente, fuentes y specs que exceden juntas el límite, y spec como hardlink del reporte operativo anterior. |
| EXEC-02 | Un directorio specs ausente podía reemplazarse por un enlace roto: ambos scans devolvían ausencia y el guard lo aceptaba. | Registrar la ausencia del propio directorio en PlanningInputGuard, además de controlar listado y archivos. | Capturar ausencia, crear enlace roto y exigir rechazo del guard. |
| EXEC-03 | La ejecución capturaba specs y tareas, pero el agente volvía a leerlas con los lectores legacy; el cálculo no usaba necesariamente los bytes capturados. | Entregar contenido capturado al validador y al contador de tareas. La captura vacía no hace fallback al disco. Mantener los guards de vigencia y las rutas legacy cuando no se proporciona captura. | No reabrir spec.md/tasks.md durante el agente; tres casos adicionales comparan diagnósticos válidos/inválidos y captura vacía. |

EXEC-03 reproduce las lecturas repetidas; no se atribuye a esta evidencia una explotación con FIFO ni aislamiento de procesos. Los guards detectan cambios en sus puntos de comprobación, no bloquean escrituras externas. Las herramientas del perfil siguen siendo callbacks confiables del host y deben declarar sus fuentes.

## Evidencia de cierre

- [Antes de corregir](evidence/aic-02-3.6/macos-2026-12-06-execution-corrected/before.txt): seis regresiones fallaron con la implementación anterior.
- [Después de corregir](evidence/aic-02-3.6/macos-2026-12-06-execution-corrected/after.txt): las seis pasaron. Los otros 208 casos fueron excluidos únicamente por el filtro EXEC-0 de esta corrida focalizada; se ejecutaron en el colector completo.
- [Colector completo](evidence/aic-02-3.6/macos-2026-12-06-execution-corrected/verification.json): **867 aprobadas**, cero fallos y cero omisiones; 799 runtime/configuración, 31 archive/cierre y 37 del colector. Incluye build, harnesses mock, specs estrictas y controles de mapas.
- [Resultados individuales](evidence/aic-02-3.6/macos-2026-12-06-execution-corrected/tests.json): 214 pruebas de coordinación; seis nuevas en esta auditoría.
- [Validador/CLI adicionales](evidence/aic-02-3.6/macos-2026-12-06-execution-corrected/extra-validation.json): **43 aprobadas** en siete archivos fuera del colector, incluidas tres nuevas. [Salida](evidence/aic-02-3.6/macos-2026-12-06-execution-corrected/extra-validation.txt).
- [Lint](evidence/aic-02-3.6/macos-2026-12-06-execution-corrected/lint.txt): ConsumerExecution, ConsumerValidationInputs, ValidationAgent, ValidationRunner y Validator, salida vacía y código 0.
- [Manifiesto de fuentes](evidence/aic-02-3.6/macos-2026-12-06-execution-corrected/source-inputs.json): 375 archivos; SHA-256 `8ea495599235d7f4ef615998c9a4428a0239a1fb6dfc6aef0921ebfea3806ce6`.

Entorno acreditado: macOS arm64, Node 22.14.0. Linux/Windows y Node 20 siguen pendientes. La suite de 867 es la selección del runtime IA, no toda la suite del repositorio; las 43 adicionales amplían la cobertura por el cambio del validador compartido. No se evaluaron modelos reales.

## Documentación y siguiente paso

El [contrato de ejecución](CONSUMER-READONLY-EXECUTION.md), la especificación funcional, README, backlog y [plan de pruebas](TEST-PLAN-BY-LAYER.md) reflejan el preflight completo, la ausencia protegida y el consumo de bytes capturados. Los perfiles actuales son 264/459/492/588; los 375 casos diferibles conservan sus restricciones por impacto.

Sigue pendiente el contrato de mutaciones de Implementation/Critic. Esta auditoría no habilita assisted, archive v2 ni la integración automática de runAgent/orchestrateUntil.

## Revisión documental previa al commit — 2026-12-07

Se contrastaron los contratos con ConsumerExecution, ConsumerVerification, ConsumerReportSchema, ValidationAgent y ValidationClassifier. Se corrigieron las siguientes diferencias:

- La preparación todavía negaba validar la estructura de los payloads; ahora documenta la validación por rol sin confundirla con verificación de las afirmaciones de dominio.
- Documentos de preparación, procedencia, verificación y planificación marcaban como pendientes la publicación y ejecución ya entregadas. Ahora distinguen Validation/Delivery de Implementation/Critic y separan las notas históricas del estado vigente.
- El contrato de ejecución decía que Validation v2 podía devolver FAILED; el agente incorporado lo devuelve siempre por plan_v2_verification, aunque pasen los checks del perfil. SUCCEEDED describe al productor y esos checks no reescriben el resultado del agente.
- El README omitía la condición de disponibilidad de persistencia para escribir FAILED después de RUNNING. Se explicitó esa condición.
- La descripción vigente del colector conservaba dos excepciones FIFO Windows; se actualizó a las tres que declara el código. Las notas históricas conservan sus cifras originales.

Verificación de esta revisión: enlaces locales, specs estrictas, coherencia de mapas y git diff --check aprobados. La huella de los 375 archivos coincide con la evidencia anterior: 867 pruebas del colector y 43 del validador/CLI. Solo cambió documentación; no se atribuye una nueva corrida de pruebas a esta revisión.
