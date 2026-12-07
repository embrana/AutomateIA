# Servicio común y Planning en shadow

Actualización: 2026-11-17. Entrega local de AIC-00/AIC-01 e integración técnica AIC-02a, con las dos rondas de auditoría corregidas. Planning puede invocar el servicio desde el orquestador en modo shadow opt-in. La evaluación con un modelo real y la habilitación assisted siguen pendientes.

## Qué funciona

- AgentAiService reutiliza AgentBackendRegistry e inyección de backends. Sin configuración execution devuelve null para que el consumidor conserve su ruta legacy.
- El servicio admite Planning con API compatible con OpenAI o preparación manual. Rechaza command, proveedores nativos y otros roles en esta primera entrega; no modifica sus rutas legacy.
- Contratos Zod estrictos, separación baseline/candidato/salida efectiva y los diez outcomes definidos. Planning admite deterministic/shadow; assisted devuelve mode_not_ready antes de invocar, incluso si se configura un backend válido. El servicio usa ahora un verificador persistente de promoción por defecto; conserva el callback para hosts confiables y pruebas.
- AIC-01/2.1 completa: solicitud serializable v1 y resultado/registro de invocación v2, con validación de identidad, versiones, límites, fase preflight/invocation/postflight y matriz modo/outcome/source. Uniones discriminadas separan salida seleccionada y ausencia de salida. El adaptador común mapea estados/acciones sin cambiar veredictos de dominio; orquestador y persistencia rechazan resultados contradictorios. Los registros v1 conservan lectura compatible sin inventar modo o contexto faltantes.
- La identidad de promoción incluye agente, backend, huella de endpoint/modelo, prompt, schema y política. El almacenamiento/verificador de decisiones revisadas está implementado en 2.3; la integración operativa de consumidores continúa pendiente; las [entradas duales explícitas](CONSUMER-PLAN-V2.md) están implementadas desde el 2026-12-01. [Operación y límites](AI-PROMOTIONS.md).
- Contexto limitado con hashes, referencias de evidencia existentes, destinos create/modify/delete con justification obligatoria, comprobación de symlinks y revalidación. No escribe archivos propuestos. Prompt planning-shadow-v2.1 y contrato execution-plan-v2.1; el formato de plan conserva schema_version=2.
- Un intento por invocación; plazo absoluto dentro de AgentAiService para preflight, baseline, invocación, validación y recuperación, con cancelación propagada al HTTP. Agotar plazo/presupuesto o cancelar no selecciona fallback. Un timeout temprano del transporte permite recuperar solo si el baseline se revalida dentro del plazo. La preparación previa de Planning y la persistencia posterior quedan fuera del plazo del servicio.
- Metadatos y diagnósticos persistidos por run, sin payloads crudos del proveedor. Las credenciales conocidas reflejadas en una respuesta invalidan el candidato. La redacción de valores conocidos y campos sensibles cubre también el manifiesto de entrada y el pedido manual, incluso en deterministic y si cambia la configuración tras invocar. El pedido manual es una copia sanitizada explícita, separada de los metadatos de invocación.
- Costos measured desde usage reportado y tarifa configurada; estimated con método, supuestos y margen explícitos; unavailable cuando faltan datos. No se incluyen tarifas comerciales predeterminadas. Un tope monetario estricto sigue bloqueando: calcular un importe después de la llamada no garantiza un límite previo de gasto.
- 12 casos sintéticos, 8 de calibración y 4 reservados, baseline congelado del PlanningAgent actual, hashes y rúbrica 0–2 con ejemplos por dimensión.
- RootSpecCritic registra reviewed_spec_sha256. La entrada de Planning exige una revisión APPROVED/ACCEPTABLE del mismo hash y vuelve a verificarla después de invocar. Una revisión histórica sin hash requiere ejecutarse nuevamente; no se completa su aprobación por inferencia.
- ExecutionPlan v2 incluye ids de criterios/pasos, revisión, dependencias, task_refs, completion_checks, evidencia, destinos nuevos, riesgos y preguntas. Se rechazan ciclos, ids duplicados, referencias inventadas y cobertura omitida sin declarar.
- El plan canónico que recibe Implementation continúa siendo el baseline v1. Los planes v2 se guardan únicamente como diagnósticos de comparación.
- Cuando un run opt-in falla sin salida efectiva, se registra como rechazado/escalado/cancelado y no se escribe null como plan. Un marcador de disponibilidad impide ejecutar el plan viejo y crear un ciclo de implementación por accidente. Un replan legacy exitoso permite volver al comportamiento anterior; no borra evidencias.
- Un replan opt-in o de recuperación revoca archive_eligible. El control de archive y la resolución de aprobaciones verifican el marcador y la identidad planning_run_id; una decisión anterior no vuelve a autorizar el cierre al recuperarse Planning. Delivery debe generar una decisión y, cuando corresponda, una aprobación del run actual. Aprobar un checkpoint obsoleto se rechaza; rechazarlo conserva el registro histórico sin alterar la decisión vigente. Estados ilegibles bloquean el cierre.

