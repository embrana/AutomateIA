# Auditoría de verificación AIC-01 / 2.7

Auditoría inicial: 2026-11-19; correcciones: 2026-11-20, hora de Montevideo. Estado: **cuatro hallazgos corregidos y verificados localmente**. La tarea 2.7 continúa abierta hasta verificar Linux/Windows. Los apartados A27-01–A27-04 conservan los hallazgos y reproducciones anteriores a la corrección; el cierre al final documenta la implementación actual.

Alcance: colector de evidencia, timeout de procesos, validación de resultados, portabilidad de fixtures, matriz CI y documentación. Las reproducciones se hicieron con procesos acotados y copias temporales; no se ejecutaron modelos, Jira ni runners remotos.

## A27-01 — El timeout no acota la espera de cierre

Prioridad: alta para la confiabilidad del colector.

Ubicación: [verify-agent-ai.mjs](../../scripts/verify-agent-ai.mjs), runStep, especialmente el temporizador y el listener close (líneas 51–70 al revisar).

El timeout mata únicamente el proceso directo, pero la promesa se resuelve en close, que también espera el cierre de stdout/stderr. Si un descendiente heredó esos pipes, puede mantenerlos abiertos después de la muerte del padre. No existe una segunda salida acotada para esa espera.

Reproducción: proceso Node que inicia otro Node con stdio heredado y duración de 1.800 ms. Configurando timeoutMs=400, el resultado llegó tras **1.869 ms**, con timed_out=true. El descendiente usado en la prueba terminó por sí mismo; un descendiente persistente puede prolongar indefinidamente esa espera. No se dejó un proceso de prueba permanente.

La documentación aclara que no acredita cancelación de árboles de runners externos, pero también anuncia un timeout por paso. Esa limitación no debería impedir que el colector termine y escriba su reporte. En CI, el timeout general del job puede cortar la ejecución antes de conservar la evidencia prometida.

Corrección propuesta: separar el plazo del paso de la espera de cierre de pipes, finalizar de forma acotada y limpiar los procesos/streams propios. Añadir una regresión con descendiente que conserve stdout/stderr y comprobar duración, reporte y limpieza, no solo timed_out.

## A27-02 — El resumen acepta evidencia internamente contradictoria

Prioridad: media.

Ubicación: [verify-agent-ai.mjs](../../scripts/verify-agent-ai.mjs), summarizeTests (líneas 41–48).

Solo compara contadores globales de tests y success. No contrasta testResults/assertionResults ni revisa fallos de suites. Reproducción: una copia del reporte real conservó los contadores 378/378 y success=true, pero se sustituyó testResults por [] y numFailedTestSuites por 1. El colector devolvió:

```json
{"total":378,"passed":378,"failed":0,"skipped":0}
```

Esto contradice la garantía documental de rechazar reportes incompletos. Las nueve pruebas del colector solo cubren contadores/flags globales, no esa coherencia interna. Tampoco se comprueba que se hayan ejecutado todas las familias de suites solicitadas.

Corrección propuesta: validar estructura y estados individuales, cruzar los contadores con las aserciones y rechazar suites fallidas o evidencia faltante. Validar cobertura de archivos/suites esperados sin fijar un número absoluto de tests que impida ampliarlos.

La evidencia original guardada sí es coherente: 31 resultados de archivo, 378 aserciones presentes y aprobadas, cero suites fallidas. El hallazgo afecta la capacidad del validador para detectar un reporte defectuoso; no demuestra que la ejecución original haya omitido pruebas.

## A27-03 — LF/CRLF es equivalente para la huella, pero no para el harness

Prioridad: media; relevante antes de acreditar Windows.

Ubicación: normalización de sourceFingerprint en [verify-agent-ai.mjs](../../scripts/verify-agent-ai.mjs), líneas 32–35; hashes de corpus y baseline en [evaluate-agent-ai.mjs](../../scripts/evaluate-agent-ai.mjs), líneas 35–48, 106 y 179.

El colector normaliza CRLF a LF para tratar los checkouts de Windows como inputs equivalentes. El harness calcula SHA-256 sobre los bytes textuales originales del corpus y lo compara con el hash congelado del baseline. No hay .gitattributes que fije LF para estas fixtures ni una política equivalente declarada en el workflow.

Reproducción con el harness real en una copia aislada:

| Corpus | Huella normalizada | Resultado |
| --- | --- | --- |
| LF original | Igual a la de CRLF | Aprobado |
| Mismo JSON convertido a CRLF | Igual a la de LF | Fallo: Corpus changed: establish a new reviewed baseline version. |

Dos árboles declarados equivalentes por la huella pueden producir resultados diferentes. Un checkout con conversión CRLF puede bloquear la matriz sin un cambio semántico del corpus. Esta reproducción fue local; **no se ejecutó Windows ni se afirma que su runner ya haya fallado**.

