## Context

Estado inspeccionado el 2026-11-13 en la rama codex/manual-jira-opsx-workflow-test. Este documento describe arquitectura PROPUESTA, no funcionalidad entregada.

Avance del 2026-11-16: se implementaron el servicio, el harness offline y Planning shadow con el orquestador. Las correcciones de auditoría añaden justificaciones obligatorias (contrato/prompt v2.1), presupuesto de contexto consistente, redacción integral de diagnósticos, pedido manual exportable y cierre/aprobaciones ligados al run de Planning. El plan operativo conserva v1; evaluación real, promoción y consumidores v2 siguen pendientes. El alcance comprobado está en [la entrega actual](../../../docs/agentic-runtime/AI-PILOT-IMPLEMENTATION.md).

El runtime actual es un workflow multiagente con orquestación central, secuencia predefinida, ciclos de corrección, estado persistido y aprobaciones humanas. AgentOrchestrator coordina Context → ProjectEvidence → RootSpecAuthor → RootSpecCritic → Spec → Planning → Implementation → Critic → Validation → Delivery.

AgentBackendRegistry ya resuelve API compatible con OpenAI, Anthropic, Gemini, command y manual. Solo RootSpecAuthor, RootSpecCritic, Implementation y Critic invocan el registro. Los dos Root Spec deshabilitan fallback al backend predeterminado; Implementation y Critic lo permiten. Mantener esta diferencia durante la migración.

Planning genera tres pasos genéricos, clasifica riesgo con palabras clave y prioriza archivos por rutas. Context usa parseo SDD o heurísticas. ProjectEvidence recupera candidatos y referencias. Spec crea artifacts. ValidationRunner valida delta specs de OpenSpec: NO representa ejecución completa de tests de producto. Delivery produce resúmenes y decisiones; worklog_allowed requiere auditoría porque actualmente se fija en true.

Fuentes: src/agents/base/Agent.ts; src/core/runtime/agent-backends/{BackendRegistry,types,routes}.ts; src/core/runtime/validation/ValidationRunner.ts; src/agents/planning/PlanningAgent.ts.

## Goals / Non-Goals

Objetivo: todos los agentes pueden configurar una capa de IA con contratos evaluables, manteniendo las rutas existentes y la autoridad del runtime.

Fuera de alcance: reescritura del orquestador, swarm autónomo, creación dinámica de agentes, entrenamiento de modelos, publicación remota, acceso directo a una GUI desktop, elección obligatoria de proveedor, RAG vectorial obligatorio o ejecución automática de todos los modelos en cada etapa.

## Decisions

### D1. Mantener orquestación central y almacenamiento actual

Ampliar el runtime existente. Un grafo declarativo, event bus o motor durable solo se justificará con necesidades verificadas de concurrencia, ejecución distribuida o recuperación prolongada. No incorporar ahora esa complejidad.

### D2. Servicio común sobre adaptadores existentes

Nombre propuesto: AgentAiService, ubicado en src/core/runtime/agent-backends/. Reutiliza AgentBackendRegistry y los transportes existentes; no añade un segundo registro.

Responsabilidades: resolver configuración, comprobar capacidades, preparar contexto delimitado, invocar, validar schema y semántica, clasificar resultado y registrar metadatos sanitizados. Los agentes conservan prompts y contratos de dominio; el orquestador conserva transiciones y aprobaciones. Inyectar el servicio para permitir pruebas sin red.

Secuencia:
1. Construir entrada delimitada sin efectos de dominio.
2. Resolver modo, ruta, permisos y presupuesto; ejecutar preflight y luego validar baseline cuando corresponda.
3. Preparar prompt con versión y referencias verificadas.
4. Invocar con timeout y cancelación propagada.
5. Validar schema y comprobaciones semánticas.
6. Persistir resultado diagnóstico y seleccionar salida efectiva según modo.
7. Entregar resultado al orquestador, que aplica las políticas de continuación.

### D3. Comportamiento separado de transporte

La ausencia de agents.execution.<route> conserva la ruta legacy completa; no equivale a deterministic. Para Planning y los cinco agentes restantes de la expansión, esa ruta legacy es determinista. Para los cuatro conectados originalmente puede invocar IA y aplicar sus fallbacks actuales. El contrato endurecido rige únicamente al optar por la nueva ruta; no promete conservar aprobaciones legacy ante errores.

La migración preserva configuración de transporte y lectura de artifacts históricos, pero introduce cambios de error explícitos al activar la nueva ruta. Documentar esa activación y permitir volver a legacy conservando evidencias; no presentar rollback a legacy como una garantía equivalente de seguridad.

Un baseline es una implementación local sin invocación al modelo, identificada por versión y snapshot de entrada. Un resultado legacy que llamó a IA no se etiqueta deterministic.

Configuración bajo agents.execution.<route>: mode, on_error, timeout_ms y max_attempts. Planning ya consume esta configuración en deterministic/shadow desde el CLI existente; assisted devuelve mode_not_ready. El resto de la matriz es arquitectura objetivo. Ver el ejemplo de configuración y sus límites en AI-PILOT-IMPLEMENTATION.md.

| Modo | Llamada al backend | Salida efectiva |
| --- | --- | --- |
| deterministic | No | Baseline local registrado para ese rol |
| shadow | Sí, solo análisis | Baseline local; candidato aislado, nunca efectivo |
| assisted | Sí | Candidato validado, sujeto a política |

on_error admite deterministic_fallback o escalate. Fallback exige baseline válido y elegibilidad explícita por rol. Manual produce prepared; no existe outcome candidate_unavailable. En assisted no hay salida efectiva hasta resolver la intervención; el piloto no incluye importación de respuestas manuales. El operador puede resolver la configuración y relanzar con un backend ejecutable, conservando el run prepared previo.

