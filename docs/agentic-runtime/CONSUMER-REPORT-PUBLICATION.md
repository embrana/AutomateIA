# Publicación de reportes bajo la selección activa de Planning

Entrega del 2026-12-04, AIC-02/3.6, primer incremento de la capa 3; corregida tras PUB-01/PUB-02. `AgentOrchestrator.publishConsumerReport` prepara el sellado de un resultado observado antes de reemplazar el reporte operativo. Requiere un productor ya registrado como SUCCEEDED y establece una barrera persistente de archive; no invoca agentes ni administra su ciclo de vida. [Orden de implementación](LAYERED-IMPLEMENTATION-ROADMAP.md).

## Problema y alcance

La persistencia automática existente escribe el reporte operativo antes de registrar el éxito del run. Incorporar el sellado después de esa escritura dejaría visible un resultado nuevo aunque fallara su vinculación. La nueva operación prepara y comprueba los archivos, publica primero el recibo completo y utiliza el reemplazo del reporte operativo como punto de commit.

Es una API explícita del host para Implementation, Critic, Validation y Delivery. `runAgent` y `orchestrateUntil` conservan su comportamiento v1 y todavía no la llaman. `sealConsumerReport` permanece disponible para sellar un reporte que ya fue persistido; a diferencia de esa operación histórica, la nueva API exige la selección activa de Planning antes de reemplazar el reporte.

## Contrato del host

```ts
const publication = await orchestrator.publishConsumerReport({
  selection, // ticket_key, change_name, planning_run_id, plan_id, revision, plan_sha256
  identity: {
    ticket_key,
    change_name,
    producer_run_id,
    producer_agent: 'validation_agent',
  },
  output, // resultado v2 ya observado; incluye plan_verification y report_provenance
  signal,
});
// published: true; classification: 'recorded_unverified'
// producer_run_id, operational_ref, receipt_ref, artifact_ref, report_sha256
// cleanup_pending indica si quedó pendiente retirar receipt.tmp
```

Precondiciones:

- Baseline v2 vigente, sesión local compatible y todos los reportes requeridos por el rol con sus runs/recibos/copias válidos.
- `output` con plan/scope/productor compatibles. Los reportes requeridos deben pertenecer al ciclo del nuevo productor; el feedback opcional de Implementation conserva la política de exclusión por sesión/Planning y puede pertenecer a un ciclo previo.
- Run productor persistido en su ruta canónica, estado SUCCEEDED, identidad/sesión/ciclo y output_ref concordantes, timestamps válidos y ordenados. La API no crea ni modifica ese registro.
- Directorio de sellado de ese run todavía inexistente. No se admite publicar sobre un sello previo o un intento parcial.

La llamada captura selección, identidad y una copia del output antes de esperar. Serializa el output como JSON con dos espacios y salto final; el hash corresponde a esos bytes, no a una serialización previa del caller. Rechaza datos sensibles detectados por el sanitizador en lugar de modificar el reporte silenciosamente.

El wrapper comprueba estructura por rol, plan, procedencia, selección y entradas; no demuestra la verdad del contenido de dominio. SUCCEEDED describe la ejecución del productor: Validation puede terminar correctamente y emitir un resultado de dominio FAILED. El marcador sigue unverified. La publicación bloquea la autoridad anterior de archive; no habilita gates.

Los esquemas de `ConsumerReportSchema` validan arrays, enums, campos obligatorios y objetos anidados del payload de cada rol, incluidos backend_invocation y workspace_execution donde corresponden. Se usan antes de publicar/sellar, al contrastar copias persistidas y al preparar o consumir entradas v2. Un error produce consumer_report_invalid_schema; se conserva el reporte anterior y no se reclama el directorio del nuevo sello. Los campos de extensión se conservan y no se reescriben bytes. La validación no certifica la verdad de los claims. El feedback opcional excluido por otra sesión/Planning conserva su política de metadata; su payload no se reutiliza.

## Persistencia y punto de commit

Dentro de `agent-runs/<run>/consumer-report/` se preparan:

| Archivo | Función y vida útil |
| --- | --- |
| `report.json` | Copia independiente del resultado; la API no la sobrescribe |
| `receipt.tmp` | Recibo completo con referencias, procedencia y hashes del productor/reporte |
| `operational.tmp` | Segunda copia independiente, destinada a reemplazar el reporte visible |
| `receipt.json` | Enlace publicado desde receipt.tmp, sin sobrescritura |