## Persistencia

Los artifacts nuevos viven en agent-runs/<run_id>/, dentro del cambio del runtime existente:

- ai-invocation.json: schema_version=2, outcome, fuente, versiones, uso, costo, fase y códigos de diagnóstico. Incluye request serializable (ids ticket/sesión/ciclo/cambio cuando existen, backend/modelo, versiones de entrada/salida, refs, snapshot, modo, política de error, constraints y budget) y validated_evidence_refs de la salida efectiva. No incluye callbacks, AbortSignal ni prompts. Rechazos por configuración/solicitud inválida conservan request=null. La versión de este registro es independiente de ExecutionPlan v2.
- ai-candidate.json: solo si existe un candidato validado.
- ai-comparison.json: baseline y disponibilidad del candidato/salida efectiva.
- ai-input-manifest.json: ids y revisión de criterios, referencias y hashes de Root Spec/review.
- ai-manual-request.json: solo para outcome prepared; prompt de sistema, tarea con schema/contexto y versiones, sanitizados y con automatic_import=false.
- manifest.json: lista explícita de archivos; se escribe al final. No se sobrescribe un run anterior.

planning/ai-state.json se reemplaza de forma atómica para runs opt-in o su recuperación. Los flujos legacy que nunca usaron la nueva ruta no crean ese marcador. Los lectores históricos de agent-runs siguen funcionando.

Para el backend manual, abrir ai-manual-request.json desde los artifact_refs que devuelve el comando y trasladar system_prompt/task_prompt a la herramienta de IA elegida. Los hashes identifican las fuentes originales; el contenido exportado puede estar redactado. La respuesta no se importa ni habilita Implementation automáticamente; en shadow se conserva el baseline. No se automatiza ninguna aplicación desktop.

## Ejecutar la evaluación local

Desde la raíz del proyecto:

~~~sh
node build.js
node scripts/evaluate-agent-ai.mjs
~~~

El comando verifica los 12 baselines y ejecuta 24 repeticiones mock sobre los 8 casos de calibración. No lee credenciales globales, no inicia sesiones y no llama a un modelo ni a Jira.

~~~sh
node scripts/evaluate-agent-ai.mjs --include-reserved --output /tmp/ai-pilot-report.json
~~~

Ese segundo comando incluye los 4 casos reservados y produce 36 repeticiones mock. --output debe apuntar a un archivo nuevo; no se sobrescriben reportes. En Windows se puede usar una ruta local equivalente. El uso de reservados con mocks verifica el harness y no representa una evaluación humana de un modelo.

El comando --record-baseline solo permite crear el baseline inicial con escritura exclusiva. Un cambio en corpus o resultado de Planning hace fallar la comparación; reemplazar el baseline requiere una decisión explícita y revisión del diff.