Planning manual exporta ai-manual-request.json, separado de los metadatos: copia sanitizada de system_prompt/task_prompt con contexto, schema y versiones. automatic_import=false hace explícito que trasladarlo a una IA de escritorio no reanuda el workflow ni importa su respuesta. La redacción por valores conocidos alcanza también criterios, manifests y este pedido; no se persisten payloads crudos del proveedor.

Sin nueva configuración se conserva legacy, incluido el enrutamiento de los cuatro actuales. Los seis nuevos no activan IA por defecto. Configuraciones inválidas fallan antes de llamar o editar.

Matriz objetivo (solo Planning D/S está disponible en la nueva ruta). D=deterministic, S=shadow, A=assisted. S exige candidato sin herramientas de escritura; el baseline se calcula sobre la misma entrada antes de efectos. En Spec se persiste únicamente la salida seleccionada una vez. Validation/Delivery conservan resultados de dominio aunque el diagnóstico/borrador no esté disponible.

| Agente | Baseline local sin IA | Modos nuevos | Fallback en assisted / autoridad |
| --- | --- | --- | --- |
| Context | Parseo SDD/heurísticas | D/S/A | Permitido, con inferencias señaladas |
| ProjectEvidence | Recuperación/ranking actuales | D/S/A | Permitido, cobertura delimitada |
| RootSpecAuthor | buildFallbackSpec | D/S/A | Permitido como borrador; revisión sigue obligatoria |
| RootSpecCritic | Hallazgos deterministas | D/S/A | No: fallo de IA no autoriza aceptación |
| Spec | Transformación local a propuesta de artifacts | D/S/A | Permitido; persistencia única por runtime |
| Planning | Plan heurístico actual | D/S/A | Permitido; riesgo evaluado por política |
| Implementation | Inspección del diff existente; no genera código | D/A | No: fallo exige reconciliar efectos/escalar |
| Critic | Hallazgos deterministas | D/S/A | No: fallo de IA no autoriza aprobación |
| Validation | Checks y clasificación actuales | D/S/A | Diagnóstico opcional; no cambia resultado determinista |
| Delivery | Resumen local y decisiones actuales | D/S/A | Borrador opcional; no habilita efectos externos |

Implementation no admite S en esta iniciativa: comparar ediciones exige un diseño separado de workspaces aislados. D conserva inspección del diff; no acredita código implementado por IA. Elegir D para críticos es una política determinista explícita, nunca un fallback silencioso tras fallo de IA.

Orden de evaluación: configuración → preflight → baseline válido → invocación → schema/evidencia → selección → gate de dominio/acciones.

| Modo / condición | outcome | selected_source / effective_output | Continuación |
| --- | --- | --- | --- |
| D válido | not_invoked | deterministic / baseline | Gates de dominio |
| S + respuesta válida | executed_valid | deterministic / baseline | Candidato solo diagnóstico |
| S + fallo de invocación o manual | fallo correspondiente o prepared | deterministic / baseline | Registrar candidato ausente; no promover |
| A + respuesta válida | executed_valid | ai / candidato | Postflight y gates |
| A + error, promoción vigente y fallback elegible configurado | fallo correspondiente | deterministic_fallback / baseline | Gates; visible como degradación |
| A + error sin fallback elegible | fallo correspondiente | null / null | Escalar; no consumir candidato |
| A + manual prepared | prepared | null / null | Intervención; no simular ejecución |
| Cualquier modo + configuración/capacidades/permisos inválidos en preflight | rejected | null / null | Detener antes de efectos |
| Cualquier modo + presupuesto o plazo absoluto agotado | budget_exceeded o timed_out | null / null | Escalar sin consumir baseline; abortar llamada pendiente |
| Cualquier modo + cancelación | cancelled | null / null | Detener; reconciliar efectos si existen |

Baseline inválido detiene con failed y salida null. Cancelación no permite continuar con baseline. Agotamiento del presupuesto temporal en cualquier fase usa budget_exceeded con salida null; vencer el timeout absoluto del servicio usa timed_out con salida null. El plazo abarca preflight, promoción, snapshot, baseline, invocación, validación y recuperación dentro de AgentAiService. Solo un timeout temprano del transporte, con plazo restante y baseline revalidado, puede aplicar recuperación. La preparación de Planning anterior al servicio y la persistencia posterior no están incluidas. failed no significa test fallido: el veredicto de dominio vive en su propio reporte. Para Validation/Delivery en A, on_error=deterministic_fallback permite conservar el veredicto/resumen local; no implica que la IA haya pasado.

### D4. Contratos explícitos y compatibilidad

Usar schemas runtime versionados por rol, aprovechando la infraestructura de validación existente cuando sea adecuada. JSON válido no equivale a respuesta válida.

Solicitud común implementada como AiExecutionRequestSchema v1: agent_name, run_id, ticket/session/cycle/change ids cuando existan, backend/model, prompt_version, input_schema_version, output_schema_version, execution_mode, on_error, input_refs, context_snapshot_id, constraints y budget. Se valida antes de invocar y se conserva sanitizada dentro del registro v2; callbacks, señales de cancelación y prompts quedan fuera de este descriptor serializable.

Resultado interno implementado en el servicio común:
- outcome: not_invoked, executed_valid, prepared, unavailable, timed_out, invalid_output, failed, budget_exceeded, rejected o cancelled.
- selected_source: deterministic, ai, deterministic_fallback o null cuando no hay salida seleccionada.
- candidate_output y effective_output separados y nullables; candidate_output solo contiene salida validada, no payload inválido.
- diagnostics, validated_evidence_refs, duration_ms y attempts.
- usage nullable y cost con status measured/estimated/unavailable, amount nullable, currency y provenance; una estimación registra método/margen/tarifa/fecha. null significa desconocido, nunca cero inferido.