Los destinos operativos por rol son `implementation/change-report.json`, `review/critic-report.json`, `validation/validation-result.json` y `delivery/closure-summary.json`, dentro del ticket/change. El reporte operativo y la copia por run no comparten un hard link: modificar el primero no modifica la segunda.

| Límite | Comprobación o efecto |
| --- | --- |
| Captura | Selección activa, sesión, entradas y vínculos; productor y reporte operativo anterior o su ausencia |
| Preparación | Directorio exclusivo, escritura de tres temporales/copias y lectura acotada para contrastar hashes |
| Guard final | Revalida controles/entradas y luego productor, destino anterior o ausencia y archivos preparados |
| Barrera de archive | Crea de forma síncrona el directorio persistente planning/consumer-v2-archive-block del change; su presencia bloquea cierre |
| Publicación del recibo | `linkSync` crea receipt.json completo, sin reemplazar uno existente |
| Commit | `renameSync` reemplaza el reporte operativo; no hay await desde el guard final hasta este punto |
| Limpieza | Intenta retirar receipt.tmp; una falla se informa con cleanup_pending=true |

Los snapshots conservan los límites de preparación existentes. La publicación aplica presupuestos separados de 4 MiB a productor más reporte anterior, productor más copia y recibo temporal y copia operativa temporal. El propio JSON también se limita a 4 MiB. No es un límite global de 4 MiB entre todos los duplicados; el overhead del productor y del recibo puede hacer rechazar un reporte cercano al máximo.

```mermaid
flowchart TD
    P["Preparar copias y recibo"] --> G{"Guard vigente"}
    P -->|"Fallo"| F["Rechazar sin reemplazar reporte"]
    G -->|"No"| F
    G -->|"Sí"| B["Establecer barrera de archive"]
    B -->|"Fallo"| F
    B -->|"Éxito"| R["Publicar recibo"]
    R -->|"Fallo"| F
    R --> C{"Renombrar reporte"}
    C -->|"Fallo"| F
    C -->|"Éxito"| O["Publicado y recorded_unverified"]
    O --> L["Limpiar temporal e informar pendientes"]
```

## Fallos, cancelación y concurrencia

Un error anterior al commit conserva el destino operativo que había, salvo cambios realizados por otro escritor, que no se deshacen. Si un reporte aparece después de capturar su ausencia, se rechaza sin sobrescribirlo. Si dos llamadas del mismo proceso capturan el mismo reporte anterior, solo una puede reemplazarlo; la otra detecta el cambio en el guard. Dos llamadas para el mismo run compiten por un directorio exclusivo.

Los fallos pueden dejar copias, temporales o un recibo ya publicado sin reemplazo operativo. No se borran ni reutilizan automáticamente: hace falta un run nuevo o recuperación explícita del host. Un recibo aislado no demuestra que esta llamada haya alcanzado el commit; si el reporte anterior ya coincide exactamente con ese run y esos bytes, puede existir una vinculación consumible aun cuando falle el reemplazo. La preparación siempre contrasta el conjunto completo.

La cancelación observada antes del commit rechaza la operación. La barrera se establece después del guard final y antes del recibo; no hay await entre esas operaciones. Si falla el recibo o el rename, la barrera ya creada permanece aunque el reporte no se haya reemplazado. Después de un rename exitoso, la limpieza no revoca la publicación: aunque falle o llegue una cancelación, la respuesta informa published=true. No hay await en el tramo final, por lo que no se intercalan callbacks de cancelación del mismo event loop dentro de él.

Esto no es una transacción entre todos los archivos, un bloqueo multiproceso ni una garantía de durabilidad ante pérdida de energía. La inmutabilidad es una regla de las APIs; no impide a un escritor local alterar el filesystem. Los consumidores vuelven a validar los vínculos cuando los usan.

## Barrera de archive y autorizaciones anteriores

`planning/consumer-v2-archive-block` es un directorio por change, fuera de los sellos por run. Su creación es idempotente y su presencia es suficiente para bloquear; un error al inspeccionarlo también bloquea. Se establece tanto en publishConsumerReport como en sealConsumerReport antes de publicar el recibo. Si no puede establecerse, la operación no publica el recibo ni reemplaza el reporte operativo.

`ApprovalManager` lo consulta antes de aceptar archive_eligible, archive-decision.archive_allowed o aprobar una solicitud pendiente. Comprueba nuevamente su ausencia sin ceder al event loop antes de devolver allowed=true y antes de iniciar la persistencia de una aprobación. Una aprobación histórica puede seguir almacenada como APPROVED sin conferir autoridad vigente. La barrera no modifica por sí misma los estados históricos del ticket/change ni convierte la UI de esos estados en una decisión efectiva de cierre.

