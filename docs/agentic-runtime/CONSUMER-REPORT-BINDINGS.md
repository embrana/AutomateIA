# Vinculación persistida de reportes y productores

Estado revisado al 2026-12-07: [ejecución de Validation/Delivery y evidencia vigente](CONSUMER-READONLY-EXECUTION.md). Las notas de entregas anteriores conservan sus conteos y pendientes históricos; la prioridad actual es el contrato de mutaciones de Implementation/Critic.


Entrega del 2026-12-02, parte de AIC-02/3.6 y regresiones de 3.7. Completa la unidad de vinculación de la capa 1 de la [hoja de ruta](LAYERED-IMPLEMENTATION-ROADMAP.md). El backlog sigue en **10/41**: ejecución explícita de Validation/Delivery entregada; integración de Implementation/Critic y autoridad operativa de evidencia viva pendientes.

## Operación del host

```ts
await orchestrator.sealConsumerReport({
  ticket_key,
  change_name,
  producer_run_id,
  producer_agent: 'implementation_agent',
}, { signal });

const prepared = await orchestrator.preparePlanningConsumerInput({
  agent: 'critic_agent', selection, signal,
});
// prepared.report_bindings: run_ref, receipt_ref, artifact_ref,
// producer_run_id, producer_agent, report_sha256
```

El host debe haber persistido el reporte operativo v2 con procedencia y el registro final del productor. `sealConsumerReport` no ejecuta agentes, no escribe el estado del run, no revalida el Planning activo ni cambia aprobaciones: permite registrar evidencia histórica de un run ya completado. La selección vigente se exige posteriormente al preparar entradas. La API acepta los cuatro consumidores, incluido Delivery. Desde PUB-01/PUB-02 valida su estructura por rol y establece la barrera persistente planning/consumer-v2-archive-block antes de publicar el recibo; las aprobaciones históricas se conservan, pero dejan de conferir autoridad de cierre.

Los runs legacy sin metadata de scope en su reporte no se convierten automáticamente. `runAgent` y `orchestrateUntil` siguen usando v1; todavía no llaman a este sellado. Las llamadas directas a los agentes mantienen sus controles de plan/scope/ciclo; el contraste con el registro persistido se aplica en la preparación del orquestador.

## Registro y archivos

Para cada run, dentro de `.openspec/runtime/tickets/<ticket>/changes/<change>/agent-runs/`:

| Archivo | Función |
| --- | --- |
| `<run>.json` | Registro existente del productor; no se modifica |
| `<run>/consumer-report/report.json` | Copia exacta de los bytes UTF-8 del reporte operativo |
| `<run>/consumer-report/receipt.json` | Procedencia y referencias, hash del run, hash del reporte |

El recibo v1 contiene `provenance`, `run_ref`, `run_sha256`, `operational_ref`, `artifact_ref` y `report_sha256`. Los paths se derivan del rol e IDs validados; los campos del recibo deben coincidir exactamente con esos paths. El `output_ref` del run debe apuntar al reporte operativo esperado del rol.

El sellado exige `SUCCEEDED`, versión de runtime 1, identidad de agente/run/ticket/sesión/ciclo y timestamps de inicio/fin válidos y ordenados. `SUCCEEDED` significa que terminó la ejecución del agente: un ValidationAgent puede haber emitido un resultado de dominio `FAILED`. Eso no se convierte en validación aprobada ni autoriza archive.

Los bytes se conservan sin normalizar JSON. Cambiar incluso el formato del reporte invalida el hash. El sellado rechaza contenido sensible detectado por el sanitizador existente en lugar de reescribirlo y romper la vinculación. Los identificadores usados en paths admiten únicamente componentes seguros.

## Publicación y fallos

Se crea un directorio exclusivo por run. Primero se escribe la copia; el recibo se prepara en un archivo temporal. Antes de publicarlo se comprueban nuevamente los snapshots del run, reporte original, copia y recibo temporal. Tras establecer la barrera de archive del change, el recibo se publica completo mediante un enlace que no sobrescribe archivos, sin ceder el event loop entre el control final y la publicación.

La API nunca sobrescribe un sellado ni reutiliza un directorio incompleto. Ante un fallo previo a publicar el recibo, pueden quedar copia/temporal, pero no constituyen un sellado consumible. El run original conserva su estado. Si la barrera de archive ya fue creada, permanece bloqueando aunque falle el enlace del recibo; un replan no la elimina. Se requiere un run nuevo o una recuperación explícita del host; no se borra automáticamente evidencia ni se reintenta encima. Si solo falla la limpieza del temporal después de publicar, retorna `cleanup_pending=true` sin presentar la publicación como fallida. Dos publicaciones concurrentes no pueden ocupar el mismo directorio con éxito.

