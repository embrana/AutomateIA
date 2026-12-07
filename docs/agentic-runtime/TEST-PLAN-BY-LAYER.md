# Plan de pruebas por impacto y capa

Revisión del 2026-12-06 para la [hoja de ruta](LAYERED-IMPLEMENTATION-ROADMAP.md). Objetivo: evitar repetir pruebas sin impacto en cada iteración, conservando verificación de integración. **No se eliminan tests.** El colector registra ahora tres casos POSIX explícitamente no aplicables en Windows; el workflow CI no cambia. Los perfiles siguientes son comandos locales y una política documentada; no existe aún selección automática por diff.

## Correcciones y alcance del recorte

La [auditoría de procedencia](AIC-02-TASK-3.6-PROVENANCE-AUDIT.md) AP-01/AP-02/AP-03 está cerrada localmente con 676 pruebas. La corrección del lector AiContext se verificó con la suite completa por su impacto transversal. Después se entregó el sellado persistido con 720 pruebas completas y la verificación explícita de consumidores con 740. La auditoría de esta última añade cuatro regresiones y alcanza 744. Los perfiles por archivo suman 29 regresiones y alcanzan 773; el cierre PF-01/PF-02/PF-03 suma diez y alcanza 783. La publicación agrega 30 regresiones y alcanza 813. PUB-01/PUB-02 agregan 21 regresiones y alcanzan 834. La ejecución de lectura agrega 27 regresiones y alcanza 861. EXEC-01/EXEC-02/EXEC-03 agregan seis y alcanzan 867, más 43 pruebas del validador/CLI fuera del colector. Los perfiles se actualizan abajo. Los perfiles siguientes sirven para cambios acotados posteriores; cualquier nueva modificación de lectura compartida debe ampliar la cobertura de nuevo.

## Frecuencia y perfiles

Los números son los observados en la revisión, no constantes que deban fijarse en los tests.

| Perfil | Uso | Pruebas actuales | Cuándo ampliar |
| --- | --- | ---: | --- |
| Foco de contrato | Iterar sobre ConsumerPlan, procedencia y preparación | 264 en 3 archivos | Si cambia almacenamiento, sesión, selección de Planning o un helper compartido |
| Procedencia persistida | Regresión de 3.6/3.7: sellado/publicación, vínculo artefacto/run, identidad, reinicio/replan | 459 en 12 archivos | Ante gates/estado o al cerrar la unidad, agregar aprobaciones/archive |
| Integración de la unidad | Consumidores, persistencia, orquestación y frontera de cierre | 492 en 16 archivos | Si el diff alcanza servicio IA, backend, config u otro subsistema, añadir su suite o usar la completa |
| Verificación por fases | Perfiles, recibos, repetición de prerrequisitos y vigencia | 588: las 492 más 59 de progreso y 37 de fases | Si cambia política/promoción, añadir esos módulos; completo al cerrar |
| Hito/PR/promoción | Al cerrar una unidad, antes de commit/push de implementación y para evidencia de plataforma | 867 del colector actual + build/harness/specs/mapas | Ejecutar también pruebas fuera del colector si el diff las afecta |

La suite de 867 es el conjunto de regresión runtime IA seleccionado por `verify-agent-ai.mjs`, no todos los tests del repositorio. El perfil reducido no acredita build, evaluación, soporte multiplataforma ni cierre completo de una tarea.

### Foco de contrato — 264

```bash
pnpm exec vitest run test/core/runtime/consumer-plan.test.ts test/core/runtime/planning-progress-coordinator.test.ts test/core/runtime/verification-profile-file.test.ts
```

### Procedencia persistida — 459

```bash
pnpm exec vitest run \
  test/core/runtime/consumer-plan.test.ts \
  test/core/runtime/consumer-report-store.test.ts \
  test/core/runtime/verification-profile-file.test.ts \
  test/core/runtime/planning-progress-coordinator.test.ts \
  test/core/runtime/plan-progress-store.test.ts \
  test/core/runtime/ai-artifacts.test.ts \
  test/core/runtime/session-manager.test.ts \
  test/core/runtime/agent-orchestrator.test.ts \
  test/core/runtime/state-engine.test.ts \
  test/core/runtime/ai-context.test.ts \
  test/core/runtime/planning-ai-contract.test.ts \
  test/core/runtime/planning-ai-runtime.test.ts
```