Sin barrera, el control inspecciona los cuatro reportes operativos con un presupuesto agregado de 4 MiB y bloquea si encuentra plan_verification o report_provenance. Esto cubre reportes v2 anteriores a la corrección. JSON ilegible, archivos no regulares o errores de inspección bloquean; los changes exclusivamente legacy y sin barrera conservan su política previa.

La barrera permanece tras reinicio, replan, sobrescritura legacy y fallos posteriores a su creación. **Este incremento no incluye una operación para quitarla ni habilitar archive v2.** Su futura liberación requiere integración explícita con evidencia viva y cierre; no se recomienda borrarla manualmente para recuperar una autorización anterior. El chequeo de permisos no es una autorización durable para una acción posterior ni una transacción multiproceso.

## Confianza y próxima unidad

El recibo acredita la relación local observada por el host. No autentica al modelo ni prueba qué inputs leyó el productor durante su ejecución. La API no selecciona perfiles ni ejecuta herramientas de verificación; para eso existe [verifyPlanningConsumer](CONSUMER-VERIFICATION.md). Los mecanismos de [perfil por archivo/hash](PROJECT-VERIFICATION-PROFILES.md) ya están disponibles, pero cada plan sigue necesitando asignaciones revisadas.

La [ejecución opt-in de Validation/Delivery](CONSUMER-READONLY-EXECUTION.md) integra desde el 2026-12-06 contexto/perfil, estados RUNNING/FAILED/SUCCEEDED, salidas tardías y publicación. La siguiente unidad extiende ese ciclo a los roles que editan. Antes de permitir ediciones de Implementation/Critic hay que definir qué archivos pueden cambiar durante la ejecución y verificar el resultado nuevo, sin invalidarlo por sus propias ediciones ni aceptar mutaciones ajenas. La política de command/direct_edit requiere las capacidades de 4.3/4.4 antes de habilitar esos efectos.

3.5/3.6 siguen parciales, backlog **10/41**; assisted y archive v2 bloqueados. Los mapas del flujo automático v1 conservan sus transiciones; el diagrama anterior describe exclusivamente esta API explícita.

## Implementación y verificación

- [Publicación coordinada](../../src/core/runtime/planning/ConsumerReportPublication.ts).
- [Persistencia y contraste](../../src/core/runtime/planning/ConsumerReportStore.ts).
- [Pruebas de publicación y sellado](../../test/core/runtime/consumer-report-store.test.ts).
- [Integración con los cuatro consumidores](../../test/core/runtime/planning-progress-coordinator.test.ts).

**834 tests aprobados** (766 runtime/configuración, 31 archive/cierre y 37 del colector), sin fallos ni omisiones. Build, lint, harnesses mock, specs estrictas y coherencia de mapas aprobados en macOS arm64 / Node 22.14.0. Linux/Windows y Node 20 siguen sin ejecución acreditada. La entrega inicial agregó 22 regresiones del almacén y ocho de integración; PUB-01/PUB-02 suman cinco del almacén y 16 de coordinación. Se cubren: fallos por etapa, cambios tardíos, cancelación, primera publicación, reinicio, concurrencia, selección/ciclo y replan. El colector acredita solo el runtime IA seleccionado, no toda la suite del repositorio ni otras plataformas.

- [Reporte de cierre](evidence/aic-02-3.6/macos-2026-12-04-publication-corrected/verification.json).
- [Resultados individuales](evidence/aic-02-3.6/macos-2026-12-04-publication-corrected/tests.json).
- [Manifiesto de fuentes](evidence/aic-02-3.6/macos-2026-12-04-publication-corrected/source-inputs.json).
- [Lint de módulos modificados](evidence/aic-02-3.6/macos-2026-12-04-publication-corrected/lint.txt).

63 pruebas del almacén y 181 de coordinación en la corrida completa. El reporte conserva task=AIC-01/2.7 porque utiliza el colector común. Los tickets y backends de las fixtures son mock; no hubo llamadas a Jira ni modelos reales. La evidencia cubre las fuentes capturadas por su fingerprint, incluidos los cambios locales todavía sin commit.

[PUB-01/PUB-02: hallazgos, correcciones y regresiones](AIC-02-TASK-3.6-PUBLICATION-AUDIT.md#cierre-de-pub-01pub-02).
