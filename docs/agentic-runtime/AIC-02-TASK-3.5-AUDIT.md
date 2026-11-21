# Auditoría de AIC-02 / 3.5

Fecha: 2026-11-20, hora de Montevideo. Estado actualizado: **A35-01–A35-04 corregidos y verificados localmente**. Los apartados siguientes conservan los hallazgos originales y sus reproducciones previas a la corrección. El cierre al final describe el código actual. La configuración de agentes y el estado del backlog no cambian.

## A35-01 — El progreso puede acreditar un log alterado durante el cálculo

Prioridad: alta, antes de integrar este resultado con consumidores/gates.

Ubicación: [PlanProgress.ts](../../src/core/runtime/planning/PlanProgress.ts), comprobación por check en líneas 35–52 y cierre en 64–77; [VerificationSession.ts](../../src/core/runtime/validation/VerificationSession.ts), assertCurrent y evidenceGeneration.

Cada reporte se comprueba una vez durante el recorrido. Al finalizar solo se revisa el snapshot de entradas y el contador de nuevas ejecuciones. Los logs generados no forman parte de ese snapshot y editar un log no incrementa el contador. Una modificación posterior a la comprobación de un check, mientras se evalúa otro, no invalida el resultado anterior.

Reproducción con dos pasos dependientes y recibos válidos: después de verificar el segundo check, se altera el log del primero mediante una inyección de fallo que controla el momento de la escritura. El evaluador devuelve **verified / verified**, pero verificar nuevamente el primer reporte devuelve **unverified**. No se alteraron recibos ni veredictos: el hook solamente programa la escritura entre verificaciones, simulando una modificación concurrente de archivo.

Contradice la condición documentada de logs vigentes y el bloqueo ante evidencia cambiada durante el cálculo. No prueba una explotación del flujo operativo, que todavía no utiliza este núcleo.

Corrección propuesta: validar un conjunto estable de evidencias antes de emitir el progreso y comprobar su vigencia al consumirlo para un gate. Cubrir cambios entre checks, desaparición de logs y dependientes ya recorridos. Una sola comprobación final de inputs no acredita la integridad de los outputs de verificación.

## A35-02 — No se pueden declarar checks obligatorios independientemente del plan

Prioridad: media; brecha de implementación respecto del diseño, previa a integración.

Ubicación: [VerificationSession.ts](../../src/core/runtime/validation/VerificationSession.ts), create/binding, líneas 59–82; [PlanProgress.ts](../../src/core/runtime/planning/PlanProgress.ts), recorrido de step.completion_checks, línea 35. Referencia: [diseño D7.1](../../openspec/changes/add-shared-ai-agent-capabilities/design.md).

El mapa checks configura productores permitidos, pero no existe una política separada de checks obligatorios. El evaluador toma exclusivamente los checks incluidos en el plan. El diseño indica que el runtime configura los requeridos y no los deduce del resumen del modelo.

Reproducción: registrar check-0 y required-extra en el host, incluir solo check-0 en el plan y aportar su resultado válido. El paso queda **verified**, con cero invocaciones del productor adicional. El nombre required-extra no le otorga obligatoriedad: precisamente, la API actual no permite expresar esa obligación. Esto no es un bypass de una política implementada, sino la ausencia de la política necesaria para hacer cumplir el diseño.

Corrección propuesta: separar catálogo de productores y política obligatoria aprobada por el host; vincularla a plan/pasos/revisión y rechazar planes que omitan o debiliten checks obligatorios. Los productores opcionales del catálogo no deben volverse obligatorios por accidente. Cubrir omisiones, cambios de kind y revisión de política antes de conectar consumidores.

## A35-03 — Los contratos aplican reglas distintas a los identificadores

Prioridad: media.

Ubicación: [PlanningAiContract.ts](../../src/agents/planning/PlanningAiContract.ts), ExecutionPlanV2Schema, líneas 13, 20 y 25; [progress-contracts.ts](../../src/core/runtime/planning/progress-contracts.ts), id definido con trim, línea 5; comparación de identidad en VerificationSession.verify, líneas 129–132.

ExecutionPlan v2 acepta espacios iniciales/finales en plan_id, step_id e ids de checks. Los contratos de reporte/progreso los recortan. La sesión conserva los ids originales, por lo que puede producir un reporte que ella misma considera de otra identidad.

Reproducción con plan_id igual a `" audit-plan "`: el schema del plan lo acepta; run produce un reporte cuyo plan_id es `"audit-plan"`; verify devuelve **unverified** y el paso queda **blocked**, aunque el comando pasó y la evidencia no cambió.

Corrección propuesta: definir una política común de ids, rechazar espacios periféricos o canonizar todas las identidades y referencias antes de calcular hashes/recibos. No recortar parcialmente ids después de establecer la identidad. Comprobar también colisiones entre ids que solo difieren en espacios.