Para probar Planning con su contrato v2, precondiciones y persistencia de diagnósticos:

~~~sh
node scripts/evaluate-agent-ai.mjs --runtime-shadow --include-reserved
~~~

Este ensayo realiza 36 invocaciones mock del PlanningAgent integrado con el servicio. Las revisiones aprobadas se crean exclusivamente dentro del workspace temporal de las fixtures; no se aprueban tickets reales. Las pruebas de integración del orquestador cubren aparte transiciones, reportes fallidos y bloqueo del plan anterior.

## Configuración opt-in

La configuración actual permanece intacta. Este fragmento muestra los campos que se pueden incorporar a agents en la configuración global, después de definir el piloto y su política de costo:

~~~json
{
  "agents": {
    "routing": { "planning": "planning-api" },
    "backends": {
      "planning-api": {
        "mode": "openai_compatible",
        "base_url": "https://gateway.example.invalid",
        "model": "MODELO_DEL_PILOTO",
        "api_key_env": "PLANNING_API_KEY"
      }
    },
    "execution": {
      "planning": {
        "mode": "shadow",
        "timeout_ms": 60000,
        "max_attempts": 1,
        "cost_policy": {
          "kind": "allow_unmeasured",
          "reason": "REEMPLAZAR por la decisión de costo del piloto"
        }
      }
    }
  }
}
~~~

El dominio y modelo son placeholders. Con una sesión/cambio activo y una revisión Root Spec vigente, el comando existente es node bin/openspec.js agent run planning. No se activó esta configuración ni se invocó un proveedor real durante la implementación.

pricing es opcional en execution.planning: model, currency, source, as_of, input_per_million y output_per_million. Debe coincidir con el modelo elegido. estimate permite input_tokens, output_tokens, method y margin_ratio (0 a 1); si falta usage y no hay estimación declarada, costo queda unavailable. measured significa cálculo desde usage y tarifa declarada, no conciliación con una factura del proveedor.

max_context_bytes es opcional: 65.536 bytes por defecto, máximo 1.048.576. La preparación respeta ese valor y el servicio verifica la suma UTF-8 de los prompts finales, incluido el snapshot y el schema. Superar el límite de fuentes o el total devuelve rejected/context_limit_exceeded antes de invocar; no se trunca evidencia silenciosamente. La preparación ya no aplica un techo fijo adicional de 64 KiB cuando se configura un límite mayor.

## Evidencia y limitaciones

Validación local de esta entrega:

- Build TypeScript y lint de los archivos de runtime modificados aprobados.
- Suite de runtime y configuración global: 336 tests aprobados; 31 tests adicionales de archive, routing y comentario de cierre aprobados (367 en total, 2026-11-19). La ampliación incluye matriz de contratos, lectura v1, rechazo previo a persistencia y conservación de un veredicto de dominio FAILED aunque la invocación haya sido exitosa.
- Evaluación de Planning shadow: 12 baselines verificados y 36 repeticiones mock v2 válidas con artifacts; 0 llamadas reales. No hay puntuación humana ni afirmación de mejora de IA.
- Matriz de CI agregada para Ubuntu/macOS/Windows. Solo la ejecución local macOS se verificó en esta sesión; la matriz remota no se ejecutó.

Se corrigieron dos expectativas antiguas de tests de configuración: omitían los defaults agents y worklog ya presentes en HEAD. No se cambiaron esos defaults. Se agregó cobertura para guardar/leer execution conservando configuraciones legacy sin opt-in.

## Correcciones de auditoría — 2026-11-16

