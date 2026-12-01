# Auditoría de la entrada dual de consumidores — 2026-12-01

Estado actual: **A36-C01 y A36-C02 corregidos y verificados** el 2026-12-01. La revisión inicial abarcó ConsumerPlan, los cuatro consumidores, sus 19 regresiones y la documentación. Las secciones de hallazgos siguientes conservan el diagnóstico de esa revisión anterior a la corrección; el cierre y su evidencia figuran al final.

En la revisión inicial, la huella de fuentes coincidía con la evidencia anterior de 588 pruebas: `9d9370bef26dae446fe75553c0ac798a4845a0eef1d9084b117ec1c4f5d95461`. Los 19 tests de consumidores volvieron a pasar; los dos casos reproducidos no estaban cubiertos. El control de coherencia también aprobó los mapas operativos y los seis diagramas del README.

## A36-C01: reportes validados por identidad conservan referencias mutables

**Prioridad P2.** ImplementationAgent.ts:293–308 y ValidationAgent.ts:48–67.

`prepareConsumerPlan` copia los planes, pero la expansión del objeto de entrada conserva referencias a los reportes previos. `assertConsumerReportPlan` comprueba su marca una sola vez. Después de una espera, Implementation lee ese mismo objeto para construir el feedback del backend; Validation lo lee para calcular los findings y clasificar el resultado.

Reproducción sin red ni modelos:

1. Entregar un reporte de Critic con revisión A y comenzar Implementation.run.
2. Antes de que termine la captura asíncrona del workspace, cambiar el mismo reporte a revisión B e insertar un finding de B.
3. La llamada no rechaza la identidad cambiada: el backend recibe `STALE_FEEDBACK_FROM_ANOTHER_PLAN`, mientras el reporte de salida sigue marcado con la revisión A.
4. En Validation, pausar el runner después de las comprobaciones iniciales. Cambiar la revisión de Critic y borrar un finding bloqueante antes de reanudar.
5. Validation no rechaza el reporte y devuelve `critic_review=passed`, aunque el reporte validado inicialmente contenía un hallazgo de severidad alta.

Impacto: el contenido consumido deja de ser el que pasó el control de identidad. El primer caso puede orientar las modificaciones con feedback de otra revisión; el segundo modifica el diagnóstico. **No se reprodujo un bypass de archive**: v2 conservó `archive_eligible=false`. Requiere mutación del objeto compartido por el llamador durante una operación asíncrona; no implica un ataque remoto ni invalida por sí solo los JSON ya persistidos.

Corrección propuesta: capturar una copia propia de los reportes y demás datos de decisión antes de validar y antes de la primera espera, y utilizar exclusivamente esa copia para prompts, clasificación y recomendaciones. Agregar regresiones con barreras asíncronas para ambas reproducciones. Revalidar solo al final sería insuficiente para evitar que el backend ya hubiera consumido feedback inconsistente.

## A36-C02: la rama v2 omite la estrategia de tests del plan legacy

**Prioridad P2.** ImplementationAgent.ts:192 y CriticAgent.ts:315.

Ambos prompts reemplazan `summarizeExecutionPlan(execution_plan)` por el objeto v2 completo. El resumen v1 incluía `test_strategy`, pero ExecutionPlan v2 no tiene ese campo. La estrategia tampoco se incorpora a los metadatos. Implementation conserva una sección separada de archivos afectados; eso no recupera la estrategia perdida. Critic también pierde los archivos afectados en su prompt, aunque estos sí permanecen en metadata para los backends que la consuman.

La entrada dual documenta que v1 conserva hints operativos de archivos y estrategia de tests. Sin embargo, con `test_strategy=['RUN_REQUIRED_SUITE_SENTINEL']`, el marcador aparece en los prompts v1 de ambos agentes y desaparece en los dos prompts v2 y sus metadatos. Un check v2 de descripción genérica no reemplaza necesariamente el comando o estrategia concreta seleccionada por Planning.

