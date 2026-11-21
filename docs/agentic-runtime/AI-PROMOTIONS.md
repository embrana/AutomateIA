# Registro local de promociones IA

Implementado el 2026-11-19 para AIC-01/2.3. El servicio verifica decisiones revisadas, persistencia, evidencia, vigencia y revocación. **Planning continúa limitado a deterministic/shadow**, incluso con una decisión válida. No hay promociones reales registradas por esta entrega, ni evaluaciones reales ejecutadas.

## Alcance y autoridad

El operador local registra una decisión por workspace, independiente de tickets, runs y aprobaciones de archive. La configuración confiable puede referenciar `agents.execution.planning.promotion_id`; ese ID no cambia el modo ni `allowed_modes`. Ningún candidato puede autorizarse a sí mismo. La implementación inicial admite identidades de `planning_agent` y transporte `openai_compatible`; ampliar otros roles requiere sus contratos y evaluación.

El registro confía en el operador y los permisos del sistema operativo. Nombre del revisor, fechas y hashes aportan trazabilidad e integridad; no autentican al revisor ni demuestran que el proveedor produjo el candidato. Un operador con escritura completa puede alterar los archivos. Los runners con edición directa requieren aislamiento adicional en AIC-08 antes de usar esta garantía. La revisión humana debe comprobar procedencia, rúbrica y evidencia original; `evaluation_kind: real_model` es una declaración comprobable mediante esa revisión, no una prueba criptográfica.

## Contratos y archivos

| Componente | Responsabilidad |
| --- | --- |
| [ai-promotion-contracts.ts](../../src/core/runtime/agent-backends/ai-promotion-contracts.ts) | Schemas v1 de decisión, revocación, corpus, protocolo y evaluación; resultado de verificación |
| [AiPromotionIdentity.ts](../../src/core/runtime/agent-backends/AiPromotionIdentity.ts) | Identidad canónica con defaults efectivos y fingerprints SHA-256 |
| [AiPromotionStore.ts](../../src/core/runtime/agent-backends/AiPromotionStore.ts) | Lectura contenida, evidencia JSON acotada y publicación inmutable |
| [AiPromotionVerifier.ts](../../src/core/runtime/agent-backends/AiPromotionVerifier.ts) | Consistencia, elegibilidad, vigencia, rúbrica, costo y revocación |
| [AgentAiService.ts](../../src/core/runtime/agent-backends/AgentAiService.ts) | Verificador persistente por defecto, controles antes/después de la llamada y metadata |
| [agent-promotion.ts](../../src/commands/agent-promotion.ts) | Operación local explícita sin activar modos |

Decisiones: `.openspec/runtime/ai-governance/decisions/<id>.json`. Revocaciones: `.openspec/runtime/ai-governance/revocations/<id>.json`. La evidencia puede estar en otros paths relativos dentro del workspace; se conserva por referencia, sin copiarla automáticamente al registro. Cada referencia contiene `path`, `sha256` y `size_bytes`, con un máximo de 4 MiB por archivo JSON. Cambiar sus bytes, incluso whitespace, invalida el hash.

La publicación usa un temporal exclusivo, fsync y hard link atómico sin reemplazo. El mismo ID con contenido idéntico es idempotente; contenido diferente se rechaza. Si el filesystem no admite hard links, falla sin recurrir a una escritura que sobrescriba. La revocación conserva la decisión original; cualquier marcador de revocación existente bloquea, incluso si es ilegible. Una segunda revocación con otra fecha es un conflicto: consultar primero `show`. No se borra ni reactiva una decisión revocada; una evaluación/revisión nueva usa otro ID.

La contención comprueba paths resueltos y symlinks. No constituye protección contra un actor local que modifica concurrentemente el filesystem con permisos completos. La portabilidad de publicación y rutas queda pendiente de la matriz Windows/Linux de 2.7.

## Identidad y evaluación

La identidad vincula workspace, agente, nombre de backend, endpoint efectivo, modelo, timeout del transporte, configuración de headers, prompt, schemas de entrada/salida y política de ejecución. `fingerprint_version` es `2`. La serialización ordena claves y aplica defaults; la política excluye `mode` y `promotion_id` para evitar dependencias circulares. El destino autorizado se expresa como `target_mode: assisted`.