Para el perfil de integración de **492**, agregar al comando:

```text
test/core/runtime/approval-manager.test.ts
test/core/archive.test.ts
test/cli/archive-routing.test.ts
test/core/timer-archive-comment.test.ts
```

Para la capa de verificaciones, agregar también `test/core/runtime/plan-progress.test.ts` y `test/core/runtime/phase-verification.test.ts` (**588** actuales). Los comandos multilínea usan sintaxis shell POSIX; en PowerShell pasar la misma lista en una línea.

### Verificación completa del runtime IA

```bash
node scripts/verify-agent-ai.mjs --output /tmp/openspec-ai-evidence-NUEVA-REVISION
```

Usar un directorio nuevo por ejecución; sustituir la ruta por una temporal válida en Windows. En Windows el colector exige que los tres casos FIFO declarados sean los únicos pending, y los registra con su razón en not_applicable. Cualquier otra omisión falla; esto no acredita todavía una ejecución Windows. Correr lint sobre los módulos modificados; el colector no lo ejecuta. Compilar si cambió TypeScript y se usarán pruebas/scripts contra dist. No repetir build antes del colector, que ya lo incluye, ni ejecutarlo mientras otro proceso usa dist.

## Qué reservar para hitos según la capa modificada

Estos **375 tests** pueden quedar fuera del perfil local de 492 únicamente mientras sus módulos y dependencias compartidas no cambien. Permanecen en el colector y los hitos de integración.

| Grupo | Tests actuales | Volver a ejecutarlos al tocar |
| --- | ---: | --- |
| Promociones, CLI/proceso y headers | 83 | Identidad de promoción, permisos, evidencia/revocación, política o registro; filesystem compartido |
| Costos | 7 | Tarifas, usage, presupuesto o metadatos del servicio |
| Servicio IA, contratos, registro/cancelación de backends, command y acciones | 104 | AgentAiService, envelopes, backend, permisos de ejecución, cancelación o acciones de workspace |
| UI/observabilidad: status, explain, monitoring, summaries y feedback | 20 | Estados, eventos o formato público de resultados; no basta que la UI no se edite directamente |
| Progreso y fases | 96 | Mantener este grupo durante la integración de verificación y ejecución opt-in; modificar recibos/políticas, snapshots o contratos de progreso compartidos |
| Configuración global | 23 | Defaults, configuración, permisos o selección del backend |
| Colector de evidencia | 37 | Verificador, manifiesto de suites, reporte, timeout o política de omisiones; cualquier cambio de AP-02 exige este grupo |
| Evaluación Planning | 5 | Fixtures, baseline, prompt/schema, adaptador o harness |

Los dos harnesses mock del colector también pueden reservarse al hito si sus dependencias no cambian. No son 36 tests adicionales de Vitest: las 36 repeticiones mock se reportan por separado. Para corregir AP-01 hay que reincorporar los grupos que usan AiContext; usar el colector completo evita una selección incompleta.

Los scripts históricos de reproducción no deben ejecutarse rutinariamente contra contratos posteriores. Mantenerlos junto a su evidencia y usar las regresiones vigentes: por ejemplo, el verify-fixed de preparación anterior a procedencia construye un reporte sin report_provenance y ya no alcanza la misma ruta con el contrato actual.

## Qué conservar aunque no se edite ese archivo

- Aislamiento de workspace/ticket/change/sesión, replan con hash idéntico, captura de inputs y rechazo de reportes ausentes/alterados.
- Compatibility v1 y rechazo de mezcla v1/v2; un cambio de contrato alcanza a todos sus consumidores.
- Pruebas de la persistencia que se vaya a reutilizar. Si se crea un nuevo almacén, agregar sus pruebas; PlanProgressStore no cubre automáticamente todo RuntimeStore.
- Ausencia de archivo regular, límites, symlinks, cancelación y cambios durante lecturas. Conservar las regresiones AP-01 del lector y ampliar ante nuevas formas de lectura.
- Archive/aprobaciones al cerrar la unidad: el objetivo del cambio es poder confiar en reportes y esos controles protegen la decisión final.

