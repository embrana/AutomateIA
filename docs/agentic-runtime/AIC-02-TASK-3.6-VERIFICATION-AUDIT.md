# Auditoría de verificación por consumidor — 2026-12-03

Alcance: `verifyPlanningConsumer`, guard de inputs, selección de fase, lectores de evidencia compartidos, contratos, pruebas y documentación. Tres hallazgos corregidos. Se mantuvieron entradas automáticas v1, historial `recorded_unverified`, assisted y archive v2 bloqueados. No se cierra 3.5/3.6 ni se altera el backlog **10/41**.

| ID | Incongruencia reproducida | Corrección |
| --- | --- | --- |
| CV-01 | El guard inmediato contenía los snapshots de preparación, pero no las fuentes declaradas solo por el perfil. Un cambio después del assert asíncrono permitía invocar el callback; después de publicar historial la API podía retornar éxito con esas fuentes alteradas. Contradecía el control de vigencia documentado. | Capturar también el manifiesto completo, con límite agregado de 4 MiB y cancelación. El mismo guard cubre ahora esas fuentes antes/después de callbacks, historial y retorno. |
| CV-02 | La lectura síncrona de evidencia abría el archivo antes de comprobar su tipo, pudiendo bloquearse en una FIFO. La lectura asíncrona comprobaba tamaño con stat y luego usaba readFile sin límite efectivo si el archivo era sustituido o crecía. | Lectura asíncrona por descriptor con el lector acotado compartido. Lectura síncrona con comprobación previa, O_NONBLOCK/O_NOFOLLOW en POSIX, fstat, límite y revalidación de identidad/ruta/metadatos. |
| CV-03 | El mapa exportado de consumidor a fase tenía readonly solo de TypeScript; una mutación JavaScript podía alterar la fase efectiva. | Object.freeze protege el mapa en runtime. La selección por rol conserva su contrato fijo. |

## Reproducción y pruebas

Antes de corregir, las cuatro regresiones nuevas fallaron: callback invocado con source.txt alterado; retorno resuelto tras cambiar source.txt después de publicar historial; proceso hijo terminado por timeout al validar una FIFO; Reflect.set modificando el mapa. La corrida dirigida registró **4 fallos y 233 aprobados**. Las FIFO se prueban en procesos hijos con timeout para que la regresión no bloquee el proceso de tests.

Después de corregir, **274 pruebas enfocadas aprobadas**: coordinación 141, fases 37, progreso 59 y colector 37. La regresión de FIFO comprueba lectura síncrona y sustitución durante la comprobación asíncrona; ambas rechazan sin esperar un escritor. Las pruebas existentes siguen cubriendo hashes, cambios de fuentes/logs, límites de 4 MiB, symlinks, cancelación, contexto y dependencias.

El colector declara ahora **tres** casos POSIX no aplicables en Windows: el de preparación tardía, el de captura/revalidación AiContext y el nuevo de logs VerificationSession. Se conserva identificación exacta por archivo/nombre/razón, rechazando cualquier otro skip. La especificación funcional y el plan de pruebas reflejan los tres; no se modificó el workflow CI ni se acredita una ejecución Windows.

## Cierre y evidencia

**744 tests aprobados** (676 runtime/configuración, 31 archive/cierre y 37 colector), sin fallos ni omisiones, en macOS arm64 / Node 22.14.0. Build, lint de los dos módulos TypeScript corregidos, harnesses mock, specs estrictas y mapas aprobados. No se invocaron modelos ni Jira reales. Windows/Linux y Node 20 siguen pendientes; task=AIC-01/2.7 en el reporte identifica el colector común, no el cierre de esa tarea.

- [Verificación completa](evidence/aic-02-3.6/macos-2026-12-03-consumer-verification-corrected/verification.json).
- [Resultados individuales](evidence/aic-02-3.6/macos-2026-12-03-consumer-verification-corrected/tests.json).
- [Fuentes verificadas](evidence/aic-02-3.6/macos-2026-12-03-consumer-verification-corrected/source-inputs.json).
- [Contrato actualizado](CONSUMER-VERIFICATION.md).
- [Selección y guard](../../src/core/runtime/planning/ConsumerVerification.ts).
- [Lectura de evidencia](../../src/core/runtime/validation/VerificationSession.ts).

Los guards observan archivos, no los bloquean frente a escritores externos. Un historial ya publicado puede quedar tras un rechazo tardío; sigue siendo histórico y no concede autoridad vigente. La corrección de CV-01 se aplica a la nueva API de consumidores: no convierte las APIs inferiores en disparadores operativos ni instala perfiles universales. Siguen pendientes los perfiles concretos del proyecto y la integración de ejecución/publicación opt-in.