Estos campos no reemplazan directamente AgentResultEnvelope.status ni AgentInvocationResult.status. Un adaptador de compatibilidad los mapea a los contratos existentes y evita nuevas transiciones no soportadas. No marcar validation PASSED por el solo hecho de que una invocación fue ejecutada.

Registro v2 añade request, phase y validated_evidence_refs de la salida efectiva; request=null solo representa rechazo de configuración/solicitud en preflight. La matriz se valida antes de devolver el resultado y antes de persistir. AiResult discrimina por selected_source; AiAgentResultEnvelope por status. AiAgentResult.ts adapta el piloto y valida envelopes en el orquestador. La lectura de v1 no inventa el modo ausente; las rutas legacy sin opt-in siguen usando sus envelopes existentes. Esta entrega no migra consumidores de ExecutionPlan ni habilita otros roles del servicio.

Validar tanto schema como referencias existentes, ids de criterios, alcance permitido y versiones. Campos desconocidos que puedan afectar permisos/estado se rechazan. Conservar reportes históricos legibles; migración aditiva y lectores compatibles con ausencia de nuevos campos.

Mapeo a AgentResultEnvelope: salida seleccionada válida permite SUCCEEDED salvo que las reglas de dominio exijan ESCALATED; un baseline con validación fallida puede devolver SUCCEEDED como ejecución del agente y validation_result=FAILED. Ausencia de salida por prepared/error no recuperado → ESCALATED + REQUEST_HUMAN_APPROVAL, sin publicar output de dominio. rejected → REJECTED + STOP. cancelled → SKIPPED + STOP más registro de cancelación de ejecución. El adaptador debe impedir persistencia de un output null como reporte válido; ajustar orquestador y unión discriminada de tipos, conservando lectura de formatos históricos. Las transiciones solo usan estados soportados.

### D5. Permisos y shadow realmente aislado

Un prompt read-only no constituye un sandbox. API recibe solo el paquete autorizado; command debe declarar y demostrar capacidades de ejecución restringida. Un backend que solo permite direct_edit no es elegible para shadow ni roles read-only sin aislamiento real.

La rama candidata shadow no cambia código, artifacts canónicos, gates, aprobaciones ni acciones Jira; sí escribe diagnósticos. El flujo baseline conserva los efectos autorizados normales de la etapa, aplicados una sola vez después de seleccionar salida. Evaluaciones offline usan fixtures/workspaces aislados, nunca tickets reales. Rechazar un runner sin garantías puede reducir compatibilidad al optar por los modos nuevos: es un cambio deliberado, no un comportamiento legacy preservado.

Spec: la IA entrega contenido propuesto; el runtime valida y escribe mediante lista explícita de archivos permitidos. Implementation: conservar workspace_actions y direct_edit existentes, pero comprobar controles del runner y riesgo antes de invocar; observar un diff después no revierte una acción prohibida ya ejecutada. No ampliar permisos durante esta migración.

### D6. Evidencia y contexto

En Planning, max_context_bytes rige la captura y la suma UTF-8 de los prompts finales (incluidos snapshot y schema). El límite por defecto es 65.536 y el máximo configurable 1.048.576; excederlo devuelve rejected/context_limit_exceeded antes de invocar, sin un techo fijo adicional en la preparación ni truncamiento implícito.

Contexto por rol con límites explícitos de bytes/tokens y selección reproducible. Registrar ids de fuentes, hash/revisión del contenido y motivos de truncamiento. Separar instrucciones de ticket/repositorio como datos no confiables.

Cada afirmación relevante lleva provenance: explicit, inferred, proposed o unconfirmed; referencias y preguntas. El modelo no decide que su propia confianza constituye prueba. Planning recibirá Root Spec aceptada, criterios con ids, artifacts relevantes y evidencia; modificar su contrato de entrada, hoy centrado en NormalizedContext, de forma compatible.

ProjectEvidence: búsqueda determinista seguida de análisis IA; no anunciar búsqueda exhaustiva si se truncó. Rutas y fragmentos deben verificarse contra el snapshot consultado.

#### D6.1 Evidencia existente y archivos por crear

Separar evidence_refs (fuentes existentes verificadas) de proposed_targets (archivos a crear/modificar/eliminar con operation y justificación). Un create no exige que el archivo exista; sí exige validar el ancestro existente real y todos los segmentos nuevos, contención, symlinks y permisos. Una fuente inventada sigue siendo inválida. Verificar nuevamente antes de escribir; si apareció un archivo en un destino create, bloquear o regenerar diff, nunca sobrescribir implícitamente.

#### D6.2 Contrato Planning → Implementation → Critic

Antes del piloto, un adaptador local prepara criterios con ids estables sin depender de Context asistido. Conserva ids explícitos; para texto sin id usa identificador derivado del ticket, snapshot y posición normalizada, persistido en un manifest. Duplicados o requisitos reordenados no se reasignan silenciosamente: crear revisión y mapping revisable. Registrar fuente e inferencia. Verificar que Root Spec y review aprobado correspondan al mismo hash/revisión; si faltan o difieren, bloquear assisted y reportar precondición ausente. Shadow puede evaluar fixtures aprobadas sin generar aprobaciones reales.

ExecutionPlan v2 agrega plan_id, revision, criterion_refs, evidence_refs, proposed_targets y steps con id estable, depends_on, task_refs y completion_checks. Validar ids únicos, dependencias existentes y sin ciclos. Un cambio semántico invalida los resultados asociados a pasos afectados; un cambio de versión no marca trabajo como completo.