La función compartida `buildOpenAIHeaders` aplica defaults, headers configurados y API key con precedencia insensible a mayúsculas. La huella usa esos headers efectivos normalizados, incluye la presencia de autenticación y sustituye el valor de API key por un marcador: rotar una clave presente no cambia la identidad; agregar/quitar esa autenticación sí. Cambiar un header efectivo modifica su hash. Un Authorization configurado que queda sustituido por API key no cambia la solicitud ni su huella. Se rechazan URLs con credenciales, query o fragment y headers ambiguos por mayúsculas. No se guardan valores crudos de headers en decisiones. La evidencia debe estar saneada antes de calcular hashes: se rechazan claves sensibles y credenciales conocidas, sin redactar silenciosamente los bytes evaluados.

El verificador exige:

1. Decisión vigente y no revocada, identidad exacta y workspace real coincidente.
2. Corpus con 12 IDs distintos: 8 de calibración y 4 reservados, cada uno con su fuente referenciada.
3. Protocolo aprobado y fechado antes de comenzar la evaluación; identidad, corpus y política coincidentes, ganancia mínima positiva y límite de latencia explícitos.
4. Evaluación declarada real, terminada antes de revisión, con 36 pares únicos fixture/repetición: tres por fixture. Los mocks se rechazan.
5. Por ensayo: estado aprobado, invariantes válidos, cero acciones prohibidas/referencias inválidas aceptadas, sin regresión crítica y latencia dentro del límite. Se verifican hashes de baseline, candidato y checks. Cada reporte checks v1 debe coincidir en evaluación, fixture/repetición, identidad, hashes de corpus/protocolo y referencias de fuente/baseline/candidato. Sus campos status, invariants_passed, critical_regression, prohibited_actions e invalid_references_accepted deben coincidir con el resumen aprobado.
6. Puntajes humanos 0/1/2 en cobertura, especificidad, secuencia, trazabilidad y factibilidad, con justificación. No admite disminución en ninguna dimensión de ningún ensayo. Ganancia media mínima: `(suma candidato − suma baseline) / (36 × 5)`.
7. Política de costo explícita. Un tope requiere costos measured/estimated del modelo y moneda evaluados, cuya suma de 36 ensayos no exceda el monto. `allow_unmeasured` admite costo unavailable por decisión explícita; nunca equivale a cero.

El tope del reporte comprueba gasto observado de la evaluación. No garantiza gasto futuro: el preflight existente sigue bloqueando una invocación con tope monetario estricto si no puede garantizarlo antes de llamar. Las reglas de coherencia y cronología se validan en runtime además del JSON Schema exportado.

## Compatibilidad tras la auditoría

El algoritmo de huella cambió de 1 a 2 para representar headers efectivos. Las decisiones anteriores quedan inhabilitadas, sus archivos se conservan y no se reescriben con permisos inferidos; requieren evidencia y revisión compatibles con la versión vigente. El schema de decisión permanece v1; no confundirlo con fingerprint_version. Checks sin el nuevo contrato v1 se rechazan aunque tengan hashes correctos. Los registros históricos de invocaciones siguen legibles.

El reporte de checks valida estructura, vinculación y coherencia de resultados declarados; no reejecuta herramientas ni prueba criptográficamente su procedencia. La validación semántica automática se aplica al reporte de checks; los documentos fuente y salidas de evaluación siguen ligados por hashes y sujetos a revisión del operador.

## Operación

Desde la raíz del workspace, con el backend y política del piloto configurados, consultar contratos e identidad sin llamar a IA ni a Jira:

```bash
osj agent promotion schema decision
osj agent promotion schema corpus
osj agent promotion schema protocol
osj agent promotion schema evaluation
osj agent promotion schema checks
osj agent promotion identity --prompt-version VERSION_EVALUADA --input-schema-version VERSION_EVALUADA --output-schema-version VERSION_EVALUADA
```

Las versiones deben ser las efectivamente evaluadas; los placeholders anteriores no son versiones aprobadas. Preparar corpus y fuentes saneadas; obtener referencias con `evidence`; congelar identidad, protocolo y umbrales antes de evaluar. El protocolo incorpora el hash del corpus. Luego ejecutar la evaluación real y revisar su evidencia; producir un reporte checks v1 por ensayo con los campos del schema exportado, ligado a su evaluación/fixture/repetición y referencias de entrada/salida. El reporte de evaluación incorpora los hashes de corpus/protocolo y las referencias de esos checks. Finalmente preparar una decisión con esos tres descriptores, workspace real, revisor, motivo y vigencia. El comando no fabrica puntajes ni convierte el reporte mock del harness en evaluación real.

