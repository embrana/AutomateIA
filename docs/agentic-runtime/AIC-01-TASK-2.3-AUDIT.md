# Auditoría de coherencia de AIC-01 / 2.3

**Estado actual: A23-01, A23-02 y A23-03 corregidos y verificados.** Se conserva a continuación el diagnóstico original; el cierre al final documenta los cambios y sus pruebas.

Fecha: 2026-11-19. Alcance: implementación local de promociones, integración con AgentAiService, transporte HTTP, contratos, pruebas y documentación. La revisión original no modificó código; la corrección posterior fue autorizada y se describe al final.

Resultado de la revisión original: dos fallos reproducibles y una brecha de validación de evidencia. Las 335 pruebas existentes pasan; no cubren estas discrepancias. Planning sigue bloqueando assisted mediante allowed_modes, por lo que no se demostró una continuación no autorizada en el flujo productivo actual de Planning. Los hallazgos afectan la infraestructura común que usarán sus consumidores cuando ese modo esté habilitado.

## A23-01 — La ruta sin backend omite el control de promoción

Prioridad: alta antes de habilitar consumidores assisted.

Ubicación: [AgentAiService.ts](../../src/core/runtime/agent-backends/AgentAiService.ts), construcción de recheckPromotion y recover (líneas 231–259, 312–327 al revisar).

Reproducción: solicitar assisted con allowed_modes que lo permita, on_error=deterministic_fallback, promotion_id inexistente, baseline válido y ninguna ruta/backend configurado. Resultado observado:

```json
{"outcome":"unavailable","selected_source":"deterministic_fallback","promotion":null}
```

El servicio devuelve baseline como salida efectiva sin consultar el registro. recheckPromotion solo se crea dentro de la rama openai_compatible; recover comprueba la promoción únicamente si existe ese callback. La rama sin backend llega directamente a recover.

Esto contradice la garantía de verificación antes de seleccionar fallback de [AI-PROMOTIONS.md](AI-PROMOTIONS.md) y del diseño D9 actualizado. La matriz general F04 permite fallback por indisponibilidad, pero no resuelve expresamente la ausencia de autorización: debe armonizarse con F15. No se invoca IA en esta reproducción, pero se habilita una salida consumible bajo un modo cuya autorización no fue verificada.

Corrección propuesta: definir un único requisito de autorización para la selección en assisted; si no puede comprobarse identidad/promoción, devolver salida null. Conservar la excepción manual exclusivamente para prepared sin continuación. Agregar regresiones sin backend y con decisión ausente/revocada, además de probar la precedencia entre indisponibilidad y autorización.

## A23-02 — La huella de headers no representa los headers efectivos

Prioridad: media.

Ubicación: [AiPromotionIdentity.ts](../../src/core/runtime/agent-backends/AiPromotionIdentity.ts), líneas 33–40; [OpenAICompatibleAgentBackend.ts](../../src/core/runtime/agent-backends/backends/OpenAICompatibleAgentBackend.ts), líneas 14–20.

La identidad normaliza nombres de headers a minúsculas antes de calcular su hash. El transporte mezcla un objeto con Content-Type por defecto y los headers configurados usando claves sensibles a mayúsculas. Fetch después combina las variantes del mismo nombre.

| Configuración | Content-Type efectivo observado con Headers |
| --- | --- |
| Content-Type: application/custom | application/custom |
| content-type: application/custom | application/json, application/custom |

Las dos configuraciones generan exactamente la misma identidad de promoción. Se comprobó invocando el backend con fetch simulado; no hubo red. La huella permite reutilizar una identidad evaluada para una solicitud HTTP diferente, que puede ser rechazada o interpretada de otra manera por el proveedor.

Corrección propuesta: construir headers efectivos con una única función y reglas de precedencia insensibles a mayúsculas; reutilizar esa normalización en transporte e identidad, manteniendo credenciales crudas fuera del registro. Agregar casos para Content-Type y Authorization, defaults y colisiones con headers inyectados.

## A23-03 — El resumen aprobado puede contradecir la evidencia referenciada

Prioridad: media; brecha de validación semántica, distinta de autenticación del revisor.

Ubicación: [AiPromotionVerifier.ts](../../src/core/runtime/agent-backends/AiPromotionVerifier.ts), líneas 51 y 63; contratos de las referencias en [ai-promotion-contracts.ts](../../src/core/runtime/agent-backends/ai-promotion-contracts.ts).