La transición a assisted requiere actualizar TODOS los consumidores: AgentOrchestrator (entrada/persistencia/render), ImplementationAgent, CriticAgent, ValidationAgent y resúmenes de Delivery. Un reporte de avance contiene plan_id/revision, step_id, estado pending/in_progress/verified/blocked y evidence_refs. verified requiere checks asociados y evidencia comprobada; el modelo solo propone progreso. No inferir cumplimiento por nombre P1/P2/P3, existencia de diff o archivo de test. Un test agregado puede probarse como artifact existente; pasar tests requiere reporte de ejecución. En v2, tasks.md completo por sí solo no acredita progreso verified ni habilita archive: Validation debe comprobar los completion_checks obligatorios y sus evidencias. AIC-02b incluye el contrato mínimo de verificación y un adaptador de resultados de comandos existentes para esos checks, sin esperar al diagnóstico IA de AIC-06.

Lectura v1 permanece soportada; su progreso heurístico se muestra como legacy_unverified, sin convertirlo automáticamente en verified v2. AIC-02a shadow no entrega v2 al implementador; AIC-02b migra consumidores y prueba planes de 1, 3 y 8 pasos con ids arbitrarios antes de assisted.

### D7. Fronteras de dominio

- Context interpreta y conserva fuente; no inventa requisitos confirmados.
- ProjectEvidence descubre y explica evidencia.
- RootSpecAuthor redacta la definición raíz; RootSpecCritic la revisa.
- Spec deriva artifacts; no redefine silenciosamente negocio aprobado.
- Planning propone pasos, dependencias, archivos y tests vinculados a criterios.
- Implementation realiza cambios permitidos; Critic revisa sin editarlos.
- Validation usa IA para diagnóstico; resultados de ejecutores y gates siguen deterministas.
- Delivery usa IA para borradores; permisos de archive, worklogs y publicación siguen en código.

Separar diagnóstico de Validation del juicio de Critic para no duplicar revisiones generales. En la ruta nueva, fallos de revisión IA no se transforman en aprobación automática. Esto endurece el comportamiento de críticos legacy y debe aparecer en notas de migración.

#### D7.1 Origen de resultados de tests

AIC-02b introduce el contrato mínimo y un adaptador de reportes locales para evidenciar completion_checks; AIC-06 amplía su importación/agregación en Validation y añade diagnóstico IA de verificaciones ejecutadas por herramientas existentes; crear un ejecutor universal queda fuera de alcance. Contrato VerificationReport v1: run_id, workspace_snapshot_id, producer, command_or_check_id, started_at, finished_at, exit_code opcional, status passed/failed/skipped, log_refs e integridad/procedencia del reporte. Unverified es la clasificación del importador cuando no puede confiar en un reporte, no un status declarado por su productor. Declaraciones del LLM no cuentan como ejecución.

Solo adaptadores de herramientas permitidos pueden aportar reportes efectivos; un JSON arbitrario o hash sin procedencia no demuestra ejecución. Reportes ausentes, obsoletos o no verificables quedan skipped/unverified y un check obligatorio no se satisface. El runtime configura checks requeridos; no deducirlos del resumen del modelo. openspec_validate sigue siendo un check distinto de build y tests. La infraestructura se probará con fixtures, más smoke de importación de un resultado real cuando esté disponible.

### D8. Fallos, reintentos y presupuesto

Aplicar deadline por invocación y presupuesto restante del ciclo. max_attempts es explícito y persistido; por defecto una invocación en el primer piloto, sin reintentos silenciosos. Reintentos futuros solo para fallos transitorios identificados y sin repetir efectos desconocidos.

Si command expiró tras posibles ediciones, inspeccionar estado y escalar/reconciliar; no reejecutar ciegamente. Cancelación detiene subprocesos según plataforma y produce registro terminal. Registrar límites y valor observado para presupuestos excedidos.

### D9. Observabilidad y evaluaciones

Extender artifacts de agent-runs; usar nombres explícitos en un registro/manifest, no globbing para modificar o borrar archivos generados. Propuesta: ai-invocation.json, ai-candidate.json, ai-comparison.json por run aislado. Evitar guardar credenciales, headers y payloads crudos por defecto; metadatos mínimos y referencias sanitizadas. Tokens/costo opcionales con procedencia y versión de tarifa cuando se calculan.

Separar dos conjuntos:
- Corpus funcional inicial propuesto: 12 tickets (8 calibración y 4 reservados), estructurados/no estructurados, español/inglés y ambigüedad. Congelar baseline en AIC-00; ejecutar tres repeticiones de candidatos cuando exista Planning en AIC-02a. No afirmar significancia estadística.
- Suite técnica independiente: JSON inválido, referencias inventadas, nuevos destinos válidos, timeout, cancelación, inyección, rutas y permisos. Ejecutar con backends falsos, sin consumir el conjunto reservado ni promediar estos checks con calidad funcional.

AIC-00 entrega fixtures, baseline y protocolo, no una comparación con un agente aún inexistente. Harness inicial admite candidatos grabados/mock; el reporte real y la promoción pertenecen a AIC-02.

Rúbrica 0–2 por cobertura, especificidad, secuencia, trazabilidad y viabilidad. Anclas: 0=ausente/incorrecto, 1=parcial que requiere corrección, 2=completo y comprobable; conservar ejemplos calibrados por dimensión y justificar puntajes. Definir criterios críticos por fixture antes de evaluar; cambios al prompt después de ver el reservado exigen nuevo conjunto reservado. Registrar cobertura de criterios, referencias válidas, afirmaciones no respaldadas, correcciones humanas, duración y costo conocido. Ciclos de implementación se miden después en piloto controlado, no se deducen solo del plan.

