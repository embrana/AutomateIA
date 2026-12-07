# Auditoría de procedencia y selección de pruebas

2026-12-02. Revisión del código local, contratos, documentación y test plan. **Estado actual: AP-01/AP-02/AP-03 corregidos y verificados localmente.** El registro original y su evidencia se conservan abajo; el cierre está al final. La corrección cambia lector, colector y pruebas, sin habilitar modos ni cerrar tareas principales del backlog. Linux/Windows siguen pendientes de ejecución nativa.

## Validación original anterior a la corrección

Se ejecutaron **295 pruebas en 14 archivos**, todas aprobadas, sin omisiones: consumidores, coordinación, almacenamiento de progreso, artefactos, sesiones, orquestación, estados, contexto, Planning, aprobaciones y archive/cierre. Lint de nueve módulos y el verificador de coherencia de mapas también aprobaron.

La huella de fuentes ejecutables coincide con la evidencia anterior de **655 tests** (`5d1e1959df8f10409ee1934e8d6821859d66480c888a853c85d7c53f6e3a2b60`). No se repitió el colector completo ni el build: no cambió código productivo ni tests. Pasar la suite no descarta los casos faltantes descritos abajo. No hubo servicios Jira/modelos reales ni ejecución Windows/Linux.

## AP-01 — Alta: una lectura asíncrona puede bloquear antes del guard final

Ubicación en la versión auditada: `src/core/runtime/planning/PlanningConsumerInput.ts:94–99` y `src/core/runtime/agent-backends/AiContext.ts:63–95`.

`assertAiContextCurrent` usa `fs.readFile` sin verificar el descriptor/tipo ni acotar la lectura. Si el reporte capturado se sustituye por un FIFO antes de su relectura, el proceso espera allí y no llega a `assertPlanningInputsCurrent`, donde sí existen O_NONBLOCK, comprobación de archivo regular y lectura acotada. Abortar la señal no interrumpe esa espera. La captura inicial también hace stat seguido de readFile: el stat previo no protege frente a una sustitución durante ese intervalo.

**Reproducción confirmada:** un reporte válido pasa el control positivo; al sustituirlo por un FIFO en la segunda lectura, con señal abortada, la preparación sigue pendiente. El script libera deliberadamente el FIFO 150 ms después; solo entonces termina con `planning_progress_cancelled` (166 ms observados). Sin esa liberación, no hay rechazo inmediato que desbloquee esta lectura. La reproducción limpia el workspace y no deja el proceso bloqueado.

La corrección anterior A36-I01/A36-I02 protege la ventana final que probó, pero no todas las lecturas anteriores. No invalida aquellos resultados históricos; sí impide interpretar “protección FIFO/cancelación” como una garantía de toda la preparación.

Corrección propuesta: reutilizar una lectura por descriptor con contención, tipo regular, límites de bytes y apertura no bloqueante donde corresponda en captura y revalidaciones asíncronas; conservar el cierre final. Añadir regresiones de sustitución antes de abrir, después de stat y en relecturas, además de crecimiento del archivo. Al tocar AiContext, ejecutar sus consumidores y la suite completa del runtime IA, no solo los tests de procedencia.

## AP-02 — Media: Windows y la política de cero omisiones se contradicen

Ubicación en la versión auditada: `test/core/runtime/planning-progress-coordinator.test.ts:672`, `scripts/verify-agent-ai.mjs:44–52` y `.github/workflows/agent-ai-pilot.yml`.

La matriz incluye Windows. La prueba FIFO usa `skipIf(process.platform === 'win32')`, pero `summarizeTests` exige `numPendingTests === 0` y todas las aserciones aprobadas. Por lo tanto, aun si todo lo aplicable a Windows pasa, el colector rechaza el resultado por esa omisión prevista.

**Comprobación:** el reporte macOS de 655 tests pasa el colector; al representar únicamente esa aserción como pending y ajustar contadores, se rechaza con `Regression report is missing, incomplete, skipped or failed`. Es una simulación del formato de resultado y análisis de la condición Windows; no una ejecución nativa Windows.

Corrección propuesta: definir pruebas no aplicables por plataforma mediante un manifiesto explícito y registrar razón/identidad. Mantener rechazo de omisiones inesperadas. Alternativamente, separar el caso POSIX y seleccionar archivos aplicables con evidencia de la exclusión. No admitir indiscriminadamente todos los skips ni simular FIFO POSIX como soporte Windows.

## AP-03 — Media: los tests de ciclo no aíslan los controles posteriores

Ubicación en la versión auditada: `test/core/runtime/planning-progress-coordinator.test.ts:515–522`.

Los tres casos cambian el ciclo del consumidor, dejando todos los reportes en el ciclo anterior. Critic, Validation y Delivery rechazan primero el reporte Implementation. Por eso los casos de Validation/Delivery no prueban que un ciclo incorrecto en Critic o Validation sea rechazado cuando los reportes anteriores sí coinciden. Además, el fixture de Delivery contiene `validation_report: {}`, pero nunca llega a ese control.

Los controles posteriores existen en el código; el hallazgo es una brecha de prueba, no un bypass demostrado. Si desapareciera uno de esos controles, estos tres tests no lo detectarían.

