# Auditoría de persistencia y consulta de progreso — AIC-02 / 3.5

Fecha: **2026-11-20, America/Montevideo**. Estado actualizado: **A35-P01–A35-P03 corregidos y verificados localmente**. Los apartados originales conservan la descripción y evidencia anteriores a la corrección; sus números de línea corresponden a esa versión. Alcance: PlanProgressStore, su CLI, contratos, documentación y enlace con VerificationSession. Esta auditoría amplía la entrega de persistencia; no reabre A35-01–A35-04, que corresponden al núcleo anterior. No se activaron agentes.

## A35-P01 — La identidad comprobada puede diferir de la que se persiste

Prioridad: **P2**, corregir antes de conectar productores automáticos.

Ubicación: [PlanProgressStore.ts](../../src/core/runtime/planning/PlanProgressStore.ts), líneas 66–76.

`record` captura directory y plan, pero vuelve a leer ticketKey, changeName, session, reports y previousRecordId desde un objeto mutable después de esperas asíncronas. El objeto no se captura como una operación consistente antes del primer await. La sesión usada para `isWorkspace` puede ser distinta de la que después se entrega al evaluador.

Dos reproducciones sin alterar métodos, recibos ni archivos del runtime:

1. Iniciar `record(options)` para AI-7 y cambiar inmediatamente `options.ticketKey` a AI-8 antes de esperar el resultado. La escritura devuelve éxito, pero el archivo se guarda bajo AI-7 con ticket_key=AI-8. Consultar AI-7 falla por identidad; consultar AI-8 falla por ENOENT. El propio escritor genera un registro que su lector rechaza.
2. Iniciar la operación con una sesión local y reemplazar session/reports del mismo objeto por los de otra sesión real, de otro workspace, mientras se espera `isWorkspace`. El registro local se publica con `recorded_status=verified` y el snapshot extranjero; sus referencias de evidencia no existen en el destino. La sesión extranjera no pasó el control del workspace destino.

La precondición es que el host reutilice/modifique el objeto durante la operación pendiente. No es un ataque desde un JSON ni permite activar un gate: la lectura conserva `current_status=unverified`. Sí contradice la identidad estable de workspace/ticket/change documentada y vuelve insegura la reutilización concurrente de parámetros.

Corrección propuesta: capturar todos los escalares y la referencia de sesión, y clonar los datos mutables, antes del primer await; usar exclusivamente esa captura para validar, evaluar y publicar. Agregar regresiones que modifiquen scope, sesión/reportes y previousRecordId mientras la operación está pendiente; el resultado debe conservar la identidad original o rechazar explícitamente sin publicar un registro incoherente.

## A35-P02 — Un archivo no regular bloquea show y todo el listado

Prioridad: **P2**, disponibilidad de la inspección local.

Ubicación: [PlanProgressStore.ts](../../src/core/runtime/planning/PlanProgressStore.ts), líneas 33–38 y 116–118.

La lectura abre el destino con `fs.open(filename, 'r')` antes de verificar `stat.isFile()`. En POSIX, abrir un FIFO para lectura espera un escritor. Por eso nunca llega al rechazo de archivo no regular. `list` usa esa misma lectura secuencial y también se bloquea.

Reproducción en macOS: crear un FIFO mediante mkfifo con nombre UUID.json dentro del directorio del historial. La CLI normal sobre un historial vacío termina con código 0; tanto show como list sobre ese historial exceden 3 segundos y requieren SIGKILL del proceso de prueba. No se abrió ningún escritor del FIFO. La revisión estática confirma que no hay límite de tiempo interno ni validación previa que pueda interrumpir ese open.

Esto contradice el rechazo controlado de archivos no regulares que intenta implementar el lector y deja indisponible la consulta completa ante una entrada local anómala. No demuestra un problema de acceso remoto ni se extrapola a Windows.

Corrección propuesta: rechazar tipos no regulares antes de abrir y conservar una comprobación sobre el descriptor. Contemplar también la sustitución entre stat y open, mediante apertura no bloqueante donde corresponda o una estrategia equivalente que falle sin esperar. Probar FIFO, directorio y archivos regulares válidos; definir el comportamiento portable sin desactivar contención.

## A35-P03 — Un fallo de limpieza informa fracaso después de publicar

Prioridad: **P2**, consistencia del resultado de escritura.

Ubicación: [PlanProgressStore.ts](../../src/core/runtime/planning/PlanProgressStore.ts), líneas 91–93.

Después de publicar mediante fs.link, el finally ejecuta fs.rm del temporal sin separar su error del resultado de publicación. Si esa limpieza falla, se rechaza record y no se devuelve el identificador, aunque el JSON definitivo ya existe y se puede consultar.

Reproducción mediante inyección acotada de EACCES exclusivamente en la eliminación del temporal: el llamador recibe EACCES, mientras list devuelve un registro y show lo lee correctamente. El método fs.rm original se restaura antes de consultar o limpiar las fixtures. La publicación y el resto del filesystem son reales.