| Hallazgo | Corrección y regresión |
| --- | --- |
| Archive podía aceptar una decisión anterior tras fallar Planning | Gate compartido por cierre/aprobaciones, decisiones y checkpoints ligados al run; pruebas de rechazo, recuperación y aprobación vigente |
| Credencial conocida persistida dentro de criterios | Redacción por valor en todos los diagnósticos de Planning; pruebas shadow, deterministic, manual y cambio de configuración |
| Límite configurable ignorado durante preparación | Presupuesto único para fuentes y prompts finales; archivo de 70 KB admitido con 1 MiB y rechazo explícito por exceso |
| Schema rechazaba justificaciones de destinos | justification requerida y no vacía; versiones de prompt/contrato actualizadas |
| Manual prepared sin pedido utilizable | Artifact explícito sanitizado con prompt, fuentes y schema; sin importación automática |

Las tareas 2.6 y 3.2 se revalidaron con estas regresiones y conservan su estado completado. La entrega posterior de contratos cierra 2.1: 9/41 tareas completas. Ninguna epic completa ni evaluación real se acredita por estos checks.

## Qué sigue pendiente

1. Completar AIC-01: evidencia de CI multiplataforma (2.7). Las decisiones de promoción verificables persistidas (2.3) están entregadas. Los contratos comunes y el adaptador del piloto están completos; otros roles se migran en sus epics.
2. Completar AIC-02a: evaluar con un modelo real, puntuar rúbrica/calidad/latencia/costo y decidir promoción. La conexión técnica y el ensayo mock están implementados.
3. AIC-02b: actualizar todos los consumidores y progreso por evidencia antes de permitir assisted.
4. Antes de evaluar un modelo real: aprobar corpus, responsable, backend/modelo y límites de calidad, latencia y costo. protocol.json conserva estos campos en null y promotion_enabled=false.

Ninguna epic completa ni promoción se declara terminada por esta entrega. Configurar shadow sí permite invocaciones reales a través del adaptador API existente; la operación continúa usando el baseline y no habilita consumo de planes IA por Implementation.

## Archivos principales

- [AgentAiService](../../src/core/runtime/agent-backends/AgentAiService.ts)
- [Contratos](../../src/core/runtime/agent-backends/ai-contracts.ts)
- [Adaptador de resultados y envelopes](../../src/core/runtime/agent-backends/AiAgentResult.ts)
- [Planning y contrato v2](../../src/agents/planning/PlanningAiContract.ts)
- [Costos](../../src/core/runtime/agent-backends/AiCost.ts)
- [Contexto y referencias](../../src/core/runtime/agent-backends/AiContext.ts)
- [Harness ejecutable](../../scripts/evaluate-agent-ai.mjs)
- [Corpus](../../test/fixtures/agent-ai/planning/corpus.json), [baseline](../../test/fixtures/agent-ai/planning/baseline.json) y [protocolo](../../test/fixtures/agent-ai/planning/protocol.json)
- [Tareas y estado](../../openspec/changes/add-shared-ai-agent-capabilities/tasks.md)

## Revalidación de contratos y flujo — 2026-11-17

Corregidos los cinco hallazgos posteriores: recuperación asíncrona fuera del plazo, identidad ajena al envelope activo, v1 aceptado en nuevas escrituras, errores preflight con salida efectiva y escalaciones que podían recomendar continuación automática. Se agregaron 19 regresiones; 285 tests locales aprobados en total. La lectura histórica usa createAiResultReaderSchema; emisiones, envelopes y persistencia nueva exigen v2. Un reporte ESCALATED solo permite REQUEST_HUMAN_APPROVAL.

[Mapa de coherencia, evidencia y UML](RUNTIME-FLOW-COHERENCE.md), [flujos Mermaid](RUNTIME-FLOWS.md) y [BPMN 2.0](runtime-implemented.bpmn) reconstruidos desde el código actual. Tareas 2.1 y 2.4 revalidadas; se mantienen 9/41 completas. No se ejecutó CI remota ni se habilitó assisted.

## Entrega 2.3 — 2026-11-19

