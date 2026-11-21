# Plan de implementación: AIC-01 / tarea 2.3

Fecha: 2026-11-19. Estado: **implementado y verificado localmente**. [Operación y contratos entregados](AI-PROMOTIONS.md).
Tarea madre: [2.3 en tasks.md](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md). Requisitos principales: AIC-F02, F04, F05, F15 y F16. Este desglose organiza la tarea existente; no crea epics ni aumenta las 41 tareas del backlog.

## 1. Resultado esperado

Completar la infraestructura para registrar una decisión de promoción revisada, conservar su evidencia y verificar su vigencia e identidad desde `AgentAiService`. La verificación debe rechazar decisiones ausentes, revocadas, vencidas, inconsistentes o sustentadas únicamente en mocks.

Esta entrega **no habilita assisted en Planning**. Se conserva `allowed_modes: ['deterministic', 'shadow']`, la salida canónica legacy y el bloqueo `mode_not_ready`. Tampoco ejecuta evaluaciones reales ni promueve agentes automáticamente. Una decisión válida es necesaria, pero no suficiente: habilitar consumo de planes IA exige los consumidores compatibles y la decisión de activación de 3.8.

## 2. Punto de partida al preparar el plan (histórico)

| Ya implementado | Falta para cerrar 2.3 |
| --- | --- |
| Callback `verifyPromotion(identity)` inyectable y denegación por defecto | Implementación persistente y construcción explícita desde el host |
| Identidad de agente/backend/modelo/prompt/schema/política | Vincular input schema, corpus, protocolo, evaluación y vigencia; normalizar fingerprints |
| Gate previo a invocación API assisted | Consultar registro, revocación y evidencia; revalidar antes de seleccionar salida assisted |
| Deadline que incluye verificación de promoción | Mantener lecturas/verificación dentro del mismo plazo y cubrir cancelación |
| Preflight de rol, modo, transporte, contexto y costo; postflight de schema/evidencia | Integrar la nueva decisión sin duplicar ni debilitar esos controles |
| Pedido manual sanitizado y sin importación automática | Preservar prepared sin atribuir ejecución ni aprobación |
| Runtime local y artifacts verificables | Almacén específico de decisiones/evidencias de promoción |
| 285 tests locales como última referencia | Nuevas regresiones de persistencia, revocación, fingerprints e integración |

Fuentes inspeccionadas: [AgentAiService](../../src/core/runtime/agent-backends/AgentAiService.ts), [ai-contracts](../../src/core/runtime/agent-backends/ai-contracts.ts), [PlanningAgent](../../src/agents/planning/PlanningAgent.ts), [RuntimeStore](../../src/storage/fs/RuntimeStore.ts), [diseño D9](../../openspec/changes/add-shared-ai-agent-capabilities/design.md) y [spec de evaluación/promoción](../../openspec/changes/add-shared-ai-agent-capabilities/specs/agent-ai-evaluation-rollout/spec.md).

## 3. Decisiones técnicas del plan

Estas decisiones guiaron la implementación. La sección de cierre registra las superficies efectivamente modificadas y los ajustes respecto del plan.

### Alcance y autoridad

- Registro por workspace, independiente de tickets y ciclos: aprobar un modelo/contrato no equivale a aprobar un ticket o un archive. No reutilizar `ApprovalManager` ni una aprobación de cierre como promoción IA.
- El host elige el identificador de decisión mediante configuración explícita. El candidato, el prompt y los artifacts del modelo no pueden elegir ni crear su propia autorización.
- Crear/importar una decisión revisada no cambia `mode`, `allowed_modes` ni el backend. La activación de Planning continúa pendiente de 3.8.
- El registro local confía en el operador y los permisos del sistema operativo. Registrar un nombre de revisor y hashes aporta trazabilidad/integridad, no autenticación criptográfica ni protección contra un usuario con escritura completa del workspace. Antes de habilitar runners con edición directa, AIC-08 debe impedir que escriban este registro; no extender a esos runners la garantía del piloto API read-only.

### Contratos propuestos

| Contrato | Datos y reglas |
| --- | --- |
| `AiPromotionIdentity` normalizada | Agente, nombre de backend, fingerprint de transporte/endpoint/modelo, modelo efectivo, versiones de prompt/input schema/output schema, fingerprint de política y versión del algoritmo de fingerprint |
| `AiPromotionDecision` v1 | ID seguro, identidad, workspace de alcance, revisor/motivo, fecha de revisión, `valid_from`, `expires_at`, referencias y hashes de corpus/protocolo/evaluación; solo decisiones revisadas elegibles |
| `AiPromotionRevocation` v1 | ID de decisión, fecha, actor y motivo; conserva la decisión original |
| `AiPromotionVerification` | `allowed`, código estable, ID de decisión y huella de evidencia verificada cuando corresponda; sin mensajes crudos de excepciones |
| Referencias de evidencia | Paths relativos contenidos, SHA-256 y tamaño acotado; documento original y versión explícita |