El problema no es una escritura parcial: el archivo definitivo está completo. La contradicción es entre el resultado comunicado al host y el estado persistido. Un reintento puede agregar otra evaluación porque cada llamada genera otro UUID. Si ya hubo un fallo anterior a la publicación, un fallo de limpieza también podría ocultar su causa original; esa variante no se reprodujo en esta revisión.

Corrección propuesta: distinguir fallo previo a publicación de limpieza posterior. Después de publicar, devolver un resultado que incluya el record_id y comunique separadamente la limpieza pendiente. Antes de publicar, preservar el error original. Cubrir ambos momentos sin borrar registros publicados ni relajar la política de no sobrescritura.

## Evidencia anterior a la corrección

- [Resultados de las cuatro reproducciones](evidence/aic-02-3.5/persistence-audit-2026-11-20/probes.json), agrupadas en tres hallazgos.
- [Script reproducible](evidence/aic-02-3.5/persistence-audit-2026-11-20/reproduce.mjs). Desde la raíz, ejecutar `node build.js` y luego `node docs/agentic-runtime/evidence/aic-02-3.5/persistence-audit-2026-11-20/reproduce.mjs`. Usa workspaces temporales y los elimina al terminar. El caso FIFO se omite en Windows; las aserciones capturan el comportamiento defectuoso actual, por lo que deben actualizarse al corregirlo.
- Build aprobado. Se volvieron a ejecutar **74 tests**: 58 del núcleo y 16 de persistencia/CLI, todos aprobados. Las pruebas existentes no cubren estos fallos.
- Verificación de diagramas aprobada: dos procesos, referencias/rutas y seis bloques Mermaid del README. Este control no certifica por sí solo las propiedades de concurrencia y escritura anteriores.
- Huella de fuentes: `d7d5165808a134618980c887dc7c6eb3b5d4688a63d8ac41f071cc7e212d4c40`, 355 archivos, algoritmo `sha256-lf-fixture-bytes-v2`; coincide con la [entrega de 472 tests](evidence/aic-02-3.5/macos-2026-11-20-persistence/verification.json). La suite completa de 472 no se repitió en esta auditoría.

Orden propuesto: **P01 → P02 → P03**, con regresiones y verificación conjunta antes de integrar consumidores. No se encontraron en estos casos recuperaciones indebidas de confianza al leer historial: sigue siendo recorded_unverified. La integración automática, los cinco consumidores y Linux/Windows permanecen pendientes explícitos, no se contabilizan como contradicciones nuevas. 3.5 parcial, 2.7 abierta y backlog 10/41 sin cambios.

## Cierre — 2026-11-20

| Hallazgo | Corrección | Regresiones nuevas |
| --- | --- | --- |
| A35-P01 | Captura de scope, sesión y previousRecordId, con copia de plan/reportes/inProgress antes del primer await. La sesión validada es la misma que calcula el progreso. | 6 casos: ticket, change, sesión extranjera, datos anidados, pasos activos y revisión anterior. |
| A35-P02 | Validación antes de abrir y sobre el descriptor, comparación dev/ino, revalidación de contención y O_NONBLOCK en POSIX. | 5 casos: directorio, reemplazo por archivo regular, FIFO en CLI show/list y sustitución por FIFO entre stat/open. |
| A35-P03 | La limpieza no revierte el resultado comunicado de una publicación exitosa: retorna record_id y cleanup_pending. Si falló publicar, conserva el error original. | 3 casos: limpieza posterior fallida, publicación fallida con limpieza exitosa y ambos fallos simultáneos. El camino normal comprueba cleanup_pending=false. |

Se agregaron **14 regresiones**: 30 pruebas de persistencia/CLI y **486 aprobadas en la verificación completa**, sin omisiones, en macOS arm64 con Node 22.14.0. Build, lint del módulo de implementación, ambos harnesses mock, specs estrictas y diagramas aprobados. La configuración de ESLint no incluye archivos de test; estos se verificaron mediante Vitest. Las tres pruebas FIFO se registran únicamente en POSIX; Windows conserva los casos portables. Linux, Windows y Node 20 de CI no fueron ejecutados.

- [Reporte posterior a la corrección](evidence/aic-02-3.5/macos-2026-11-20-persistence-corrected/verification.json).
- [Resultados individuales](evidence/aic-02-3.5/macos-2026-11-20-persistence-corrected/tests.json).
- [Fuentes y hashes](evidence/aic-02-3.5/macos-2026-11-20-persistence-corrected/source-inputs.json): `ce1436a2b4dceb1c85b7e6ee892234f0cc5b54cdd3e9cd1faaebb30ae1af5681`, 355 archivos, sin cambios durante la verificación.

El script original documenta el comportamiento defectuoso anterior y no es una prueba de aceptación del código corregido; su reemplazo para regresión es plan-progress-store.test.ts. No se sobrescribió evidencia previa. cleanup_pending informa un temporal pendiente de eliminación, no un fallo de publicación ni una autorización para reintentar el guardado. El host gestiona esa limpieza; no hay recolector automático. Historial siempre unverified, 3.5 parcial por integración pendiente y backlog 10/41.