## A35-04 — El límite de logs se aplica antes de una transformación que puede ampliarlos

Prioridad: media.

Ubicación: [VerificationSession.ts](../../src/core/runtime/validation/VerificationSession.ts), líneas 98–112 y 134–137.

run valida el tamaño del log original y luego sanitiza. La sustitución por marcadores de redacción puede aumentar los bytes. Se persiste el resultado ampliado sin volver a aplicar el límite; verify rechaza después archivos mayores de 4 MiB.

Reproducción con datos sintéticos, sin credenciales reales: log original de **3.300.000 bytes**, log sanitizado persistido de **6.000.000 bytes**, límite de **4.194.304 bytes**. run devuelve status=passed; verify devuelve **unverified**. El productor pasó, pero la sesión emitió evidencia que no puede consumir y excedió el límite de persistencia documentado.

Corrección propuesta: medir el contenido sanitizado antes de escribir, aplicar el mismo límite en emisión y lectura y registrar un rechazo explícito. No truncar silenciosamente evidencia ni relajar la redacción para cumplir el tamaño.

## Evidencia y control anteriores a la corrección

- [Resultados de las reproducciones](evidence/aic-02-3.5/audit-2026-11-20/probes.json).
- [Script reproducible](evidence/aic-02-3.5/audit-2026-11-20/reproduce.mjs): ejecutar desde la raíz del repo, después de build; usa copias temporales y las elimina al terminar.
- [Resumen del control](evidence/aic-02-3.5/audit-2026-11-20/control-summary.json): la ejecución normal volvió a aprobar **430 tests**, build, ambos harnesses mock, specs y diagramas, con source_unchanged=true.
- Huella: `d99f001bb7b77fbfeab6e0db4e3814552021181b9a63f3ffc44db38bdd7f4f23`, igual a la [evidencia de entrega](evidence/aic-02-3.5/macos-2026-11-20/verification.json). Las reproducciones no modificaron esas fuentes.

Los 430 tests aprobados durante la auditoría inicial no cubrían estos casos. En esa auditoría inicial no se modificó código de implementación ni se ejecutaron modelos/Jira. Persistencia/lectura operativa y consumidores siguen pendientes de forma explícita; no se consideran una contradicción adicional. Planning conserva deterministic/shadow, 3.5 parcial, 2.7 abierta, Linux/Windows pendientes y backlog 10/41.

Orden sugerido: A35-01, política A35-02, identidad A35-03 y límite A35-04, con regresiones específicas antes de continuar la integración de consumidores.

## Cierre — 2026-11-20

| Hallazgo | Corrección | Evidencia de regresión |
| --- | --- | --- |
| A35-01 | Revalidación final del conjunto de inputs/recibos/logs sin pausas asíncronas entre archivos; bloqueo conservador de todos los pasos si cambia evidencia. | Alteración, eliminación y symlink externo después de verificar un log; dependientes bloqueados. Reevaluación después de una mutación posterior al resultado. |
| A35-02 | VerificationPolicy v1 obligatoria, independiente del catálogo, ligada a plan/revisión/digest y a productores/checks/tipos. policy_sha256 en reportes y progreso. | Política ausente, omisión, cambios de tipo/paso/productor/comando, revisión/digest inválidos y duplicados rechazados antes de ejecutar; productores opcionales permitidos; cambio de política invalida progreso. |
| A35-03 | RuntimeIdentifierSchema compartido, sin trim; rechazo de espacios periféricos antes de invocar o crear recibos. | IDs de plan/paso/check/dependencia/criterio/tarea/productor/comando; espacios internos y Unicode conservados. |
| A35-04 | Límite de 4 MiB aplicado también al log sanitizado antes de persistir. | Expansión de 3.300.000 a 6.000.000 bytes rechazada sin crear archivos; aprobado anterior invalidado; borde exacto y byte adicional comprobados. |

Se añadieron **26 regresiones**, llevando el núcleo a 58 tests y la verificación completa a **456 aprobados**, sin omisiones. Build, lint de los módulos afectados, ambos harnesses mock, specs estrictas y mapas aprobados. [Reporte posterior a la corrección](evidence/aic-02-3.5/macos-2026-11-20-corrected/verification.json) y [resultados individuales](evidence/aic-02-3.5/macos-2026-11-20-corrected/tests.json).

La revalidación final no es un lock del filesystem: los consumidores deben volver a evaluar al aplicar un gate. Los reportes históricos sin policy_sha256 se leen como no vinculados y no acreditan ejecuciones nuevas. El script de reproducción anterior documenta la API previa sin política; para el código actual se usan las regresiones de plan-progress.test.ts.

Planning continúa deterministic/shadow; 3.5 parcial por integración pendiente, 2.7 abierta por Linux/Windows, Node 20 de CI no verificado y backlog 10/41.