Conservar los seis casos independientes de AP-03, con un solo reporte alterado por caso. Un test que rechaza temprano no demuestra que los controles posteriores funcionen.

## Impacto medido y límites

Datos históricos anteriores al cierre AP-01/AP-02/AP-03: la evidencia completa registró aproximadamente **15,3 s** sumando sus seis pasos; la regresión fue **11,6 s**. El perfil de 295 ejecutado en esta auditoría tardó aproximadamente **8,8 s**, sin build/harness/specs/mapas. Son corridas distintas, no un benchmark controlado. La suite de coordinación concentra gran parte del tiempo, por lo que reducir el conteo un 55 % no implica ahorrar un 55 % de tiempo.

No conviene borrar tests ni construir un selector complejo para ahorrar pocos segundos. El beneficio inmediato es feedback enfocado durante la edición y un único colector completo al cerrar el bloque, sin repetirlo cuando únicamente cambia documentación. Si cambian solo documentos, validar enlaces, specs/diagramas afectados y coherencia; no atribuir a esas comprobaciones una nueva ejecución de la suite completa.

Auditoría CV-01/CV-02/CV-03: [reproducciones y cierre](AIC-02-TASK-3.6-VERIFICATION-AUDIT.md). El lector compartido de logs y el manifiesto de excepciones cambiaron; por ese impacto se ejecutó el colector completo. Los perfiles reducidos vuelven a ser apropiados solo para iteraciones cuyo alcance lo permita.

Cierre PF-01/PF-02/PF-03: guard compartido modificado, por lo que se ejecutó el colector completo. Diez regresiones nuevas sin eliminar ni omitir las existentes; [evidencia](AIC-02-TASK-3.6-PROFILE-AUDIT.md#cierre-de-pf-01pf-02pf-03).

Publicación con staging (2026-12-04): 30 regresiones nuevas, 22 del almacén y ocho de coordinación. Verificar fallos antes del commit, límites agregados, cancelación, concurrencia y selección activa al tocar esta capa. [Contrato y evidencia](CONSUMER-REPORT-PUBLICATION.md). No se eliminaron ni omitieron pruebas.

Cierre PUB-01/PUB-02: 21 regresiones nuevas (cinco del almacén y 16 de coordinación). El cambio afecta gobernanza de cierre y lectura compartida de reportes: se ejecutó el colector completo. Mantener approval-manager y archive/cierre en el perfil local durante la siguiente integración opt-in; no basta comprobar flags en el output. [Cierre](AIC-02-TASK-3.6-PUBLICATION-AUDIT.md#cierre-de-pub-01pub-02).

Ejecución de lectura (2026-12-06): 27 regresiones nuevas en coordinación, que entonces tenía 208. Mantener los perfiles de integración/fases durante la siguiente implementación: ciclo del productor, cancelación y transición a publicación comparten invariantes con permisos y archive. No se recorta ni elimina el colector; los 375 tests diferidos siguen limitados a iteraciones sin impacto en sus dependencias. [Contrato y evidencia](CONSUMER-READONLY-EXECUTION.md).

Cierre EXEC-01/EXEC-02/EXEC-03: seis regresiones de coordinación (214 en total) y tres de compatibilidad del validador. Por el cambio en Validator y ValidationRunner se ejecutaron, además del colector, estas 43 pruebas sin omisiones:

```bash
pnpm exec vitest run test/core/validation.test.ts test/core/validation.enriched-messages.test.ts test/commands/validate.test.ts test/commands/validate.enriched-output.test.ts test/commands/spec.interactive-validate.test.ts test/commands/change.interactive-validate.test.ts test/core/commands/change-command.show-validate.test.ts
```

Mantener esta ampliación cuando cambie el lector/validador compartido; no es una nueva obligación para cambios acotados de otros módulos. [Cierre y evidencia](AIC-02-TASK-3.6-EXECUTION-AUDIT.md).