La evaluación referenciada debe identificar el origen real/mock, versiones, protocolo/corpus, repeticiones, resultados de invariantes, cobertura crítica, rúbrica revisada de baseline y candidato, latencia y política de costo. Debe acreditar mejora agregada frente al baseline sin regresiones críticas, además de los umbrales previamente fijados. No aceptar un único booleano `passed` como evidencia suficiente. El verificador comprueba consistencia, resultados y límites declarados; la valoración humana y procedencia real siguen siendo responsabilidad del proceso de revisión.

La preparación técnica puede usar fixtures sintéticas en workspaces temporales de tests. Esos tests no crean autorizaciones productivas ni demuestran mejora de un modelo real. El reporte actual del harness marcado como mock debe ser rechazado por el flujo normal de registro de una promoción.

### Fingerprints sin dependencias circulares

Antes de esta entrega `policy_fingerprint` usaba `JSON.stringify(config)` y contenía `mode`. Ahora usa serialización canónica con claves ordenadas y defaults efectivos, versionada explícitamente.

- Incluir límites de tiempo/intentos/contexto, `on_error`, política de costo y pricing aplicables.
- Excluir el identificador de la propia decisión y el modo de operación del fingerprint de política: el destino de la autorización se declara separadamente como assisted. Así, pasar de shadow a assisted no genera una identidad circular o imposible de aprobar.
- Normalizar backend/modelo con los mismos defaults que usa la invocación; excluir claves y headers secretos del registro. Una identidad explícita de cuenta/tenant, si existe y afecta el destino evaluado, debe formar parte de los datos no secretos de alcance.
- Versionar el fingerprint. Una decisión de versión desconocida o identidad incompatible se rechaza; no se migra concediendo permisos por inferencia.
- Cualquier cambio significativo de modelo, endpoint, prompt, schemas o política exige nueva evaluación/decisión. Rotar una credencial no debe persistirla ni convertirla en contenido de diagnóstico.

### Persistencia, vigencia y revocación

Ubicación propuesta: `.openspec/runtime/ai-governance/`, con `decisions/<id>.json`, `revocations/<id>.json` y evidencia explícitamente referenciada. Incorporar resolución de paths en `RuntimeStore`; la lógica específica corresponde a un `AiPromotionStore` separado.

- Decisiones y revocaciones inmutables; publicación atómica sin reemplazar IDs existentes. Elegir y comprobar el mecanismo portable durante la implementación. Un archivo parcial/corrupto o una publicación concurrente fallida no autoriza.
- Evitar un índice mutable de “última aprobación”: el host referencia un ID concreto. Duplicados idénticos pueden ser idempotentes; mismo ID con contenido distinto se rechaza.
- Comprobar contención, tipo de archivo, symlinks, tamaños y schema tanto al registrar como al leer. Hashes se calculan sobre los bytes de evidencia, no sobre un texto redactado diferente.
- Evidencia de promoción debe estar saneada antes de congelar hashes; rechazar contenido sensible en campos persistibles en lugar de alterar silenciosamente una evidencia ya vinculada por hash.
- Comprobar orden temporal: protocolo/umbrales fijados antes de evaluación, evaluación terminada antes de revisión, ventana de vigencia válida. Reloj inyectable para tests; no completar fechas por inferencia.
- Verificar antes de invocar y nuevamente antes de seleccionar salida assisted. Si cambia o se revoca la decisión durante la llamada, descartar candidato y no continuar por fallback. La llamada ya realizada puede haber consumido costo; no se deshace.
- La garantía es comprobación antes de invocar y antes de seleccionar salida, no cancelación instantánea ante cualquier escritura concurrente ni una transacción con el proveedor externo. La revalidación también respeta el deadline común.

## 4. Entregas de implementación

Los identificadores P23-* son unidades de trabajo internas de 2.3, no nuevas checkboxes del backlog. Las seis unidades están implementadas; el cierre registra la evidencia local.