La inmutabilidad es una regla de estas APIs, no una protección contra un escritor local que modifique el filesystem. No se afirma una transacción global frente a otros procesos ni una garantía de durabilidad ante pérdida de energía.

## Comprobaciones al preparar entradas

Todo reporte requerido o feedback opcional vigente que se vaya a consumir exige un run, recibo y copia compatibles. La preparación compara:

1. Estructura del reporte por rol, scope y plan con la selección activa.
2. Procedencia del recibo con la del reporte y paths canónicos del rol/run.
3. Hash actual del registro con `run_sha256` y estado/identidad del productor.
4. Hash de la copia inmutable y del reporte operativo con `report_sha256`.
5. Vigencia de todos esos archivos junto con baseline, sesión y ausencias en el guard final.

Cada captura tiene un máximo agregado de 4 MiB: baseline; sesión/reportes operativos; conjunto de runs/recibos/copias. Las lecturas usan el lector regular acotado compartido. Un replan con hash idéntico no permite reciclar el recibo de la planificación anterior. Un reinicio del proceso sí permite consultar y contrastar el sellado, siempre como `recorded_unverified`.

El feedback de otro Planning run/sesión que ya fue excluido no se utiliza y no requiere un sellado válido. Su archivo permanece en el snapshot y la traza explica la exclusión; esa traza no acredita el productor ni el contenido descartado.

## Frontera de confianza y siguiente capa

El recibo documenta la relación que el host observó al sellar los archivos. No autentica al modelo, al operador ni a un escritor local, y no prueba por sí solo que los bytes no cambiaran entre la ejecución del agente y el sellado. La publicación integrada con la ejecución y su revalidación antes de invocar/publicar corresponde al bloque opt-in posterior.

No es un recibo vivo de VerificationSession. Los consumidores siguen `unverified`, archive v2 bloqueado y Planning assisted deshabilitado. La [verificación explícita por consumidor](CONSUMER-VERIFICATION.md), entregada el 2026-12-03, repite prerrequisitos con los reportes sellados dentro del manifiesto. La carga de perfiles por archivo/hash ya está entregada; cada plan necesita asignaciones revisadas. La capa 3 incorpora [publicación con staging y selección activa](CONSUMER-REPORT-PUBLICATION.md) para runs SUCCEEDED. El ciclo de ejecución de Validation/Delivery está [implementado](CONSUMER-READONLY-EXECUTION.md); siguen Implementation/Critic y su contrato de mutaciones.

## Implementación y evidencia

- [Almacén y contraste](../../src/core/runtime/planning/ConsumerReportStore.ts).
- [Preparación de entradas](../../src/core/runtime/planning/PlanningConsumerInput.ts).
- [Pruebas del almacén](../../test/core/runtime/consumer-report-store.test.ts).
- [Regresiones de integración](../../test/core/runtime/planning-progress-coordinator.test.ts).

Verificación completa: **720 tests aprobados**, sin fallos ni omisiones (652 runtime/configuración, 31 archive/cierre, 37 colector), build, lint de los tres módulos modificados, harnesses mock, specs estrictas y coherencia de mapas. Se agregaron 36 pruebas del almacén y ocho de coordinación, que ahora tiene 124. macOS arm64 / Node 22.14.0; Windows/Linux y Node 20 siguen pendientes. El reporte conserva task=AIC-01/2.7 por utilizar el colector común. No se ejecutan modelos ni servicios Jira reales; los tickets de las fixtures usan respuestas mock.

- [Reporte completo](evidence/aic-02-3.6/macos-2026-12-02-consumer-bindings/verification.json).
- [Pruebas individuales](evidence/aic-02-3.6/macos-2026-12-02-consumer-bindings/tests.json).
- [Fuentes verificadas](evidence/aic-02-3.6/macos-2026-12-02-consumer-bindings/source-inputs.json).

Corrección PUB-01/PUB-02 (2026-12-04): [barrera de archive y validación estructural](CONSUMER-REPORT-PUBLICATION.md#barrera-de-archive-y-autorizaciones-anteriores), con evidencia de 834 pruebas. El sellado agrega esta barrera; la preparación sigue siendo de solo lectura.