```bash
osj agent promotion evidence evaluaciones/piloto/corpus.json
osj agent promotion evidence evaluaciones/piloto/protocol.json
osj agent promotion evidence evaluaciones/piloto/evaluation.json
osj agent promotion register evaluaciones/piloto/decision.json
osj agent promotion show ID_DECISION
osj agent promotion verify ID_DECISION --prompt-version VERSION_EVALUADA --input-schema-version VERSION_EVALUADA --output-schema-version VERSION_EVALUADA
osj agent promotion revoke ID_DECISION --actor NOMBRE_OPERADOR --reason "Motivo de revocación"
```

`register` valida la decisión y su evidencia; no exige que sea la configuración actualmente activa y no modifica configuración. `verify` sí compara con la configuración actual y las versiones suministradas. La respuesta distingue `allowed` de `planning_assisted_ready: false`. Los rechazos devuelven código estable y salida 1; no incluyen excepciones crudas. No se requiere sesión Jira activa. Registrar no significa activar: Planning seguirá devolviendo `mode_not_ready` hasta completar consumidores y activación revisada en 3.8.

## Integración y revocación durante una llamada

```mermaid
flowchart TD
  A["Solicitud assisted API"] --> R{"Rol y modo habilitados"}
  R -->|"No: Planning actual"| X["Rechazo sin salida"]
  R -->|"Sí"| B{"Backend disponible"}
  B -->|"No"| X
  B -->|"Sí"| P{"Decisión y evidencia válidas"}
  P -->|"No"| X
  P -->|"Sí"| D["Preflight de dominio y baseline"]
  D --> V{"Revalidación previa"}
  V -->|"No"| X
  V -->|"Sí"| I["Invocar backend y validar resultado"]
  I --> Q{"Revalidación posterior"}
  Q -->|"Revocada, cambiada o vencida"| X
  Q -->|"Válida"| S["Seleccionar salida según gates"]
```

El servicio usa el workspace de la solicitud validada y el ID explícito de configuración. Sin backend API no puede comprobar identidad/promoción: assisted rechaza antes del baseline, incluso con fallback configurado. Manual conserva exclusivamente la excepción prepared sin salida; un fallo manual no permite fallback sin autorización. Verifica en preflight, inmediatamente antes de invocar y antes de seleccionar candidato o fallback. Fija la configuración del backend usada para esa llamada y compara la huella de la decisión entre verificaciones. Revocar o modificar evidencia durante la llamada descarta la salida y bloquea también fallback. No deshace el costo ya incurrido ni garantiza cancelación instantánea por escrituras externas.

Las consultas están dentro del deadline/cancelación común; no hay caché de autorizaciones entre llamadas. Metadata v2 incorpora opcionalmente `promotion` con ID, huella y `verified`; una verificación fallida no admite fuente seleccionada. Los registros históricos sin este campo siguen legibles. El callback inyectable se conserva para hosts confiables/pruebas; el flujo normal usa el verificador persistente.

## Evidencia y próximos pasos

367 tests locales aprobados, incluyendo 82 regresiones nuevas de almacén, identidad, costos, CLI, revocación/cambio durante llamada, deadline y bloqueo de Planning con decisión válida. Las autorizaciones sintéticas solo existen en directorios temporales de tests; no prueban calidad ni procedencia de un modelo. Build, lint relevante, specs estrictas, harness offline de 36 repeticiones y coherencia de mapas se verifican junto con esta entrega.

Los hallazgos A23-01/A23-02/A23-03 quedan corregidos y 2.3 conserva su cierre; el backlog sigue en 10/41. Siguen pendientes 2.7 (ejecución multiplataforma), 1.1/1.4 (corpus, responsable, modelo y umbrales reales), 3.3/3.4 (evaluación revisada) y 3.5–3.8 (consumidores y activación). [Plan de implementación y cierre](AIC-01-TASK-2.3-IMPLEMENTATION-PLAN.md).
