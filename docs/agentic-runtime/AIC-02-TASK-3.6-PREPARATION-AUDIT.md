# Auditoría de preparación de inputs — 2026-12-01

Estado actual: **A36-I01 y A36-I02 corregidos y verificados el 2026-12-02**. Las secciones siguientes conservan los hallazgos de la revisión inicial, anterior a la corrección. En esa revisión, la huella de fuentes coincidía con la verificación de 619 pruebas: `40d95f2eaf2cb5c9243209f852ca765703a51345be706bf49c83a4bfab98f388`.

## A36-I01 — Los reportes dejan de comprobarse antes de la última espera

**Prioridad P2.** `src/core/runtime/planning/PlanningConsumerInput.ts`, líneas 71–75.

La preparación revalida el baseline, comprueba los hashes de los reportes y la ausencia de feedback opcional, y después vuelve a ejecutar `await selected.assertCurrent()`. Esa última operación realiza varias lecturas asíncronas de los artefactos Planning; no vuelve a revisar reportes ni ausencias.

Dos reproducciones insertan un cambio desde el event loop durante la última lectura de tasks.md, antes de resolver la llamada:

| Cambio durante la última revalidación | Resultado observado |
| --- | --- |
| Sustituir tasks_remaining del reporte de Implementation | Critic recibe el reporte capturado con `ORIGINAL`, mientras el archivo ya contiene `REPLACED_DURING_PREPARATION`; la preparación devuelve éxito |
| Crear un reporte compatible de Critic que estaba ausente | Implementation recibe `previous_critic_report=undefined`, aunque el reporte existe antes de devolver la entrada |

El segundo caso contradice la afirmación documental de que la aparición de feedback durante la preparación causa `planning_consumer_reports_changed`. Ambos casos quedan fuera de las pruebas actuales, que cambian los reportes antes de su comprobación final, no durante la espera posterior.

Impacto: se puede devolver una entrada que no incluye cambios ocurridos dentro de la propia llamada. La API continúa siendo de solo lectura y la reproducción no ejecuta agentes ni permite archive. No se exige atomicidad absoluta frente a procesos externos; el hallazgo es la ventana evitable que deja el propio código asíncrono después de validar parte del conjunto.

Corrección propuesta: cerrar la preparación con una comprobación conjunta y acotada del baseline, reportes y ausencias, sin ceder entre el chequeo final del conjunto y el retorno. Mantener los controles de contención/tamaño/archivo regular y documentar el límite frente a procesos externos; mover un await al final sin revisar el conjunto solo desplaza la ventana. Agregar pruebas para sustitución de reporte y aparición de feedback durante la última revalidación.

## A36-I02 — La cancelación durante las últimas lecturas devuelve éxito

**Prioridad P2.** `src/core/runtime/planning/PlanningProgressCoordinator.ts`, línea 111, y `PlanningConsumerInput.ts`, líneas 74–75.

`assertCurrent` comprueba AbortSignal dentro de `assertScope` y después espera `assertAiContextCurrent(snapshot)`. No vuelve a comprobar la señal cuando terminan esas lecturas; la preparación tampoco lo hace antes de devolver el resultado.

Reproducción: abortar el controller durante la última lectura de tasks.md. La promesa se resuelve correctamente con una entrada preparada, aun con `signal.aborted=true`. Las pruebas existentes cubren cancelación previa y durante la captura inicial de un reporte; no cubren este tramo final.

Impacto: el host recibe éxito para una operación cancelada y puede continuar el trabajo basándose en ese resultado. Esta reproducción no acredita ejecución posterior ni bypass de archive.

Corrección propuesta: comprobar de nuevo la señal después de las lecturas y en el cierre final de preparación; si ya está abortada, rechazar con `planning_progress_cancelled`. Agregar una regresión que aborte dentro de la última revalidación y compruebe el rechazo.

## Evidencia y alcance

