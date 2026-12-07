# AIC-01 / 2.7 — Verificación nativa y evidencia

Estado revisado al 2026-12-07: [ejecución de Validation/Delivery y evidencia vigente](CONSUMER-READONLY-EXECUTION.md). Las notas de entregas anteriores conservan sus conteos y pendientes históricos; la prioridad actual es el contrato de mutaciones de Implementation/Critic.


Actualizado el 2026-11-20, hora de Montevideo. **Estado: parcial; macOS verificado, Linux y Windows pendientes.** El backlog conserva 10/41 tareas completas. Planning continúa en deterministic/shadow; esta tarea no evalúa modelos reales ni activa agentes.

## Entrega implementada

1. [Comando portable de verificación](../../scripts/verify-agent-ai.mjs): build, regresión runtime/configuración/archive/cierre, pruebas del propio verificador, harness mock, specs estrictas y coherencia de mapas.
2. [Prueba de CLI en proceso nativo](../../test/core/runtime/ai-promotion-process.test.ts): registro, verificación, revocación y rechazo de escape de evidencia desde un workspace con espacios y Unicode, con configuración aislada y argv sin shell. Comprueba que los comandos no cambien el modo configurado.
3. [Regresiones del colector](../../test/scripts/agent-ai-verification.test.ts): un exit code cero no sustituye el reporte de tests; rechaza reportes incompletos, vacíos o con omisiones, fallos de proceso, ejecutables ausentes y timeout. La validación cruza contadores con aserciones individuales y exige todos los archivos de prueba previstos, sin fijar el total de tests. Política vigente desde CV-02 (2026-12-03): solo tres casos FIFO declarados por archivo/nombre/razón admiten pending en Windows y se registran como not_applicable; cualquier otra omisión falla. La huella incluye archivos nuevos locales; conserva los bytes de fixtures de Planning y normaliza CRLF en otros formatos textuales conocidos.
4. [Matriz CI](../../.github/workflows/agent-ai-pilot.yml): ejecuta el mismo comando en ubuntu-latest, macos-latest y windows-latest. Incluye archive/cierre, exporta evidencia incluso ante fallos y amplía los filtros a CLI, almacenamiento, helpers, scripts y configuración. Conserva permisos de solo lectura del repositorio.

## Evidencia comprobada

| Plataforma | Estado | Evidencia |
| --- | --- | --- |
| macOS, darwin/arm64, Node v22.14.0 | Aprobado localmente | 398 tests: 338 runtime/configuración, 31 archive/cierre y 29 del colector; cero omitidos |
| Linux | Pendiente | Docker instalado, pero sin daemon activo disponible en este entorno; no se ejecutó runner Linux |
| Windows | Pendiente | No hay runner Windows disponible en este entorno; no se acredita mediante simulación de paths |

El entorno CI está configurado con Node 20 y Python 3.12. La ejecución local usa las versiones registradas en el reporte; no acredita resultados bajo Node 20 ni la matriz remota.

- [verification.json](evidence/aic-01-2.7/macos-2026-11-20/verification.json): plataforma, versiones, revisión Git de referencia, huella de fuentes, tiempos, exit codes y estado de cada paso.
- [source-inputs.json](evidence/aic-01-2.7/macos-2026-11-20/source-inputs.json): 347 archivos y sus hashes, incluidos los cambios locales aún no confirmados.
- [tests.json](evidence/aic-01-2.7/macos-2026-11-20/tests.json): resultados por prueba y totales.
- [Build](evidence/aic-01-2.7/macos-2026-11-20/build.txt), [regresión](evidence/aic-01-2.7/macos-2026-11-20/regression.txt), [baseline mock](evidence/aic-01-2.7/macos-2026-11-20/baseline-mock.txt), [Planning shadow mock](evidence/aic-01-2.7/macos-2026-11-20/planning-shadow-mock.txt), [specs](evidence/aic-01-2.7/macos-2026-11-20/specs.txt) y [diagramas](evidence/aic-01-2.7/macos-2026-11-20/diagrams.txt).

Huella de ejecución: `88559f3b43a2edee7cb69eb01fd4b51ca6135c916ea3c7a030bdfa0df18a8840`. El colector confirmó que no cambió durante la ejecución. La referencia Git por sí sola no describe el workspace modificado; para comparar resultados se utiliza también esta huella.

La huella v2 (`sha256-lf-fixture-bytes-v2`) cubre src, bin, test, scripts, specs funcionales del change, workflow, .gitattributes y archivos de configuración enumerados por el colector. .gitattributes fija LF para los JSON revisados de Planning y para sí mismo; los hashes congelados del harness permanecen intactos. Una modificación manual a CRLF de esas fixtures cambia la huella y sigue siendo rechazada por el harness. Las huellas v1 históricas no son comparables con v2. Excluye node_modules, dist y documentos de seguimiento; no equivale a una firma de autor ni a un hash de todos los archivos del repositorio. Node/OS se registran por separado. Se guardaron copias de los logs con extensión .txt y se ajustaron sus referencias para conservarlas en Git; no se alteraron sus resultados.