| Orden | Unidad | Trabajo concreto | Criterio de aceptación |
| --- | --- | --- | --- |
| 1 | **P23-1 — Contratos e identidad** | Precisar deltas F02/F05/F15 y diseño; schemas de decisión, revocación y evidencia; fingerprint canónico versionado; fijar códigos de rechazo | Contratos rechazan campos/fechas inconsistentes; orden de claves no cambia identidad; cambiar política efectiva sí |
| 2 | **P23-2 — Almacén local** | Implementar `AiPromotionStore`, layout y escritura/lectura contenida, atómica e inmutable; clock/FS inyectables donde aporten pruebas | Round-trip correcto; duplicado/conflicto, symlink, traversal, corrupción y concurrencia no conceden permisos |
| 3 | **P23-3 — Verificador de elegibilidad** | Validar scope/identidad/vigencia/revocación, hashes y versiones de evidencias, protocolo anterior y criterios de evaluación | Devuelve resultado estructurado; mocks, umbrales faltantes, regresión crítica y evidencias incompatibles deniegan |
| 4 | **P23-4 — Integración en servicio y host** | Resolver referencia desde configuración confiable; conectar verificador real al callback; revalidación posterior y diagnóstico sanitizado dentro del deadline | Configurar assisted no omite controles; permiso revocado durante llamada impide seleccionar salida; Planning sigue mode_not_ready |
| 5 | **P23-5 — Operación explícita** | Interfaz CLI mínima para registrar una decisión ya revisada, consultar/verificar y revocar; ayudar al operador sin habilitar modos | Acciones trazables y errores explicables; ninguna importación activa assisted ni cambia configuración automáticamente |
| 6 | **P23-6 — Regresión y cierre documental** | Ejecutar suites, harness, build/lint/specs; actualizar README, entrega, contratos y mapas afectados | Evidencia local registrada; 2.3 solo se marca completa si todos sus criterios pasan; 2.7 y 3.8 conservan estado independiente |

Orden de dependencia: P23-1 → P23-2 → P23-3 → P23-4 → P23-5 → P23-6. Los casos de prueba se implementan junto a cada unidad, no todos al final. No se asignan horas sin contrastar el trabajo restante durante la implementación.

## 5. Archivos y superficies previstos

| Superficie | Cambio previsto |
| --- | --- |
| `src/core/runtime/agent-backends/ai-promotion-contracts.ts` — nuevo | Schemas versionados, evaluación/protocolo mínimos y resultados de verificación |
| `src/core/runtime/agent-backends/AiPromotionIdentity.ts` — nuevo | Normalización/fingerprints compartidos por registro y verificación |
| `src/core/runtime/agent-backends/AiPromotionStore.ts` — nuevo | Persistencia y referencias contenidas |
| `src/core/runtime/agent-backends/AiPromotionVerifier.ts` — nuevo | Reglas de elegibilidad y vigencia, con reloj inyectable |
| `ai-contracts.ts`, `config.ts`, `AgentAiService.ts` | Identidad ampliada, referencia de promoción y conexión del gate; preservar lectura de runs históricos |
| `RuntimeStore.ts` | Helpers de ubicación del registro sin introducir decisiones IA en approvals de ticket |
| `PlanningAgent.ts` y construcción desde `AgentOrchestrator` | Inyectar el servicio/verificador con workspace confiable; mantener explícitamente D/S como únicos modos admitidos |
| `src/cli/index.ts` y módulo de comandos dedicado | Comandos propuestos bajo `osj agent promotion`: register, show, verify, revoke; nombres definitivos se validan con el árbol CLI existente |
| `test/core/runtime/ai-promotion-*.test.ts`, tests de servicio/configuración/CLI | Persistencia, validación, integración y pruebas sin red |
| Spec/diseño AIC, `tasks.md`, README y docs runtime | Contratos propuestos antes del código, implementación/evidencia después de verificar |

La tabla conserva las superficies previstas. El cierre siguiente detalla los ajustes: el verificador se construye en el propio servicio y no fue necesario modificar PlanningAgent ni AgentOrchestrator.

## 6. Matriz mínima de pruebas

| Grupo | Casos obligatorios |
| --- | --- |
| Autoridad | Sin referencia, referencia desconocida, configuración assisted sin aprobación, intento de usar aprobación de archive como promoción |
| Identidad | Otro agente/workspace/backend; modelo, endpoint, prompt, input/output schema o política distintos; defaults equivalentes y orden de claves |
| Evidencia | Corpus/protocolo/evaluación ausentes o hash distinto; versiones no soportadas; reporte mock; fallos ocultos; resultados sin rúbrica revisada |
| Protocolo | Umbrales o política de costo ausentes; definidos después de evaluar; latencia excedida, regresión crítica, invariantes fallidos |
| Vigencia | Aún no válida, vencida, revocada, fechas imposibles; cambio/revocación durante invocación y antes de selección |
| Filesystem | Paths con espacios, traversal, symlinks fuera del alcance, archivo parcial/corrupto, límites de tamaño, duplicados y escrituras concurrentes |
| Servicio | Timeout/cancelación durante lectura/verificación; verificador falla o no responde; no invocar tras rechazo; no consumir respuesta si se revoca |
| Compatibilidad | Legacy, deterministic, shadow y manual conservados; v1 histórico legible; ningún permiso nuevo habilita Planning assisted |
| Operación | register/show/verify/revoke sobre fixtures temporales; motivo/actor requeridos; sin cambio automático de modo; no filtrar secretos |
| Regresión de dominio | Marcador de plan, aprobación humana, identidad de run y archive siguen protegiendo contra planes/decisiones anteriores |