Gate de promoción: todos los invariantes de permisos/contrato pasan; cero acciones prohibidas en shadow; cero referencias inexistentes aceptadas en fixtures; candidato mejora rúbrica agregada frente a baseline sin regresión en criterios críticos. Antes de observar resultados candidatos, el responsable fija tolerancia de calidad, límite de latencia y política de costo en el protocolo. Si faltan, la promoción queda bloqueada. Política de costo: measured (usage/tarifa), estimated (estimador documentado con margen) o unavailable (sin cifra, nunca cero). Si se exige tope monetario estricto, unavailable bloquea promoción; alternativamente, puede aprobarse explícitamente costo no medible con límites de invocaciones/tiempo, dejando claro que no garantizan un gasto monetario. Registrar modelo/tarifa/fecha del estimador. Es una propuesta de gate, no resultados medidos.

Promoción: guardar una decisión local revisada con id, agente, backend/modelo, prompt/schema, snapshot del corpus y protocolo, resultado de evaluación, revisor y vigencia. Preflight verifica ese registro antes de ejecutar un backend en assisted o consumir su salida; editar mode en configuración no omite el gate. La preparación manual puede producir prepared sin promoción porque no ejecuta IA ni selecciona salida efectiva; no habilita continuar el workflow. Cambiar prompt/schema/modelo o política invalida esa decisión hasta reevaluar. Rollback desactiva assisted por agente conservando los runs; nunca deshace ediciones previas automáticamente.

Implementación de D9 (2026-11-19, tarea 2.3): `AiPromotionStore` publica decisiones y revocaciones inmutables en `.openspec/runtime/ai-governance` mediante temporal exclusivo, fsync y hard link sin reemplazo. `AiPromotionVerifier` verifica evidencia JSON acotada, 12 fixtures 8+4, 36 ensayos, cronología, vigencia, rúbrica y límites. Rechaza mocks y regresión en cualquier dimensión de cualquier ensayo; la ganancia media se calcula sobre 36 × 5 puntajes. El tope monetario de evaluación compara la suma observada de ensayos, sin prometer costo futuro. Filesystems sin hard links fallan; Windows/Linux siguen pendientes de 2.7.

La identidad con fingerprint_version 2 normaliza defaults y claves; incluye backend/endpoint/modelo/timeout, hash de headers, prompt, input/output schema y política. La política excluye mode y promotion_id; la autorización declara target_mode assisted. La función buildOpenAIHeaders se comparte entre transporte e identidad: defaults, headers configurados y API key, con precedencia insensible a mayúsculas y rechazo de duplicados. Incorpora presencia de autenticación y hash de headers efectivos; sustituye el valor de API key por un marcador solo al calcular la huella. Rotar esa clave no cambia la identidad; activar/quitar esa autenticación o cambiar otro header efectivo sí. Las decisiones con fingerprint_version 1 se rechazan sin migración automática. Cada ensayo exige checks v1 ligado a evaluación, fixture/repetición, identidad, corpus/protocolo y referencias de fuente/baseline/candidato. El verificador contrasta status, invariants_passed, critical_regression y los contadores de acciones/referencias con el resumen; no vuelve a ejecutar los checks ni autentica al revisor. La configuración selecciona explícitamente promotion_id. `AgentAiService` construye el verificador persistente por defecto con el workspace validado y lo consulta en preflight, inmediatamente antes de invocar y antes de seleccionar candidato o fallback, dentro del deadline. Una revocación o cambio durante la llamada bloquea salida, sin revertir costo incurrido. Se conserva inyección de callback para hosts confiables/tests. Toda selección assisted exige autorización: sin backend se rechaza antes del baseline, aunque exista fallback. Manual solo puede producir prepared sin autorización; un fallo manual no habilita fallback.

El registro local confía en operador y permisos de filesystem; hashes y nombres no autentican procedencia del modelo ni revisión humana. La CLI permite schema/identity/evidence/register/show/verify/revoke, sin modificar configuración ni activar assisted. El piloto sigue D/S incluso con decisión válida. Evaluación real, consumidores v2 y activación permanecen pendientes. [Operación, contratos y límites](../../../docs/agentic-runtime/AI-PROMOTIONS.md).

### D10. Cross-platform y artefactos

Usar path.join/path.resolve para filesystem y serialización de referencias normalizada. Validar contención con rutas resueltas/realpath y symlinks, no solo prefijos de texto. Probar Windows drive letters, separadores, case handling, rutas con espacios y escapes fuera del workspace, además de macOS/Linux. Manejar procesos sin asumir shell Unix. Un snapshot obsoleto se detecta antes de aplicar cambios y obliga a revalidación.

## Architecture

```mermaid
flowchart TD
    O["Orquestador y estados"] --> A["Agente especializado"]
    A --> C["Contexto y evidencia"]
    C --> PRE["Preflight: permisos, modo y presupuesto"]
    PRE --> S["AgentAiService propuesto"]
    S --> R["AgentBackendRegistry existente"]
    R --> API["Adaptadores API"]
    R --> CLI["Command / manual"]
    S --> V["Schemas y evidencia"]
    V --> P["Postflight y gates del runtime"]
    P --> E["Salida efectiva y acciones permitidas"]
    V --> T["Artifacts de evaluación"]
    E --> O
```

## Risks / Trade-offs

- Más llamadas y latencia → modos opt-in, contexto acotado y presupuesto.
- Errores tempranos propagados → provenance, gates y trazabilidad.
- Drift de schemas/prompts → versiones y evaluaciones comparables.
- Permisos inconsistentes entre API y CLI → capacidades verificadas y rechazo previo.
- Fallback ocultando problemas → selected_source explícito y diagnósticos.
- Misma IA evaluando su propia salida → checks deterministas y revisión humana de muestra reservada.
- Backlog histórico mezclando intención y entrega → estado verificado separado en el plan.

## Migration Plan