- [Script con aserciones](evidence/aic-02-3.6/macos-2026-12-01-preparation-audit/reproduce.mjs).
- [Tres reproducciones observadas](evidence/aic-02-3.6/macos-2026-12-01-preparation-audit/reproduction.json).
- [Contrato auditado](PLANNING-CONSUMER-INPUT.md).

El script usa el orquestador compilado real, un workspace temporal, un ticket mock y Planning determinista. Intercepta lecturas para introducir los cambios de forma reproducible; restaura las funciones, cwd y entorno y elimina el workspace al terminar. No usa red ni modelos reales. La selección de Planning permanece intacta: el primer hallazgo se refiere a los reportes y feedback.

El script `reproduce.mjs` conserva las aserciones de los fallos y requiere la versión anterior. Para comprobar el cierre sobre las fuentes actuales, desde la raíz:

```sh
pnpm run build
node docs/agentic-runtime/evidence/aic-02-3.6/macos-2026-12-01-preparation-audit/verify-fixed.mjs
pnpm exec vitest run test/core/runtime/planning-progress-coordinator.test.ts
python3 scripts/generate-runtime-coherence.py --check
```

Durante la revisión inicial, las **75 pruebas de coordinación volvieron a pasar** y el control de mapas operativos/seis diagramas README también pasa. En esa revisión la suite completa de 619 no se repitió: se contrastó su huella con las fuentes actuales. Las reproducciones agregan evidencia de huecos en la cobertura, no modifican los resultados históricos de esa suite.

La ausencia de vinculación de reportes por run, la falta de validación completa de payloads de dominio y la ruta automática aún v1 son límites explícitos de esta entrega; no se presentan como hallazgos nuevos. Backlog 10/41 y 3.5/3.6 parciales sin cambios.

## Cierre — 2026-12-02

- **A36-I01:** preparación termina con `assertPlanningInputsCurrent`, un chequeo conjunto sin esperas sobre baseline, reportes, sesión local y ausencias. La entrada de salida se copia antes del cierre. Se mantienen límites, contención y hashes; las lecturas acotadas comprueban tipo antes y después de abrir. FIFO se rechaza sin espera mediante O_NONBLOCK y comprobación del descriptor en POSIX.
- **A36-I02:** la selección compartida comprueba cancelación después de leer el snapshot y el cierre conjunto vuelve a comprobar la señal antes/después. Las tres reproducciones originales ahora rechazan con stale_context, planning_consumer_reports_changed y planning_progress_cancelled, respectivamente.
- **Regresión:** diez pruebas nuevas, 85 de coordinación. Cubren los fallos originales, cambios tardíos de baseline/sesión, reemplazos no regulares/sobredimensionados/enlace externo y cancelación al terminar la selección compartida antes de ejecutar productores. El caso FIFO es POSIX y se omite en Windows.

**629 tests aprobados**, sin fallos ni omisiones en macOS arm64 / Node 22.14.0 (569 runtime/configuración, 31 archive/cierre y 29 del colector). Build, lint de los tres módulos corregidos, harnesses mock, specs estrictas y controles de mapas aprobados. No acredita Linux/Windows ni Node 20. Sin Jira/modelos reales.

- [Reporte de cierre](evidence/aic-02-3.6/macos-2026-12-02-preparation-corrected/verification.json).
- [Pruebas individuales](evidence/aic-02-3.6/macos-2026-12-02-preparation-corrected/tests.json).
- [Fuentes verificadas](evidence/aic-02-3.6/macos-2026-12-02-preparation-corrected/source-inputs.json).
- [Verificador compilado](evidence/aic-02-3.6/macos-2026-12-01-preparation-audit/verify-fixed.mjs).
- [Resultados posteriores](evidence/aic-02-3.6/macos-2026-12-01-preparation-audit/fixed.json).

No se garantiza atomicidad frente a procesos externos ni validez después del retorno. La preparación sigue sin ejecutar agentes ni autorizar archive. Backlog 10/41; 3.5/3.6 parciales.