Registro local inmutable, identidad canónica, evidencia JSON por hash, evaluación revisada, vigencia/revocación y CLI implementados. AgentAiService usa el verificador persistente por defecto y revalida antes de llamar y antes de seleccionar candidato o fallback. Metadata v2 conserva ID/huella y resultado. 82 regresiones nuevas; 367 tests locales aprobados. Estado actual: **10/41 tareas completas**; ninguna epic ni promoción real cerrada. Planning sigue D/S. [Contratos, operación, Mermaid y límites](AI-PROMOTIONS.md).

Auditoría de 2.3 corregida: 32 regresiones adicionales (367 tests totales). Sin backend no hay fallback assisted; la identidad usa fingerprint 2 de headers efectivos y el verificador exige checks v1 con resultados consistentes y vínculos al ensayo. [Hallazgos y cierre](AIC-01-TASK-2.3-AUDIT.md). No se habilitó assisted ni se otorgaron nuevas promociones.

## Avance de 2.7 — verificación por plataforma

Se agregó un colector común con reporte de plataforma, huella de fuentes normalizada y rechazo de tests omitidos/incompletos. La CLI se prueba como proceso real en un workspace con espacios y Unicode. La matriz incluye archive/cierre y conserva artifacts por sistema operativo. Resultado nativo macOS: **398 tests aprobados**, 31 adicionales respecto de 2.3 (2 de CLI y 29 del colector), build, harness mock, specs y mapas. Linux/Windows no ejecutados: 2.7 permanece abierta y el backlog sigue 10/41. [Comando, reportes y criterios pendientes](AIC-01-TASK-2.7-VERIFICATION.md).

## Avance técnico de 3.5 — progreso con evidencia

Núcleo aislado entregado: PlanProgress v2, VerificationReport v1, productores autorizados por host, recibos vivos y revalidación, adaptadores mínimos de comandos y ValidationRunner. Los intentos nuevos invalidan éxitos anteriores; revisión/semántica/snapshot invalida conservadoramente el progreso anterior. 32 pruebas nuevas, 430 locales aprobadas en total. Persistencia/lectura operativa y consumidores siguen pendientes; 3.5 parcial y 10/41. [Contratos y evidencia](PLAN-PROGRESS-VERIFICATION.md).

Auditoría de 3.5 corregida: política obligatoria revisada independiente de productores permitidos, revalidación final de todos los logs, IDs canónicos compartidos y límite posterior a sanitización. 26 regresiones adicionales, 456 tests locales aprobados. [Hallazgos y cierre](AIC-02-TASK-3.5-AUDIT.md). No se habilitan consumidores ni assisted.

Persistencia de progreso 3.5 entregada: API del host con evaluación viva, publicación inmutable por registro y comandos list/show sin confianza implícita. 16 pruebas nuevas, 472 aprobadas. Conexión automática al orquestador y consumidores pendientes; sin cambio de gates ni activación. [Operación](PLAN-PROGRESS-VERIFICATION.md).

Corrección posterior de persistencia: identidad estable durante operaciones asíncronas, rechazo de FIFO sin bloquear consultas y cleanup_pending después de publicación exitosa. 14 regresiones nuevas; 486 locales aprobadas. [Cierre de A35-P01–A35-P03](AIC-02-TASK-3.5-PERSISTENCE-AUDIT.md). Sin activación ni cambio de gates.

Integración explícita del orquestador (2026-11-21): verifyPlanningProgress coordina selección vigente, checks autorizados y persistencia por run, sin adoptar candidatos ni activar assisted. 514 tests locales aprobados. [Contrato y evidencia](PLANNING-PROGRESS-ORCHESTRATION.md). Fases automáticas y consumidores operativos pendientes.

Auditoría del coordinador cerrada: A36-01–A36-03 corregidos el 2026-11-21. Sesión local sin dependencia de cwd ni hidratación de Jira, alias físicos admitidos e identidad AI compartida. 533 tests locales aprobados. [Evidencia](AIC-02-TASK-3.6-ORCHESTRATION-AUDIT.md).