## Reproducción local

Con dependencias instaladas, Node compatible con package.json y Python disponible, desde la raíz del repositorio:

```bash
node scripts/verify-agent-ai.mjs --output "DIRECTORIO_NUEVO_DE_EVIDENCIA"
```

El directorio de salida debe ser nuevo y estar fuera de los directorios de código/fixtures incluidos en la huella, dist, node_modules y .git. La validación resuelve symlinks/junctions y ancestros existentes antes de crear la salida. La limpieza XDG ocurre incluso si no se puede escribir el reporte; un fallo de persistencia se informa como error, sin sobrescribir evidencia previa. El comando no instala dependencias ni sobrescribe reportes anteriores. Por defecto usa python3; PYTHON permite seleccionar otro ejecutable. La matriz configura PYTHON=python mediante setup-python.

El colector usa procesos sin shell, configuración XDG temporal y telemetría deshabilitada. Ejecuta pruebas con backends falsos y el harness offline. Cada paso tiene un timeout de 180 segundos; el resultado registra fallo si no termina correctamente. Un fallo detiene los pasos restantes y deja sus estados not_run. Los logs usan descriptores de archivo directos: no esperan pipes heredados por descendientes. Al vencer el plazo se intenta terminar el grupo propio en POSIX o el árbol mediante taskkill en Windows, con hasta 1 segundo adicional para ese helper y terminación directa como respaldo. La espera de cierre no bloquea el resultado. Esto no acredita cancelación de runners externos/desacoplados de AIC-08 ni ejecución nativa Windows.

El reporte de plataforma siempre conserva matrix_complete=false: un único runner nunca puede acreditar las otras plataformas. La CLI también puede ejecutarse como prueba aislada:

```bash
npx vitest run test/core/runtime/ai-promotion-process.test.ts
```

## Criterio pendiente para cerrar 2.7

1. Ejecutar la matriz con la revisión que contiene estos cambios, o ejecutar el comando nativamente en Linux y Windows sobre los mismos inputs.
2. Conservar los tres reportes con la misma versión y valor de huella de fuentes y revisar diferencias de entorno. No mezclar un macOS local con cambios sin commit y runners que solo contienen una revisión anterior.
3. Exigir build, regresión sin omisiones inesperadas (casos no aplicables declarados y registrados por plataforma), harness, specs y mapas aprobados en las tres plataformas; investigar fallos sin convertirlos en skips para completar la matriz.
4. Solo entonces marcar 2.7 completa y pasar de 10/41 a 11/41. La preparación de CI y los tests locales por sí solos no cumplen ese cierre.

Las decisiones del piloto real (1.1/1.4), su evaluación (3.3/3.4) y la compatibilidad/activación de consumidores (3.5–3.8) continúan pendientes. No se publica código ni se ejecuta un workflow remoto como efecto secundario del comando local.

## Correcciones de auditoría del 2026-11-20

Los cuatro hallazgos A27-01–A27-04 están corregidos y verificados localmente: timeout acotado, reporte íntegro, finales de línea coherentes y destino de evidencia seguro. Se agregaron 20 regresiones (29 del colector en total); la ejecución completa aprobó 398 tests y los seis pasos. La evidencia anterior del 2026-11-19 se conserva como histórica. [Auditoría y cierre](AIC-01-TASK-2.7-AUDIT.md). Linux/Windows siguen pendientes; 2.7 permanece abierta.

Cierre de auditoría de procedencia (2026-12-02): AP-01/AP-02/AP-03 corregidos. Captura/revalidación usan lectura acotada por descriptor; Planning comprueba cancelación alrededor de lecturas. El colector registra solo dos casos FIFO explícitamente no aplicables en Windows, rechazando otras omisiones. Los consumidores tienen seis pruebas independientes de ciclo y exclusión de feedback Validation. **676 tests aprobados** en macOS/Node 22 (608 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas. [Cierre y evidencia](AIC-02-TASK-3.6-PROVENANCE-AUDIT.md). Linux/Windows siguen pendientes; backlog 10/41. Próximo bloque: contrastar reportes con runs y artefactos persistidos.

Auditoría de verificación (2026-12-03): CV-01/CV-02/CV-03 corregidos: guard inmediato/final incluye fuentes exclusivas del perfil, logs con lectura acotada y rechazo de FIFO sin bloqueo, mapa rol/fase inmutable. **744 tests aprobados** (676 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. Cuatro regresiones nuevas; política Windows con tres excepciones FIFO explícitas, sin acreditar Windows/Linux. [Hallazgos y evidencia actual](AIC-02-TASK-3.6-VERIFICATION-AUDIT.md). 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.