Corrección propuesta: fijar explícitamente finales de línea para las fixtures con hashes congelados y aplicar una política coherente entre checkout, harness y evidencia. No regenerar automáticamente un baseline revisado para ocultar el fallo. Añadir una prueba de checkout/conversión de líneas y distinguir integridad de bytes de equivalencia textual donde corresponda.

## A27-04 — Se permite guardar evidencia dentro de un directorio que el build elimina

Prioridad: media.

Ubicación: validación de output y finally en [verify-agent-ai.mjs](../../scripts/verify-agent-ai.mjs), líneas 77–86 y 123–126; limpieza de dist en [build.js](../../build.js).

La validación solo excluye los directorios incluidos en inputRoots. Acepta --output dist/review-evidence. El primer paso ejecuta build.js, que elimina dist, incluida la evidencia recién creada. El siguiente paso falla al abrir su log y finally vuelve a fallar intentando escribir verification.json en la ruta eliminada. También queda saltada la limpieza de la configuración temporal, ubicada después de esa escritura.

Reproducción: runner y build reales en un checkout mínimo temporal, con dist propio y separado del repositorio original. Resultado: error ENOENT al escribir dist/review-evidence/verification.json y **ningún reporte final**. Los archivos del proyecto real no fueron eliminados por la prueba.

Esto contradice la conservación de evidencia ante fallos para un destino que la CLI considera válido y que la documentación no prohíbe.

Corrección propuesta: excluir dist y otros destinos administrados/eliminados por los pasos; resolver también aliases de filesystem. Garantizar que la limpieza temporal no dependa del éxito de la escritura del reporte. Probar un destino dentro de dist y un fallo de persistencia explícito.

## Control y alcance del resultado

- [Resultados de las sondas](evidence/aic-01-2.7/audit-2026-11-19/probes.json): observaciones reproducidas con procesos/copias aislados.
- La evidencia macOS original contiene las 378 aserciones aprobadas y su huella coincidía con las fuentes al auditar. No se alteraron esos reportes.
- Una nueva ejecución de control en macOS aprobó los seis pasos (build, 378 pruebas sin omisiones, baseline mock, Planning shadow mock, especificaciones y diagramas), con source_unchanged=true y la misma huella. Los casos reproducidos por esta auditoría no están cubiertos por esa suite.
- La matriz conserva correctamente matrix_complete=false por plataforma y 2.7 sigue abierta. Linux/Windows continúan pendientes; 10/41 es un conteo coherente con ese estado.
- Los cuatro hallazgos afectan garantías del colector y la preparación multiplataforma. No modifican los gates de promoción ni habilitan assisted en Planning.

Orden de corrección aplicado: A27-01 (finalización acotada), A27-04 (persistencia y limpieza), A27-02 (coherencia/completitud del reporte) y A27-03 (política de líneas y prueba de portabilidad), antes de usar la matriz para cerrar 2.7.

## Cierre de los cuatro hallazgos — 2026-11-20

| Hallazgo | Corrección implementada | Regresión comprobada |
| --- | --- | --- |
| A27-01 | Descriptores de log directos, sin esperar pipes heredados; terminación del grupo POSIX y helper taskkill acotado en Windows. | Proceso descendiente con salida heredada: termina dentro del límite de la prueba, se comprueba su cierre y se persiste el fallo. Verificado en macOS; Windows pendiente. |
| A27-02 | Cruce de contadores y aserciones; rechazo de suites fallidas/pendientes, archivos duplicados, resultados vacíos y pruebas con errores; cobertura exacta de archivos previstos descubiertos antes de ejecutar. | Rechazo de reportes contradictorios y de un subconjunto internamente aprobado que omite archivos esperados. |
| A27-03 | .gitattributes fija LF para fixtures revisadas; huella v2 conserva sus bytes e incluye la política de checkout. No se modificaron los baselines. | Checkout Git temporal con autocrlf=true mantiene corpus LF y su hash congelado; una conversión manual CRLF cambia la huella. |
| A27-04 | Rechazo previo de dist, node_modules, .git e inputs, incluyendo aliases; limpieza XDG en finally independiente del guardado. | CLI real rechaza dist antes del build y conserva un archivo testigo; alias rechazado y configuración temporal eliminada ante ENOENT/EEXIST. |

Se agregaron **20 regresiones**: ahora son 29 del colector y **398 tests aprobados**, sin omisiones. El comando completo aprobó build, regresión, ambos harnesses mock, specs estrictas y diagramas; source_unchanged=true. [Evidencia posterior a la corrección](evidence/aic-01-2.7/macos-2026-11-20/verification.json) y [detalle de tests](evidence/aic-01-2.7/macos-2026-11-20/tests.json).

La huella usa ahora sha256-lf-fixture-bytes-v2 y no debe compararse con la v1 histórica. La configuración de agentes no cambia: Planning conserva deterministic/shadow. Linux/Windows y Node 20 de CI no fueron ejecutados; matrix_complete=false, 2.7 abierta y backlog 10/41.