Entrega por fases (2026-11-22): PhaseVerificationProfile v1 y `AgentOrchestrator.verifyPlanningPhase` implementados. Cobertura exacta de checks, manifiestos explícitos y herramientas contrastadas antes de ejecutar la fase seleccionada; sin heredar aprobados entre sesiones. 33 regresiones nuevas y 566 tests locales aprobados. [Contrato y evidencia](PHASE-VERIFICATION.md). Perfiles concretos por consumidor, entradas operativas v2 y disparadores automáticos pendientes; 3.5/3.6 parciales, backlog 10/41.

Corrección de herramientas por fase (2026-11-22): captura explícita de run y vinculación al receptor original para conservar métodos de clase y estado privado; tres regresiones adicionales, 569 tests locales aprobados. [Cierre y límites](PHASE-VERIFICATION.md#corrección-de-métodos-del-host--2026-11-22). Sin cierre de tareas: 3.5/3.6 parciales y backlog 10/41.

Entrega inicial de consumidores (2026-12-01, anterior a la corrección A36-C01/A36-C02): entradas duales v1/v2 explícitas en Implementation, Critic, Validation y Delivery; identidad semántica común y rechazo de reportes incompatibles antes de ejecutar. V2 permanece unverified y bloquea archive incluso ante checkboxes completos o claims de éxito. 19 regresiones nuevas; **588 tests locales aprobados** (528 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. El flujo automático sigue usando v1; selección/entrada desde Orchestrator, evidencia viva y vigencia entre fases pendientes. 3.5/3.6 parciales, 3.7 y 2.7 abiertas; backlog **10/41**. [Contrato, flujo y siguiente bloque](CONSUMER-PLAN-V2.md).

Corrección de consumidores (2026-12-01): A36-C01/A36-C02 cerrados; copia propia de la entrada antes de validar y esperar, y hints v1 explícitos en los prompts v2 de Implementation/Critic. Ocho regresiones nuevas, 27 de consumidores y **596 tests locales aprobados** (536 runtime/configuración, 31 archive/cierre y 29 del colector). Build, lint, harnesses mock, specs y mapas aprobados. Integración automática/evidencia viva pendientes; 3.5/3.6 parciales y backlog 10/41. [Cierre de auditoría](AIC-02-TASK-3.6-CONSUMER-AUDIT.md).

Registro histórico de preparación (2026-12-01, anterior al contrato de procedencia): `AgentOrchestrator.preparePlanningConsumerInput` selecciona el baseline v2 vigente y ensambla entradas duales con reportes locales compatibles. Selección compartida con la verificación, control de lecturas y cancelación, sin ejecutar agentes ni escribir estado. 23 regresiones nuevas, 75 de coordinación y **619 tests aprobados** (559 runtime/configuración, 31 archive/cierre y 29 del colector), build, lint, harnesses mock, specs y mapas. `runAgent`/`orchestrateUntil` conservan v1; procedencia de reportes por run, ejecución opt-in y evidencia viva siguen pendientes. 3.5/3.6 parciales; backlog 10/41. [Contrato y siguientes pasos](PLANNING-CONSUMER-INPUT.md).

Corrección de preparación (2026-12-02): A36-I01/A36-I02 cerrados con comprobación final conjunta y acotada de baseline/sesión/reportes/ausencias sin ceder antes del retorno, y cancelación comprobada tras las lecturas. Diez regresiones nuevas, 85 de coordinación y **629 tests aprobados** (569 runtime/configuración, 31 archive/cierre y 29 del colector); build, lint, mocks, specs y mapas aprobados. No se activa ejecución v2 ni assisted; 3.5/3.6 parciales y backlog 10/41. [Cierre](AIC-02-TASK-3.6-PREPARATION-AUDIT.md).

Actualización de procedencia (2026-12-02): preparación con scope y report_provenance en los cuatro consumidores; reportes requeridos ligados a Planning run/sesión/rol, ciclo comprobado al consumir, feedback opcional obsoleto excluido con trazabilidad. El contraste del artefacto con runs persistidos y la evidencia viva siguen pendientes. **655 tests aprobados** (595 runtime/configuración, 31 archive/cierre, 29 colector); 26 regresiones nuevas, 111 de coordinación. Build, lint, mocks, specs y mapas aprobados en macOS/Node 22. [Contrato y evidencia](CONSUMER-REPORT-PROVENANCE.md) · [Prioridades por capas y próxima unidad](LAYERED-IMPLEMENTATION-ROADMAP.md). 3.5/3.6 parciales; backlog 10/41, assisted y archive v2 bloqueados.

Cierre de auditoría de procedencia (2026-12-02): AP-01/AP-02/AP-03 corregidos. Captura/revalidación usan lectura acotada por descriptor; Planning comprueba cancelación alrededor de lecturas. El colector registra solo dos casos FIFO explícitamente no aplicables en Windows, rechazando otras omisiones. Los consumidores tienen seis pruebas independientes de ciclo y exclusión de feedback Validation. **676 tests aprobados** en macOS/Node 22 (608 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas. [Cierre y evidencia](AIC-02-TASK-3.6-PROVENANCE-AUDIT.md). Linux/Windows siguen pendientes; backlog 10/41. Próximo bloque: contrastar reportes con runs y artefactos persistidos.

Vinculación persistida (2026-12-02): `sealConsumerReport` registra explícitamente un run consumidor SUCCEEDED y su reporte v2, preserva una copia por run y publica un recibo con hashes sin sobrescribir. La preparación exige run/recibo/copia compatibles en todo reporte reutilizado y los incluye en el guard final; retorna report_bindings. **720 tests aprobados** (652 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 36 pruebas nuevas del almacén y ocho de integración; 124 de coordinación. [Contrato, límites y evidencia](CONSUMER-REPORT-BINDINGS.md). Próxima unidad: perfiles concretos y vigencia entre fases; ejecución/publicación opt-in aún pendiente. 3.5/3.6 parciales, 10/41; archive v2 y assisted bloqueados.

Verificación por consumidor (2026-12-03): `verifyPlanningConsumer` prepara inputs v2 sellados, asigna fase por rol y repite todos los checks de los pasos seleccionados y sus dependencias en una sesión nueva. Incluye controles/reportes/run/recibo/copia en el manifiesto y comprueba cambios o cancelación alrededor de callbacks e historial. No fusiona aprobados históricos ni habilita gates. **740 tests aprobados** (672 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. 20 regresiones nuevas; 139 de coordinación y 36 de fases. [Contrato, límites y evidencia](CONSUMER-VERIFICATION.md). Sigue concretar perfiles del proyecto e integrar ejecución/publicación opt-in; 3.5/3.6 parciales, backlog 10/41, assisted y archive v2 bloqueados.

Auditoría de verificación (2026-12-03): CV-01/CV-02/CV-03 corregidos: guard inmediato/final incluye fuentes exclusivas del perfil, logs con lectura acotada y rechazo de FIFO sin bloqueo, mapa rol/fase inmutable. **744 tests aprobados** (676 runtime/configuración, 31 archive/cierre, 37 colector), build, lint, mocks, specs y mapas en macOS/Node 22. Cuatro regresiones nuevas; política Windows con tres excepciones FIFO explícitas, sin acreditar Windows/Linux. [Hallazgos y evidencia actual](AIC-02-TASK-3.6-VERIFICATION-AUDIT.md). 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Perfiles por archivo (2026-12-04): verifyPlanningConsumer admite `{ref, sha256}` además del perfil inline. Carga acotada, pin externo del host, validación de esquema/plan/herramientas y archivo en el manifiesto/guard hasta el retorno; profile_binding trazable, sin autorizar comandos por JSON ni habilitar gates. **773 tests aprobados** (705 runtime/configuración, 31 archive/cierre, 37 colector), 29 nuevos, build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, catálogo del proyecto y evidencia](PROJECT-VERIFICATION-PROFILES.md). Sigue integrar ejecución/publicación opt-in con perfiles revisados por criterio. 3.5/3.6 parciales, backlog 10/41; assisted y archive v2 bloqueados.

Cierre PF-01/PF-02/PF-03 (2026-12-04): guard síncrono revalida ruta/descriptor y metadatos al terminar la lectura; captura de herramientas incluye claves propias no enumerables y excluye heredadas. Documentación distingue carga de perfil de lectura y verificación con escrituras. **783 tests aprobados** (715 runtime/configuración, 31 archive/cierre, 37 colector), diez nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](AIC-02-TASK-3.6-PROFILE-AUDIT.md#cierre-de-pf-01pf-02pf-03). 3.5/3.6 parciales, backlog 10/41; assisted/archive v2 bloqueados.

Publicación con staging (2026-12-04, inicio de capa 3): `publishConsumerReport` exige selección activa y productor ya SUCCEEDED, prepara copia/recibo/reporte temporal, revalida inputs y reemplaza el reporte operativo como commit. Fallos previos preservan el destino; fallas de limpieza posteriores retornan published=true y cleanup_pending=true. No ejecuta agentes ni checks de perfil y no administra estados del run. **813 tests aprobados** (745 runtime/configuración, 31 archive/cierre, 37 colector), 30 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, límites, próxima unidad y evidencia](CONSUMER-REPORT-PUBLICATION.md). Sigue integrar el ciclo de ejecución opt-in y las mutaciones permitidas; 3.5/3.6 parciales, backlog 10/41, assisted/archive v2 bloqueados.

Cierre PUB-01/PUB-02 (2026-12-04): publish/seal validan el payload por rol y establecen una barrera persistente de archive antes de publicar el recibo. Gobernanza y resolución de aprobaciones bloquean autoridad anterior; chequeo final síncrono antes de permitir. La barrera se conserva tras fallos posteriores, replan y sobrescritura legacy, sin liberación automática. Lectura de vínculos y consumidores v2 rechazan reportes estructuralmente inválidos. **834 tests aprobados** (766 runtime/configuración, 31 archive/cierre, 37 colector), 21 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](AIC-02-TASK-3.6-PUBLICATION-AUDIT.md#cierre-de-pub-01pub-02). Sigue pendiente el ciclo de ejecución opt-in; 3.5/3.6 parciales y backlog 10/41.

Ejecución de lectura (2026-12-06): `executePlanningConsumer` admite Validation/Delivery con contexto/perfil capturados, ciclo validado, permisos restringidos y run exclusivo RUNNING antes de invocar. Revalida resultado, fuentes y specs; repite checks con prerrequisitos, liga su historial al productor y publica con sello/barrera. Fallos previos al commit llevan a FAILED si la persistencia sigue disponible; cancelación/deadline descartan salidas tardías. SUCCEEDED y checks históricos no autorizan cierre. **861 tests aprobados** (793 runtime/configuración, 31 archive/cierre, 37 colector), 27 nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Contrato, límites y evidencia](CONSUMER-READONLY-EXECUTION.md). Sigue el contrato de mutaciones y ejecución de Implementation/Critic; 3.5/3.6 parciales y backlog 10/41.

Auditoría de ejecución (2026-12-06): EXEC-01/EXEC-02/EXEC-03 corregidos. El preflight comprueba historial, límite combinado y alias de specs antes del run; se controla la ausencia del directorio y Validation usa los bytes capturados de specs/tareas. **867 pruebas del colector y 43 del validador/CLI aprobadas**, seis regresiones de ejecución y tres de compatibilidad nuevas. [Hallazgos y evidencia](AIC-02-TASK-3.6-EXECUTION-AUDIT.md). Sin cierre adicional de tareas ni cambio de gates.