Impacto: agregar la entrada v2 puede hacer que Implementation omita la suite indicada y que Critic deje de revisar contra esa estrategia. Es una pérdida de información en la adaptación; no prueba que una suite real haya sido omitida en producción.

Corrección propuesta: incluir los hints operativos v1 en una sección explícita junto al plan v2, manteniendo como fuente de identidad/checks al segundo. Probar que estrategia y archivos lleguen a ambos prompts, y que agregar esos hints no convierta observaciones en evidencia verificada.

## Evidencia reproducible y límites

El script `reproduce.mjs` conserva las aserciones del fallo original y requiere la versión anterior a la corrección. Sobre las fuentes actuales se ejecuta el verificador de cierre, desde la raíz del repositorio:

```sh
pnpm run build
node docs/agentic-runtime/evidence/aic-02-3.6/macos-2026-12-01-consumer-audit/verify-fixed.mjs
pnpm exec vitest run test/core/runtime/consumer-plan.test.ts
python3 scripts/generate-runtime-coherence.py --check
```

- [Script con aserciones](evidence/aic-02-3.6/macos-2026-12-01-consumer-audit/reproduce.mjs).
- [Resultados observados](evidence/aic-02-3.6/macos-2026-12-01-consumer-audit/reproduction.json).
- [Contrato de la entrega](CONSUMER-PLAN-V2.md).

La reproducción usa clases compiladas reales con backends/runner controlados y un workspace temporal eliminado al terminar. No publica ni invoca Jira/modelos. Durante la revisión inicial no se repitió la suite completa de 588; se contrastó su huella y se ejecutó la suite focalizada. Tras las correcciones sí se ejecutó el colector completo, con los resultados de cierre siguientes.

La entrada v2 todavía explícita, la falta de conexión automática desde Orchestrator, la ausencia de recibos vivos entre fases y Linux/Windows pendientes son límites documentados de la entrega, no hallazgos nuevos. Se conserva backlog 10/41 y 3.5/3.6 parciales.

## Cierre verificado

- **A36-C01:** `prepareConsumerPlan<T>` captura toda la entrada mediante structuredClone. Los cuatro agentes utilizan esa copia antes de comprobar las identidades; los reportes, contexto y campos anidados usados después de esperas ya no pertenecen al llamador. No se congela ni modifica su objeto original.
- **A36-C02:** los prompts v2 de Implementation y Critic incluyen una sección `Operational Hints (legacy)` con `test_strategy` y `files_likely_affected`, junto al plan v2 completo. La estructura del prompt v1 se conserva y los hints no autorizan cierre.
- **Regresión:** ocho pruebas nuevas (27 de consumidores): mutación durante esperas de Implementation, Validation y Critic, y presencia de estrategia/archivos en ambos prompts, cada caso con v1 y v2. La evidencia compilada adicional confirma que no se envía feedback adulterado y que el finding bloqueante sigue presente.

Verificación completa: **596 pruebas aprobadas**, sin fallos ni omisiones (536 runtime/configuración, 31 archive/cierre y 29 del colector). Build, lint de los cinco módulos modificados, harnesses mock, especificaciones estrictas y mapas aprobados en macOS arm64 / Node 22.14.0. Sin modelos/Jira reales; no acredita Linux/Windows ni Node 20.

- [Reporte completo](evidence/aic-02-3.6/macos-2026-12-01-consumers-corrected/verification.json).
- [Pruebas individuales](evidence/aic-02-3.6/macos-2026-12-01-consumers-corrected/tests.json).
- [Fuentes verificadas](evidence/aic-02-3.6/macos-2026-12-01-consumers-corrected/source-inputs.json).
- [Verificador del cierre](evidence/aic-02-3.6/macos-2026-12-01-consumer-audit/verify-fixed.mjs).
- [Resultados posteriores](evidence/aic-02-3.6/macos-2026-12-01-consumer-audit/fixed.json).

No se habilita integración automática, confianza en reportes históricos ni Planning assisted. Se mantienen 3.5/3.6 parciales y backlog 10/41.