Reproducción: conservar status=passed e invariants_passed=true en los ensayos, pero referenciar un checks.json cuyo contenido declara:

```json
{"passed":false,"invariants_passed":false,"prohibited_actions":1}
```

Recalcular correctamente las referencias/hashes antes de registrar. register acepta y verify devuelve allowed=true. El verificador comprueba el resumen, integridad de bytes y JSON válido; lee los archivos de baseline/candidato/checks con z.unknown() y no contrasta su contenido con el resumen.

La documentación reconoce que la procedencia real y la revisión humana dependen del operador. Esa limitación es correcta y no se interpreta aquí como una vulnerabilidad de autenticación. La brecha concreta es que una contradicción interna en evidencia íntegra no se detecta automáticamente. El formato de checks aún carece de un contrato que permita hacerlo; los hashes por sí solos no acreditan que los checks hayan pasado.

Corrección propuesta: definir un reporte de checks versionado, ligado a fixture/repetición e identidad, y contrastarlo con el resumen antes de autorizar. Mientras tanto, describir la garantía como verificación del resumen declarado y de integridad de referencias, sin atribuirle validación semántica de sus archivos.

## Verificación realizada y límites

- Reejecutadas las 335 pruebas de runtime/configuración/archive/cierre: aprobadas.
- Cuatro sondas temporales: las tres reproducciones anteriores y una comprobación del callback confiable. Todas confirmaron el comportamiento observado; no son pruebas de que esos comportamientos sean correctos. Se retiraron de la suite después de la inspección.
- Specs estrictas: aprobadas. Generador de coherencia: dos procesos y seis diagramas README sincronizados. Estos checks no verifican la semántica de los tres hallazgos.
- El callback de host que devuelve true puede producir verified=true con ID/huella null. Es una excepción documentada para hosts confiables, no un bypass atribuible al modelo; no se contabiliza como fallo adicional. Su metadata no demuestra por sí sola una decisión persistente.
- Windows/Linux y evaluación real siguen pendientes, como ya declara el proyecto. No se ejecutaron llamadas a IA/Jira ni se registraron promociones reales.

Recomendación original: resolver los hallazgos antes de ratificar 2.3. Las correcciones siguientes satisfacen ese pendiente; la activación assisted continúa fuera de alcance.

## Cierre de los hallazgos

| Hallazgo | Corrección implementada | Regresión permanente |
| --- | --- | --- |
| A23-01 | Rechazo temprano de assisted sin backend; autorización obligatoria antes de seleccionar candidato o fallback; manual solo exceptúa prepared sin salida | [ai-promotion-service.test.ts](../../test/core/runtime/ai-promotion-service.test.ts): referencia ausente/desconocida/válida/revocada sin backend, error manual, ejecución manual inesperada y fallback API autorizado |
| A23-02 | buildOpenAIHeaders compartido por transporte e identidad; defaults y sobrescritura sin duplicar headers; fingerprint_version 2 | [openai-promotion-headers.test.ts](../../test/core/runtime/openai-promotion-headers.test.ts): casing, whitespace, Content-Type, Authorization, claves directas/env, rotación, defaults y duplicados |
| A23-03 | AiPromotionChecksSchema v1, vínculos a ensayo/evidencia y contraste de todos los resultados con el resumen; exportación por CLI | [ai-promotion.test.ts](../../test/core/runtime/ai-promotion.test.ts): contradicciones, reporte ajeno/obsoleto/reutilizado, schema inválido; [CLI](../../test/core/runtime/ai-promotion-cli.test.ts) y servicio rechazan antes de registrar/invocar |

Validación del cierre: **367 tests aprobados**, 32 nuevos respecto de la auditoría; build, lint de fuentes modificadas, specs estrictas, 36 repeticiones mock y sincronización de mapas. No hubo llamadas a IA/Jira ni promociones reales. 2.3 conserva completado; **10/41** tareas y ninguna epic cerrada.

Compatibilidad: las decisiones con fingerprint_version 1 quedan inhabilitadas y conservan sus archivos; no se migran concediendo permisos por inferencia. Los reportes de checks antiguos sin contrato no autorizan, aunque sus hashes sean correctos. No se alteró lectura histórica de invocaciones ni se habilitó assisted en Planning.

La garantía de checks v1 cubre estructura, vinculación e igualdad de los resultados declarados; no reejecuta herramientas ni autentica al operador. Corpus/protocolo y evaluación real, consumidores v2 y Windows/Linux siguen pendientes.