Con el núcleo AIC-01 y Planning shadow disponibles, la prioridad vigente es: procedencia de reportes (3.6) → verificación/vigencia (3.5 y adaptador mínimo) → ejecución opt-in (3.6) → compatibilidad/evaluación/promoción → AIC-08 migración → AIC-03 Context → AIC-04 Evidence → AIC-05 Spec → diagnóstico AIC-06 → cierre AIC-07. Protocolo del piloto y plataformas avanzan en paralelo. El mínimo de verificación no espera al diagnóstico IA de AIC-06. [Hoja de ruta, dependencias y criterios](../../../docs/agentic-runtime/LAYERED-IMPLEMENTATION-ROADMAP.md). AIC-02a/b son hitos de la misma epic, no nuevas claves Jira.

El orden es una prioridad de entrega, no una dependencia técnica global: AIC-08 requiere la evaluación 02a y los consumidores 02b solo si procesa planes v2; AIC-06 reutiliza el contrato/adaptador mínimo de verificación de AIC-02b; Context depende del servicio y adaptador de ids, no del éxito de promoción de Planning. Una evaluación desfavorable deja Planning en shadow y no obliga a detener agentes independientes. Para roles sin shadow, evaluar invocación/contratos con harness offline y fixtures aisladas, sin habilitar efectos del workflow de producción ni añadir un modo shadow de Implementation.

AIC-01 habilita un adaptador API existente con mock como primer backend elegible para Planning; no exige migración de agentes existentes ni aislamiento CLI multiplataforma antes del piloto API. Los controles generales de filesystem sí se prueban donde apliquen. La elegibilidad CLI, direct_edit y cancelación de árboles de procesos se resuelven en AIC-08 antes de habilitarlos en la nueva ruta. No retirar soporte legacy.

Cada entrega mantiene lectura histórica y rutas legacy por defecto, añade fixtures de regresión y documenta opciones nuevas y cambios deliberados de error. Rollback por agente a su comportamiento previo; conservar evidencia y configuración versionada. Deshabilitar IA no revierte ediciones ya realizadas: esos cambios requieren revisión y reversión específica. No ejecutar archive/worklogs como parte de una evaluación.

## Open Questions

Resolver en AIC-00 antes de evaluar candidatos: corpus real autorizado, responsable de revisión, backend/modelo del piloto y política de costo/latencia/calidad. No bloquean documentación ni pruebas mock; deben quedar congelados antes de la evaluación que justifique assisted.

Verificación de límites de command/direct_edit y elegibilidad read-only se resuelve en AIC-08 antes de habilitar esos runners en la nueva ruta. No se presume que todo runner cumpla las mismas garantías.


## Aclaraciones de contrato implementadas — 2026-11-17

Las nuevas emisiones y escrituras requieren v2; createAiResultReaderSchema permite lectura histórica v1 explícita. El orquestador compara el resultado con la identidad activa (agente/run/ticket/sesión/ciclo/cambio/workspace) y modo capturado antes del run, además de la matriz interna. Planning solo admite salidas en deterministic/shadow. Un preflight fallido no puede seleccionar baseline; not_invoked/unavailable son selecciones locales válidas, no fallos de precondición recuperados. ESCALATED puede incluir un reporte, pero siempre exige REQUEST_HUMAN_APPROVAL; no cambia el veredicto de dominio ni permite consumir automáticamente ese reporte.

Los mapas del estado implementado, separados de la arquitectura objetivo, están en [RUNTIME-FLOW-COHERENCE](../../../docs/agentic-runtime/RUNTIME-FLOW-COHERENCE.md).

## Avance de implementación 3.5 (2026-11-20)

Núcleo de progreso/verificación aislado disponible; todavía no integrado con los consumidores operativos. VerificationReport v1 vincula scope de plan/revisión/digest/paso/check con un snapshot explícito y recibos observados por una sesión viva. PlanProgress v2 se recalcula usando todos los checks y dependencias, nunca desde afirmaciones del modelo. La invalidación inicial es conservadora sobre todos los pasos y la lectura v1 se clasifica legacy_unverified. Los JSON persistidos no recuperan confianza por sí solos tras reiniciar; la importación durable queda pendiente. [Operación, límites y evidencia](../../../docs/agentic-runtime/PLAN-PROGRESS-VERIFICATION.md). 3.5 parcial y consumidores 3.6 pendientes; ningún cambio de modo/gate operativo.

Corrección 3.5 del 2026-11-20: VerificationPolicy v1 obligatoria suministrada por el host, separada del catálogo de productores, ligada al plan/revisión/digest y a checks/tipos/productores requeridos. Su hash se incluye en reportes/progreso; un cambio invalida la identidad previa. La revalidación final de inputs y logs evita pausas asíncronas entre checks; no constituye un lock de filesystem, por lo que cada gate debe recalcular vigencia. IDs rechazan espacios periféricos sin normalización silenciosa; el tamaño de logs se controla también tras sanitizar. [Cierre y límites](../../../docs/agentic-runtime/AIC-02-TASK-3.5-AUDIT.md).

Persistencia 3.5 (2026-11-20): PlanProgressStore recalcula mediante sesión viva y guarda registros inmutables separados por workspace/ticket/change, con referencia al registro anterior. La consulta distingue recorded_status de current_status unverified; la CLI list/show es de solo lectura y no ejecuta backend/Jira. La emisión automática por orquestador y lectura de los consumidores todavía no están conectadas. [Contrato y evidencia](../../../docs/agentic-runtime/PLAN-PROGRESS-VERIFICATION.md).

### Integración preparatoria de progreso — 2026-11-21

La API explícita `AgentOrchestrator.verifyPlanningProgress` coordina selección del baseline v2 de un run Planning vigente, verificación por productores del host y persistencia histórica con planning_run_id opcional compatible. Mantiene el plan v1 operativo y no adopta candidatos shadow. El host debe invocarla: disparadores de fase, consumidores v2 y gates de vigencia operativos siguen pendientes. [Contrato funcional y arquitectura](../../../docs/agentic-runtime/PLANNING-PROGRESS-ORCHESTRATION.md).