La suite no llama a Jira ni a modelos. Las verificaciones multiplataforma se preparan aquí, pero ejecutarlas y acreditar Windows/Linux pertenece a 2.7; una ejecución local no cierra ese pendiente.

## 7. Criterio de terminado de 2.3

La tarea se cierra cuando:

1. Existen contratos y almacenamiento persistente con decisiones/evidencias/revocaciones verificables dentro del alcance local declarado.
2. El host conecta el verificador real; no se limita a una clase aislada ni a un callback `() => true` de tests.
3. Preflight deniega cuando falta autorización válida y postflight impide consumir una salida cuya autorización fue invalidada durante la invocación.
4. Se mantienen permisos, budgets, schema/evidencia, manual preparado, redacción y todos los gates previos; assisted en Planning sigue bloqueado.
5. Hay operación local explícita, instrucciones y regresiones para crear/inspeccionar/revocar decisiones sin activar agentes.
6. Pasan build, lint relevante, suites afectadas, harness offline, validación estricta de specs y sincronización de diagramas.
7. La documentación diferencia infraestructura terminada, promoción real pendiente y portabilidad aún no acreditada.

Solo entonces se actualiza la checkbox 2.3 y el total pasaría de 9 a 10 tareas completas, si no hay otros cambios. Ninguna epic ni decisión real se cierra automáticamente por esto.

## 8. Dependencias y siguiente paso

Se puede implementar toda esta infraestructura con pruebas sintéticas sin elegir todavía modelo ni contratar un proveedor. Los campos pendientes de [protocol.json](../../test/fixtures/agent-ai/planning/protocol.json) siguen sin completarse por inferencia.

Para una promoción real hacen falta 1.1/1.4 (corpus, revisor, protocolo y límites), 3.3/3.4 (evaluación real revisada), 3.5–3.7 (consumidores compatibles) y 3.8 (activación revisada). Una evaluación favorable no obliga a activar; si no cumple, Planning permanece en shadow.

**Siguiente bloque técnico:** completar evidencia multiplataforma en 2.7. La preparación del piloto real requiere las decisiones de 1.1/1.4 antes de ejecutar 3.3/3.4. Los cambios existentes de demos manuales quedan fuera de esta tarea.

## 9. Cierre de implementación — 2026-11-19

P23-1 a P23-6 implementados. Schemas, identidad, almacén, verificador, integración, CLI, specs y mapas actualizados. 367 tests locales aprobados (82 regresiones nuevas), build, lint relevante, harness de 36 repeticiones mock, validación estricta y check de diagramas. Tarea 2.3 completa: **10/41**, ninguna epic cerrada.

Ajustes respecto del plan:

- El servicio crea el verificador persistente por defecto desde el workspace de la solicitud validada; no hizo falta cambiar constructores de Planning/Orchestrator. La configuración reutiliza el schema común, sin modificar config.ts.
- La auditoría ajustó headers al algoritmo de fingerprint 2: transporte e identidad comparten defaults y precedencia. Cambios de headers efectivos o presencia de autenticación invalidan la identidad; rotar una API key presente no. Los valores crudos de credenciales no se persisten y las decisiones de algoritmo 1 no se migran automáticamente.
- La publicación usa hard link atómico y falla si el filesystem no lo soporta; la portabilidad completa permanece en 2.7.
- La evaluación exige no regresión en cada dimensión, además de mejora media e invariantes. El límite monetario evalúa costo acumulado declarado; el servicio conserva su bloqueo para costo futuro no garantizable.
- CLI incluye schema/identity/evidence además de register/show/verify/revoke. La importación estática preexistente de Inquirer en la CLI pasó a dinámica para cumplir lint.
- Los tests usan decisiones sintéticas temporales y corroboran que Planning sigue rechazando assisted con una decisión válida. No se crearon promociones productivas ni se llamó a IA/Jira.

[Guía operativa](AI-PROMOTIONS.md), [verificador](../../src/core/runtime/agent-backends/AiPromotionVerifier.ts), [tests de servicio](../../test/core/runtime/ai-promotion-service.test.ts).

## 10. Correcciones de auditoría verificadas

A23-01: assisted sin backend rechaza sin baseline/fallback; preparación manual fallida tampoco autoriza salida. A23-02: normalización HTTP compartida y fingerprint 2. A23-03: checks v1 ligado al ensayo y contrastado con su resumen. Se agregaron 32 regresiones a las 335 de la entrega inicial: **367 aprobadas**. [Auditoría y evidencia de cierre](AIC-01-TASK-2.3-AUDIT.md). Se conserva 10/41 y Planning D/S.