Corrección propuesta: usar la cadena válida de reportes y variar uno por vez: Critic ante Implementation; Validation ante Implementation y Critic; Delivery ante Implementation, Critic y Validation. Afirmar que no se invocan backends/ValidationRunner. Completar también la exclusión de feedback Validation, actualmente ejercitada principalmente a través de Critic.

## Coherencia y prioridad identificadas en la auditoría original

La metadata no comprueba existencia/éxito/publicación del run productor. Ese límite está declarado y sigue siendo la próxima unidad de 3.6/3.7: no se cuenta como fallo nuevo. El bloqueo de archive v2, estado unverified, rutas automáticas v1 y backlog 10/41 son coherentes con el alcance entregado.

Resolver AP-01 y AP-03 antes de avanzar sobre la confianza en reportes; AP-02 antes de usar la matriz como criterio de cierre de 2.7. Después continuar el vínculo con runs persistidos y la hoja de ruta por capas. La clasificación “alta” de AP-01 corresponde a una espera sin salida durante la preparación; no se observó publicación ni archive indebido.

## Evidencia y reproducción

- [Resumen y huella](evidence/aic-02-3.6/macos-2026-12-02-provenance-audit/review-summary.json).
- [295 pruebas ejecutadas](evidence/aic-02-3.6/macos-2026-12-02-provenance-audit/focused-tests.json).
- [Observaciones de AP-01/AP-02](evidence/aic-02-3.6/macos-2026-12-02-provenance-audit/probes.json).
- [Script reproducible](evidence/aic-02-3.6/macos-2026-12-02-provenance-audit/reproduce.mjs).
- [Plan de pruebas por impacto](TEST-PLAN-BY-LAYER.md).

Reproducción histórica del defecto, solo con dist de la versión originalmente auditada y en POSIX:

```bash
node docs/agentic-runtime/evidence/aic-02-3.6/macos-2026-12-02-provenance-audit/reproduce.mjs
```

No ejecutar un build que limpie dist simultáneamente con esta reproducción. Sus aserciones documentan el comportamiento defectuoso observado; después de corregirlo, conservarla como evidencia histórica y añadir regresiones que exijan el comportamiento correcto.

## Cierre de AP-01/AP-02/AP-03 — 2026-12-02

| Hallazgo | Corrección y comprobación |
| --- | --- |
| AP-01 | AiContextFile valida tipo/identidad del descriptor, contención antes/después de lectura, límites y cambios de tamaño/mtime/ctime. POSIX abre con O_NONBLOCK/O_NOFOLLOW. Captura y revalidación usan este lector; Planning comprueba cancelación alrededor de lecturas. La reproducción corregida rechaza FIFO sin escritor (32 ms observados) y cancelación (18 ms). |
| AP-02 | nonApplicableTests declara exactamente dos casos FIFO para Windows, por archivo/nombre/razón. El colector acepta solo esos pending, conserva not_applicable y rechaza omisiones inesperadas. Se probó la política con el reporte real transformado: 674 passed + 2 pending explícitos; es simulación del reporte, no ejecución Windows. |
| AP-03 | Seis casos independientes: Critic recibe Implementation alterado; Validation recibe Implementation o Critic alterado; Delivery recibe Implementation, Critic o Validation alterado. El resto de los reportes es válido. Dos casos adicionales comprueban exclusión independiente de feedback Validation. |

Se agregaron **21 pruebas netas**: ocho de contexto, ocho del colector y cinco de coordinación (seis casos reemplazan tres, más dos de feedback). Se adaptaron los hooks de las regresiones anteriores al lector nuevo para seguir provocando los cambios en la misma etapa. Verificación completa: **676 aprobados, cero fallos/omisiones** en macOS arm64 / Node 22.14.0 (608 runtime/configuración, 31 archive/cierre, 37 colector); build, lint, harnesses mock, specs estrictas y mapas aprobados. 24 casos de contexto y 116 de coordinación.

- [Reporte completo corregido](evidence/aic-02-3.6/macos-2026-12-02-provenance-corrected/verification.json).
- [Resultados individuales](evidence/aic-02-3.6/macos-2026-12-02-provenance-corrected/tests.json).
- [Fuentes verificadas](evidence/aic-02-3.6/macos-2026-12-02-provenance-corrected/source-inputs.json).
- [Reproducción corregida](evidence/aic-02-3.6/macos-2026-12-02-provenance-audit/verify-fixed.mjs) y [observaciones](evidence/aic-02-3.6/macos-2026-12-02-provenance-audit/fixed.json).
- [Lector compartido](../../src/core/runtime/agent-backends/AiContextFile.ts).

La lectura no bloquea el filesystem ni promete cancelar cualquier I/O del sistema operativo. La validación nativa Windows/Linux y Node 20 sigue pendiente; 2.7 no se cierra. Siguiente unidad: vínculo entre reporte, productor y artefacto persistido. Backlog 10/41, 3.5/3.6 parciales.

Con el dist de la corrección AP-01/AP-02/AP-03, en POSIX, se verificó el cierre con el siguiente comando. El sellado persistido posterior exige otros fixtures; para la versión actual usar las regresiones de la suite y conservar este script como reproducción histórica:

```bash
node docs/agentic-runtime/evidence/aic-02-3.6/macos-2026-12-02-provenance-audit/verify-fixed.mjs
```