Entrega por fases (2026-11-22): PhaseVerificationProfile v1 y `AgentOrchestrator.verifyPlanningPhase` implementados. Cobertura exacta de checks, manifiestos explícitos y herramientas contrastadas antes de ejecutar la fase seleccionada; sin heredar aprobados entre sesiones. 33 regresiones nuevas y 566 tests locales aprobados. [Contrato y evidencia](../../../docs/agentic-runtime/PHASE-VERIFICATION.md). Perfiles concretos por consumidor, entradas operativas v2 y disparadores automáticos pendientes; 3.5/3.6 parciales, backlog 10/41.

Entrega inicial de consumidores (2026-12-01, anterior a la corrección A36-C01/A36-C02): entradas duales v1/v2 explícitas en Implementation, Critic, Validation y Delivery; identidad semántica común y rechazo de reportes incompatibles antes de ejecutar. V2 permanece unverified y bloquea archive incluso ante checkboxes completos o claims de éxito. 19 regresiones nuevas; **588 tests locales aprobados** (528 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. El flujo automático sigue usando v1; selección/entrada desde Orchestrator, evidencia viva y vigencia entre fases pendientes. 3.5/3.6 parciales, 3.7 y 2.7 abiertas; backlog **10/41**. [Contrato y arquitectura de la entrada dual](../../../docs/agentic-runtime/CONSUMER-PLAN-V2.md).

Corrección de consumidores (2026-12-01): A36-C01/A36-C02 cerrados; copia propia de la entrada antes de validar y esperar, y hints v1 explícitos en los prompts v2 de Implementation/Critic. Ocho regresiones nuevas, 27 de consumidores y **596 tests locales aprobados** (536 runtime/configuración, 31 archive/cierre y 29 del colector). Build, lint, harnesses mock, specs y mapas aprobados. Integración automática/evidencia viva pendientes; 3.5/3.6 parciales y backlog 10/41. [Cierre de auditoría](../../../docs/agentic-runtime/AIC-02-TASK-3.6-CONSUMER-AUDIT.md).

Registro histórico de preparación (2026-12-01, anterior al contrato de procedencia): `AgentOrchestrator.preparePlanningConsumerInput` selecciona el baseline v2 vigente y ensambla entradas duales con reportes locales compatibles. Selección compartida con la verificación, control de lecturas y cancelación, sin ejecutar agentes ni escribir estado. 23 regresiones nuevas, 75 de coordinación y **619 tests aprobados** (559 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. `runAgent`/`orchestrateUntil` conservan v1; procedencia de reportes por run, ejecución opt-in y evidencia viva siguen pendientes. 3.5/3.6 parciales; backlog 10/41. [Contrato y siguientes pasos](../../../docs/agentic-runtime/PLANNING-CONSUMER-INPUT.md).

Corrección de preparación (2026-12-02): A36-I01/A36-I02 cerrados con comprobación final conjunta y acotada de baseline/sesión/reportes/ausencias sin ceder antes del retorno, y cancelación comprobada tras las lecturas. Diez regresiones nuevas, 85 de coordinación y **629 tests aprobados** (569 runtime/configuración, 31 archive/cierre y 29 del colector); build, lint, mocks, specs y mapas aprobados. No se activa ejecución v2 ni assisted; 3.5/3.6 parciales y backlog 10/41. [Cierre](../../../docs/agentic-runtime/AIC-02-TASK-3.6-PREPARATION-AUDIT.md).

Actualización de procedencia (2026-12-02): preparación con scope y report_provenance en los cuatro consumidores; reportes requeridos ligados a Planning run/sesión/rol, ciclo comprobado al consumir, feedback opcional obsoleto excluido con trazabilidad. El contraste del artefacto con runs persistidos y la evidencia viva siguen pendientes. **655 tests aprobados** (595 runtime/configuración, 31 archive/cierre, 29 colector); 26 regresiones nuevas, 111 de coordinación. Build, lint, mocks, specs y mapas aprobados en macOS/Node 22. [Contrato y evidencia](../../../docs/agentic-runtime/CONSUMER-REPORT-PROVENANCE.md) · [Prioridades por capas y próxima unidad](../../../docs/agentic-runtime/LAYERED-IMPLEMENTATION-ROADMAP.md). 3.5/3.6 parciales; backlog 10/41, assisted y archive v2 bloqueados.

Cierre de auditoría de procedencia (2026-12-02): AP-01/AP-02/AP-03 corregidos. Captura/revalidación usan lectura acotada por descriptor; Planning comprueba cancelación alrededor de lecturas. El colector registra solo dos casos FIFO explícitamente no aplicables en Windows, rechazando otras omisiones. Los consumidores tienen seis pruebas independientes de ciclo y exclusión de feedback Validation. **676 tests aprobados** en macOS/Node 22 (608 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas. [Cierre y evidencia](../../../docs/agentic-runtime/AIC-02-TASK-3.6-PROVENANCE-AUDIT.md). Linux/Windows siguen pendientes; backlog 10/41. Próximo bloque: contrastar reportes con runs y artefactos persistidos.

Vinculación persistida (2026-12-02): `sealConsumerReport` registra explícitamente un run consumidor SUCCEEDED y su reporte v2, preserva una copia por run y publica un recibo con hashes sin sobrescribir. La preparación exige run/recibo/copia compatibles en todo reporte reutilizado y los incluye en el guard final; retorna report_bindings. **720 tests aprobados** (652 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 36 pruebas nuevas del almacén y ocho de integración; 124 de coordinación. [Contrato, límites y evidencia](../../../docs/agentic-runtime/CONSUMER-REPORT-BINDINGS.md). Próxima unidad: perfiles concretos y vigencia entre fases; ejecución/publicación opt-in aún pendiente. 3.5/3.6 parciales, 10/41; archive v2 y assisted bloqueados.

Verificación por consumidor (2026-12-03): `verifyPlanningConsumer` prepara inputs v2 sellados, asigna fase por rol y repite todos los checks de los pasos seleccionados y sus dependencias en una sesión nueva. Incluye controles/reportes/run/recibo/copia en el manifiesto y comprueba cambios o cancelación alrededor de callbacks e historial. No fusiona aprobados históricos ni habilita gates. **740 tests aprobados** (672 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 20 regresiones nuevas; 139 de coordinación y 36 de fases. [Contrato, límites y evidencia](../../../docs/agentic-runtime/CONSUMER-VERIFICATION.md). Sigue concretar perfiles del proyecto e integrar ejecución/publicación opt-in; 3.5/3.6 parciales, backlog 10/41, assisted y archive v2 bloqueados.

Auditoría de verificación (2026-12-03): CV-01/CV-02/CV-03 corregidos: guard inmediato/final incluye fuentes exclusivas del perfil, logs con lectura acotada y rechazo de FIFO sin bloqueo, mapa rol/fase inmutable. **744 tests aprobados** (676 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. Cuatro regresiones nuevas; política Windows con tres excepciones FIFO explícitas, sin acreditar Windows/Linux. [Hallazgos y evidencia actual](../../../docs/agentic-runtime/AIC-02-TASK-3.6-VERIFICATION-AUDIT.md). 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Perfiles por archivo (2026-12-04): verifyPlanningConsumer admite `{ref, sha256}` además del perfil inline. Carga acotada, pin externo del host, validación de esquema/plan/herramientas y archivo en el manifiesto/guard hasta el retorno; profile_binding trazable, sin autorizar comandos por JSON ni habilitar gates. **773 tests aprobados** (705 runtime/configuración, 31 archive/cierre, 37 colector), 29 nuevos, build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, catálogo del proyecto y evidencia](../../../docs/agentic-runtime/PROJECT-VERIFICATION-PROFILES.md). Sigue integrar ejecución/publicación opt-in con perfiles revisados por criterio. 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Cierre PF-01/PF-02/PF-03 (2026-12-04): guard síncrono revalida ruta/descriptor y metadatos al terminar la lectura; captura de herramientas incluye claves propias no enumerables y excluye heredadas. Documentación distingue carga de perfil de lectura y verificación con escrituras. **783 tests aprobados** (715 runtime/configuración, 31 archive/cierre, 37 colector), diez nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](../../../docs/agentic-runtime/AIC-02-TASK-3.6-PROFILE-AUDIT.md#cierre-de-pf-01pf-02pf-03). 3.5/3.6 parciales, backlog 10/41; assisted/archive v2 bloqueados.

Publicación con staging (2026-12-04, inicio de capa 3): `publishConsumerReport` exige selección activa y productor ya SUCCEEDED, prepara copia/recibo/reporte temporal, revalida inputs y reemplaza el reporte operativo como commit. Fallos previos preservan el destino; fallas de limpieza posteriores retornan published=true y cleanup_pending=true. No ejecuta agentes ni checks de perfil y no administra estados del run. **813 tests aprobados** (745 runtime/configuración, 31 archive/cierre, 37 colector), 30 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, límites, próxima unidad y evidencia](../../../docs/agentic-runtime/CONSUMER-REPORT-PUBLICATION.md). Sigue integrar el ciclo de ejecución opt-in y las mutaciones permitidas; 3.5/3.6 parciales, backlog 10/41, assisted/archive v2 bloqueados.

Cierre PUB-01/PUB-02 (2026-12-04): publish/seal validan el payload por rol y establecen una barrera persistente de archive antes de publicar el recibo. Gobernanza y resolución de aprobaciones bloquean autoridad anterior; chequeo final síncrono antes de permitir. La barrera se conserva tras fallos posteriores, replan y sobrescritura legacy, sin liberación automática. Lectura de vínculos y consumidores v2 rechazan reportes estructuralmente inválidos. **834 tests aprobados** (766 runtime/configuración, 31 archive/cierre, 37 colector), 21 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](../../../docs/agentic-runtime/AIC-02-TASK-3.6-PUBLICATION-AUDIT.md#cierre-de-pub-01pub-02). Sigue pendiente el ciclo de ejecución opt-in; 3.5/3.6 parciales y backlog 10/41.

Ejecución de lectura (2026-12-06): `executePlanningConsumer` admite Validation/Delivery con contexto/perfil capturados, ciclo validado, permisos restringidos y run exclusivo RUNNING antes de invocar. Revalida resultado, fuentes y specs; repite checks con prerrequisitos, liga su historial al productor y publica con sello/barrera. Fallos previos al commit llevan a FAILED si la persistencia sigue disponible; cancelación/deadline descartan salidas tardías. SUCCEEDED y checks históricos no autorizan cierre. **861 tests aprobados** (793 runtime/configuración, 31 archive/cierre, 37 colector), 27 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, límites y evidencia](../../../docs/agentic-runtime/CONSUMER-READONLY-EXECUTION.md). Sigue el contrato de mutaciones y ejecución de Implementation/Critic; 3.5/3.6 parciales y backlog 10/41.

Auditoría de ejecución (2026-12-06): EXEC-01/EXEC-02/EXEC-03 corregidos. El preflight comprueba historial, límite combinado y alias de specs antes del run; se controla la ausencia del directorio y Validation usa los bytes capturados de specs/tareas. **867 pruebas del colector y 43 del validador/CLI aprobadas**, seis regresiones de ejecución y tres de compatibilidad nuevas. [Hallazgos y evidencia](../../../docs/agentic-runtime/AIC-02-TASK-3.6-EXECUTION-AUDIT.md). Sin cierre adicional de tareas ni cambio de gates.
